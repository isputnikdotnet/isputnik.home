// Duplicate cleanup JOBS — a cleanup someone owns, puts down, and comes back to.
//
// The existing duplicate pages work on caches: every list is rebuilt from the stored
// digests on demand, its rows carry ids that the next rebuild throws away, and each
// deletion prunes them further. That suits a page you open, act on, and leave. It
// cannot carry work across days, which is what this is for.
//
// So a job is the opposite kind of thing:
//
//   * It has an OWNER. Only they may change it or act on it; another admin sees the
//     job and its status, and its results only when every library in it is one that
//     admin could choose too (`mayRead`). An admin may cancel, delete, or take it
//     over — a family server where the one person who started a cleanup went on
//     holiday should not be stuck.
//   * Anyone who MANAGES a gallery library may run one, over the libraries they manage
//     (docs/library-ownership-duplicates-plan.md, part 3): managers may delete there
//     already, so nothing new is granted. An admin's choice is every ordinary library
//     and their own personal one — never someone else's.
//   * Each person has at most ONE active cleanup, and each Photo Inbox at most one
//     active check. Checked inside the transaction that creates the job: SQLite takes
//     one writer at a time, so two tabs can't both pass it. (It was one job per server,
//     by a partial unique index, until 2026-12-11.)
//   * Its results are a SNAPSHOT, written by the scan into the job's own tables
//     (phase 2). It never points at a cache id, because the older pages remain
//     available and a Rebuild pressed on one of them would empty the job.
//   * Its folder preferences are COPIED from the global ones at creation and are its
//     own from then on. Two live sources of truth for "keep photos here" is how the
//     keeper choice started disagreeing with itself.
//
// Nothing in this file deletes anything or reads a file. Creating, scoping and
// retiring the job is all that lives here; the scan, the review and the removal are
// separate concerns in their own modules.
import { nanoid } from "nanoid";
import { db } from "../../../../db.js";
import { parsePolicy } from "../../../../core/permissions.js";
import { canUserManageLibraryMembers } from "../../shared/library-access.js";
import { locksByLibrary, lockCoveredIn } from "../../shared/folder-locks.js";
import { duplicateCandidateCount, duplicatePendingCount } from "./items.js";
import type { FolderPreferenceMode } from "./keeper.js";
import type {
  DuplicateJobFolderPreferenceRow, DuplicateJobLibraryRow, DuplicateJobRow, GalleryDetailRow, LibraryItemRow, LibraryRow, Nullable, UserRow
} from "../../../../db/rows.js";

/** Where a job is in its life. The five ACTIVE ones block a second job; the rest
 *  are history and block nothing. */
export type JobStatus =
  | "draft" | "scanning" | "review" | "processing" | "paused"
  | "completed" | "failed" | "cancelled";

export const ACTIVE_STATUSES: JobStatus[] = ["draft", "scanning", "review", "processing", "paused"];

const isActive = (status: JobStatus): boolean => ACTIVE_STATUSES.includes(status);

/** A cleanup works on folders OR on single files, never both at once — see the
 *  column's own note in schema.sql. "inbox" is the Photo Inbox check: single
 *  files, but only one library's photos are candidates and the copy already in
 *  the collection is kept. Stored as 'files' + `inbox_library_id`. */
export type DuplicateTypeScope = "folders" | "files" | "inbox";
export type MediaTypeScope = "photo" | "video" | "both";

export interface JobLibrary {
  libraryId: string;
  name: string;
  included: boolean;
  /** What the library WAS when the job was created. A library that turns external
   *  mid-job must not quietly start offering its files for deletion, and one that
   *  turns internal must not either — the job was reviewed under the old answer. */
  mode: "managed" | "external";
  /** True when nothing may be deleted from it: external, or allowDelete turned off. */
  isProtected: boolean;
  /** The library as it stands NOW, so a job that no longer matches can say so. */
  currentMode: "managed" | "external";
  currentlyProtected: boolean;
  missing: boolean;
}

export interface JobFolderPreference {
  libraryId: string;
  folderPath: string;
  mode: FolderPreferenceMode;
}

export interface DuplicateJob {
  id: string;
  ownerUserId: string;
  ownerName: string;
  status: JobStatus;
  duplicateType: DuplicateTypeScope;
  /** The Photo Inbox a `duplicateType: "inbox"` job checks; null otherwise. */
  inboxLibraryId: string | null;
  mediaType: MediaTypeScope;
  currentStep: number;
  scanProgress: number;
  statusDetail: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  scanStartedAt: string | null;
  scanCompletedAt: string | null;
  completedAt: string | null;
  libraries: JobLibrary[];
  folderPreferences: JobFolderPreference[];
  /** Live counts over the snapshot. All zero until the scan runs (phase 2). */
  totals: JobTotals;
}

export interface JobTotals {
  results: number;
  reviewed: number;
  skipped: number;
  deleted: number;
  remaining: number;
  errors: number;
  reclaimableBytes: number;
  reclaimedBytes: number;
}

type JobRow = DuplicateJobRow;

const now = (): string => new Date().toISOString();

// ── Reading ─────────────────────────────────────────────────────────────────

function libraryProtection(policyJson: string | null): { mode: "managed" | "external"; isProtected: boolean } {
  const policy = parsePolicy(policyJson);
  const mode = (policy.mode ?? "managed") === "external" ? "external" as const : "managed" as const;
  // Same rule as libraryAllowsDelete, read here from a row already in hand rather
  // than re-queried per library.
  return { mode, isProtected: mode === "external" || policy.allowDelete === false };
}

export interface GalleryLibraryOption {
  id: string;
  name: string;
  sourcePath: string;
  mode: "managed" | "external";
  isProtected: boolean;
  /** A Photo Inbox: photos under review, the candidates of an Inbox check. */
  inbox: boolean;
  /** Photos sharing a byte size with another photo — everything worth checking here. */
  candidateCount: number;
  /** Of those, how many the scan would have to open and read right now. Zero means the
   *  fingerprints are current and this library costs nothing to scan. */
  pendingCount: number;
}

/** Who a cleanup is for: the person running it, as the permission checks need them. */
export interface CleanupUser {
  id: string;
  role: string;
}

/** The gallery libraries a cleanup may compare, with what a job may do to each and what
 *  scanning it would cost. The wizard's step 1 list, and the counts its summary quotes
 *  before you press Run scan — no disk, so it is safe to compute on every page load.
 *
 *  For a person: an admin gets every ordinary library and their own personal one; anyone
 *  else the libraries they manage (a personal library is its owner's to manage). With no
 *  person, the system's own scope — every ordinary library — for the Photo Inbox check,
 *  which must never tell a reviewer that a twin sits in someone's personal library. */
export function galleryLibraryOptions(user?: CleanupUser): GalleryLibraryOption[] {
  const all = db.prepare(`
    SELECT id, name, source_path, policy_json, role, personal_user_id FROM libraries
    WHERE type = 'gallery' ORDER BY name COLLATE NOCASE
  `).all() as Pick<LibraryRow, "id" | "name" | "source_path" | "policy_json" | "role" | "personal_user_id">[];
  const rows = all.filter((row) => {
    if (!user) return row.personal_user_id == null;
    if (row.personal_user_id != null && row.personal_user_id !== user.id) return false;
    if (user.role === "admin") return true;
    return canUserManageLibraryMembers({ id: row.id }, user.id, user.role);
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    sourcePath: row.source_path,
    ...libraryProtection(row.policy_json),
    inbox: row.role === "inbox",
    candidateCount: duplicateCandidateCount(row.id),
    pendingCount: duplicatePendingCount(row.id)
  }));
}

export interface JobFolderOption {
  libraryId: string;
  libraryName: string;
  /** Relative to the library root; "" is the root itself. */
  folderPath: string;
  photoCount: number;
  /** A library the app may read but not delete from — "clear" is meaningless there. */
  isProtected: boolean;
  /** A folder lock covers it, so nothing in it can go — "clear" is refused there
   *  too. Covering only: a lock merely INSIDE the folder still leaves the rest
   *  clearable, and the scan protects the locked part on its own. */
  isLocked: boolean;
}

/** The folders a cleanup's instructions can be attached to: every folder holding photos
 *  in the job's libraries.
 *
 *  Read from the CATALOGUE, not from a duplicate scan. The old pages listed only folders
 *  a scan had already found duplicates in, which cannot work here — instructions are set
 *  before the scan runs, precisely so the scan can honour them. */
export function jobFolderOptions(libraryIds: string[]): JobFolderOption[] {
  if (libraryIds.length === 0) return [];
  const placeholders = libraryIds.map(() => "?").join(", ");
  const rows = db.prepare(`
    SELECT li.library_id, lib.name AS library_name, lib.policy_json, gd.relative_path
    FROM gallery_details gd
    JOIN library_items li ON li.id = gd.item_id
    JOIN libraries lib ON lib.id = li.library_id
    WHERE li.library_id IN (${placeholders}) AND li.deleted_at IS NULL AND lib.personal_user_id IS NULL
  `).all(...libraryIds) as (Pick<LibraryItemRow, "library_id"> & { library_name: LibraryRow["name"] }
    & Pick<LibraryRow, "policy_json"> & Pick<GalleryDetailRow, "relative_path">)[];

  const locks = locksByLibrary(libraryIds);
  const options = new Map<string, JobFolderOption>();
  for (const row of rows) {
    const cut = row.relative_path.lastIndexOf("/");
    const folderPath = cut === -1 ? "" : row.relative_path.slice(0, cut);
    const key = `${row.library_id} ${folderPath}`;
    const existing = options.get(key);
    if (existing) {
      existing.photoCount += 1;
      continue;
    }
    options.set(key, {
      libraryId: row.library_id,
      libraryName: row.library_name,
      folderPath,
      photoCount: 1,
      isProtected: libraryProtection(row.policy_json).isProtected,
      isLocked: lockCoveredIn(locks.get(row.library_id), folderPath)
    });
  }

  return [...options.values()].sort((a, b) =>
    a.libraryName.localeCompare(b.libraryName) || a.folderPath.localeCompare(b.folderPath));
}

function jobLibraries(jobId: string): JobLibrary[] {
  const rows = db.prepare(`
    SELECT jl.library_id, jl.included, jl.library_type_snapshot, jl.protected_snapshot,
           lib.name, lib.policy_json
    FROM duplicate_job_libraries jl
    LEFT JOIN libraries lib ON lib.id = jl.library_id
    WHERE jl.job_id = ?
    ORDER BY lib.name COLLATE NOCASE, jl.library_id
  `).all(jobId) as (Pick<DuplicateJobLibraryRow, "library_id" | "included" | "library_type_snapshot" | "protected_snapshot">
    & Nullable<Pick<LibraryRow, "name" | "policy_json">>)[];

  return rows.map((row) => {
    const current = libraryProtection(row.policy_json);
    return {
      libraryId: row.library_id,
      name: row.name ?? "(removed library)",
      included: row.included === 1,
      mode: row.library_type_snapshot === "external" ? "external" : "managed",
      isProtected: row.protected_snapshot === 1,
      currentMode: current.mode,
      currentlyProtected: current.isProtected,
      missing: row.name === null
    };
  });
}

function jobPreferences(jobId: string): JobFolderPreference[] {
  const rows = db.prepare(`
    SELECT library_id, folder_path, preference FROM duplicate_job_folder_preferences
    WHERE job_id = ? ORDER BY library_id, folder_path
  `).all(jobId) as Pick<DuplicateJobFolderPreferenceRow, "library_id" | "folder_path" | "preference">[];
  return rows.map((row) => ({
    libraryId: row.library_id,
    folderPath: row.folder_path,
    mode: row.preference
  }));
}

// Counted over the snapshot rather than stored on the job: a total kept in a column
// is a second answer to a question the rows already answer, and the two drift the
// first time anything fails half-way.
export function jobTotals(jobId: string): JobTotals {
  const results = db.prepare(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(review_status = 'reviewed'), 0) AS reviewed,
      COALESCE(SUM(review_status = 'skipped'), 0) AS skipped,
      COALESCE(SUM(status = 'active'), 0) AS remaining,
      COALESCE(SUM(status = 'error'), 0) AS errors,
      COALESCE(SUM(CASE WHEN status = 'active' THEN reclaimable_bytes ELSE 0 END), 0) AS reclaimable
    FROM duplicate_job_results WHERE job_id = ?
  `).get(jobId) as {
    total: number; reviewed: number; skipped: number; remaining: number; errors: number; reclaimable: number;
  };

  const members = db.prepare(`
    SELECT COUNT(*) AS deleted, COALESCE(SUM(size_snapshot), 0) AS bytes
    FROM duplicate_job_result_members WHERE job_id = ? AND status = 'deleted'
  `).get(jobId) as { deleted: number; bytes: number };

  return {
    results: results.total,
    reviewed: results.reviewed,
    skipped: results.skipped,
    deleted: members.deleted,
    remaining: results.remaining,
    errors: results.errors,
    reclaimableBytes: results.reclaimable,
    reclaimedBytes: members.bytes
  };
}

function hydrate(row: JobRow): DuplicateJob {
  const owner = db.prepare("SELECT display_name FROM users WHERE id = ?").get(row.owner_user_id) as Pick<UserRow, "display_name"> | undefined;
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    ownerName: owner?.display_name ?? "(removed user)",
    status: row.status,
    // An Inbox check is a 'files' row with the Inbox named; the API says "inbox".
    duplicateType: row.inbox_library_id ? "inbox" : row.duplicate_type,
    inboxLibraryId: row.inbox_library_id,
    mediaType: row.media_type,
    currentStep: row.current_step,
    scanProgress: row.scan_progress,
    statusDetail: row.status_detail,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActivityAt: row.last_activity_at,
    scanStartedAt: row.scan_started_at,
    scanCompletedAt: row.scan_completed_at,
    completedAt: row.completed_at,
    libraries: jobLibraries(row.id),
    folderPreferences: jobPreferences(row.id),
    totals: jobTotals(row.id)
  };
}

const jobRow = (id: string): JobRow | undefined =>
  db.prepare("SELECT * FROM duplicate_jobs WHERE id = ?").get(id) as JobRow | undefined;

export function getJob(id: string): DuplicateJob | null {
  const row = jobRow(id);
  return row ? hydrate(row) : null;
}

const ACTIVE_SQL = "status IN ('draft', 'scanning', 'review', 'processing', 'paused')";

/** Some active job, whoever owns it. */
export function activeJob(): DuplicateJob | null {
  const row = db.prepare(`SELECT * FROM duplicate_jobs WHERE ${ACTIVE_SQL} ORDER BY created_at LIMIT 1`).get() as JobRow | undefined;
  return row ? hydrate(row) : null;
}

/** What a person's page opens on: their own active cleanup, else their own active
 *  Photo Inbox check. */
export function activeJobOf(userId: string): DuplicateJob | null {
  const row = db.prepare(`
    SELECT * FROM duplicate_jobs WHERE owner_user_id = ? AND ${ACTIVE_SQL}
    ORDER BY (inbox_library_id IS NOT NULL), created_at LIMIT 1
  `).get(userId) as JobRow | undefined;
  return row ? hydrate(row) : null;
}

/** The active check of one Photo Inbox, whoever owns it. */
export function activeInboxCheck(inboxLibraryId: string): DuplicateJob | null {
  const row = db.prepare(`SELECT * FROM duplicate_jobs WHERE inbox_library_id = ? AND ${ACTIVE_SQL} LIMIT 1`)
    .get(inboxLibraryId) as JobRow | undefined;
  return row ? hydrate(row) : null;
}

/** Every active job but this person's own — what an admin is told is running. */
export function activeJobsOfOthers(userId: string): DuplicateJob[] {
  const rows = db.prepare(`SELECT * FROM duplicate_jobs WHERE owner_user_id != ? AND ${ACTIVE_SQL} ORDER BY created_at`)
    .all(userId) as JobRow[];
  return rows.map(hydrate);
}

/** Finished jobs, newest first — the history strip under the active-job card. With a
 *  person, only those they may read (`mayRead`). */
export function recentJobs(limit = 10, user?: CleanupUser): DuplicateJob[] {
  const rows = db.prepare(`
    SELECT * FROM duplicate_jobs
    WHERE status IN ('completed', 'failed', 'cancelled')
    ORDER BY COALESCE(completed_at, updated_at) DESC
    LIMIT ?
  `).all(user ? limit * 5 : limit) as JobRow[];
  const jobs = rows.map(hydrate);
  if (!user) return jobs;
  const scope = new Set(galleryLibraryOptions(user).map((library) => library.id));
  return jobs.filter((job) => mayReadIn(job, user, scope)).slice(0, limit);
}

// ── Permission ──────────────────────────────────────────────────────────────
//
// Two different questions, deliberately not one. The OWNER may work the job. An
// admin may retire it — cancel, delete, hand it over — but may not quietly review
// and delete photos inside someone else's cleanup, which would leave the owner's
// job showing decisions they never made.

export const mayWork = (job: DuplicateJob, userId: string): boolean => job.ownerUserId === userId;

/** "May retire" is: the owner, or any admin stepping in. Kept as a function so the
 *  rule has one home. */
export const mayRetire = (job: DuplicateJob, userId: string, isAdmin: boolean): boolean =>
  job.ownerUserId === userId || isAdmin;

/** Whether every library the job compares is one this person could choose themselves. */
export function withinScope(job: DuplicateJob, user: CleanupUser): boolean {
  const scope = new Set(galleryLibraryOptions(user).map((library) => library.id));
  return job.libraries.every((library) => scope.has(library.libraryId));
}

function mayReadIn(job: DuplicateJob, user: CleanupUser, scope: Set<string>): boolean {
  if (job.ownerUserId === user.id) return true;
  return user.role === "admin" && job.libraries.every((library) => scope.has(library.libraryId));
}

/** Who may see a job's results: its owner, and an admin when every library in it is one
 *  they could choose too — never a job over someone else's personal library, nor a
 *  manager's job, which is theirs alone. */
export function mayRead(job: DuplicateJob, user: CleanupUser): boolean {
  if (job.ownerUserId === user.id) return true;
  return user.role === "admin" && withinScope(job, user);
}

// ── Writing ─────────────────────────────────────────────────────────────────

export type JobRefusal =
  | "already_active"
  | "no_inbox"
  | "not_found"
  | "not_owner"
  | "locked"
  | "no_libraries"
  | "not_reviewable"
  // The scan itself broke. Its own refusal, because it was folded into
  // not_reviewable once and a crashed scan then reported "this cleanup is already
  // finished" — which is not merely unhelpful, it points at the wrong thing
  // entirely and buries the real message in a field nothing displayed.
  | "scan_failed"
  // Someone who doesn't manage every library in the job: to hand it to, or the owner
  // after losing a library.
  | "out_of_scope";

export type JobOutcome<T> = { ok: true; job: T } | { ok: false; refused: JobRefusal; detail?: string };

function touch(id: string, patch: Partial<Record<string, unknown>> = {}): void {
  const stamp = now();
  const sets = ["updated_at = ?", "last_activity_at = ?"];
  const args: unknown[] = [stamp, stamp];
  for (const [column, value] of Object.entries(patch)) {
    sets.push(`${column} = ?`);
    args.push(value);
  }
  args.push(id);
  db.prepare(`UPDATE duplicate_jobs SET ${sets.join(", ")} WHERE id = ?`).run(...args);
}

export function recordAction(input: {
  jobId: string;
  userId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  status?: string;
  details?: string | null;
}): void {
  db.prepare(`
    INSERT INTO duplicate_job_actions (id, job_id, user_id, action, target_type, target_id, status, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    nanoid(16), input.jobId, input.userId, input.action,
    input.targetType ?? null, input.targetId ?? null, input.status ?? "ok", input.details ?? null
  );
}

export interface CreateJobInput {
  ownerUserId: string;
  /** Whose libraries it may compare (`galleryLibraryOptions`); left out, the system's
   *  scope, as the Photo Inbox check uses. */
  scope?: CleanupUser;
  libraryIds: string[];
  duplicateType?: DuplicateTypeScope;
  /** Required when duplicateType is "inbox": the Photo Inbox whose photos are checked. */
  inboxLibraryId?: string | null;
  mediaType?: MediaTypeScope;
}

/** How a scope is stored: "inbox" is a 'files' row that names its Inbox. Also
 *  makes sure the Inbox is among the job's libraries — its photos are the
 *  candidates, so the scan has to read them whatever the wizard ticked. */
function storedScope(
  duplicateType: DuplicateTypeScope,
  inboxLibraryId: string | null | undefined,
  available: Map<string, GalleryLibraryOption>,
  chosen: string[]
): { duplicateType: "folders" | "files"; inboxLibraryId: string | null; chosen: string[] } | { refused: JobRefusal } {
  if (duplicateType !== "inbox") return { duplicateType, inboxLibraryId: null, chosen };
  const inbox = inboxLibraryId ? available.get(inboxLibraryId) : undefined;
  if (!inbox || !inbox.inbox) return { refused: "no_inbox" };
  return {
    duplicateType: "files",
    inboxLibraryId: inbox.id,
    chosen: chosen.includes(inbox.id) ? chosen : [...chosen, inbox.id]
  };
}

/** Start a draft. Its folder instructions start empty and are set in the wizard's
 *  second step: they belong to this cleanup and nothing else. */
export function createJob(input: CreateJobInput): JobOutcome<DuplicateJob> {
  return db.transaction((): JobOutcome<DuplicateJob> => createJobNow(input))();
}

function createJobNow(input: CreateJobInput): JobOutcome<DuplicateJob> {
  // One active cleanup per person; one active check per Photo Inbox.
  const existing = input.duplicateType === "inbox"
    ? (input.inboxLibraryId ? activeInboxCheck(input.inboxLibraryId) : null)
    : (db.prepare(`SELECT id FROM duplicate_jobs WHERE owner_user_id = ? AND inbox_library_id IS NULL AND ${ACTIVE_SQL} LIMIT 1`)
      .get(input.ownerUserId) as { id: string } | undefined) ?? null;
  if (existing) return { ok: false, refused: "already_active", detail: existing.id };

  const available = new Map(galleryLibraryOptions(input.scope).map((library) => [library.id, library]));
  const picked = input.libraryIds.filter((id) => available.has(id));
  if (picked.length === 0) return { ok: false, refused: "no_libraries" };
  const scope = storedScope(input.duplicateType ?? "folders", input.inboxLibraryId, available, picked);
  if ("refused" in scope) return { ok: false, refused: scope.refused };
  const chosen = scope.chosen;

  const id = nanoid(16);

  db.transaction(() => {
    db.prepare(`
      INSERT INTO duplicate_jobs (id, owner_user_id, status, duplicate_type, inbox_library_id, media_type, current_step)
      VALUES (?, ?, 'draft', ?, ?, ?, 1)
    `).run(id, input.ownerUserId, scope.duplicateType, scope.inboxLibraryId, input.mediaType ?? "both");

    const addLibrary = db.prepare(`
      INSERT INTO duplicate_job_libraries (job_id, library_id, included, library_type_snapshot, protected_snapshot)
      VALUES (?, ?, 1, ?, ?)
    `);
    for (const libraryId of chosen) {
      const library = available.get(libraryId)!;
      addLibrary.run(id, libraryId, library.mode, library.isProtected ? 1 : 0);
    }

  })();

  recordAction({ jobId: id, userId: input.ownerUserId, action: "job.created", details: `${chosen.length} libraries` });
  return { ok: true, job: getJob(id)! };
}

/** Point an Inbox check at the collection AS IT STANDS: every gallery library that is
 *  not itself an Inbox, plus its own. Its scope is not a choice anyone made — "every
 *  other library is where a twin may be" — but it is frozen at creation like any job's,
 *  and a check outlives the delivery that started it, since a new delivery re-runs the
 *  one job rather than piling up cleanups. Without this, a library added after the first
 *  delivery stays invisible to the check for ever, and a photo whose twin lives there is
 *  reported as new. Answers nothing for any other kind of job. */
export function refreshInboxScope(id: string): void {
  const job = getJob(id);
  if (!job || job.duplicateType !== "inbox" || !job.inboxLibraryId) return;
  const available = galleryLibraryOptions();
  const wanted = [
    ...available.filter((library) => !library.inbox && library.id !== job.inboxLibraryId).map((library) => library.id),
    job.inboxLibraryId
  ];
  const held = job.libraries.map((library) => library.libraryId).sort();
  if (held.join("|") === [...wanted].sort().join("|")) return;

  const byId = new Map(available.map((library) => [library.id, library]));
  db.transaction(() => {
    db.prepare("DELETE FROM duplicate_job_libraries WHERE job_id = ?").run(id);
    const addLibrary = db.prepare(`
      INSERT INTO duplicate_job_libraries (job_id, library_id, included, library_type_snapshot, protected_snapshot)
      VALUES (?, ?, 1, ?, ?)
    `);
    for (const libraryId of wanted) {
      const library = byId.get(libraryId);
      if (library) addLibrary.run(id, libraryId, library.mode, library.isProtected ? 1 : 0);
    }
  })();
}

/** The wizard's scope, changeable only while the job is a draft — everything after
 *  a scan was snapshotted under these answers. */
export interface UpdateScopeInput {
  libraryIds?: string[];
  duplicateType?: DuplicateTypeScope;
  inboxLibraryId?: string | null;
  mediaType?: MediaTypeScope;
  currentStep?: number;
}

export function updateJobScope(id: string, userId: string, input: UpdateScopeInput, chooser?: CleanupUser): JobOutcome<DuplicateJob> {
  const job = getJob(id);
  if (!job) return { ok: false, refused: "not_found" };
  if (!mayWork(job, userId)) return { ok: false, refused: "not_owner" };
  if (job.status !== "draft") return { ok: false, refused: "locked" };

  const available = new Map(galleryLibraryOptions(chooser).map((library) => [library.id, library]));
  let chosen: string[] | null = null;
  if (input.libraryIds) {
    chosen = input.libraryIds.filter((libraryId) => available.has(libraryId));
    if (chosen.length === 0) return { ok: false, refused: "no_libraries" };
  }
  // The scope kind and its Inbox travel together: naming a type re-answers both.
  const nextType = input.duplicateType ?? job.duplicateType;
  const nextInbox = input.duplicateType || input.inboxLibraryId !== undefined
    ? (input.inboxLibraryId === undefined ? job.inboxLibraryId : input.inboxLibraryId)
    : job.inboxLibraryId;
  const baseChosen = chosen ?? job.libraries.filter((library) => library.included).map((library) => library.libraryId);
  const scope = storedScope(nextType, nextInbox, available, baseChosen);
  if ("refused" in scope) return { ok: false, refused: scope.refused };
  // An Inbox check always reads its Inbox, so the library list is rewritten
  // whenever the stored one would leave it out.
  if (chosen || scope.chosen.length !== baseChosen.length) chosen = scope.chosen;

  db.transaction(() => {
    if (chosen) {
      db.prepare("DELETE FROM duplicate_job_libraries WHERE job_id = ?").run(id);
      const addLibrary = db.prepare(`
        INSERT INTO duplicate_job_libraries (job_id, library_id, included, library_type_snapshot, protected_snapshot)
        VALUES (?, ?, 1, ?, ?)
      `);
      for (const libraryId of chosen) {
        const library = available.get(libraryId)!;
        addLibrary.run(id, libraryId, library.mode, library.isProtected ? 1 : 0);
      }
      // A preference for a library just dropped from the job has nothing left to
      // apply to; keeping it would resurrect silently if the library came back.
      db.prepare(`
        DELETE FROM duplicate_job_folder_preferences
        WHERE job_id = ? AND library_id NOT IN (SELECT library_id FROM duplicate_job_libraries WHERE job_id = ?)
      `).run(id, id);
    }
    const patch: Record<string, unknown> = {};
    if (input.duplicateType || input.inboxLibraryId !== undefined) {
      patch.duplicate_type = scope.duplicateType;
      patch.inbox_library_id = scope.inboxLibraryId;
    }
    if (input.mediaType) patch.media_type = input.mediaType;
    if (input.currentStep !== undefined) patch.current_step = Math.min(Math.max(input.currentStep, 1), 4);
    touch(id, patch);
  })();

  return { ok: true, job: getJob(id)! };
}

/** Move the job to a new state. The scan and the delete queue drive this; it lives
 *  here so every status change stamps activity the same way and one place knows
 *  which transitions are legal. */
export function setJobStatus(
  id: string,
  userId: string,
  status: JobStatus,
  detail?: string | null
): JobOutcome<DuplicateJob> {
  const job = getJob(id);
  if (!job) return { ok: false, refused: "not_found" };

  const patch: Record<string, unknown> = { status, status_detail: detail ?? null };
  // Only on ENTERING the state, not on re-asserting it. A two-phase scan says "scanning"
  // twice — once when the fingerprint pass is queued, once when runJobScan starts the
  // snapshot — and resetting on the second would wipe the progress the first just filled
  // and restart the clock that says how long this has been running.
  if (status === "scanning" && job.status !== "scanning") { patch.scan_started_at = now(); patch.scan_progress = 0; }
  if (status === "review" && job.status === "scanning") patch.scan_completed_at = now();
  if (status === "completed" || status === "cancelled" || status === "failed") patch.completed_at = now();
  // A finished job releases the lock, so leaving it on a wizard step it can never
  // reopen at would misreport where it stopped.
  if (!isActive(status) && job.status === "draft") patch.current_step = job.currentStep;

  touch(id, patch);
  recordAction({ jobId: id, userId, action: `job.${status}`, details: detail ?? null });
  return { ok: true, job: getJob(id)! };
}

/** How far through the fingerprint pass the job is, 0–100, for the progress bar on its
 *  card. Deliberately NOT touch(): progress is not activity, and stamping
 *  last_activity_at every time it moved would make a long unattended scan read as
 *  somebody working on the job. Guarded on 'scanning' so a late callback from a pass
 *  that has already finished can't reanimate a finished job's bar. */
export function setJobScanProgress(id: string, percent: number): void {
  db.prepare("UPDATE duplicate_jobs SET scan_progress = ?, updated_at = ? WHERE id = ? AND status = 'scanning'")
    .run(Math.max(0, Math.min(100, Math.round(percent))), now(), id);
}

/** Finish the job: history and audit stay, nothing more may be cleaned, and the lock
 *  is released so the next job can start. */
export function completeJob(id: string, userId: string, isAdmin: boolean): JobOutcome<DuplicateJob> {
  const job = getJob(id);
  if (!job) return { ok: false, refused: "not_found" };
  if (!mayRetire(job, userId, isAdmin)) return { ok: false, refused: "not_owner" };
  if (!isActive(job.status)) return { ok: false, refused: "not_reviewable", detail: job.status };
  return setJobStatus(id, userId, "completed");
}

export function cancelJob(id: string, userId: string, isAdmin: boolean, reason?: string): JobOutcome<DuplicateJob> {
  const job = getJob(id);
  if (!job) return { ok: false, refused: "not_found" };
  if (!mayRetire(job, userId, isAdmin)) return { ok: false, refused: "not_owner" };
  if (!isActive(job.status)) return { ok: false, refused: "not_reviewable", detail: job.status };
  return setJobStatus(id, userId, "cancelled", reason ?? null);
}

/** Hand the job to someone else. For the case the lock is really there to survive:
 *  the person who started the cleanup isn't coming back to it. */
export function reassignJob(id: string, toUserId: string, byUserId: string): JobOutcome<DuplicateJob> {
  const job = getJob(id);
  if (!job) return { ok: false, refused: "not_found" };
  const target = db.prepare("SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL AND is_active = 1")
    .get(toUserId) as Pick<UserRow, "id" | "role"> | undefined;
  if (!target) return { ok: false, refused: "not_found", detail: "user" };
  // Never to someone who couldn't have chosen every library in it: they would be shown
  // what is inside a library that isn't theirs to clean.
  if (!withinScope(job, target)) return { ok: false, refused: "out_of_scope" };
  // They take on its one active place: refused while they have a cleanup of their own.
  if (job.inboxLibraryId == null && isActive(job.status)) {
    const theirs = db.prepare(`SELECT id FROM duplicate_jobs WHERE owner_user_id = ? AND id != ? AND inbox_library_id IS NULL AND ${ACTIVE_SQL} LIMIT 1`)
      .get(toUserId, id) as { id: string } | undefined;
    if (theirs) return { ok: false, refused: "already_active", detail: theirs.id };
  }

  touch(id, { owner_user_id: toUserId });
  recordAction({ jobId: id, userId: byUserId, action: "job.reassigned", targetType: "user", targetId: toUserId });
  return { ok: true, job: getJob(id)! };
}

/** Remove the job and everything it held. Files already in the Recycle Bin stay
 *  there — deleting the paperwork does not undo the work. The activity log keeps its
 *  own record; only the job's private history goes. */
export function deleteJob(id: string, userId: string, isAdmin: boolean): JobOutcome<{ id: string }> {
  const job = getJob(id);
  if (!job) return { ok: false, refused: "not_found" };
  if (!mayRetire(job, userId, isAdmin)) return { ok: false, refused: "not_owner" };
  db.prepare("DELETE FROM duplicate_jobs WHERE id = ?").run(id);
  return { ok: true, job: { id } };
}

// ── The job's folder preferences ────────────────────────────────────────────

/** Replace the job's instructions wholesale, as the picker sends them. External
 *  libraries can't be cleared out — the files are not ours to remove — so a "clear"
 *  aimed at one is dropped rather than stored and ignored later. */
export function setJobFolderPreferences(
  id: string,
  userId: string,
  folders: JobFolderPreference[]
): JobOutcome<DuplicateJob> {
  const job = getJob(id);
  if (!job) return { ok: false, refused: "not_found" };
  if (!mayWork(job, userId)) return { ok: false, refused: "not_owner" };

  const known = new Map(job.libraries.map((library) => [library.libraryId, library]));

  db.transaction(() => {
    db.prepare("DELETE FROM duplicate_job_folder_preferences WHERE job_id = ?").run(id);
    const add = db.prepare(`
      INSERT INTO duplicate_job_folder_preferences (job_id, library_id, folder_path, preference, updated_by)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (job_id, library_id, folder_path) DO UPDATE
        SET preference = excluded.preference, updated_by = excluded.updated_by,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `);
    for (const folder of folders) {
      const library = known.get(folder.libraryId);
      if (!library) continue;
      if (folder.mode === "clear" && library.isProtected) continue;
      add.run(id, folder.libraryId, folder.folderPath, folder.mode, userId);
    }
    touch(id);
  })();

  return { ok: true, job: getJob(id)! };
}

/** The instruction that applies to a path within this job, most specific first —
 *  the same rule the global preferences use, so "keep everything in Photos except
 *  Photos/Unsorted" reads the way it is written. Inheritance is this function; it is
 *  never stored. */
export function jobPreferenceFor(
  preferences: JobFolderPreference[],
  libraryId: string,
  path: string
): FolderPreferenceMode | null {
  let best: JobFolderPreference | null = null;
  for (const folder of preferences) {
    if (folder.libraryId !== libraryId) continue;
    const covers = folder.folderPath === ""
      || path === folder.folderPath
      || path.startsWith(`${folder.folderPath}/`);
    if (!covers) continue;
    if (!best || folder.folderPath.length > best.folderPath.length) best = folder;
  }
  return best?.mode ?? null;
}
