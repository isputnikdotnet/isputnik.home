// Whether people may keep documents on their phones (docs/offline-documents-plan.md).
// On unless an administrator turned it off (owner, 2026-12-13: on by default).
import { db } from "../../../db.js";

export const OFFLINE_SETTING = "documents.offline";

export function offlineCopiesOn(): boolean {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(OFFLINE_SETTING) as { value: string } | undefined;
  return row?.value !== "off";
}

export function setOfflineCopies(on: boolean, userId: string): void {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(OFFLINE_SETTING, on ? "on" : "off", userId);
}
