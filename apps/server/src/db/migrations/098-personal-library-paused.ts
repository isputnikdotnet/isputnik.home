import type Database from "better-sqlite3";

export const version = 98;

// An admin may pause a member's personal library (owner, 2026-12-10): the library and
// its files stay, the member can't open it and their phones are refused until it is
// turned on again. Set while paused, cleared when turned back on.
export function up(db: Database.Database): void {
  const columns = db.prepare("PRAGMA table_info(libraries)").all() as { name: string }[];
  if (columns.length === 0 || columns.some((column) => column.name === "personal_paused_at")) return;
  db.exec("ALTER TABLE libraries ADD COLUMN personal_paused_at TEXT");
}
