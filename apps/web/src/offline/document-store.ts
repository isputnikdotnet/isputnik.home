import { openOfflineDb } from "./downloads";
import { openSealed, seal, type Sealed } from "./document-pin";

// Documents kept on this phone (docs/offline-documents-plan.md). One row per
// document, and beside it its parts: the file itself and a picture of each page.
// Per person, like every other download here.
//
// A copy from an encrypted library is SEALED: its parts, and everything that
// says what it is (title, category, library), are encrypted with a key made
// from the person's phone PIN (document-pin.ts). What stays readable is only what
// the phone needs to look after it without the PIN: its id, until when it is
// kept, its size, and the date the server last changed it.

/** What a copy says about itself: shown in lists and the viewer. */
export interface DocumentCopyMeta {
  title: string;
  fileName: string;
  format: string;
  mime: string;
  image: boolean;
  libraryName: string;
  category: string | null;
  /** When the paper stops being valid (YYYY-MM-DD). */
  expiresOn: string | null;
  pageCount: number | null;
  /** Page pictures kept (0: only the file; the phone hands it to another app). */
  pictures: number;
  /** Kinds of sensitive paper it looks like, when it was saved. */
  sensitive: string[];
}

export interface StoredDocumentCopy {
  id: string;
  sealed: boolean;
  /** YYYY-MM-DD, or null for "until I remove it". */
  keepUntil: string | null;
  savedAt: string;
  /** The server's last change when saved, for "changed since saved". */
  updatedAt: string | null;
  /** Home said it changed after this copy was made. */
  changed: boolean;
  /** The kept category or tag that brought it (StoredDocumentFollow.key), or
   *  absent for a document kept on its own. That one also lets it go. */
  follow?: string | null;
  /** Bytes kept on the phone. */
  bytes: number;
  /** Plain for a copy that is not sealed; null when sealed. */
  meta: DocumentCopyMeta | null;
  /** The meta, encrypted, for a sealed copy. */
  sealedMeta: Sealed | null;
}

export interface StoredDocumentPart {
  /** `${id}:file` or `${id}:page:<n>`. */
  key: string;
  id: string;
  /** Plain bytes, for a copy that is not sealed. */
  blob: Blob | null;
  sealed: Sealed | null;
}

/** The phone PIN's salt and a sealed known value to tell a right PIN from a wrong one. */
export interface StoredDocumentPin {
  key: "pin";
  salt: Uint8Array;
  check: Sealed;
  /** Wrong PINs in a row; at MAX_PIN_ATTEMPTS the sealed copies are deleted. */
  attempts: number;
}

/** A category or tag kept on this phone (O3): what is in it at home is kept
 *  here, brought up to date each time the phone is home, until keepUntil. Its
 *  name stays readable (it says only "Travel"), so the phone can list it locked. */
export interface StoredDocumentFollow {
  /** `category:<id>` or `tag:<name>`. */
  key: string;
  group: DocumentGroup;
  name: string;
  keepUntil: string | null;
  savedAt: string;
  /** When home last said what it holds. */
  syncedAt: string | null;
  /** Documents from encrypted libraries waiting for the PIN to be saved. */
  waiting: number;
  /** Home holds more than a phone keeps of one category or tag. */
  more: boolean;
}

export type DocumentGroup = { category: string } | { tag: string };

export const followKey = (group: DocumentGroup) => ("category" in group ? `category:${group.category}` : `tag:${group.tag.toLocaleLowerCase()}`);

/** A copy as shown, once opened: plain meta, or null while sealed and locked. */
export interface DocumentCopy extends StoredDocumentCopy {
  view: DocumentCopyMeta | null;
}

const fileKey = (id: string) => `${id}:file`;
const pageKey = (id: string, page: number) => `${id}:page:${page}`;

export async function listStoredCopies(): Promise<StoredDocumentCopy[]> {
  const handle = openOfflineDb();
  if (!handle) return [];
  try {
    return (await (await handle).getAll("documentCopies")).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export async function getStoredCopy(id: string): Promise<StoredDocumentCopy | null> {
  const handle = openOfflineDb();
  if (!handle) return null;
  try {
    return (await (await handle).get("documentCopies", id)) ?? null;
  } catch {
    return null;
  }
}

/** Copies with their meta readable: sealed ones only when `key` is given. */
export async function viewCopies(copies: StoredDocumentCopy[], key: CryptoKey | null): Promise<DocumentCopy[]> {
  const out: DocumentCopy[] = [];
  for (const copy of copies) {
    let view = copy.meta;
    if (copy.sealed && copy.sealedMeta && key) {
      try {
        view = JSON.parse(new TextDecoder().decode(await openSealed(key, copy.sealedMeta))) as DocumentCopyMeta;
      } catch {
        view = null;
      }
    }
    out.push({ ...copy, view });
  }
  return out;
}

/** Writes a whole copy at once: its row last, so a half-saved copy never lists. */
export async function storeCopy(
  copy: Omit<StoredDocumentCopy, "sealedMeta" | "meta" | "bytes">,
  meta: DocumentCopyMeta,
  file: Blob,
  pages: Blob[],
  key: CryptoKey | null
): Promise<StoredDocumentCopy> {
  const handle = openOfflineDb();
  if (!handle) throw new Error("signed out");
  if (copy.sealed && !key) throw new Error("locked");
  const parts: StoredDocumentPart[] = [];
  let bytes = 0;
  const part = async (partKey: string, blob: Blob) => {
    bytes += blob.size;
    if (copy.sealed) parts.push({ key: partKey, id: copy.id, blob: null, sealed: await seal(key!, new Uint8Array(await blob.arrayBuffer())) });
    else parts.push({ key: partKey, id: copy.id, blob, sealed: null });
  };
  await part(fileKey(copy.id), file);
  for (const [index, page] of pages.entries()) await part(pageKey(copy.id, index + 1), page);
  const stored: StoredDocumentCopy = {
    ...copy,
    bytes,
    meta: copy.sealed ? null : meta,
    sealedMeta: copy.sealed ? await seal(key!, new TextEncoder().encode(JSON.stringify(meta))) : null
  };
  const database = await handle;
  // A copy saved again replaces the old one whole.
  await deleteCopies([copy.id]);
  const tx = database.transaction(["documentCopies", "documentParts"], "readwrite");
  for (const entry of parts) await tx.objectStore("documentParts").put(entry);
  await tx.objectStore("documentCopies").put(stored);
  await tx.done;
  return stored;
}

/** The file and page pictures of a copy, opened with `key` when sealed. */
export async function readCopy(id: string, key: CryptoKey | null): Promise<{ meta: DocumentCopyMeta; file: Blob; pages: Blob[] } | null> {
  const handle = openOfflineDb();
  if (!handle) return null;
  const database = await handle;
  const stored = await database.get("documentCopies", id);
  if (!stored) return null;
  const [opened] = await viewCopies([stored], key);
  if (!opened.view) return null;
  const meta = opened.view;
  const blobOf = async (partKey: string, type: string): Promise<Blob | null> => {
    const entry = await database.get("documentParts", partKey);
    if (!entry) return null;
    if (entry.blob) return entry.blob;
    if (entry.sealed && key) return new Blob([await openSealed(key, entry.sealed)], { type });
    return null;
  };
  const file = await blobOf(fileKey(id), meta.mime);
  if (!file) return null;
  const pages: Blob[] = [];
  for (let page = 1; page <= meta.pictures; page += 1) {
    const picture = await blobOf(pageKey(id, page), "image/jpeg");
    if (picture) pages.push(picture);
  }
  return { meta, file, pages };
}

export async function deleteCopies(ids: string[]): Promise<void> {
  const handle = openOfflineDb();
  if (!handle || ids.length === 0) return;
  const database = await handle;
  const tx = database.transaction(["documentCopies", "documentParts"], "readwrite");
  for (const id of ids) {
    const keys = await tx.objectStore("documentParts").index("id").getAllKeys(id);
    for (const key of keys) await tx.objectStore("documentParts").delete(key);
    await tx.objectStore("documentCopies").delete(id);
  }
  await tx.done;
}

export async function markChanged(ids: string[]): Promise<void> {
  const handle = openOfflineDb();
  if (!handle || ids.length === 0) return;
  const database = await handle;
  const tx = database.transaction("documentCopies", "readwrite");
  for (const id of ids) {
    const copy = await tx.store.get(id);
    if (copy && !copy.changed) await tx.store.put({ ...copy, changed: true });
  }
  await tx.done;
}

export async function listFollows(): Promise<StoredDocumentFollow[]> {
  const handle = openOfflineDb();
  if (!handle) return [];
  try {
    return (await (await handle).getAll("documentFollows")).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function putFollow(follow: StoredDocumentFollow): Promise<void> {
  const handle = openOfflineDb();
  if (!handle) throw new Error("signed out");
  await (await handle).put("documentFollows", follow);
}

/** Forgets a kept category or tag, and the copies it brought. */
export async function deleteFollows(keys: string[]): Promise<void> {
  const handle = openOfflineDb();
  if (!handle || keys.length === 0) return;
  const wanted = new Set(keys);
  await deleteCopies((await listStoredCopies()).filter((copy) => copy.follow && wanted.has(copy.follow)).map((copy) => copy.id));
  const database = await handle;
  for (const key of keys) await database.delete("documentFollows", key);
}

/** Keeps a copy longer, or for good (null). */
export async function setKeepUntil(id: string, keepUntil: string | null): Promise<void> {
  const handle = openOfflineDb();
  if (!handle) return;
  const database = await handle;
  const copy = await database.get("documentCopies", id);
  if (copy) await database.put("documentCopies", { ...copy, keepUntil });
}
