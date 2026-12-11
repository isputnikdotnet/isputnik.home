import type Database from "better-sqlite3";

export const version = 99;

// Duplicate cleanup for managers (docs/library-ownership-duplicates-plan.md, part 3):
// one active cleanup per person, and one active check per Photo Inbox, instead of one
// active job per server. The rule moves into jobs.ts, which checks it in the transaction
// that creates a job; the old partial unique index would refuse a second person's job.
export function up(db: Database.Database): void {
  db.exec("DROP INDEX IF EXISTS idx_duplicate_jobs_active");
}
