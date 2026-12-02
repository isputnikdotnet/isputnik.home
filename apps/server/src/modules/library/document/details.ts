// A document's correspondent and note (the details panel, 2026-12-01).
//
// The correspondent is who a paper is from or to — a bank, a clinic, a tax
// office. One per document, kept by name like a tag (no list of its own to
// manage): typing a name someone already used picks theirs, and a name nobody
// uses any more is simply gone. Both live in the documents database, so they
// are encrypted with the rest and absent while documents are locked.
import { db } from "../../../db.js";
import { normalizeText } from "../shared/tagging.js";
import { NOT_ARCHIVED } from "./lifecycle.js";

export const MAX_CORRESPONDENT = 120;
export const MAX_NOTE = 4000;

/** A correspondent's name as stored: one run of spaces, trimmed. */
export function cleanCorrespondent(name: string): { name: string; key: string } | null {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, MAX_CORRESPONDENT);
  const key = normalizeText(clean);
  return key ? { name: clean, key } : null;
}

/** Set who a document is from, or (null / blank) nobody. A name already in use
 *  under the same key takes that spelling, so one bank stays one bank. */
export function setDocumentCorrespondent(itemId: string, name: string | null): void {
  const clean = name === null ? null : cleanCorrespondent(name);
  if (!clean) {
    db.prepare("DELETE FROM document_item_correspondent WHERE item_id = ?").run(itemId);
    return;
  }
  const existing = db.prepare("SELECT name FROM document_item_correspondent WHERE key = ? AND item_id != ? LIMIT 1")
    .get(clean.key, itemId) as { name: string } | undefined;
  db.prepare(`
    INSERT INTO document_item_correspondent (item_id, key, name) VALUES (?, ?, ?)
    ON CONFLICT(item_id) DO UPDATE SET key = excluded.key, name = excluded.name
  `).run(itemId, clean.key, existing?.name ?? clean.name);
}

/** How many documents in these libraries are from each correspondent, most first. */
export function documentCorrespondentCounts(libraryIds: string[]): { key: string; name: string; count: number }[] {
  if (libraryIds.length === 0) return [];
  return db.prepare(`
    SELECT document_item_correspondent.key AS key, MIN(document_item_correspondent.name) AS name, COUNT(*) AS count
    FROM document_item_correspondent
    JOIN library_items ON library_items.id = document_item_correspondent.item_id AND library_items.deleted_at IS NULL
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    WHERE library_items.library_id IN (${libraryIds.map(() => "?").join(", ")}) AND ${NOT_ARCHIVED}
    GROUP BY document_item_correspondent.key
    ORDER BY count DESC, name COLLATE NOCASE
  `).all(...libraryIds) as { key: string; name: string; count: number }[];
}

export function documentNote(itemId: string): string {
  return (db.prepare("SELECT body FROM document_notes WHERE item_id = ?").get(itemId) as { body: string } | undefined)?.body ?? "";
}

/** Set a document's note; blank removes it. */
export function setDocumentNote(itemId: string, body: string | null): void {
  const clean = (body ?? "").replace(/\r\n?/g, "\n").trim().slice(0, MAX_NOTE);
  if (clean === "") {
    db.prepare("DELETE FROM document_notes WHERE item_id = ?").run(itemId);
    return;
  }
  db.prepare(`
    INSERT INTO document_notes (item_id, body) VALUES (?, ?)
    ON CONFLICT(item_id) DO UPDATE SET body = excluded.body
  `).run(itemId, clean);
}
