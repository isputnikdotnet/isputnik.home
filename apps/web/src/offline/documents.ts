import { ApiError, api } from "../api";
import { requestPersistentStorage } from "./downloads";
import { forgetPin } from "./document-pin";
import { deleteCopies, listStoredCopies, markChanged, storeCopy, type DocumentCopyMeta, type StoredDocumentCopy } from "./document-store";

// Keeping a document on this phone, and looking after what is kept
// (docs/offline-documents-plan.md). The copy is made at home, where a document
// library answers; it is read here with no network at all.

interface CopyAnswer {
  copy: {
    id: string; title: string; fileName: string; format: string; mime: string; image: boolean;
    libraryName: string; category: string | null; expiresOn: string | null; pageCount: number | null;
    sizeBytes: number; updatedAt: string | null; encrypted: boolean; sensitive: string[];
  };
  pictures: number;
  fileUrl: string;
}

interface PicturesAnswer {
  pages: number;
  pictures: { page: number; jpeg: string }[];
}

/** Today on this phone, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** The "until" a keep offers first: the paper's own Valid-until when that is
 *  within a year, else two weeks from today. */
export function defaultKeepUntil(expiresOn: string | null, now = new Date()): string {
  const inAYear = new Date(now);
  inAYear.setFullYear(inAYear.getFullYear() + 1);
  if (expiresOn && expiresOn >= localToday(now) && expiresOn <= localToday(inAYear)) return expiresOn;
  const twoWeeks = new Date(now);
  twoWeeks.setDate(twoWeeks.getDate() + 14);
  return localToday(twoWeeks);
}

function jpegBlob(base64: string): Blob {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: "image/jpeg" });
}

export type KeepStage = "file" | "pages";

/**
 * Makes a copy of a document on this phone. `key` seals it (needed when the
 * document is in an encrypted library; the server says so). Pages the engine
 * cannot draw are left out: the copy keeps its file, and the phone hands that
 * to another app.
 */
export async function keepDocument(
  id: string,
  keepUntil: string | null,
  key: CryptoKey | null,
  onProgress?: (stage: KeepStage, done: number, of: number) => void
): Promise<StoredDocumentCopy> {
  const answer = await api<CopyAnswer>(`/api/library/documents/${encodeURIComponent(id)}/offline`, {
    method: "POST",
    body: JSON.stringify({ keepUntil })
  });
  const sealed = answer.copy.encrypted;
  if (sealed && !key) throw new Error("locked");
  void requestPersistentStorage();

  onProgress?.("file", 0, 1);
  const response = await fetch(answer.fileUrl, { credentials: "include" });
  if (!response.ok) throw new ApiError(`${response.status}`, response.status);
  const file = new Blob([await response.blob()], { type: answer.copy.mime });
  onProgress?.("file", 1, 1);

  const pages: Blob[] = [];
  let total = answer.pictures;
  let from = 1;
  while (from <= total) {
    onProgress?.("pages", pages.length, total);
    let batch: PicturesAnswer;
    try {
      batch = await api<PicturesAnswer>(`/api/library/documents/${encodeURIComponent(id)}/offline/pictures?from=${from}`);
    } catch (err) {
      // No engine to draw a PDF's pages: keep the file alone.
      if (err instanceof ApiError && err.status === 503) break;
      throw err;
    }
    total = Math.min(total, batch.pages);
    if (batch.pictures.length === 0) break;
    for (const picture of batch.pictures) pages.push(jpegBlob(picture.jpeg));
    from = batch.pictures[batch.pictures.length - 1].page + 1;
  }
  onProgress?.("pages", pages.length, pages.length);

  const meta: DocumentCopyMeta = {
    title: answer.copy.title,
    fileName: answer.copy.fileName,
    format: answer.copy.format,
    mime: answer.copy.mime,
    image: answer.copy.image,
    libraryName: answer.copy.libraryName,
    category: answer.copy.category,
    expiresOn: answer.copy.expiresOn,
    pageCount: answer.copy.pageCount,
    pictures: pages.length,
    sensitive: answer.copy.sensitive
  };
  return storeCopy(
    { id, sealed, keepUntil, savedAt: new Date().toISOString(), updatedAt: answer.copy.updatedAt, changed: false },
    meta, file, pages, sealed ? key : null
  );
}

/** Deletes copies whose "until" has passed. Returns how many went. */
export async function purgeExpiredCopies(now = new Date()): Promise<number> {
  const today = localToday(now);
  const expired = (await listStoredCopies()).filter((copy) => copy.keepUntil !== null && copy.keepUntil < today).map((copy) => copy.id);
  await deleteCopies(expired);
  return expired.length;
}

/** Home is asked at most this often, however often the app wakes. */
const CHECK_EVERY_MS = 5 * 60 * 1000;
let lastCheck = 0;

/** Asks home which copies may still be kept: deleted or no longer downloadable
 *  ones go, edited ones are marked. Quietly does nothing with no network.
 *  `force` asks again within CHECK_EVERY_MS (the network came back). */
export async function checkCopiesWithHome(force = false): Promise<{ gone: number; changed: number }> {
  if (!force && Date.now() - lastCheck < CHECK_EVERY_MS) return { gone: 0, changed: 0 };
  lastCheck = Date.now();
  const copies = await listStoredCopies();
  if (copies.length === 0) return { gone: 0, changed: 0 };
  let answer: { gone: string[]; changed: string[] };
  try {
    answer = await api(`/api/library/documents/offline/check`, {
      method: "POST",
      body: JSON.stringify({ copies: copies.map((copy) => ({ id: copy.id, updatedAt: copy.updatedAt })) })
    });
  } catch {
    return { gone: 0, changed: 0 };
  }
  await deleteCopies(answer.gone);
  await markChanged(answer.changed);
  return { gone: answer.gone.length, changed: answer.changed.length };
}

/** Every sealed copy: what too many wrong PINs delete. */
export async function deleteSealedCopies(): Promise<void> {
  await deleteCopies((await listStoredCopies()).filter((copy) => copy.sealed).map((copy) => copy.id));
}

/** Every copy, and the PIN: Remove all, and signing out. */
export async function deleteAllCopies(): Promise<void> {
  await deleteCopies((await listStoredCopies()).map((copy) => copy.id));
  await forgetPin();
}
