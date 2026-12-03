// An ENCRYPTED document library (docs/documents-plan.md, 2.3 and phase E2): a
// library whose folder the app owns and fills with sealed files (format.ts).
// Nothing of such a library is ever written to disk unencrypted — not a
// document, not a page picture, not a staging copy of an upload.
//
//   <library folder>/
//     isputnik-keys.json       the wrapped keys, so the folder and the passphrase
//                              (or the recovery key) recover it without the app
//     ab/abcdef….isdoc         a document, named by an opaque id
//     ab/abcdef….cover.isdoc   the picture of its first page
//     .incoming/               sealed files on their way in (ciphertext too)
//
// Each encrypted library has its own key, wrapped by the documents key
// (keys/lock.ts) in `document_library_keys`; a row there is what makes a library
// encrypted. While documents are locked the library key cannot be had, and the
// library is fenced off from every request (library-network.ts): to the pages it
// is as if it were not there, and the Documents page says that some are locked.
//
// Until phase E3 the catalogue beside these files is not encrypted: a document's
// title, file name, text and tags are still in the main database. E2 protects
// the files; E3 moves the rest.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { db } from "../../../../db.js";
import { unwrapKey, wipe, wrapKey, randomKey } from "../keys/envelope.js";
import { documentsKey, documentsLocked, onDocumentsKeyRotation, onDocumentsKeysChanged, onDocumentsLock, onDocumentsUnlock, wrappedDocumentsKeys } from "../keys/lock.js";
import { registerLibraryHider } from "../../shared/library-network.js";
import { SealWriter, SealedFileError, openSealed, sealBuffer, sealFile, type SealedFile, type SealedMeta } from "./format.js";
import type { LibraryRow } from "../../../../db/rows.js";

const PURPOSE = "isputnik.documents/library-key/v1/";
export const KEY_FILE = "isputnik-keys.json";
const INCOMING = ".incoming";

/** Documents are locked: the thing asked for needs the passphrase first. */
export class DocumentsLockedError extends Error {
  readonly statusCode = 423;
  readonly code = "documents.locked";
  constructor() {
    super("Documents are locked. An administrator unlocks them on Control panel › Applications › Documents › Settings.");
    this.name = "DocumentsLockedError";
  }
}

// ── The lock, as the rest of Documents sees it ───────────────────────────────

// The pages, the scanners and the sender ask HERE whether documents are locked
// and to be told when they lock. Only this folder and keys/ touch the key
// module itself, so the documents key has two places it can be read from and
// no route among them. (document/index.ts starts and stops the whole thing and
// mounts the settings routes; that wiring is the one other caller of keys/.)
export { documentsLocked, documentsLockEpoch, onDocumentsLock } from "../keys/lock.js";

/** Whether an encrypted library can be made right now: encryption is set up
 *  AND documents are unlocked. Not the opposite of documentsLocked(), which is
 *  also false on a server where encryption was never set up. */
export function encryptionOpen(): boolean {
  return documentsKey() !== null;
}

// ── Which libraries, and their keys ──────────────────────────────────────────

/** The ids of every encrypted library. A handful at most; asked often. */
export function encryptedLibraryIds(): Set<string> {
  return new Set((db.prepare("SELECT library_id FROM document_library_keys").all() as { library_id: string }[]).map((row) => row.library_id));
}

export function isEncryptedLibrary(libraryId: string): boolean {
  return db.prepare("SELECT 1 FROM document_library_keys WHERE library_id = ?").get(libraryId) != null;
}

/** Whether there is a document library to be locked out of right now. */
export function anyLibraryLocked(): boolean {
  return documentsLocked() && db.prepare("SELECT 1 FROM libraries WHERE type = 'document' LIMIT 1").get() != null;
}

const keys = new Map<string, Buffer>();
onDocumentsLock(() => {
  for (const key of keys.values()) wipe(key);
  keys.clear();
});

/** The library's key. Throws DocumentsLockedError while documents are locked. */
function libraryKey(libraryId: string): Buffer {
  const held = keys.get(libraryId);
  if (held) return held;
  const documents = documentsKey();
  if (!documents) throw new DocumentsLockedError();
  const row = db.prepare("SELECT wrapped_key FROM document_library_keys WHERE library_id = ?").get(libraryId) as { wrapped_key: string } | undefined;
  if (!row) throw new Error("This library is not encrypted.");
  const key = unwrapKey(documents, row.wrapped_key, PURPOSE + libraryId);
  if (!key) throw new Error("This library's key does not open with the documents key. It was encrypted on another server or with another set-up.");
  keys.set(libraryId, key);
  return key;
}

/** Writes the wrapped keys into the library's folder, so the folder can be
 *  recovered on its own. Wrapped keys only: without the passphrase or the
 *  recovery key the file opens nothing. */
function writeKeyFile(libraryId: string, root: string): void {
  const row = db.prepare("SELECT wrapped_key FROM document_library_keys WHERE library_id = ?").get(libraryId) as { wrapped_key: string } | undefined;
  const documents = wrappedDocumentsKeys();
  if (!row || !documents) return;
  const body = JSON.stringify({
    format: "isputnik.documents/keys/v1",
    note: "Wrapped keys for the encrypted documents in this folder. Keep it with them. It opens nothing without the passphrase or the recovery key.",
    libraryId,
    libraryKey: row.wrapped_key,
    documentsKey: documents
  }, null, 2);
  const target = path.join(root, KEY_FILE);
  fs.writeFileSync(`${target}.part`, `${body}\n`, { mode: 0o600 });
  fs.renameSync(`${target}.part`, target);
}

const BEHIND_KEY = "documents.key_files_behind";

/** Write every encrypted library's key file again, from what is stored now.
 *  Needs no key (the file holds wrapped keys only), so it runs locked too.
 *  A folder that cannot be written is RECORDED: its key file still opens with
 *  the passphrase and recovery key of before, not the current ones, and the
 *  settings page says so until a later try succeeds. Never throws. Returns the
 *  libraries left behind. */
export function writeKeyFiles(): string[] {
  const libraries = db.prepare(`
    SELECT libraries.id, libraries.source_path FROM libraries
    JOIN document_library_keys ON document_library_keys.library_id = libraries.id
  `).all() as Pick<LibraryRow, "id" | "source_path">[];
  const behind: string[] = [];
  for (const library of libraries) {
    try { writeKeyFile(library.id, library.source_path); } catch { behind.push(library.id); }
  }
  try {
    if (behind.length > 0) {
      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `).run(BEHIND_KEY, JSON.stringify(behind));
    } else {
      db.prepare("DELETE FROM app_settings WHERE key = ?").run(BEHIND_KEY);
    }
  } catch { /* the next try records it */ }
  return behind;
}

/** The names of encrypted libraries whose key file could not be brought up to
 *  date: with the folder alone, those open with the OLD passphrase and recovery
 *  key only. */
export function keyFilesBehind(): string[] {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(BEHIND_KEY) as { value: string } | undefined;
  if (!row) return [];
  try {
    const ids = JSON.parse(row.value) as unknown;
    if (!Array.isArray(ids)) return [];
    const name = db.prepare("SELECT name FROM libraries WHERE id = ?");
    return ids.flatMap((id) => {
      const library = typeof id === "string" ? name.get(id) as Pick<LibraryRow, "name"> | undefined : undefined;
      return library ? [library.name] : [];
    });
  } catch {
    return [];
  }
}

// A new passphrase or recovery key: every encrypted library's folder gets the
// new wrapped copies, or its key file would stop matching what opens it. And at
// every unlock (and at start, document/index.ts), which is what brings up to
// date a file that could not be written then, or that a crash got in before.
onDocumentsKeysChanged(() => { writeKeyFiles(); });
onDocumentsUnlock(() => { writeKeyFiles(); });

// A new documents key: each library's own key (which does not change) is
// wrapped by the new one. One at a time, and a library already under the new
// key is left alone, so this can be run again after an interruption.
onDocumentsKeyRotation((from, to) => {
  const rows = db.prepare("SELECT library_id, wrapped_key FROM document_library_keys").all() as { library_id: string; wrapped_key: string }[];
  const update = db.prepare("UPDATE document_library_keys SET wrapped_key = ? WHERE library_id = ?");
  for (const row of rows) {
    const purpose = PURPOSE + row.library_id;
    const already = unwrapKey(to, row.wrapped_key, purpose);
    if (already) { wipe(already); continue; }
    const key = unwrapKey(from, row.wrapped_key, purpose);
    if (!key) throw new Error("An encrypted library's key opens with neither the old documents key nor the new one.");
    update.run(wrapKey(to, key, purpose), row.library_id);
    wipe(key);
  }
});

/** Why this folder cannot hold an encrypted library, or null when it can: the
 *  app owns such a folder entirely, so it must start empty. */
export function encryptedFolderProblem(root: string): string | null {
  let entries: string[];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return "The folder cannot be read.";
  }
  return entries.length === 0 ? null : "An encrypted library needs an empty folder: the app keeps only encrypted files in it. Choose or create an empty one.";
}

/** Make a library encrypted: a new key, wrapped by the documents key, and its
 *  copy in the folder. Documents must be unlocked. */
export function makeLibraryEncrypted(libraryId: string, root: string): void {
  const documents = documentsKey();
  if (!documents) throw new DocumentsLockedError();
  const key = randomKey();
  db.prepare("INSERT INTO document_library_keys (library_id, wrapped_key) VALUES (?, ?)").run(libraryId, wrapKey(documents, key, PURPOSE + libraryId));
  keys.set(libraryId, key);
  writeKeyFile(libraryId, root);
}

// ── Where things are ─────────────────────────────────────────────────────────

/** A document's place in the folder: an opaque name that says nothing about it
 *  and is the same on a case-blind disk. */
function storedName(itemId: string): string {
  return crypto.createHash("sha256").update(`isputnik.documents/stored-name/${itemId}`).digest("hex").slice(0, 32);
}

export function sealedDocumentPath(root: string, itemId: string): string {
  const name = storedName(itemId);
  return path.join(root, name.slice(0, 2), `${name}.isdoc`);
}

function sealedCoverPath(root: string, itemId: string): string {
  const name = storedName(itemId);
  return path.join(root, name.slice(0, 2), `${name}.cover.isdoc`);
}

// ── Putting documents in ─────────────────────────────────────────────────────

/** A document sealed and waiting in the library's incoming folder for its place.
 *  Ciphertext already: nothing plain has touched the library's disk. */
export interface IncomingDocument {
  path: string;
  size: number;
  /** The sealed file's own id, recorded against the document when it is placed. */
  fileId: string;
}

function incomingPath(root: string): string {
  const dir = path.join(root, INCOMING);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${nanoid(16)}.isdoc`);
}

const meta = (name: string, format: string): SealedMeta => ({ name, format, sealedAt: new Date().toISOString() });

/** Starts sealing a document that will arrive in pieces (an upload). The caller
 *  writes, then finish() or abort(). */
export function beginIncoming(libraryId: string, root: string, name: string, format: string): { writer: SealWriter; path: string } {
  const target = incomingPath(root);
  return { writer: new SealWriter(target, libraryKey(libraryId), meta(name, format)), path: target };
}

/** Seals a file that is on disk elsewhere (the scanner's tray, another library). */
export function sealIncomingFile(libraryId: string, root: string, sourcePath: string, name: string, format: string): IncomingDocument {
  const target = incomingPath(root);
  const { size, fileId } = sealFile(sourcePath, target, libraryKey(libraryId), meta(name, format));
  return { path: target, size, fileId };
}

/** Gives a sealed incoming document its place, once the catalogue has an id for it. */
export function placeIncoming(root: string, itemId: string, incoming: Pick<IncomingDocument, "path" | "fileId">): void {
  const target = sealedDocumentPath(root, itemId);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.renameSync(incoming.path, target);
  db.prepare("INSERT OR REPLACE INTO document_sealed_files (item_id, file_id) VALUES (?, ?)").run(itemId, incoming.fileId);
}

export function discardIncoming(incoming: Pick<IncomingDocument, "path">): void {
  fs.rmSync(incoming.path, { force: true });
  fs.rmSync(`${incoming.path}.part`, { force: true });
}

/** A name for the catalogue that no document in the library has: the file's own,
 *  then " (2)", " (3)". In an encrypted library names live in the catalogue, not
 *  on disk, so that is where a clash is looked for. */
export function uniqueCatalogName(libraryId: string, filename: string): string {
  const ext = path.extname(filename);
  const stem = path.basename(filename, ext).replace(/\s+/g, " ").trim().slice(0, 150) || "document";
  const taken = db.prepare(`
    SELECT 1 FROM library_items JOIN document_items ON document_items.item_id = library_items.id
    WHERE library_items.library_id = ? AND document_items.relative_path = ? COLLATE NOCASE
  `);
  let candidate = `${stem}${ext.toLowerCase()}`;
  for (let counter = 2; taken.get(libraryId, candidate); counter += 1) candidate = `${stem} (${counter})${ext.toLowerCase()}`;
  return candidate;
}

// ── Getting documents out ────────────────────────────────────────────────────

/** Opens a document of an encrypted library for reading. The caller closes it.
 *  Throws DocumentsLockedError while locked, SealedFileError if it is damaged. */
export function openSealedDocument(libraryId: string, root: string, itemId: string): SealedFile {
  const file = openSealed(sealedDocumentPath(root, itemId), libraryKey(libraryId));
  // The library's key opens every file of the library; this is what says the
  // file in this document's place is this document's.
  const known = db.prepare("SELECT file_id FROM document_sealed_files WHERE item_id = ?").get(itemId) as { file_id: string } | undefined;
  if (!known || known.file_id !== file.fileId) {
    file.close();
    throw new SealedFileError();
  }
  return file;
}

/** Opens a sealed document that is still waiting for its place, to check it. */
export function openIncoming(libraryId: string, incoming: Pick<IncomingDocument, "path">): SealedFile {
  return openSealed(incoming.path, libraryKey(libraryId));
}

/** Removes a document's sealed file and the picture of its first page. Needs no
 *  key: it is used once the document has gone elsewhere. */
export function removeSealedDocument(root: string, itemId: string): void {
  fs.rmSync(sealedDocumentPath(root, itemId), { force: true });
  fs.rmSync(sealedCoverPath(root, itemId), { force: true });
}

export function sealedDocumentExists(root: string, itemId: string): boolean {
  return fs.existsSync(sealedDocumentPath(root, itemId));
}

// ── The picture of the first page ────────────────────────────────────────────

export function storeSealedCover(libraryId: string, root: string, itemId: string, jpeg: Buffer): void {
  const target = sealedCoverPath(root, itemId);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.rmSync(target, { force: true });
  // The picture says, inside its own seal, whose it is: the library's key opens
  // every file of the library, so without this one document's picture put in
  // another's place would be shown as that other's.
  sealBuffer(target, libraryKey(libraryId), { ...meta("cover.jpg", "cover"), of: itemId }, jpeg);
  db.prepare("INSERT OR REPLACE INTO document_sealed_covers (item_id) VALUES (?)").run(itemId);
}

/** The picture, or null when there is none (or it cannot be opened). */
export function readSealedCover(libraryId: string, root: string, itemId: string): Buffer | null {
  let file: SealedFile | null = null;
  try {
    file = openSealed(sealedCoverPath(root, itemId), libraryKey(libraryId));
    if (file.meta.format !== "cover") return null;
    if (file.meta.of === undefined) {
      // Sealed by a preview build, before pictures said whose they were: taken
      // as this document's this once, and sealed again saying so.
      const jpeg = file.readAll();
      file.close();
      file = null;
      try { storeSealedCover(libraryId, root, itemId, jpeg); } catch { /* shown all the same */ }
      return jpeg;
    }
    if (file.meta.of !== itemId) return null;
    return file.readAll();
  } catch (err) {
    if (err instanceof DocumentsLockedError) throw err;
    return null;
  } finally {
    file?.close();
  }
}

// While documents are locked EVERY document library is hidden from every
// request, like a home-only one asked for from outside: what each holds is in
// the one documents database, and that is closed.
registerLibraryHider((libraryId) =>
  documentsLocked() && db.prepare("SELECT 1 FROM libraries WHERE id = ? AND type = 'document'").get(libraryId) != null);
