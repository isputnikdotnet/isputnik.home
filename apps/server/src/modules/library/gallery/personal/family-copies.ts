// Profile › My library › "Already in a family library": the photos in a member's
// personal library that are byte-for-byte copies of photos in a family library they
// can open, and a way for the owner to delete their copies.
//
// Why here and not in the cleanup wizard: a cleanup is an admin's tool and its
// results are seen by every admin, so it never reads a personal library
// (duplicates/jobs.ts, galleryLibraryOptions; docs/photo-sync-plan.md, decision 3).
// This check is the owner's own: it runs only for the signed-in member, compares
// their library only with libraries they can already open, answers only them, and
// deletes only from their library. The family copy is never touched, and nothing
// of the personal copy (tags, albums, people) is carried onto it — that would put
// personal data where others can see it.
//
// Matching is the cleanup's tier 1: the same byte size and the same SHA-256 digest
// (duplicates/items.ts). Only files whose size occurs on BOTH sides are ever read,
// and a digest already taken by a cleanup or an earlier check is reused for free.
import { db } from "../../../../db.js";
import { trashBook } from "../../shared/trash.js";
import { TrashError } from "../../shared/trash-settings.js";
import { resolveGalleryScopeLibraryIds } from "../catalog-scope.js";
import { hashCandidateRows, ID_CHUNK, type CandidateRow } from "../duplicates/items.js";
import { personalLibraryIdOf } from "./personal-libraries.js";
import type { LibraryRow } from "../../../../db/rows.js";

type User = { id: string; role: string };

/** The family libraries a member's copies are compared with: ordinary gallery libraries
 *  they can open. Not another personal library (they can't open one anyway), and not a
 *  system library — a photo in the Inbox has not been kept yet, and App files is what
 *  the app keeps for itself. */
export function familyCopyTargets(user: User): { id: string; name: string }[] {
  const reachable = new Set(resolveGalleryScopeLibraryIds(user));
  const rows = db.prepare(`
    SELECT id, name FROM libraries
    WHERE type = 'gallery' AND personal_user_id IS NULL AND role IS NULL
    ORDER BY name COLLATE NOCASE
  `).all() as Pick<LibraryRow, "id" | "name">[];
  return rows.filter((row) => reachable.has(row.id));
}

const LIVE = "li.deleted_at IS NULL AND li.status = 'ready'";
const KINDS = "gd.kind IN ('photo', 'video')";

function inList(ids: string[]): string {
  return ids.map(() => "?").join(",");
}

// Files on one side whose byte size occurs on the other — everything worth reading.
// `sideIds` and `otherIds` are library ids; the SQL is written here, never from a request.
function sizeMatchedRows(sideIds: string[], otherIds: string[], onlyItemIds?: string[]): CandidateRow[] {
  if (sideIds.length === 0 || otherIds.length === 0) return [];
  const only = onlyItemIds ? ` AND li.id IN (${inList(onlyItemIds)})` : "";
  return db.prepare(`
    SELECT gd.item_id, li.library_id, lib.source_path, gd.relative_path, gd.size, gd.content_hash, gd.content_hash_at
    FROM gallery_details gd
    JOIN library_items li ON li.id = gd.item_id AND ${LIVE}
    JOIN libraries lib ON lib.id = li.library_id
    WHERE li.library_id IN (${inList(sideIds)}) AND ${KINDS} AND gd.size IS NOT NULL AND gd.size > 0${only}
      AND gd.size IN (
        SELECT gd2.size FROM gallery_details gd2
        JOIN library_items li2 ON li2.id = gd2.item_id AND li2.deleted_at IS NULL AND li2.status = 'ready'
        WHERE li2.library_id IN (${inList(otherIds)}) AND gd2.kind IN ('photo', 'video') AND gd2.size IS NOT NULL
      )
    ORDER BY gd.size
  `).all(...sideIds, ...(onlyItemIds ?? []), ...otherIds) as CandidateRow[];
}

// A digest is current when it was taken of the file as last catalogued — the same
// test the cleanup's "would read" estimate uses (duplicates/items.ts).
const NEEDS_READING = "(gd.content_hash IS NULL OR gd.content_hash_at IS NOT gd.modified_at)";

function pendingCount(personalId: string, targetIds: string[]): number {
  if (targetIds.length === 0) return 0;
  const sizes = `
    SELECT gd2.size FROM gallery_details gd2
    JOIN library_items li2 ON li2.id = gd2.item_id AND li2.deleted_at IS NULL AND li2.status = 'ready'
    WHERE li2.library_id IN (${inList(targetIds)}) AND gd2.kind IN ('photo', 'video') AND gd2.size IS NOT NULL`;
  return (db.prepare(`
    SELECT COUNT(*) AS n FROM gallery_details gd
    JOIN library_items li ON li.id = gd.item_id AND ${LIVE}
    WHERE li.library_id = ? AND ${KINDS} AND gd.size > 0 AND gd.size IN (${sizes}) AND ${NEEDS_READING}
  `).get(personalId, ...targetIds) as { n: number }).n;
}

// ── The check: digests for both sides, one run per member at a time ─────────

interface CheckState {
  processed: number;
  total: number;
  startedAt: string;
}

const running = new Map<string, CheckState>();
const finished = new Map<string, { at: string; error: string | null }>();

/** Read the files that could match and bring their digests up to date. Resolves when
 *  done; the page polls the view meanwhile. */
export async function runFamilyCopyCheck(user: User): Promise<void> {
  const personalId = personalLibraryIdOf(user.id);
  if (!personalId || running.has(user.id)) return;
  const targetIds = familyCopyTargets(user).map((target) => target.id);
  const state: CheckState = { processed: 0, total: 0, startedAt: new Date().toISOString() };
  running.set(user.id, state);
  try {
    // Personal side first: it is the smaller one, and what the member is waiting on.
    const rows = [...sizeMatchedRows([personalId], targetIds), ...sizeMatchedRows(targetIds, [personalId])];
    state.total = rows.length;
    await hashCandidateRows(rows, (processed) => { state.processed = processed; });
    finished.set(user.id, { at: new Date().toISOString(), error: null });
  } catch (err) {
    finished.set(user.id, { at: new Date().toISOString(), error: err instanceof Error ? err.message : String(err) });
  } finally {
    running.delete(user.id);
  }
}

/** Start a check unless one is running. False when there is nothing to check. */
export function startFamilyCopyCheck(user: User): boolean {
  if (!personalLibraryIdOf(user.id)) return false;
  if (!running.has(user.id)) void runFamilyCopyCheck(user);
  return true;
}

// ── The answer ───────────────────────────────────────────────────────────────

export interface FamilyCopyMatch {
  itemId: string;
  libraryId: string;
  libraryName: string;
  relativePath: string;
}

export interface FamilyCopy {
  itemId: string;
  relativePath: string;
  kind: "photo" | "video";
  size: number;
  takenAt: string | null;
  coverUrl: string | null;
  /** Where the same file already is: one or more family libraries. */
  matches: FamilyCopyMatch[];
}

export interface FamilyCopiesView {
  libraryId: string;
  targets: { id: string; name: string }[];
  /** Personal photos with a copy in a family library — every page together. */
  total: number;
  totalBytes: number;
  /** Files that could match but whose digests are missing or out of date. */
  pending: number;
  checking: { processed: number; total: number; startedAt: string } | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  page: number;
  totalPages: number;
  copies: FamilyCopy[];
}

type MatchRow = {
  item_id: string;
  relative_path: string;
  kind: "photo" | "video";
  size: number;
  taken_at: string | null;
  cover_storage_key: string | null;
  match_id: string;
  match_library_id: string;
  match_library_name: string;
  match_path: string;
};

// Every (personal copy, family copy) pair with the same size and a digest on both
// sides. A digest goes NULL the moment the pass finds it stale, so a non-NULL one is
// one the last read vouched for.
function matchRows(personalId: string, targetIds: string[], onlyItemIds?: string[]): MatchRow[] {
  if (targetIds.length === 0) return [];
  const only = onlyItemIds ? ` AND li.id IN (${inList(onlyItemIds)})` : "";
  return db.prepare(`
    SELECT li.id AS item_id, gd.relative_path, gd.kind, gd.size, gd.taken_at,
           im.cover_storage_key,
           fli.id AS match_id, fli.library_id AS match_library_id, flib.name AS match_library_name,
           fgd.relative_path AS match_path
    FROM library_items li
    JOIN gallery_details gd ON gd.item_id = li.id
    LEFT JOIN item_metadata im ON im.item_id = li.id
    JOIN gallery_details fgd ON fgd.content_hash = gd.content_hash AND fgd.size = gd.size AND fgd.item_id <> gd.item_id
    JOIN library_items fli ON fli.id = fgd.item_id AND fli.deleted_at IS NULL AND fli.status = 'ready'
    JOIN libraries flib ON flib.id = fli.library_id
    WHERE li.library_id = ? AND ${LIVE} AND ${KINDS} AND gd.content_hash IS NOT NULL${only}
      AND fli.library_id IN (${inList(targetIds)})
    ORDER BY gd.relative_path COLLATE NOCASE, flib.name COLLATE NOCASE, fgd.relative_path COLLATE NOCASE
  `).all(personalId, ...(onlyItemIds ?? []), ...targetIds) as MatchRow[];
}

function group(rows: MatchRow[]): FamilyCopy[] {
  const byItem = new Map<string, FamilyCopy>();
  for (const row of rows) {
    let copy = byItem.get(row.item_id);
    if (!copy) {
      copy = {
        itemId: row.item_id,
        relativePath: row.relative_path,
        kind: row.kind,
        size: row.size,
        takenAt: row.taken_at,
        coverUrl: row.cover_storage_key ? `/api/library/covers/${row.cover_storage_key}` : null,
        matches: []
      };
      byItem.set(row.item_id, copy);
    }
    copy.matches.push({ itemId: row.match_id, libraryId: row.match_library_id, libraryName: row.match_library_name, relativePath: row.match_path });
  }
  return [...byItem.values()];
}

export const FAMILY_COPIES_PAGE_SIZE = 50;

/** What the page shows: null when the member has no live personal library. */
export function familyCopiesView(user: User, page = 1): FamilyCopiesView | null {
  const personalId = personalLibraryIdOf(user.id);
  if (!personalId) return null;
  const targets = familyCopyTargets(user);
  const targetIds = targets.map((target) => target.id);
  const copies = group(matchRows(personalId, targetIds));
  const totalPages = Math.max(1, Math.ceil(copies.length / FAMILY_COPIES_PAGE_SIZE));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const state = running.get(user.id);
  const last = finished.get(user.id);
  return {
    libraryId: personalId,
    targets,
    total: copies.length,
    totalBytes: copies.reduce((sum, copy) => sum + copy.size, 0),
    pending: pendingCount(personalId, targetIds),
    checking: state ? { ...state } : null,
    lastCheckedAt: last?.at ?? null,
    lastError: last?.error ?? null,
    page: current,
    totalPages,
    copies: copies.slice((current - 1) * FAMILY_COPIES_PAGE_SIZE, current * FAMILY_COPIES_PAGE_SIZE)
  };
}

// ── Deleting the member's copies ─────────────────────────────────────────────

export interface FamilyCopyDeleteCounts {
  /** Moved to the Recycle Bin. */
  done: number;
  /** No longer a copy: the family copy went, or either file changed since it was read. */
  notCopies: number;
  /** In a locked folder. */
  locked: number;
  /** Gone already. */
  missing: number;
  failed: number;
  error?: string;
}

/** Move the member's copies to the Recycle Bin — only items in their own personal
 *  library, and only after reading both sides again: a digest is trusted for the
 *  list, never for a delete. `itemIds` null means every copy found. */
export async function deleteFamilyCopies(user: User, itemIds: string[] | null): Promise<FamilyCopyDeleteCounts | null> {
  const personalId = personalLibraryIdOf(user.id);
  if (!personalId) return null;
  const targetIds = familyCopyTargets(user).map((target) => target.id);
  const counts: FamilyCopyDeleteCounts = { done: 0, notCopies: 0, locked: 0, missing: 0, failed: 0 };

  const wanted = itemIds ?? group(matchRows(personalId, targetIds)).map((copy) => copy.itemId);
  // Every family file whose size occurs in the personal library — read once, narrowed
  // per chunk to the sizes that chunk holds.
  const family = wanted.length === 0 ? [] : sizeMatchedRows(targetIds, [personalId]);
  for (let start = 0; start < wanted.length; start += ID_CHUNK) {
    const chunk = [...new Set(wanted.slice(start, start + ID_CHUNK))];
    // Re-read this chunk's files and every family file of the same size: one stat
    // each, a read only where the file changed since its digest was taken.
    const mine = sizeMatchedRows([personalId], targetIds, chunk);
    const sizes = new Set(mine.map((row) => row.size));
    const theirs = family.filter((row) => sizes.has(row.size));
    await hashCandidateRows([...mine, ...theirs]);
    const confirmed = new Set(group(matchRows(personalId, targetIds, chunk)).map((copy) => copy.itemId));

    for (const itemId of chunk) {
      const own = db.prepare("SELECT library_id, deleted_at FROM library_items WHERE id = ?").get(itemId) as { library_id: string; deleted_at: string | null } | undefined;
      // Someone else's item, or one that is not there: never said which.
      if (!own || own.library_id !== personalId || own.deleted_at) { counts.missing += 1; continue; }
      if (!confirmed.has(itemId)) { counts.notCopies += 1; continue; }
      try {
        trashBook(itemId, user.id, { source: "duplicate_cleanup" });
        counts.done += 1;
      } catch (err) {
        if (err instanceof TrashError && err.statusCode === 404) { counts.missing += 1; continue; }
        if (err instanceof TrashError && err.statusCode === 423) { counts.locked += 1; continue; }
        counts.failed += 1;
        if (!counts.error) counts.error = err instanceof Error ? err.message : "Could not move the file to the Recycle Bin.";
      }
    }
  }
  return counts;
}

/** Tests only. */
export function resetFamilyCopyState(): void {
  running.clear();
  finished.clear();
}
