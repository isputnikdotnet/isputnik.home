import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { up } from "../src/db/migrations/096-photo-sync-deletion-intent.js";

describe("migration 96", () => {
  it("preserves legacy deletion receipts without suppressing missing items or later failed indexing", () => {
    const db = new Database(":memory:");
    try {
      db.exec(`CREATE TABLE photo_sync_files (id TEXT PRIMARY KEY, item_id TEXT, received_at TEXT NOT NULL);
        INSERT INTO photo_sync_files VALUES ('legacy', NULL, '2026-11-05'), ('missing', 'missing-item', '2026-11-06');`);
      up(db);
      expect(db.prepare("SELECT id, intentionally_deleted_at FROM photo_sync_files ORDER BY id").all()).toEqual([
        { id: "legacy", intentionally_deleted_at: "2026-11-05" },
        { id: "missing", intentionally_deleted_at: null }
      ]);
      db.exec("INSERT INTO photo_sync_files (id, item_id, received_at) VALUES ('unindexed', NULL, '2026-12-05')");
      up(db);
      expect(db.prepare("SELECT intentionally_deleted_at FROM photo_sync_files WHERE id = 'unindexed'").get())
        .toEqual({ intentionally_deleted_at: null });
    } finally {
      db.close();
    }
  });
});
