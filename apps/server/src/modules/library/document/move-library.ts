// Moving every document of one library into another, in one step (docs/
// documents-plan.md, "Moving a whole library"). The same move as one document's
// (move.ts), done for each in turn as a background task: a library of thousands
// is hours of copying, checking and sealing, and the server keeps answering
// between documents. One library task at a time server-wide (scan-lock.ts), so
// no scan reads either library while its files are on their way.
//
// What stays behind: documents in the recycle bin (they belong to the bin of the
// library they were deleted from), and any document whose move failed. The task's
// result says how many of each; the log says counts and the kinds of library,
// never a title or a name.
import { nanoid } from "nanoid";
import { db, logActivity } from "../../../db.js";
import { registerJobHandler } from "../../../core/job-poller.js";
import { jobProgressWriter } from "../shared/job-progress.js";
import { requeueInterruptedJobs } from "../shared/job-recovery.js";
import { libraryJobRunning } from "../shared/scan-lock.js";
import { MoveError, moveDocument } from "./move.js";
import { documentsLocked, isEncryptedLibrary } from "./sealed/library.js";
import type { JobRow, LibraryRow } from "../../../db/rows.js";

export const MOVE_DOCUMENT_LIBRARY_JOB = "MOVE_DOCUMENT_LIBRARY";

interface MovePayload {
  fromId: string;
  toId: string;
  actorUserId: string;
  result?: MoveLibraryResult;
}

export interface MoveLibraryResult {
  moved: number;
  failed: number;
  /** Moved, but something of the original could not be removed (move.ts's 207). */
  leftBehind: number;
  /** Still in the recycle bin of the library they came from. */
  inBin: number;
  /** Stopped because documents were locked part way. */
  stoppedLocked: boolean;
}

/** A move of this library already queued or under way, if any. */
export function pendingLibraryMove(libraryId: string): string | null {
  const rows = db.prepare(`SELECT id, payload FROM jobs WHERE type = ? AND status IN ('pending', 'running')`)
    .all(MOVE_DOCUMENT_LIBRARY_JOB) as Pick<JobRow, "id" | "payload">[];
  const found = rows.find((row) => {
    try {
      const payload = JSON.parse(row.payload) as MovePayload;
      return payload.fromId === libraryId || payload.toId === libraryId;
    } catch {
      return false;
    }
  });
  return found?.id ?? null;
}

export function enqueueLibraryMove(fromId: string, toId: string, actorUserId: string): string {
  const id = nanoid(16);
  db.prepare("INSERT INTO jobs (id, type, payload, status, max_attempts) VALUES (?, ?, ?, 'pending', 1)")
    .run(id, MOVE_DOCUMENT_LIBRARY_JOB, JSON.stringify({ fromId, toId, actorUserId } satisfies MovePayload));
  return id;
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Move what is in the library now, one document at a time. */
export async function moveLibraryDocuments(fromId: string, toId: string, progress: (done: number, total: number) => void = () => undefined): Promise<MoveLibraryResult> {
  const target = db.prepare("SELECT id, source_path FROM libraries WHERE id = ? AND type = 'document'").get(toId) as Pick<LibraryRow, "id" | "source_path"> | undefined;
  if (!target) throw new MoveError("The library to move into is no longer there.", 404);
  const ids = (db.prepare(`
    SELECT library_items.id FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    WHERE library_items.library_id = ? AND library_items.deleted_at IS NULL
    ORDER BY library_items.id
  `).all(fromId) as { id: string }[]).map((row) => row.id);
  const inBin = (db.prepare("SELECT COUNT(*) AS n FROM library_items WHERE library_id = ? AND deleted_at IS NOT NULL").get(fromId) as { n: number }).n;
  const result: MoveLibraryResult = { moved: 0, failed: 0, leftBehind: 0, inBin, stoppedLocked: false };
  progress(0, ids.length);
  for (const [index, id] of ids.entries()) {
    // Locked part way: stop, and say so. What moved has moved, the rest stays.
    if (documentsLocked()) { result.stoppedLocked = true; break; }
    try {
      moveDocument(id, target);
      result.moved += 1;
    } catch (err) {
      if (err instanceof MoveError && err.statusCode === 207) { result.moved += 1; result.leftBehind += 1; }
      else result.failed += 1;
    }
    progress(index + 1, ids.length);
    await nextTurn();
  }
  return result;
}

let queueRunning = false;

export async function processLibraryMoveQueue(): Promise<void> {
  if (queueRunning) return;
  queueRunning = true;
  try {
    requeueInterruptedJobs(MOVE_DOCUMENT_LIBRARY_JOB);
    for (;;) {
      if (libraryJobRunning()) break;
      const job = db.prepare(`
        SELECT id, payload FROM jobs
        WHERE type = ? AND status = 'pending' AND run_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        ORDER BY created_at ASC LIMIT 1
      `).get(MOVE_DOCUMENT_LIBRARY_JOB) as Pick<JobRow, "id" | "payload"> | undefined;
      if (!job) break;
      const claim = db.prepare(`
        UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
          started_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_by = ?
        WHERE id = ? AND status = 'pending'
      `).run(process.pid.toString(), job.id);
      if (claim.changes === 0) continue;

      const payload = JSON.parse(job.payload) as MovePayload;
      const fromEncrypted = isEncryptedLibrary(payload.fromId);
      const toEncrypted = isEncryptedLibrary(payload.toId);
      let result: MoveLibraryResult;
      try {
        result = await moveLibraryDocuments(payload.fromId, payload.toId, jobProgressWriter(job.id, payload));
      } catch (err) {
        const message = err instanceof Error ? err.message : "The documents could not be moved.";
        db.prepare(`
          UPDATE jobs SET status = 'failed', failed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_at = NULL, locked_by = NULL, error = ?
          WHERE id = ?
        `).run(message, job.id);
        continue;
      }
      db.prepare(`
        UPDATE jobs SET status = 'completed', payload = ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), locked_at = NULL, locked_by = NULL
        WHERE id = ?
      `).run(JSON.stringify({ ...payload, result } satisfies MovePayload), job.id);
      try {
        logActivity({
          event: "library.document.library_moved",
          actorUserId: payload.actorUserId,
          targetType: "library",
          targetId: payload.fromId,
          detail: `Moved ${result.moved} document${result.moved === 1 ? "" : "s"} from ${fromEncrypted ? "an encrypted" : "a standard"} library to ${toEncrypted ? "an encrypted" : "a standard"} one`
            + `${result.failed > 0 ? `; ${result.failed} could not be moved` : ""}${result.stoppedLocked ? "; stopped when documents were locked" : ""}.`
        });
      } catch {
        // The outcome is on the task either way.
      }
    }
  } finally {
    queueRunning = false;
  }
}

export function startLibraryMoveWorker(): () => void {
  return registerJobHandler({ name: "document library move", types: [MOVE_DOCUMENT_LIBRARY_JOB], run: processLibraryMoveQueue });
}
