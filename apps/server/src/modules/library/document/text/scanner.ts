// The text pass (docs/documents-plan.md, phase D2): walks a document library's
// papers, sends each file to the engine (isputnik.faces, text/engine-client.ts),
// and keeps what comes back — the text of every page in the full-text index, the
// page count, and a small picture of the first page for the card. Shaped like the
// scene scan: the jobs table, the shared poller, one heavy library job at a time.
//
// A document is done once it has an 'ok' marker for the CURRENT model
// (item_model_scans, pass 'ocr'), so a new model reads everything again on the
// next ordinary pass, and a file that changed on disk loses its marker in the
// catalogue scan. A document the engine cannot open carries a 'failed' marker
// with a few tries. An engine that is not there fails nothing: the job says so
// once and the documents wait.
//
// This file never looks inside a document. It moves bytes to the engine and text
// from it, and logs counts and ids, never a name or a word (R5, R6).
import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { db } from "../../../../db.js";
import { log } from "../../../../core/logger.js";
import { registerJobHandler } from "../../../../core/job-poller.js";
import { libraryJobRunning } from "../../shared/scan-lock.js";
import { requeueInterruptedJobs } from "../../shared/job-recovery.js";
import { jobProgressWriter } from "../../shared/job-progress.js";
import { pathIsInside } from "../../shared/storage-roots.js";
import { thumbnailAbsolutePath, thumbnailStorageKey } from "../../shared/thumbnail.js";
import type { DocumentItemRow, JobRow, LibraryRow } from "../../../../db/rows.js";
import { OCR_MODEL, OCR_PASS } from "./model-id.js";
import {
  DocumentEngineError, MAX_DOCUMENT_BYTES, NoDocumentEngineError, documentEngine, type ReadPage
} from "./engine-client.js";
import { forgetDocumentText, storeDocumentPages } from "./search.js";
import { fillFromText } from "../filing.js";
import { checkDocumentSensitive } from "../sensitive.js";
import { heicToJpeg } from "../../shared/heic.js";
import { DocumentsLockedError, documentsLocked, documentsLockEpoch, isEncryptedLibrary, openSealedDocument, storeSealedCover } from "../sealed/library.js";

export const DOCUMENT_TEXT_JOB = "SCAN_DOCUMENT_TEXT";

/** A document the engine cannot open is tried this many times, then left alone
 *  until its file changes or the model does. */
export const MAX_TEXT_ATTEMPTS = 3;
/** Pages of one document that are read. A longer one keeps the text of these and
 *  is done: a two-thousand-page scan would otherwise hold the queue for hours. */
export const MAX_PAGES_READ = 400;

/** What a document's bytes are called on the wire. HEIC has no entry: the engine's
 *  image library cannot decode it, so a phone's HEIC photo of a paper is turned
 *  into a JPEG here first, in memory (heic.ts). */
const TYPES: Partial<Record<DocumentItemRow["format"], string>> = {
  pdf: "application/pdf",
  jpeg: "image/jpeg",
  png: "image/png",
  tiff: "image/tiff"
};

// What the CURRENT model still has to read in one library. Binds: [OCR_MODEL, libraryId].
const UNREAD_SQL = `
  FROM library_items li
  JOIN document_items di ON di.item_id = li.id AND di.status = 'available'
  LEFT JOIN item_model_scans s ON s.item_id = li.id AND s.pass = '${OCR_PASS}' AND s.model = ?
  WHERE li.library_id = ? AND li.deleted_at IS NULL AND li.type = 'document'
    AND (s.item_id IS NULL OR (s.status = 'failed' AND s.attempts < ${MAX_TEXT_ATTEMPTS}))
`;

export function unreadDocumentCount(libraryId: string): number {
  return (db.prepare(`SELECT COUNT(*) AS n ${UNREAD_SQL}`).get(OCR_MODEL, libraryId) as { n: number }).n;
}

/** How far the reading has got, for the Documents workspace. */
export function documentTextTotals(): { documents: number; read: number; failed: number } {
  const row = db.prepare(`
    SELECT COUNT(*) AS documents,
           COALESCE(SUM(s.status = 'ok'), 0) AS read,
           COALESCE(SUM(s.status = 'failed' AND s.attempts >= ${MAX_TEXT_ATTEMPTS}), 0) AS failed
    FROM library_items li
    JOIN document_items di ON di.item_id = li.id AND di.status = 'available'
    LEFT JOIN item_model_scans s ON s.item_id = li.id AND s.pass = '${OCR_PASS}' AND s.model = ?
    WHERE li.deleted_at IS NULL AND li.type = 'document'
  `).get(OCR_MODEL) as { documents: number; read: number; failed: number };
  return { documents: row.documents, read: Number(row.read), failed: Number(row.failed) };
}

/** One failed try under the current model; `final` uses up every try at once, for
 *  a file that will never be readable as it is (too large, a kind not read). */
function recordFailure(itemId: string, final = false): void {
  db.prepare(`
    INSERT INTO item_model_scans (item_id, pass, model, status, attempts, scanned_at)
    VALUES (?, '${OCR_PASS}', ?, 'failed', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(item_id, pass) DO UPDATE SET
      scanned_at = excluded.scanned_at,
      attempts = CASE
        WHEN ? = 1 THEN ${MAX_TEXT_ATTEMPTS}
        WHEN item_model_scans.status = 'failed' AND item_model_scans.model = excluded.model THEN item_model_scans.attempts + 1
        ELSE 1 END,
      status = 'failed',
      model = excluded.model
  `).run(itemId, OCR_MODEL, final ? MAX_TEXT_ATTEMPTS : 1, final ? 1 : 0);
}

/** Forget that a document was read, so the next pass reads it again. Called when
 *  its file changes on disk (document/scanner.ts). */
export function forgetDocumentRead(itemId: string): void {
  db.prepare(`DELETE FROM item_model_scans WHERE item_id = ? AND pass = '${OCR_PASS}'`).run(itemId);
}

interface TextScanPayload {
  libraryId?: string;
  progress?: { processed: number; total: number; startedAt: string };
}

function textJobWaiting(libraryId: string): boolean {
  return db.prepare(
    "SELECT 1 FROM jobs WHERE type = ? AND status IN ('pending', 'running') AND json_extract(payload, '$.libraryId') = ? LIMIT 1"
  ).get(DOCUMENT_TEXT_JOB, libraryId) != null;
}

/** Queue one job per document library that has something to read (all of them by
 *  default). A library already queued or running is not queued twice. */
export function enqueueDocumentTextScans(libraryIds?: string[]): string[] {
  const ids = libraryIds ?? (db.prepare("SELECT id FROM libraries WHERE type = 'document'").all() as Pick<LibraryRow, "id">[]).map((row) => row.id);
  const jobs: string[] = [];
  for (const libraryId of ids) {
    if (textJobWaiting(libraryId) || unreadDocumentCount(libraryId) === 0) continue;
    const jobId = nanoid(16);
    db.prepare("INSERT INTO jobs (id, type, payload, status) VALUES (?, ?, ?, 'pending')")
      .run(jobId, DOCUMENT_TEXT_JOB, JSON.stringify({ libraryId } satisfies TextScanPayload));
    jobs.push(jobId);
  }
  return jobs;
}

export interface TextScanResult {
  /** Documents looked at in this run. */
  documents: number;
  /** Documents whose text is now stored. */
  read: number;
  /** Pages read off a picture, as against taken from the file's own text. */
  pagesRead?: number;
  failed?: number;
  remaining?: number;
  /** Documents left for the engine when there was none: text files are read
   *  without one. Not a `reason`: that stops every library's reading. */
  waitingForEngine?: number;
  skipped?: boolean;
  reason?: string;
}

interface DocumentRow {
  id: string;
  relative_path: string;
  format: DocumentItemRow["format"];
}

async function scanLibraryText(libraryId: string, onProgress?: (processed: number, total: number) => void): Promise<TextScanResult> {
  const library = db.prepare("SELECT id, source_path FROM libraries WHERE id = ? AND type = 'document'")
    .get(libraryId) as Pick<LibraryRow, "id" | "source_path"> | undefined;
  if (!library) return { documents: 0, read: 0, skipped: true };

  // Nothing is read while documents are locked: there is nowhere to keep what
  // was read. Nothing is marked failed; the run after an unlock picks it up.
  if (documentsLocked()) return { documents: 0, read: 0, skipped: true, reason: "Documents are locked." };
  const epoch = documentsLockEpoch();
  const interrupted = () => documentsLocked() || documentsLockEpoch() !== epoch;
  const sealed = isEncryptedLibrary(libraryId);

  // Text of documents that no longer exist anywhere: the index has no foreign key.
  forgetDocumentText();

  // New documents before retries, so a file that keeps failing never holds up the rest.
  const unread = db.prepare(`
    SELECT li.id AS id, di.relative_path AS relative_path, di.format AS format
    ${UNREAD_SQL}
    ORDER BY (s.item_id IS NOT NULL), li.id
  `).all(OCR_MODEL, libraryId) as DocumentRow[];
  if (unread.length === 0) return { documents: 0, read: 0 };

  // A text file is its own text: read without the engine. Without one, only those
  // are read now, and the rest wait for it.
  const engine = documentEngine();
  let pagesPerRequest = 0;
  let noEngine: string | null = null;
  try {
    pagesPerRequest = (await engine.ensure()).pagesPerRequest;
    if (interrupted()) throw new NoDocumentEngineError("Documents were locked.");
  } catch (err) {
    if (!(err instanceof NoDocumentEngineError)) throw err;
    if (interrupted() || !unread.some((document) => document.format === "text")) {
      log.warn(`document text: skipped — ${err.message}`);
      return { documents: 0, read: 0, skipped: true, reason: err.message };
    }
    noEngine = err.message;
  }
  const documents = noEngine ? unread.filter((document) => document.format === "text") : unread;

  const markDone = db.prepare(`
    INSERT INTO item_model_scans (item_id, pass, model, status, attempts, scanned_at)
    VALUES (?, '${OCR_PASS}', ?, 'ok', 0, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(item_id, pass) DO UPDATE SET model = excluded.model, status = 'ok', attempts = 0, scanned_at = excluded.scanned_at
  `);
  const stillThere = db.prepare("SELECT 1 FROM library_items WHERE id = ? AND library_id = ? AND deleted_at IS NULL");
  const setPages = db.prepare("UPDATE document_items SET page_count = ? WHERE item_id = ?");
  const setCover = db.prepare("UPDATE item_metadata SET cover_storage_key = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE item_id = ?");

  let read = 0;
  let failed = 0;
  let pagesRead = 0;
  let stoppedAt = documents.length;
  let engineLost: string | null = null;
  const fail = (document: DocumentRow, why: string, final = false) => {
    recordFailure(document.id, final);
    failed += 1;
    if (failed <= 5) log.warn(`document text: skipping item ${document.id}: ${why}`);
  };

  for (let idx = 0; idx < documents.length; idx += 1) {
    if (interrupted()) { engineLost = "documents were locked"; stoppedAt = idx; break; }
    onProgress?.(idx, documents.length);
    const document = documents[idx];
    const heic = document.format === "heic";
    const plainText = document.format === "text";
    const type = heic ? "image/jpeg" : TYPES[document.format];
    if (!type && !plainText) { fail(document, `${document.format} files are not read`, true); continue; }

    let bytes: Buffer;
    if (sealed) {
      let file: ReturnType<typeof openSealedDocument> | null = null;
      try {
        file = openSealedDocument(libraryId, library.source_path, document.id);
        if (file.size > MAX_DOCUMENT_BYTES) { fail(document, `it is larger than ${Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024)} MB`, true); continue; }
        bytes = file.readAll();
      } catch (err) {
        // Locked while the job ran: stop here, with what was read kept.
        if (err instanceof DocumentsLockedError) { engineLost = "documents were locked"; stoppedAt = idx; break; }
        fail(document, "its file could not be read from the library folder");
        continue;
      } finally {
        file?.close();
      }
    } else {
    const filePath = path.join(library.source_path, ...document.relative_path.split("/"));
    if (!pathIsInside(filePath, library.source_path)) { fail(document, "its path leaves the library", true); continue; }
    try {
      const stat = await fs.promises.stat(filePath);
      if (interrupted()) { engineLost = "documents were locked"; stoppedAt = idx; break; }
      if (stat.size > MAX_DOCUMENT_BYTES) { fail(document, `it is larger than ${Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024)} MB`, true); continue; }
      bytes = await fs.promises.readFile(filePath);
    } catch {
      if (interrupted()) { engineLost = "documents were locked"; stoppedAt = idx; break; }
      fail(document, "its file could not be read from the library folder");
      continue;
    }
    }

    if (interrupted()) { engineLost = "documents were locked"; stoppedAt = idx; break; }
    // A HEIC is read as a JPEG made from it in memory (heic.ts), sealed or not:
    // the engine cannot open HEIC, and no plain copy is ever written.
    if (heic) {
      const converted = await heicToJpeg(bytes);
      if (interrupted()) { engineLost = "documents were locked"; stoppedAt = idx; break; }
      // Not final: a decoder that ran out of memory or was stopped mid-way may
      // manage next time; a damaged photo uses up its tries like any other.
      if (!converted) { fail(document, "it could not be converted from HEIC"); continue; }
      bytes = converted;
    }

    const pages: ReadPage[] = [];
    let total = 0;
    let thumbnail: Buffer | null = null;
    let unreadable: string | null = null;
    if (plainText) {
      // One page: the file as it is, a byte-order mark dropped, anything that is
      // not UTF-8 past the first kilobyte (which was checked) shown as U+FFFD.
      pages.push({ page: 1, source: "layer", text: new TextDecoder("utf-8").decode(bytes) });
      total = 1;
    } else try {
      for (let from = 1; ; from += pagesPerRequest) {
        if (interrupted()) throw new DocumentsLockedError();
        const answer = await engine.read(bytes, type!, { from, count: pagesPerRequest, thumbnail: from === 1 });
        if (interrupted()) throw new DocumentsLockedError();
        total = answer.pages;
        if (from === 1) thumbnail = answer.thumbnail;
        pages.push(...answer.results);
        if (answer.results.length === 0 || from + pagesPerRequest > Math.min(total, MAX_PAGES_READ)) break;
      }
    } catch (err) {
      // Only "this file cannot be opened" is the document's fault. Anything else
      // is the engine's: stop with what was done kept, and try again next run.
      if (err instanceof DocumentEngineError && err.kind === "unreadable") unreadable = err.message;
      else {
        engineLost = err instanceof Error ? err.message : String(err);
        stoppedAt = idx;
        break;
      }
    }
    // Locked while the engine was reading: what came back is dropped, not kept.
    if (interrupted()) { engineLost = "documents were locked"; stoppedAt = idx; break; }
    // A move may have changed both access and encryption while OCR was away.
    if (!stillThere.get(document.id, libraryId)) continue;
    if (unreadable) { fail(document, "the engine could not open it"); continue; }

    // The picture of the first page goes to the thumbnail store like any cover,
    // under the library's bucket, where only that library's readers reach it.
    let coverKey: string | null = null;
    if (sealed) {
      // Sealed into the library's own folder; never the thumbnail store.
      if (thumbnail && thumbnail.length > 0) {
        try { storeSealedCover(libraryId, library.source_path, document.id, thumbnail); } catch { /* a document without a picture */ }
      }
    } else if (thumbnail && thumbnail.length > 0) {
      try {
        coverKey = thumbnailStorageKey(libraryId, document.id, `${document.id}-cover.jpg`);
        const coverPath = thumbnailAbsolutePath(coverKey);
        await fs.promises.mkdir(path.dirname(coverPath), { recursive: true });
        if (interrupted() || !stillThere.get(document.id, libraryId)) continue;
        await fs.promises.writeFile(coverPath, thumbnail);
        if (interrupted() || !stillThere.get(document.id, libraryId)) {
          fs.rmSync(coverPath, { force: true });
          continue;
        }
      } catch {
        coverKey = null;
      }
    }

    db.transaction(() => {
      // Removed while it was being read: nothing to keep its text for.
      if (interrupted() || !stillThere.get(document.id, libraryId)) return;
      storeDocumentPages(document.id, pages);
      setPages.run(total || pages.length || null, document.id);
      if (coverKey) setCover.run(coverKey, document.id);
      markDone.run(document.id, OCR_MODEL);
      // Now that it says something: its date, correspondent and category, where
      // it has none (filing.ts).
      fillFromText(document.id);
      // …and whether it looks like a sensitive paper (sensitive.ts).
      checkDocumentSensitive(document.id);
      read += 1;
      pagesRead += pages.filter((page) => page.source === "ocr").length;
    })();
  }
  onProgress?.(stoppedAt, documents.length);

  const remaining = documents.length - stoppedAt;
  if (failed > 0) log.warn(`document text: ${failed} of ${stoppedAt} documents could not be read.`);
  if (engineLost) log.warn(`document text: the engine stopped answering (${engineLost}); ${remaining} documents wait for the next run.`);
  const waitingForEngine = unread.length - documents.length;
  if (noEngine) log.warn(`document text: read text files only; ${waitingForEngine} documents wait for the engine — ${noEngine}`);
  return {
    documents: stoppedAt,
    read,
    ...(pagesRead > 0 ? { pagesRead } : {}),
    ...(failed > 0 ? { failed } : {}),
    ...(remaining > 0 ? { remaining } : {}),
    ...(waitingForEngine > 0 ? { waitingForEngine } : {}),
    ...(engineLost ? { reason: engineLost } : {})
  };
}

let queueRunning = false;

export async function processDocumentTextQueue(): Promise<void> {
  if (queueRunning) return;
  queueRunning = true;
  try {
    requeueInterruptedJobs(DOCUMENT_TEXT_JOB);
    for (;;) {
      // One library job at a time server-wide (shared/scan-lock.ts).
      if (libraryJobRunning()) break;
      const job = db.prepare(`
        SELECT id, payload FROM jobs
        WHERE type = ? AND status = 'pending' AND run_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        ORDER BY run_at ASC, created_at ASC LIMIT 1
      `).get(DOCUMENT_TEXT_JOB) as Pick<JobRow, "id" | "payload"> | undefined;
      if (!job) break;

      const claim = db.prepare(`
        UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), started_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_by = ?
        WHERE id = ? AND status = 'pending'
      `).run(process.pid.toString(), job.id);
      if (claim.changes === 0) continue;

      const payload = JSON.parse(job.payload) as TextScanPayload;
      try {
        const result = await scanLibraryText(payload.libraryId ?? "", jobProgressWriter(job.id, payload));
        db.prepare("UPDATE jobs SET status = 'completed', payload = ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_at = NULL, locked_by = NULL WHERE id = ?")
          .run(JSON.stringify({ ...payload, result }), job.id);
        // The engine went away: the other libraries would meet the same wall.
        if (result.reason) {
          db.prepare("DELETE FROM jobs WHERE type = ? AND status = 'pending'").run(DOCUMENT_TEXT_JOB);
          break;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Reading documents failed";
        const attempts = db.prepare("SELECT attempts, max_attempts FROM jobs WHERE id = ?").get(job.id) as Pick<JobRow, "attempts" | "max_attempts">;
        if (attempts.attempts < attempts.max_attempts) {
          db.prepare("UPDATE jobs SET status = 'pending', run_at = ?, locked_at = NULL, locked_by = NULL, error = ? WHERE id = ?")
            .run(new Date(Date.now() + 5000).toISOString(), message, job.id);
        } else {
          db.prepare("UPDATE jobs SET status = 'failed', failed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_at = NULL, locked_by = NULL, error = ? WHERE id = ?")
            .run(message, job.id);
        }
      }
    }
  } finally {
    queueRunning = false;
  }
}

export function startDocumentTextWorker(): () => void {
  return registerJobHandler({ name: "document text", types: [DOCUMENT_TEXT_JOB], run: processDocumentTextQueue });
}
