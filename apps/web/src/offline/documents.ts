import { ApiError, api } from "../api";
import { requestPersistentStorage } from "./downloads";
import { forgetPin, unlockedKey } from "./document-pin";
import {
  deleteCopies, deleteFollows, followKey, listFollows, listStoredCopies, markChanged, putFollow, setKeepUntil, storeCopy,
  type DocumentCopyMeta, type DocumentGroup, type StoredDocumentCopy, type StoredDocumentFollow
} from "./document-store";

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
  onProgress?: (stage: KeepStage, done: number, of: number) => void,
  follow: string | null = null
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
    { id, sealed, keepUntil, savedAt: new Date().toISOString(), updatedAt: answer.copy.updatedAt, changed: false, follow },
    meta, file, pages, sealed ? key : null
  );
}

/** Deletes copies, and kept categories and tags, whose "until" has passed.
 *  Returns how many copies went. */
export async function purgeExpiredCopies(now = new Date()): Promise<number> {
  const today = localToday(now);
  await deleteFollows((await listFollows()).filter((follow) => follow.keepUntil !== null && follow.keepUntil < today).map((follow) => follow.key));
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

interface GroupAnswer {
  name: string;
  documents: { id: string; updatedAt: string | null; encrypted: boolean }[];
  more: boolean;
}

/** Saving a kept category or tag: which document of how many. */
export type FollowProgress = (done: number, of: number) => void;

/** What one bringing-up-to-date did. `away`: home could not be asked. */
export interface FollowResult { saved: number; removed: number; waiting: number; failed: number; away: boolean }

/**
 * Keeps a category or tag on this phone (O3): everything in it now, and from
 * then on what is added to it at home, until `keepUntil`. `key` seals what
 * comes from an encrypted library; without it those wait for the PIN.
 */
export async function followGroup(group: DocumentGroup, name: string, keepUntil: string | null, key: CryptoKey | null, onProgress?: FollowProgress): Promise<FollowResult> {
  const follow: StoredDocumentFollow = {
    key: followKey(group), group, name, keepUntil, savedAt: new Date().toISOString(), syncedAt: null, waiting: 0, more: false
  };
  await putFollow(follow);
  // Copies it brought before keep the new date.
  for (const copy of await listStoredCopies()) {
    if (copy.follow === follow.key && copy.keepUntil !== keepUntil) await setKeepUntil(copy.id, keepUntil);
  }
  void requestPersistentStorage();
  return syncFollow(follow, key, onProgress);
}

let syncing: Promise<unknown> = Promise.resolve();

/** One at a time: the app waking and a person tapping must not save a document twice. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = syncing.then(work, work);
  syncing = next.catch(() => undefined);
  return next;
}

/** Brings one kept category or tag up to date with home. */
export function syncFollow(follow: StoredDocumentFollow, key: CryptoKey | null, onProgress?: FollowProgress): Promise<FollowResult> {
  return inTurn(async () => {
    const result: FollowResult = { saved: 0, removed: 0, waiting: 0, failed: 0, away: false };
    let answer: GroupAnswer;
    try {
      answer = await api<GroupAnswer>("/api/library/documents/offline/group", { method: "POST", body: JSON.stringify(follow.group) });
    } catch (err) {
      // The category is gone at home, so are its documents here.
      if (err instanceof ApiError && err.status === 404) {
        const before = (await listStoredCopies()).filter((copy) => copy.follow === follow.key).length;
        await deleteFollows([follow.key]);
        return { ...result, removed: before };
      }
      // Away, offline or switched off: keep what is here, as it is.
      return { ...result, away: true };
    }
    const copies = new Map((await listStoredCopies()).map((copy) => [copy.id, copy]));
    // Saved: missing, or brought by this and changed at home since. A document
    // kept on its own keeps its own date and is left alone.
    const wanted = answer.documents.filter((doc) => {
      const copy = copies.get(doc.id);
      return !copy || (copy.follow === follow.key && copy.updatedAt !== doc.updatedAt);
    });
    let done = 0;
    for (const doc of wanted) {
      onProgress?.(done, wanted.length);
      if (doc.encrypted && !key) {
        result.waiting += 1;
      } else {
        try {
          await keepDocument(doc.id, follow.keepUntil, doc.encrypted ? key : null, undefined, follow.key);
          result.saved += 1;
        } catch {
          result.failed += 1;
        }
      }
      done += 1;
    }
    onProgress?.(done, wanted.length);
    // What left the category at home leaves the phone; not while home said only
    // the first part of it.
    if (!answer.more) {
      const listed = new Set(answer.documents.map((doc) => doc.id));
      const leaving = [...copies.values()].filter((copy) => copy.follow === follow.key && !listed.has(copy.id)).map((copy) => copy.id);
      await deleteCopies(leaving);
      result.removed = leaving.length;
    }
    await putFollow({ ...follow, name: answer.name, syncedAt: new Date().toISOString(), waiting: result.waiting, more: answer.more });
    return result;
  });
}

/** What the app does with kept documents when it wakes: lets go of what is
 *  past its date, then, at most every few minutes (or when the network came
 *  back), asks home about the copies and brings kept categories and tags up to
 *  date. Sealed documents are saved only while the PIN is remembered. */
export async function lookAfterCopies(force = false): Promise<void> {
  await purgeExpiredCopies();
  if (!force && Date.now() - lastCheck < CHECK_EVERY_MS) return;
  await checkCopiesWithHome(true);
  await syncFollows(unlockedKey());
}

/** Every kept category and tag brought up to date, quietly: when the app wakes at home. */
export async function syncFollows(key: CryptoKey | null): Promise<void> {
  for (const follow of await listFollows()) await syncFollow(follow, key);
}

/** Keeps several documents at once, each on its own (a selection). Sealed ones
 *  wait when no key is given: they come back in `waiting`. */
export async function keepMany(docs: { id: string; encrypted?: boolean }[], keepUntil: string | null, key: CryptoKey | null, onProgress?: FollowProgress): Promise<{ saved: number; waiting: { id: string; encrypted?: boolean }[]; failed: number }> {
  const out = { saved: 0, waiting: [] as { id: string; encrypted?: boolean }[], failed: 0 };
  for (const [index, doc] of docs.entries()) {
    onProgress?.(index, docs.length);
    // Asked before the server is: a copy that cannot be sealed is not recorded as kept.
    if (doc.encrypted && !key) {
      out.waiting.push(doc);
      continue;
    }
    try {
      await keepDocument(doc.id, keepUntil, doc.encrypted ? key : null);
      out.saved += 1;
    } catch (err) {
      if (err instanceof Error && err.message === "locked") out.waiting.push({ ...doc, encrypted: true });
      else out.failed += 1;
    }
  }
  onProgress?.(docs.length, docs.length);
  void requestPersistentStorage();
  return out;
}

/** Stops keeping a category or tag, and lets go of what it brought. */
export async function stopFollowing(keyOf: string): Promise<void> {
  await deleteFollows([keyOf]);
}

/** Every sealed copy: what too many wrong PINs delete. */
export async function deleteSealedCopies(): Promise<void> {
  await deleteCopies((await listStoredCopies()).filter((copy) => copy.sealed).map((copy) => copy.id));
}

/** Every copy, and the PIN: Remove all, and signing out. */
export async function deleteAllCopies(): Promise<void> {
  await deleteFollows((await listFollows()).map((follow) => follow.key));
  await deleteCopies((await listStoredCopies()).map((copy) => copy.id));
  await forgetPin();
}
