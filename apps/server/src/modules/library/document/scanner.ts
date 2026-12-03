// The document library scan (docs/documents-plan.md, phase D1): walk the folder,
// one file = one document, catalogue what is there and never touch a file.
//
// What it deliberately does NOT do:
//  - parse a file. A PDF is recognised by its first bytes (formats.ts) and nothing
//    more is read; pages, text and thumbnails come from the engine in phase D2.
//  - name a document in the log. Titles and file names of papers are as private as
//    the papers (R6): the log gets counts, never names.
import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { db } from "../../../db.js";
import { log } from "../../../core/logger.js";
import { stmt } from "../../../db/statement-cache.js";
import { registerJobHandler } from "../../../core/job-poller.js";
import { normaliseRelativePath } from "../shared/storage-roots.js";
import { validateLibrarySource, LibrarySourceError } from "../shared/library-source.js";
import { libraryJobRunning } from "../shared/scan-lock.js";
import { requeueInterruptedJobs, releaseAbandonedScanLibraries } from "../shared/job-recovery.js";
import { jobProgressWriter } from "../shared/job-progress.js";
import { DOCUMENT_EXTENSIONS, verifiedFormat, type DocumentFormat } from "./formats.js";
import { DocumentsLockedError, documentsLocked, documentsLockEpoch, isEncryptedLibrary, sealedDocumentExists } from "./sealed/library.js";
import { enqueueDocumentTextScans, forgetDocumentRead } from "./text/scanner.js";
import type { DocumentItemRow, JobRow, LibraryItemRow, LibraryRow } from "../../../db/rows.js";

export const DOCUMENT_SCAN_JOB = "SCAN_DOCUMENT_LIBRARY";

interface DocumentFileEntry {
  absolutePath: string;
  /** Path within the library, forward slashes: the item's folder_path. */
  relativePath: string;
  fileName: string;
  extension: string;
  size: number;
  mtimeMs: number;
}

// ── Walk ─────────────────────────────────────────────────────────────────────

function walkDocumentFiles(rootPath: string): DocumentFileEntry[] {
  const extensions = new Set(DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`));
  const files: DocumentFileEntry[] = [];
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      // Dot-entries are the app's own (.trash, .upload-*) or hidden on purpose;
      // @eaDir is a NAS's thumbnail folder.
      if (entry.name.startsWith(".") || entry.name === "@eaDir") continue;
      const absolutePath = path.join(dir, entry.name);
      // A link is followed only while it stays inside the library: a document
      // library must not be a way to read some other folder.
      if (entry.isSymbolicLink()) {
        let real: string;
        try { real = fs.realpathSync(absolutePath); } catch { continue; }
        if (!real.startsWith(`${rootPath}${path.sep}`)) continue;
        let linked: fs.Stats;
        try { linked = fs.statSync(real); } catch { continue; }
        if (linked.isDirectory()) { walk(absolutePath); continue; }
        if (!linked.isFile()) continue;
      } else if (entry.isDirectory()) {
        walk(absolutePath);
        continue;
      } else if (!entry.isFile()) {
        continue;
      }
      const extension = path.extname(entry.name).toLowerCase();
      if (!extensions.has(extension)) continue;
      let stat: fs.Stats;
      try { stat = fs.statSync(absolutePath); } catch { continue; }
      if (stat.size === 0) continue;
      files.push({
        absolutePath,
        relativePath: normaliseRelativePath(path.relative(rootPath, absolutePath)),
        fileName: entry.name,
        extension,
        size: stat.size,
        mtimeMs: Math.floor(stat.mtimeMs)
      });
    }
  };
  walk(rootPath);
  return files;
}

// ── Catalogue one file ───────────────────────────────────────────────────────

/** A readable title from a file name: "2024_tax-return.final.pdf" → "2024 tax-return.final". */
export function titleFromFileName(fileName: string): string {
  const stem = path.basename(fileName, path.extname(fileName));
  return stem.replace(/_+/g, " ").replace(/\s+/g, " ").trim() || stem || fileName;
}

type ExistingItem = Pick<LibraryItemRow, "id" | "deleted_at">;

/** Insert or refresh the document for one file. Returns the item id. */
export function ingestDocumentFile(
  libraryId: string,
  file: Pick<DocumentFileEntry, "relativePath" | "fileName" | "size" | "mtimeMs">,
  format: DocumentFormat,
  source: DocumentItemRow["source"] = "scan"
): string {
  if (documentsLocked()) throw new DocumentsLockedError();
  // A document is found again by its path, which the documents database holds:
  // the main database's row says only that a document exists (folder_path is its id).
  const existing = stmt(`
    SELECT library_items.id, library_items.deleted_at FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id
    WHERE library_items.library_id = ? AND document_items.relative_path = ?
  `).get(libraryId, file.relativePath) as ExistingItem | undefined;
  const itemId = existing?.id ?? nanoid(16);
  // A file that changed on disk says something else now: read it again.
  const before = existing
    ? stmt("SELECT size, mtime_ms FROM document_items WHERE item_id = ?").get(itemId) as Pick<DocumentItemRow, "size" | "mtime_ms"> | undefined
    : undefined;
  const changed = before !== undefined && (before.size !== file.size || before.mtime_ms !== file.mtimeMs);

  db.transaction(() => {
    if (changed) forgetDocumentRead(itemId);
    if (existing) {
      stmt("UPDATE library_items SET status = 'ready', deleted_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
        .run(itemId);
    } else {
      stmt("INSERT INTO library_items (id, library_id, type, folder_path, status) VALUES (?, ?, 'document', ?, 'ready')")
        .run(itemId, libraryId, itemId);
    }

    // The main database keeps a row for the picture of the first page and
    // nothing else: no title, no name.
    stmt("INSERT OR IGNORE INTO item_metadata (item_id, source) VALUES (?, 'scan')").run(itemId);
    const title = titleFromFileName(file.fileName);

    // A file that changed on disk (size or time) may have a different page count:
    // forget the old one so the engine reads it again.
    stmt(`
      INSERT INTO document_items (item_id, relative_path, title, sort_title, format, size, mtime_ms, source, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'available')
      ON CONFLICT(item_id) DO UPDATE SET
        relative_path = excluded.relative_path,
        -- The title is the scan's until a person names the document; after that
        -- a rescan leaves it alone.
        title = CASE WHEN document_items.title_manual = 1 THEN document_items.title ELSE excluded.title END,
        sort_title = CASE WHEN document_items.title_manual = 1 THEN document_items.sort_title ELSE excluded.sort_title END,
        format = excluded.format,
        page_count = CASE
          WHEN document_items.size = excluded.size AND document_items.mtime_ms IS excluded.mtime_ms THEN document_items.page_count
          ELSE NULL
        END,
        size = excluded.size,
        mtime_ms = excluded.mtime_ms,
        status = 'available'
    `).run(itemId, file.relativePath, title, title.toLowerCase(), format.id, file.size, file.mtimeMs, source);
  })();

  return itemId;
}

// ── Scan ─────────────────────────────────────────────────────────────────────

export interface DocumentScanResult {
  documents: number;
  /** Files with a listed extension whose content is something else, or unreadable. */
  skipped: number;
  /** Documents whose file is gone since the last scan. */
  removed: number;
}

async function scanDocumentLibrary(
  libraryId: string,
  onProgress?: (processed: number, total: number) => void
): Promise<DocumentScanResult> {
  const library = stmt("SELECT id, source_path FROM libraries WHERE id = ? AND type = 'document'")
    .get(libraryId) as Pick<LibraryRow, "id" | "source_path"> | undefined;
  if (!library) throw new Error("Document library not found.");

  // Locked: the catalogue is closed, so there is nothing to compare the folder
  // with. Scanning now would take every file for a new document.
  if (documentsLocked()) return { documents: 0, skipped: 0, removed: 0 };
  const epoch = documentsLockEpoch();

  const rootPath = validateLibrarySource(library.source_path);

  // An encrypted library has no files to find: its documents came in through
  // the app and are named by id. A scan only checks that each is still there,
  // which needs no key and so works while documents are locked.
  if (isEncryptedLibrary(libraryId)) {
    const known = stmt("SELECT id FROM library_items WHERE library_id = ? AND deleted_at IS NULL").all(libraryId) as Pick<LibraryItemRow, "id">[];
    let removed = 0;
    db.transaction(() => {
      for (const item of known) {
        if (sealedDocumentExists(rootPath, item.id)) continue;
        stmt("UPDATE library_items SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(item.id);
        stmt("UPDATE document_items SET status = 'missing' WHERE item_id = ?").run(item.id);
        removed += 1;
      }
    })();
    stmt("UPDATE libraries SET scan_status = 'idle', last_scanned_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
      .run(libraryId);
    enqueueDocumentTextScans([libraryId]);
    return { documents: known.length - removed, skipped: 0, removed };
  }

  const files = walkDocumentFiles(rootPath);

  const present = new Set<string>();
  let documents = 0;
  let skipped = 0;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    onProgress?.(index, files.length);
    // Yield now and then: the walk and the reads are synchronous, and a library
    // of thousands of papers must not freeze the server while it is catalogued.
    if (index % 50 === 49) await new Promise<void>((resolve) => setImmediate(resolve));
    if (documentsLocked() || epoch !== documentsLockEpoch()) {
      // Do not write into the empty stand-in, or mark unvisited papers missing.
      // Clearing the date makes the unlock's catch-up scan pick this library up.
      stmt("UPDATE libraries SET scan_status = 'idle', last_scanned_at = NULL WHERE id = ?").run(libraryId);
      return { documents, skipped: skipped + files.length - index, removed: 0 };
    }

    const format = verifiedFormat(file.absolutePath, file.extension);
    if (!format) {
      // Still "there": a file we will not catalogue is not a deleted document,
      // so a known item at this path is left as it was rather than removed.
      present.add(file.relativePath);
      skipped += 1;
      continue;
    }
    try {
      ingestDocumentFile(libraryId, file, format);
      present.add(file.relativePath);
      documents += 1;
    } catch {
      present.add(file.relativePath);
      skipped += 1;
    }
  }
  onProgress?.(files.length, files.length);

  // Whatever the catalogue knows that is no longer on disk leaves the catalogue
  // (soft: the row and its tags come back if the file does).
  const known = stmt(`
    SELECT library_items.id, document_items.relative_path FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id
    WHERE library_items.library_id = ? AND library_items.deleted_at IS NULL
  `).all(libraryId) as (Pick<LibraryItemRow, "id"> & Pick<DocumentItemRow, "relative_path">)[];
  let removed = 0;
  db.transaction(() => {
    for (const item of known) {
      if (present.has(item.relative_path)) continue;
      stmt("UPDATE library_items SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(item.id);
      stmt("UPDATE document_items SET status = 'missing' WHERE item_id = ?").run(item.id);
      removed += 1;
    }
  })();

  stmt("UPDATE libraries SET scan_status = 'idle', last_scanned_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
    .run(libraryId);
  // Counts only — see the note at the top of this file.
  // What the scan found is read next (text/scanner.ts); its worker starts once this
  // job has let go of the one-at-a-time lock.
  enqueueDocumentTextScans([libraryId]);
  if (skipped > 0) log.warn(`document scan: ${skipped} file${skipped === 1 ? "" : "s"} skipped (content does not match the extension, or unreadable)`);
  return { documents, skipped, removed };
}

// ── Job queue (the shape every library scan worker has) ──────────────────────

export function enqueueDocumentScan(libraryId: string): string {
  const jobId = nanoid(16);
  stmt("UPDATE libraries SET scan_status = 'scanning', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(libraryId);
  stmt("INSERT INTO jobs (id, type, payload, status) VALUES (?, ?, ?, 'pending')")
    .run(jobId, DOCUMENT_SCAN_JOB, JSON.stringify({ libraryId }));
  return jobId;
}

let queueRunning = false;

export async function processDocumentScanQueue(): Promise<void> {
  if (queueRunning) return;
  queueRunning = true;
  try {
    releaseAbandonedScanLibraries(requeueInterruptedJobs(DOCUMENT_SCAN_JOB).abandoned);

    for (;;) {
      // One library job at a time server-wide (shared/scan-lock.ts).
      if (libraryJobRunning()) break;

      const job = stmt(`
        SELECT id, payload FROM jobs
        WHERE type = ? AND status = 'pending' AND run_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        ORDER BY run_at ASC LIMIT 1
      `).get(DOCUMENT_SCAN_JOB) as Pick<JobRow, "id" | "payload"> | undefined;
      if (!job) break;

      const claim = stmt(`
        UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), started_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_by = ?
        WHERE id = ? AND status = 'pending'
      `).run(process.pid.toString(), job.id);
      if (claim.changes === 0) continue;

      const payload = JSON.parse(job.payload) as { libraryId: string };
      try {
        const result = await scanDocumentLibrary(payload.libraryId, jobProgressWriter(job.id, payload));
        stmt(`
          UPDATE jobs SET status = 'completed', payload = ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_at = NULL, locked_by = NULL
          WHERE id = ?
        `).run(JSON.stringify({ ...payload, result }), job.id);
      } catch (err) {
        // A missing source folder is a configuration error: fail at once instead
        // of retrying while the library sits on "scanning".
        const permanent = err instanceof LibrarySourceError;
        const message = err instanceof Error ? err.message : "Document scan failed";
        const attempts = stmt("SELECT attempts, max_attempts FROM jobs WHERE id = ?").get(job.id) as Pick<JobRow, "attempts" | "max_attempts">;
        if (!permanent && attempts.attempts < attempts.max_attempts) {
          stmt("UPDATE jobs SET status = 'pending', run_at = ?, locked_at = NULL, locked_by = NULL, error = ? WHERE id = ?")
            .run(new Date(Date.now() + 5000).toISOString(), message, job.id);
        } else {
          stmt("UPDATE jobs SET status = 'failed', failed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_at = NULL, locked_by = NULL, error = ? WHERE id = ?")
            .run(message, job.id);
          stmt("UPDATE libraries SET scan_status = 'error', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND scan_status = 'scanning'")
            .run(payload.libraryId);
        }
      }
    }
  } finally {
    queueRunning = false;
  }
}

export function startDocumentScanWorker(): () => void {
  return registerJobHandler({ name: "document scan", types: [DOCUMENT_SCAN_JOB], run: processDocumentScanQueue });
}
