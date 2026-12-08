import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { up } from "../src/db/migrations/097-photo-sync-stored-path.js";

describe("migration 97", () => {
  it("adds stored_path once, leaving receipts as they were", () => {
    const db = new Database(":memory:");
    try {
      db.exec("CREATE TABLE photo_sync_files (id TEXT PRIMARY KEY, item_id TEXT, intentionally_deleted_at TEXT)");
      db.exec("INSERT INTO photo_sync_files VALUES ('kept', NULL, '2026-11-05')");
      up(db);
      up(db);
      expect(db.prepare("SELECT intentionally_deleted_at, stored_path FROM photo_sync_files").get())
        .toEqual({ intentionally_deleted_at: "2026-11-05", stored_path: null });
    } finally {
      db.close();
    }
  });
});
