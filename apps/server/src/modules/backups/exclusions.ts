// What a backup deliberately leaves out, said by the module that owns it.
//
// A backup is the whole database and, when full, the whole thumbnail store, and
// an administrator may download it. Most of that is what a backup is for. Some of
// it is not the administrator's to carry away: the text and the page pictures of
// a member's PERSONAL documents (docs/documents-plan.md, decision of 2026-11-28)
// are derived from files only that member may open, and can be made again from
// those files after a restore. Their owner registers an exclusion here; this
// module knows nothing about what or why.
//
// Imports nothing but the database driver's types, so any module may depend on it.
import type Database from "better-sqlite3";

export interface BackupExclusion {
  /** Shown in the activity log when it removed something: "the text of personal documents". */
  what: string;
  /** Remove rows from the backup's COPY of the database (never the live one).
   *  Returns how many rows went; the copy is compacted afterwards when any did,
   *  so nothing lingers in its free pages. */
  scrubDatabase?(copy: Database.Database): number;
  /** Remove rows from the backup's copy of the DOCUMENTS database, when that
   *  copy is not encrypted (an encrypted one is ciphertext and is left whole).
   *  Returns how many rows went. */
  scrubDocuments?(copy: Database.Database): number;
  /** Top-level folders of the thumbnail store a full backup must not take. */
  thumbnailBuckets?(): string[];
}

const exclusions: BackupExclusion[] = [];

/** Register (or replace, by `what` — a test may boot a plugin twice). */
export function registerBackupExclusion(exclusion: BackupExclusion): void {
  const at = exclusions.findIndex((entry) => entry.what === exclusion.what);
  if (at >= 0) exclusions[at] = exclusion;
  else exclusions.push(exclusion);
}

export function backupExclusions(): readonly BackupExclusion[] {
  return exclusions;
}

/** Every thumbnail bucket any exclusion names. */
export function excludedThumbnailBuckets(): Set<string> {
  const buckets = new Set<string>();
  for (const exclusion of exclusions) {
    for (const bucket of exclusion.thumbnailBuckets?.() ?? []) buckets.add(bucket);
  }
  return buckets;
}
