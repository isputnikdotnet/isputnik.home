// Face-detection job: walks a gallery library's photos, asks the face detector
// (detector.ts: the isputnik.faces container, or the models in this process) for
// each one, and writes one gallery_faces row per detected face (box + embedding). Clustering runs
// once per worker cycle, when the queue drains and only if face rows actually changed —
// never per batch. Mirrors the gallery scan queue (jobs table, 2s poller). Resumable and
// model-aware: an item is skipped only once it has an 'ok' gallery_face_scans row for
// the CURRENT embedding model, so bumping FACE_EMBEDDING_MODEL re-embeds stale-model
// photos on the next normal scan (no `force` needed). Photos that fail to decode/detect
// carry a 'failed' marker with a bounded retry budget (see queue.ts). `force`
// reprocesses every photo regardless.
import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { db } from "../../../../db.js";
import { validateLibrarySource, LibrarySourceError } from "../../shared/library-source.js";
import { libraryJobRunning } from "../../shared/scan-lock.js";
import { requeueInterruptedJobs } from "../../shared/job-recovery.js";
import { jobProgressWriter } from "../../shared/job-progress.js";
import { FACE_EMBEDDING_MODEL } from "./model-id.js";
import { NoDetectorError, UndecodableError, faceDetector, type FoundFace } from "./detector.js";
import { embeddingToBlob } from "./embedding.js";
import { clusterGalleryFaces } from "./cluster.js";
import { adoptWholePhotoTag, adoptWholePhotoTags } from "./adopt.js";
import { storeFaceCrop, backfillFaceThumbnails } from "./thumbnails.js";
import { faceRecognitionEnabledForLibrary } from "./settings.js";
import { isPhotoInboxLibrary } from "../system-libraries.js";
import { removeFaceCropFiles, sweepOrphanFaceCrops } from "./crop-files.js";
import {
  faceJobType, enqueueFaceScanBatches, recordFaceScanFailure,
  SCAN_BATCH_SIZE, MAX_FACE_SCAN_ATTEMPTS, UNSCANNED_PHOTOS_SQL, type FaceScanPayload
} from "./queue.js";
import { log } from "../../../../core/logger.js";
import { registerJobHandler } from "../../../../core/job-poller.js";
import type { GalleryFaceRow, JobRow, LibraryRow } from "../../../../db/rows.js";

// Re-export the queue helpers so existing importers keep a single entry point.
export { enqueueFaceScan, enqueueFaceScanBatches, enqueueFaceRecompute, resetLibraryFaceScanMarkers } from "./queue.js";

// Drop faces smaller than this fraction of the image's short side — tiny/background
// faces yield unreliable embeddings that pollute clusters.
const MIN_FACE_SIDE = 0.045;

// Overall time box for a GROUP of pre-queued incremental batches: once 3 hours have
// passed since the group's first batch started, the running batch stops and the group's
// remaining queued batches are dropped — the rest waits for the next nightly run.
// Unprocessed photos keep no scan marker, so nothing is lost. Manual full rescans
// (force) are exempt — a forced pass re-stamps markers as it goes, so stopping early
// would strand the rest.
const SCAN_TIME_LIMIT_MS = 3 * 60 * 60 * 1000;

// Snapshot of the currently-running (or next-queued) face scan, for the settings UI.
export interface FaceScanStatus {
  libraryId: string | null;
  status: "pending" | "running";
  recompute: boolean;
  processed: number;
  total: number;
  startedAt: string | null;
  etaSeconds: number | null;
}

interface PhotoRow {
  id: string;
  relative_path: string;
}

// How much two boxes overlap (intersection over union), 0..1.
function boxOverlap(a: [number, number, number, number], b: [number, number, number, number]): number {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a[2] * a[3] + b[2] * b[3] - inter);
}

// Match the faces people named before a rescan to the boxes it found now. The same
// detector over the same file lands within a few pixels, so a clear overlap is the
// same face; each named face goes to at most one new box, best overlap first.
// Returns the person for each new box, or null.
export function carryConfirmedFaces(
  named: { person_id: string; box_x: number; box_y: number; box_w: number; box_h: number }[],
  boxes: [number, number, number, number][]
): (string | null)[] {
  const result: (string | null)[] = boxes.map(() => null);
  const pairs: { overlap: number; from: number; to: number }[] = [];
  named.forEach((face, from) => {
    const old: [number, number, number, number] = [face.box_x, face.box_y, face.box_w, face.box_h];
    boxes.forEach((box, to) => {
      const overlap = boxOverlap(old, box);
      if (overlap >= 0.5) pairs.push({ overlap, from, to });
    });
  });
  pairs.sort((a, b) => b.overlap - a.overlap);
  const used = new Set<number>();
  for (const pair of pairs) {
    if (used.has(pair.from) || result[pair.to] !== null) continue;
    used.add(pair.from);
    result[pair.to] = named[pair.from].person_id;
  }
  return result;
}

async function scanLibraryFaces(
  libraryId: string,
  force: boolean,
  onProgress?: (processed: number, total: number) => void,
  deadline: number = Number.POSITIVE_INFINITY
): Promise<{ items: number; faces: number; changed?: boolean; skipped?: boolean; reason?: string; failed?: number; adopted?: number; remaining?: number; timeLimited?: boolean }> {
  if (!faceRecognitionEnabledForLibrary(libraryId)) return { items: 0, faces: 0, skipped: true };
  // Faces wait until a photo is kept out of a Photo Inbox (inbox-flag.ts). The
  // queue never enqueues one, but a job written before the flag was set would.
  if (isPhotoInboxLibrary(libraryId)) return { items: 0, faces: 0, skipped: true };

  const library = db.prepare("SELECT id, source_path FROM libraries WHERE id = ? AND type = 'gallery'")
    .get(libraryId) as Pick<LibraryRow, "id" | "source_path"> | undefined;
  if (!library) throw new Error("Gallery library not found.");
  const root = validateLibrarySource(library.source_path);

  // Non-forced: the shared backlog query — photos never scanned under the CURRENT model
  // (a model bump re-embeds automatically) or failed under it with retry budget left.
  // Fresh photos order BEFORE retries, so repeat failures can never occupy the batch
  // window and starve new photos. Forced: every photo, failures included.
  const photos = (force
    ? db.prepare(`
        SELECT li.id AS id, gd.relative_path AS relative_path
        FROM library_items li
        JOIN gallery_details gd ON gd.item_id = li.id
        WHERE li.library_id = ? AND li.deleted_at IS NULL AND li.status = 'ready' AND gd.kind = 'photo'
          AND gd.derived_from_item_id IS NULL
      `).all(libraryId)
    : db.prepare(`
        SELECT li.id AS id, gd.relative_path AS relative_path ${UNSCANNED_PHOTOS_SQL}
        ORDER BY (s.item_id IS NOT NULL), li.id
      `).all(FACE_EMBEDDING_MODEL, libraryId)) as PhotoRow[];

  // Nothing to find faces with: say so once, here, instead of failing every photo
  // (and burning each one's retry budget on a container that is simply down). An
  // empty backlog asks nothing, so no runtime is loaded for nothing.
  const detector = faceDetector();
  let where: Awaited<ReturnType<typeof detector.ensure>> | null = null;
  if (photos.length > 0) {
    try {
      where = await detector.ensure();
    } catch (err) {
      // No engine (none paired, or it is down): the batch is skipped, not failed —
      // the photos keep no marker and the next run, with the engine back, takes
      // them. One line in the log and on the job, not one per photo.
      if (!(err instanceof NoDetectorError)) throw err;
      log.warn(`face scan: skipped — ${err.message}`);
      return { items: 0, faces: 0, skipped: true, reason: err.message };
    }
  }

  const insertFace = db.prepare(`
    INSERT INTO gallery_faces
      (id, item_id, person_id, box_x, box_y, box_w, box_h, det_score, embedding, embedding_model, thumb_storage_key, assignment, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scan')
  `);
  const markScanned = db.prepare(`
    INSERT INTO gallery_face_scans (item_id, scanned_at, model, face_count, status, attempts)
    VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?, ?, 'ok', 0)
    ON CONFLICT(item_id) DO UPDATE SET
      scanned_at = excluded.scanned_at, model = excluded.model, face_count = excluded.face_count,
      status = 'ok', attempts = 0
  `);

  let totalFaces = 0;
  let failed = 0;
  // Whole-photo tags this run handed to the one face they could only have meant.
  let adopted = 0;
  // Whether this run wrote or removed any face rows — the worker only reclusters when
  // something actually changed, so a no-op batch skips the O(n²) grouping pass.
  let mutated = false;
  // This job's slice of the backlog; a follow-up batch (enqueued by the worker) takes
  // the next slice. Forced rescans always run the full set.
  const batchTarget = force ? photos.length : Math.min(photos.length, SCAN_BATCH_SIZE);
  let stoppedAt = batchTarget;
  let timeLimited = false;
  // The face engine stopped answering: the batch ends early, like the time limit.
  let engineLost = false;
  // Recognition was switched off while the batch ran (an owner turning their personal
  // library's off clears it — docs/personal-faces-plan.md, decision 3): nothing more is
  // written, and nothing is left to continue.
  let switchedOff = false;
  // Report progress at the top of each iteration (idx photos finished so far) plus a
  // final full count; the caller throttles the actual writes. `continue` paths are fine —
  // the next iteration's call (or the post-loop call) advances the count.
  for (let idx = 0; idx < batchTarget; idx += 1) {
    onProgress?.(idx, batchTarget);
    if (Date.now() > deadline) { stoppedAt = idx; timeLimited = true; break; }
    const photo = photos[idx];
    const absolutePath = path.join(root, ...photo.relative_path.split("/"));
    if (!fs.existsSync(absolutePath)) continue; // gone on disk; the gallery scanner reconciles it
    // One call per photo: the faces and a crop for each, wherever they were found.
    let faces: FoundFace[];
    try {
      faces = await detector.detect(absolutePath);
    } catch (err) {
      // The container went away mid-scan: stop here, with the photos so far
      // kept. The rest keep no marker and the next run picks them up.
      if (err instanceof NoDetectorError || (!(err instanceof UndecodableError) && where === "container")) {
        log.warn(`face scan: the face engine stopped answering (${err instanceof Error ? err.message : String(err)}); ${photos.length - idx} photos wait for the next run.`);
        stoppedAt = idx;
        engineLost = true;
        break;
      }
      // A real decode/detect failure must NOT be recorded as a 0-face photo — existing
      // faces are left untouched. It IS recorded as a failed attempt: retried on later
      // scans (after every fresh photo) until the cap, then skipped so a corrupt file
      // can't clog the backlog forever. A force rescan always retries it.
      recordFaceScanFailure(photo.id);
      failed += 1;
      if (failed <= 5) log.warn(`face scan: skipping ${photo.relative_path}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    // Checked after the only wait in the loop and before anything is written, so a
    // switch-off (and its clear) that lands while a photo is read is final.
    if (!faceRecognitionEnabledForLibrary(libraryId)) { stoppedAt = idx; switchedOff = true; break; }
    const usable = faces.filter((face) => Math.min(face.box[2], face.box[3]) >= MIN_FACE_SIDE);
    // Keep each face's crop under its new id (before the write).
    const prepared: { faceId: string; face: (typeof usable)[number]; thumbKey: string | null }[] = [];
    for (const face of usable) {
      const faceId = nanoid(16);
      const thumbKey = face.crop ? storeFaceCrop(libraryId, faceId, face.crop) : null;
      prepared.push({ faceId, face, thumbKey });
    }
    // The rescan replaces this item's auto faces with fresh rows (fresh ids, fresh crop
    // files), so the outgoing rows' crop files must go too — collect their keys first,
    // delete the files only after the swap commits.
    // A face someone named survives the rescan: the fresh box that covers the same
    // spot inherits the name (and stays confirmed), so a forced rescan doesn't
    // quietly undo what people said on the photo.
    const namedBefore = db.prepare(
      "SELECT person_id, box_x, box_y, box_w, box_h FROM gallery_faces WHERE item_id = ? AND source = 'scan' AND assignment = 'confirmed' AND person_id IS NOT NULL AND box_x IS NOT NULL"
    ).all(photo.id) as { person_id: string; box_x: number; box_y: number; box_w: number; box_h: number }[];
    const carried = carryConfirmedFaces(namedBefore, prepared.map((p) => p.face.box));
    const staleCropKeys = (db.prepare(
      "SELECT thumb_storage_key AS k FROM gallery_faces WHERE item_id = ? AND source = 'scan' AND thumb_storage_key IS NOT NULL"
    ).all(photo.id) as { k: NonNullable<GalleryFaceRow["thumb_storage_key"]> }[]).map((r) => r.k);
    db.transaction(() => {
      // Replace this item's auto-detected faces (idempotent rescan); manual whole-photo
      // tags (source 'manual') are left untouched. Tiny faces are dropped above.
      const removed = db.prepare("DELETE FROM gallery_faces WHERE item_id = ? AND source = 'scan'").run(photo.id).changes;
      prepared.forEach(({ faceId, face, thumbKey }, index) => {
        const personId = carried[index];
        insertFace.run(
          faceId, photo.id, personId, face.box[0], face.box[1], face.box[2], face.box[3],
          face.score, embeddingToBlob(face.embedding), FACE_EMBEDDING_MODEL, thumbKey,
          personId ? "confirmed" : "auto"
        );
      });
      markScanned.run(photo.id, FACE_EMBEDDING_MODEL, prepared.length);
      // A photo kept out of a Photo Inbox reaches its first scan already carrying
      // the reviewer's "who is in it" as a box-less tag. One face, one name: the
      // detection takes the name (adopt.ts), so it reaches the recogniser instead
      // of sitting next to it.
      if (adoptWholePhotoTag(photo.id)) adopted += 1;
      if (removed > 0 || prepared.length > 0) mutated = true;
    })();
    removeFaceCropFiles(staleCropKeys);
    totalFaces += prepared.length;
  }
  onProgress?.(stoppedAt, batchTarget);

  if (failed > 0) log.warn(`face scan: ${failed} of ${stoppedAt} photos failed to process (retried up to ${MAX_FACE_SCAN_ATTEMPTS} times, then skipped until a full rescan).`);
  const remaining = switchedOff ? 0 : photos.length - stoppedAt;
  if (engineLost) timeLimited = true;
  if (timeLimited && !engineLost) log.warn(`face scan: paused at the ${SCAN_TIME_LIMIT_MS / 3_600_000}-hour limit — ${remaining} photos continue next run.`);
  return {
    items: stoppedAt,
    faces: totalFaces,
    failed,
    ...(adopted > 0 ? { adopted } : {}),
    ...(mutated ? { changed: true } : {}),
    ...(remaining > 0 ? { remaining } : {}),
    ...(timeLimited ? { timeLimited: true } : {})
  };
}

// The face scan that is currently running, or the next one queued (oldest non-finished
// job wins, so a running job is reported over later pending ones). Returns null when the
// queue is idle. ETA is a simple processed/elapsed extrapolation over the current run.
export function activeFaceScan(): FaceScanStatus | null {
  const job = db.prepare(`
    SELECT payload, status FROM jobs
    WHERE type = ? AND status IN ('pending', 'running')
    ORDER BY created_at ASC LIMIT 1
  `).get(faceJobType) as (Pick<JobRow, "payload"> & { status: Extract<JobRow["status"], "pending" | "running"> }) | undefined;
  if (!job) return null;

  let payload: FaceScanPayload;
  try { payload = JSON.parse(job.payload) as FaceScanPayload; }
  catch { payload = {}; }

  const progress = payload.progress;
  const processed = progress?.processed ?? 0;
  const total = progress?.total ?? 0;
  let etaSeconds: number | null = null;
  if (progress && processed > 0 && total > processed) {
    const elapsedMs = Date.now() - Date.parse(progress.startedAt);
    if (elapsedMs > 0) etaSeconds = Math.round((total - processed) * (elapsedMs / processed) / 1000);
  }
  return {
    libraryId: payload.libraryId ?? null,
    status: job.status,
    recompute: payload.recompute ?? false,
    processed,
    total,
    startedAt: progress?.startedAt ?? null,
    etaSeconds
  };
}

let queueRunning = false;

// Crash-recovery net for the drain-time clustering below: a batch that completed right
// before a crash left current-model scan faces with no person (its recluster never ran).
// Cheap probe, checked once per completed scan job (and once at worker startup — see
// recoverOrphanFaceClusters) — not per poll.
function hasUnassignedScanFaces(): boolean {
  return db.prepare(
    "SELECT 1 FROM gallery_faces WHERE source = 'scan' AND person_id IS NULL AND assignment != 'rejected' AND embedding_model = ? LIMIT 1"
  ).get(FACE_EMBEDDING_MODEL) != null;
}

// Adopt faces an interrupted scan left unclustered. Clustering (which creates People
// and assigns faces) runs only once when the whole queue drains, keyed off an
// IN-MEMORY flag. If the process is killed after the last batch committed its faces
// but before that clustering ran — a container restart mid-scan, which is exactly how
// this bit in production — the flag is gone, no jobs are pending, and nothing ever
// re-triggers clustering: the faces sit with person_id = NULL and the People page
// looks empty ("like it never ran"). Run this once on worker startup to catch that.
// Skips while a scan is still active — that scan's own drain clustering will cover it.
export async function recoverOrphanFaceClusters(): Promise<void> {
  if (activeFaceScan()) return;            // a scan is queued/running — let it finish + cluster
  if (hasUnassignedScanFaces()) await clusterGalleryFaces();
}

export async function processFaceScanQueue(): Promise<void> {
  if (queueRunning) return;
  queueRunning = true;
  // Clustering is global and O(n²) over all faces, so it runs ONCE when the queue
  // drains — not after every batch — and only when a scan actually changed face rows
  // (or left unassigned faces behind). A no-op nightly pass never pays for it.
  let clusterDirty = false;
  try {
    requeueInterruptedJobs(faceJobType);

    for (;;) {
      // One library job at a time server-wide: while another scan or face job is
      // running (whatever its type), leave the queue alone until the next poll.
      if (libraryJobRunning()) break;

      const job = db.prepare(`
        SELECT id, payload FROM jobs
        WHERE type = ? AND status = 'pending' AND run_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        ORDER BY run_at ASC LIMIT 1
      `).get(faceJobType) as Pick<JobRow, "id" | "payload"> | undefined;
      if (!job) break;

      const claim = db.prepare(`
        UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), started_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_by = ?
        WHERE id = ? AND status = 'pending'
      `).run(process.pid.toString(), job.id);
      if (claim.changes === 0) continue;

      const payload = JSON.parse(job.payload) as FaceScanPayload;
      try {
        let result;
        if (payload.recompute) {
          // Backfill any missing face crops (existing libraries get avatars), sweep crop
          // files nothing references any more (rescans/purges/deleted libraries from
          // before the delete paths removed files), hand every single-face photo's
          // whole-photo tag to its face (photos scanned before adopt.ts existed —
          // before the grouping, so the adopted faces are pinned in it), then group.
          const thumbnails = await backfillFaceThumbnails();
          const orphanCrops = sweepOrphanFaceCrops();
          const adopted = adoptWholePhotoTags();
          result = { reclustered: (await clusterGalleryFaces()).clusters, thumbnails, orphanCrops, ...(adopted > 0 ? { adopted } : {}) };
          clusterDirty = false; // just clustered — earlier scan jobs are covered
        } else {
          // The night's time budget spans the whole pre-queued batch GROUP, measured
          // from when its first batch starts running. That first batch stamps the
          // start time onto every queued sibling so they all share one deadline.
          let chainStartedAt = payload.chainStartedAt;
          if (!payload.force && !chainStartedAt) {
            chainStartedAt = new Date().toISOString();
            if (payload.groupId) {
              db.prepare(
                "UPDATE jobs SET payload = json_set(payload, '$.chainStartedAt', ?) WHERE type = ? AND status = 'pending' AND json_extract(payload, '$.groupId') = ?"
              ).run(chainStartedAt, faceJobType, payload.groupId);
            }
          }
          const deadline = payload.force || !chainStartedAt ? Number.POSITIVE_INFINITY : Date.parse(chainStartedAt) + SCAN_TIME_LIMIT_MS;
          // Persist live progress into the job payload (throttled) so the Tasks page
          // shows photos scanned + ETA while the scan runs.
          result = await scanLibraryFaces(payload.libraryId ?? "", payload.force ?? false, jobProgressWriter(job.id, payload), deadline);
          if (!clusterDirty && (result.changed || hasUnassignedScanFaces())) clusterDirty = true;
          if (!payload.force && payload.libraryId) {
            if (result.timeLimited) {
              // Night budget exhausted: drop the group's remaining queued batches — the
              // summary says the rest continues on the next nightly run.
              if (payload.groupId) {
                db.prepare("DELETE FROM jobs WHERE type = ? AND status = 'pending' AND json_extract(payload, '$.groupId') = ?")
                  .run(faceJobType, payload.groupId);
              }
            } else if (result.remaining) {
              // More unscanned photos than the queued batches cover (e.g. photos added
              // mid-run): top the queue up, unless batches are already waiting.
              const dupe = db.prepare(
                "SELECT 1 FROM jobs WHERE type = ? AND status = 'pending' AND json_extract(payload, '$.libraryId') = ? LIMIT 1"
              ).get(faceJobType, payload.libraryId);
              if (!dupe) enqueueFaceScanBatches(payload.libraryId, { delaySeconds: 5, chainStartedAt });
            }
          }
        }
        db.prepare("UPDATE jobs SET status = 'completed', payload = ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_at = NULL, locked_by = NULL WHERE id = ?")
          .run(JSON.stringify({ ...payload, result }), job.id);
      } catch (err) {
        const permanent = err instanceof LibrarySourceError;
        const message = err instanceof Error ? err.message : "Face scan failed";
        const attempts = db.prepare("SELECT attempts, max_attempts FROM jobs WHERE id = ?").get(job.id) as Pick<JobRow, "attempts" | "max_attempts">;
        if (!permanent && attempts.attempts < attempts.max_attempts) {
          db.prepare("UPDATE jobs SET status = 'pending', run_at = ?, locked_at = NULL, locked_by = NULL, error = ? WHERE id = ?")
            .run(new Date(Date.now() + 5000).toISOString(), message, job.id);
        } else {
          db.prepare("UPDATE jobs SET status = 'failed', failed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_at = NULL, locked_by = NULL, error = ? WHERE id = ?")
            .run(message, job.id);
        }
      }
    }

    // Queue drained (or yielded to another library job): fold everything the completed
    // batches changed into the people groups in one clustering pass.
    if (clusterDirty) await clusterGalleryFaces();
  } finally {
    queueRunning = false;
  }
}

export function startFaceScanWorker(): () => void {
  // Deferred so it never blocks boot: recover faces an interrupted scan left
  // unclustered (see recoverOrphanFaceClusters). A cheap no-op when there's nothing
  // to recover. Runs after the first poll would have re-queued any interrupted
  // batches, so it only fires when the queue is genuinely drained-but-unclustered.
  const recovery = setTimeout(() => {
    void recoverOrphanFaceClusters().catch((err) => log.warn(`face scan: orphan-cluster recovery failed: ${err instanceof Error ? err.message : String(err)}`));
  }, 5000);
  recovery.unref?.();
  // The queue itself is on the shared job poller (core/job-poller.ts).
  const stopPolling = registerJobHandler({ name: "face scan", types: [faceJobType], run: processFaceScanQueue });
  return () => { clearTimeout(recovery); stopPolling(); };
}
