// Moving one document from a library to another (docs/documents-plan.md, E2):
// the way a paper that already exists gets encrypted — or, the other way, comes
// back out. The document stays the same document: its id, title, date, category,
// tags and the text read from it go with it. Only where its file is kept changes.
//
// Any direction between a Standard library (files in a folder as they are) and an
// Encrypted one (sealed files the app keeps):
//
//   Standard  → Encrypted   the file is sealed into the library; the plain
//                            original is then deleted from its folder
//   Encrypted → Encrypted   sealed again under the other library's key
//   Encrypted → Standard    written out as a plain file (the caller has said so)
//   Standard  → Standard    the file moves from one folder to the other
//
// The order is what makes it safe: write the copy, read it back and compare it
// with the original byte for byte (by SHA-256), change the catalogue, and only
// then remove the original. A failure at any step before the catalogue changes
// leaves the document where it was and removes the copy.
//
// Deleting the plain original is what "move" means here, and it has to happen:
// left in a Standard library's folder, the next scan would catalogue it again as
// a new document. What deleting cannot do is scrub the disk; the file's bytes
// may linger in unallocated space until overwritten, and the app says so.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "../../../db.js";
import { validateLibrarySource } from "../shared/library-source.js";
import { normaliseRelativePath, pathIsInside } from "../shared/storage-roots.js";
import { thumbnailAbsolutePath, thumbnailStorageKey } from "../shared/thumbnail.js";
import {
  beginIncoming, discardIncoming, isEncryptedLibrary, openSealedDocument, openIncoming, placeIncoming, readSealedCover,
  removeSealedDocument, sealIncomingFile, storeSealedCover, uniqueCatalogName, type IncomingDocument
} from "./sealed/library.js";
import type { DocumentItemRow, ItemMetadataRow, LibraryItemRow, LibraryRow } from "../../../db/rows.js";

export class MoveError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "MoveError";
  }
}

type Source = Pick<LibraryItemRow, "id" | "library_id"> & Pick<DocumentItemRow, "relative_path" | "format"> &
  Pick<LibraryRow, "source_path"> & { cover_storage_key: ItemMetadataRow["cover_storage_key"] | null };
type Target = Pick<LibraryRow, "id" | "source_path">;

function hashFile(filePath: string): string {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (read === 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function hashPieces(pieces: Iterable<Buffer>): string {
  const hash = crypto.createHash("sha256");
  for (const piece of pieces) hash.update(piece);
  return hash.digest("hex");
}

/** A name in `dir` that no file has: the file's own, then " (2)", " (3)". */
function freeFileName(dir: string, fileName: string): string {
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext) || "document";
  let candidate = `${stem}${ext}`;
  for (let counter = 2; fs.existsSync(path.join(dir, candidate)); counter += 1) candidate = `${stem} (${counter})${ext}`;
  return candidate;
}

/** Move one document into `target`. Synchronous on purpose: one document's
 *  steps are not interleaved with another's. Throws MoveError with words for
 *  the person; the document is then exactly where and as it was. */
export function moveDocument(itemId: string, target: Target): { encrypted: boolean } {
  const source = db.prepare(`
    SELECT library_items.id, library_items.library_id, document_items.relative_path, document_items.format,
           libraries.source_path, item_metadata.cover_storage_key
    FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    JOIN libraries ON libraries.id = library_items.library_id AND libraries.type = 'document'
    LEFT JOIN item_metadata ON item_metadata.item_id = library_items.id
    WHERE library_items.id = ? AND library_items.deleted_at IS NULL
  `).get(itemId) as Source | undefined;
  if (!source) throw new MoveError("That document is no longer there.", 404);
  if (source.library_id === target.id) throw new MoveError("The document is already in that library.", 409);

  const fromSealed = isEncryptedLibrary(source.library_id);
  const toSealed = isEncryptedLibrary(target.id);
  const fileName = source.relative_path.split("/").pop() ?? "document";
  let targetRoot: string;
  try {
    targetRoot = validateLibrarySource(target.source_path);
  } catch {
    throw new MoveError("The library's folder cannot be reached.", 422);
  }

  // ── Where the document is now, and what it is, byte for byte ───────────────
  const plainSource = fromSealed ? null : path.join(source.source_path, ...source.relative_path.split("/"));
  if (plainSource && (!pathIsInside(plainSource, source.source_path) || !fs.existsSync(plainSource))) {
    throw new MoveError("The document's file is not in its library's folder.", 409);
  }
  const readSealedSource = () => openSealedDocument(source.library_id, source.source_path, source.id);
  let expected: string;
  if (plainSource) expected = hashFile(plainSource);
  else {
    const file = readSealedSource();
    try { expected = hashPieces(file.read(0, file.size - 1)); } finally { file.close(); }
  }

  // ── The picture of its first page goes too ─────────────────────────────────
  let cover: Buffer | null = null;
  try {
    if (fromSealed) cover = readSealedCover(source.library_id, source.source_path, source.id);
    else if (source.cover_storage_key) cover = fs.readFileSync(thumbnailAbsolutePath(source.cover_storage_key));
  } catch {
    cover = null; // a document without its picture is still the document
  }

  // ── Write the copy, and prove it ───────────────────────────────────────────
  let incoming: IncomingDocument | null = null;
  let plainTarget: { path: string; part: string; name: string } | null = null;
  let size: number;
  try {
    if (toSealed) {
      if (plainSource) incoming = sealIncomingFile(target.id, targetRoot, plainSource, fileName, source.format);
      else {
        const file = readSealedSource();
        const { writer, path: incomingPath } = beginIncoming(target.id, targetRoot, fileName, source.format);
        try {
          for (const piece of file.read(0, file.size - 1)) writer.write(piece);
          const done = writer.finish();
          incoming = { path: incomingPath, size: done.size, fileId: done.fileId };
        } catch (err) {
          writer.abort();
          throw err;
        } finally {
          file.close();
        }
      }
      size = incoming.size;
      const check = openIncoming(target.id, incoming);
      try {
        if (hashPieces(check.read(0, check.size - 1)) !== expected) throw new MoveError("The encrypted copy did not match the original. Nothing was moved.", 500);
      } finally {
        check.close();
      }
    } else {
      const name = freeFileName(targetRoot, fileName);
      plainTarget = { path: path.join(targetRoot, name), part: path.join(targetRoot, `.moving-${source.id}.part`), name };
      if (plainSource) fs.copyFileSync(plainSource, plainTarget.part);
      else {
        const file = readSealedSource();
        const out = fs.openSync(plainTarget.part, "wx", 0o600);
        try {
          for (const piece of file.read(0, file.size - 1)) fs.writeSync(out, piece);
          fs.fsyncSync(out);
        } finally {
          fs.closeSync(out);
          file.close();
        }
      }
      if (hashFile(plainTarget.part) !== expected) throw new MoveError("The copy did not match the original. Nothing was moved.", 500);
      size = fs.statSync(plainTarget.part).size;
    }
  } catch (err) {
    if (incoming) discardIncoming(incoming);
    if (plainTarget) fs.rmSync(plainTarget.part, { force: true });
    if (err instanceof MoveError) throw err;
    const status = (err as { statusCode?: unknown }).statusCode;
    throw new MoveError(typeof status === "number" && err instanceof Error ? err.message : "The document could not be copied into that library.", typeof status === "number" ? status : 500);
  }

  // ── Change the catalogue, with the copy in its place ───────────────────────
  const catalogName = toSealed ? uniqueCatalogName(target.id, fileName) : plainTarget!.name;
  try {
    if (plainTarget) fs.renameSync(plainTarget.part, plainTarget.path);
    db.transaction(() => {
      const mtimeMs = plainTarget ? Math.floor(fs.statSync(plainTarget.path).mtimeMs) : Date.now();
      db.prepare("UPDATE library_items SET library_id = ?, folder_path = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
        .run(target.id, catalogName, source.id);
      // Same size and time as the file now has, so a scan does not take the
      // moved document for a changed one and read it again.
      db.prepare("UPDATE document_items SET relative_path = ?, size = ?, mtime_ms = ? WHERE item_id = ?")
        .run(plainTarget ? normaliseRelativePath(path.relative(targetRoot, plainTarget.path)) : catalogName, size, mtimeMs, source.id);
      db.prepare("DELETE FROM document_sealed_files WHERE item_id = ?").run(source.id);
      db.prepare("DELETE FROM document_sealed_covers WHERE item_id = ?").run(source.id);
      db.prepare("UPDATE item_metadata SET cover_storage_key = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE item_id = ?").run(source.id);
      if (incoming) placeIncoming(targetRoot, source.id, incoming);
    })();
  } catch (err) {
    if (incoming) discardIncoming(incoming);
    if (plainTarget) { fs.rmSync(plainTarget.part, { force: true }); fs.rmSync(plainTarget.path, { force: true }); }
    throw new MoveError(err instanceof Error ? `The document could not be moved: ${err.message}` : "The document could not be moved.", 500);
  }

  // ── The picture, in the way the new library keeps pictures ─────────────────
  if (cover && cover.length > 0) {
    try {
      if (toSealed) storeSealedCover(target.id, targetRoot, source.id, cover);
      else {
        const key = thumbnailStorageKey(target.id, source.id, `${source.id}-cover.jpg`);
        const coverPath = thumbnailAbsolutePath(key);
        fs.mkdirSync(path.dirname(coverPath), { recursive: true });
        fs.writeFileSync(coverPath, cover);
        db.prepare("UPDATE item_metadata SET cover_storage_key = ? WHERE item_id = ?").run(key, source.id);
      }
    } catch { /* it is drawn again the next time the document is read */ }
  }

  // ── Only now, remove the original and its picture ──────────────────────────
  try {
    if (plainSource) fs.rmSync(plainSource, { force: true });
    else removeSealedDocument(source.source_path, source.id);
    if (!fromSealed && source.cover_storage_key) fs.rmSync(thumbnailAbsolutePath(source.cover_storage_key), { force: true });
  } catch {
    // The document has moved; what is left behind is a stray file. Said to the
    // caller rather than undone: undoing would mean two copies and a guess.
    throw new MoveError("The document was moved, but its original file could not be removed from the old library's folder. Remove it by hand.", 207);
  }
  return { encrypted: toSealed };
}
