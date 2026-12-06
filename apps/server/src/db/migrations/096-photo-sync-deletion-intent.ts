import type Database from "better-sqlite3";

export const version = 96;

export function up(db: Database.Database): void {
  const columns = db.prepare("PRAGMA table_info(photo_sync_files)").all() as { name: string }[];
  if (columns.length === 0 || columns.some((column) => column.name === "intentionally_deleted_at")) return;
  db.exec("ALTER TABLE photo_sync_files ADD COLUMN intentionally_deleted_at TEXT");
  // Older versions used NULL item_id as the deletion record. Its original cause
  // is no longer recoverable, so retain that suppression on upgrade. Rows still
  // linked to scan tombstones are NOT intentional deletions and can recover.
  db.exec(`UPDATE photo_sync_files SET intentionally_deleted_at = received_at WHERE item_id IS NULL`);
}
