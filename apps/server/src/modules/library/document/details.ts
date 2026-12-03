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

// ── Managing the names (Applications › Documents › Correspondents) ───────────
//
// Only over the libraries given: the caller passes those the person may edit,
// so a rename never reaches a document they could not have changed by hand,
// and the list names nobody from a library they cannot open. Archived documents
// count too: their correspondent is renamed with the rest.

const inLibraries = (libraryIds: string[]) =>
  `item_id IN (SELECT id FROM library_items WHERE deleted_at IS NULL AND library_id IN (${libraryIds.map(() => "?").join(", ")}))`;

/** Every correspondent on documents in these libraries, by name, with how many. */
export function correspondentsToManage(libraryIds: string[]): { key: string; name: string; documents: number }[] {
  if (libraryIds.length === 0) return [];
  return db.prepare(`
    SELECT key, MIN(name) AS name, COUNT(*) AS documents FROM document_item_correspondent
    WHERE ${inLibraries(libraryIds)}
    GROUP BY key ORDER BY name COLLATE NOCASE
  `).all(...libraryIds) as { key: string; name: string; documents: number }[];
}

/** Rename a correspondent on the documents of these libraries. Renaming to a name
 *  already in use merges the two: they become one, under the name given. Returns
 *  how many documents were renamed; 0 when the old name was on none. */
export function renameCorrespondent(fromKey: string, name: string, libraryIds: string[]): number {
  const clean = cleanCorrespondent(name);
  if (!clean || libraryIds.length === 0) return 0;
  return db.transaction(() => {
    const moved = db.prepare(`UPDATE document_item_correspondent SET key = ?, name = ? WHERE key = ? AND ${inLibraries(libraryIds)}`)
      .run(clean.key, clean.name, fromKey, ...libraryIds).changes;
    if (moved === 0) return 0;
    // One spelling for the result, the one just chosen.
    db.prepare(`UPDATE document_item_correspondent SET name = ? WHERE key = ? AND ${inLibraries(libraryIds)}`)
      .run(clean.name, clean.key, ...libraryIds);
    return moved;
  })();
}

/** Take a correspondent off the documents of these libraries. Returns how many. */
export function removeCorrespondent(key: string, libraryIds: string[]): number {
  if (libraryIds.length === 0) return 0;
  return db.prepare(`DELETE FROM document_item_correspondent WHERE key = ? AND ${inLibraries(libraryIds)}`).run(key, ...libraryIds).changes;
}
