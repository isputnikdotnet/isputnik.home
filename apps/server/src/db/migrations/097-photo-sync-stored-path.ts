import type Database from "better-sqlite3";

export const version = 97;

// Where an upload the scanner could not catalogue was put, so the next PUT of the
// same bytes finds that file instead of storing a second copy (sync/put.ts).
export function up(db: Database.Database): void {
  const columns = db.prepare("PRAGMA table_info(photo_sync_files)").all() as { name: string }[];
  if (columns.length === 0 || columns.some((column) => column.name === "stored_path")) return;
  db.exec("ALTER TABLE photo_sync_files ADD COLUMN stored_path TEXT");
}
