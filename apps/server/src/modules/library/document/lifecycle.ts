// A document's lifecycle, phase L1 (docs/documents-plan.md, "Document
// lifecycle"): the date it stops being valid, and archiving.
//
// Expiry never deletes anything. Archiving is a flag: the document stays in its
// library, with its permissions and encryption, and only leaves the everyday
// views. Both live in the documents database (`document_lifecycle`), because
// "a passport that expires in May" says what papers a household has; and
// reminders are worked out when someone looks, never stored as messages, so no
// title reaches the main database.
import { db, logActivity } from "../../../db.js";
import { documentsLocked } from "./sealed/library.js";

/** "Expiring soon" means valid until within this many days from today. */
export const EXPIRING_DAYS = 60;

export type DocumentStatus = "active" | "expiring" | "expired" | "archived";
export const DOCUMENT_STATUSES: DocumentStatus[] = ["active", "expiring", "expired", "archived"];

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Today on the server's clock (its TZ), as the paper would write it. */
export function today(now = new Date()): string {
  return ymd(now);
}

/** The last day that still counts as "expiring soon". */
export function soonUntil(now = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + EXPIRING_DAYS);
  return ymd(date);
}

/** SQL for one status, over a query that LEFT JOINs document_lifecycle. Takes
 *  its dates as parameters, returned beside it. */
export function statusCondition(status: DocumentStatus, now = new Date()): { sql: string; params: string[] } {
  switch (status) {
    case "active": return { sql: "document_lifecycle.archived_at IS NULL", params: [] };
    case "archived": return { sql: "document_lifecycle.archived_at IS NOT NULL", params: [] };
    case "expired": return { sql: "(document_lifecycle.archived_at IS NULL AND document_lifecycle.expires_on < ?)", params: [today(now)] };
    case "expiring": return {
      sql: "(document_lifecycle.archived_at IS NULL AND document_lifecycle.expires_on >= ? AND document_lifecycle.expires_on <= ?)",
      params: [today(now), soonUntil(now)]
    };
  }
}

/** For a query that does not join document_lifecycle: "this document is not archived". */
export const NOT_ARCHIVED = `NOT EXISTS (
  SELECT 1 FROM document_lifecycle AS archived_doc
  WHERE archived_doc.item_id = library_items.id AND archived_doc.archived_at IS NOT NULL
)`;

function ensureRow(itemId: string): void {
  db.prepare("INSERT OR IGNORE INTO document_lifecycle (item_id) VALUES (?)").run(itemId);
}

/** Set when a document stops being valid (null: never), and whether it is then
 *  archived by itself. Clearing the date turns automatic archiving off too. */
export function setDocumentExpiry(itemId: string, expiresOn: string | null | undefined, autoArchive: boolean | undefined): void {
  ensureRow(itemId);
  if (expiresOn !== undefined) {
    db.prepare("UPDATE document_lifecycle SET expires_on = ? WHERE item_id = ?").run(expiresOn, itemId);
    if (expiresOn === null) db.prepare("UPDATE document_lifecycle SET auto_archive = 0 WHERE item_id = ?").run(itemId);
  }
  if (autoArchive !== undefined) {
    db.prepare("UPDATE document_lifecycle SET auto_archive = ? WHERE item_id = ? AND (expires_on IS NOT NULL OR ? = 0)")
      .run(autoArchive ? 1 : 0, itemId, autoArchive ? 1 : 0);
  }
}

/** Archive a document, or bring it back. `by` is the person; null when a rule did it. */
export function setDocumentArchived(itemId: string, archived: boolean, by: string | null): void {
  ensureRow(itemId);
  if (archived) {
    db.prepare("UPDATE document_lifecycle SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), archived_by = ? WHERE item_id = ? AND archived_at IS NULL")
      .run(by, itemId);
  } else {
    db.prepare("UPDATE document_lifecycle SET archived_at = NULL, archived_by = NULL WHERE item_id = ?").run(itemId);
  }
}

/** How many documents in these libraries need looking at: expiring soon, and
 *  already expired. Archived ones are left alone. */
export function documentsDue(libraryIds: string[], now = new Date()): { expiring: number; expired: number } {
  if (libraryIds.length === 0) return { expiring: 0, expired: 0 };
  const row = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN document_lifecycle.expires_on < ? THEN 1 ELSE 0 END), 0) AS expired,
      COALESCE(SUM(CASE WHEN document_lifecycle.expires_on >= ? AND document_lifecycle.expires_on <= ? THEN 1 ELSE 0 END), 0) AS expiring
    FROM document_lifecycle
    JOIN library_items ON library_items.id = document_lifecycle.item_id AND library_items.deleted_at IS NULL
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    WHERE document_lifecycle.archived_at IS NULL AND document_lifecycle.expires_on IS NOT NULL
      AND library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
  `).get(today(now), today(now), soonUntil(now), ...libraryIds) as { expiring: number; expired: number };
  return { expiring: row.expiring, expired: row.expired };
}

/** The daily lifecycle run: archive what has expired and was set to archive by
 *  itself. Locked, it finds nothing and does nothing; it runs again at unlock.
 *  Safe to run twice. */
export function runDocumentLifecycle(now = new Date()): { archived: number; locked: boolean } {
  if (documentsLocked()) return { archived: 0, locked: true };
  const due = db.prepare(`
    SELECT document_lifecycle.item_id AS id
    FROM document_lifecycle
    JOIN library_items ON library_items.id = document_lifecycle.item_id AND library_items.deleted_at IS NULL
    WHERE document_lifecycle.auto_archive = 1 AND document_lifecycle.archived_at IS NULL
      AND document_lifecycle.expires_on IS NOT NULL AND document_lifecycle.expires_on < ?
  `).all(today(now)) as { id: string }[];
  let archived = 0;
  for (const doc of due) {
    // Checked again, one by one: someone may have restored it since the list was read.
    const changed = db.prepare(`
      UPDATE document_lifecycle SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), archived_by = NULL
      WHERE item_id = ? AND archived_at IS NULL AND auto_archive = 1 AND expires_on < ?
    `).run(doc.id, today(now)).changes;
    if (changed === 0) continue;
    archived += 1;
    // What happened, never what it was (R6).
    logActivity({
      event: "library.document.archived",
      targetType: "document",
      targetId: doc.id,
      detail: "Archived a document automatically when it expired."
    });
  }
  return { archived, locked: false };
}
