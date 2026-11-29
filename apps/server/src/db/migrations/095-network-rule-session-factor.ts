import type Database from "better-sqlite3";

// Groundwork for the documents library (docs/documents-plan.md, phase D0). Two
// columns on existing tables; a new install gets both from schema.sql.
//  - libraries.network_rule: 'anywhere' (every existing library, unchanged) or
//    'home' — the library answers only on the home network.
//  - sessions.mfa_at: when the session last passed a second factor. NULL for every
//    session that exists today: none of them recorded it, and guessing "yes" would
//    hand a step-up to sessions that never earned one.
export const version = 95;

function columnsOf(db: Database.Database, table: string): Set<string> {
  return new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
}

export function up(db: Database.Database): void {
  const libraries = columnsOf(db, "libraries");
  if (libraries.size > 0 && !libraries.has("network_rule")) {
    db.exec("ALTER TABLE libraries ADD COLUMN network_rule TEXT NOT NULL DEFAULT 'anywhere' CHECK (network_rule IN ('anywhere', 'home'))");
  }
  const sessions = columnsOf(db, "sessions");
  if (sessions.size > 0 && !sessions.has("mfa_at")) {
    db.exec("ALTER TABLE sessions ADD COLUMN mfa_at TEXT");
  }
}
