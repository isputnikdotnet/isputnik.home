// A document's tags (docs/documents-plan.md, E3). The same free-form tags the
// rest of the app has, but kept in the documents database rather than in the
// shared `tags` / `taggables` tables: which papers a household has is told by
// tag names like "passport" or "tax 2024" as surely as by titles, so they are
// encrypted with the rest and are gone while documents are locked.
//
// A tag is its name; `key` is the name normalised (one "Tax", however it was
// typed). The shared Tags pages add these to the tags of everything else by key
// (modules/library/tags.ts), so a tag used on a photo and on a document is one
// tag there.
import { db } from "../../../db.js";
import { normalizeText } from "../shared/tagging.js";
import { documentsLocked } from "./sealed/library.js";

/** The tags of each of these documents, by name, in alphabetical order. */
export function documentTagsByIds(itemIds: string[]): Map<string, string[]> {
  const byItem = new Map<string, string[]>();
  for (let start = 0; start < itemIds.length; start += 500) {
    const batch = itemIds.slice(start, start + 500);
    const rows = db.prepare(`
      SELECT item_id, name FROM document_tags
      WHERE item_id IN (${batch.map(() => "?").join(", ")})
      ORDER BY name COLLATE NOCASE
    `).all(...batch) as { item_id: string; name: string }[];
    for (const row of rows) byItem.set(row.item_id, [...(byItem.get(row.item_id) ?? []), row.name]);
  }
  return byItem;
}

export function documentTags(itemId: string): string[] {
  return documentTagsByIds([itemId]).get(itemId) ?? [];
}

/** Replace a document's tags with these names. */
export function setDocumentTags(itemId: string, names: string[]): void {
  const wanted = new Map<string, string>();
  for (const raw of names) {
    const name = raw.replace(/\s+/g, " ").trim();
    const key = normalizeText(name);
    if (key && !wanted.has(key)) wanted.set(key, name);
  }
  db.transaction(() => {
    db.prepare("DELETE FROM document_tags WHERE item_id = ?").run(itemId);
    const insert = db.prepare("INSERT INTO document_tags (item_id, key, name) VALUES (?, ?, ?)");
    for (const [key, name] of wanted) insert.run(itemId, key, name);
  })();
}

/** How many documents in these libraries wear each tag, most used first. */
export function documentTagCounts(libraryIds: string[]): { key: string; name: string; count: number }[] {
  if (libraryIds.length === 0) return [];
  return db.prepare(`
    SELECT document_tags.key AS key, MIN(document_tags.name) AS name, COUNT(*) AS count
    FROM document_tags
    JOIN library_items ON library_items.id = document_tags.item_id AND library_items.deleted_at IS NULL
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    WHERE library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
    GROUP BY document_tags.key
    ORDER BY count DESC, name COLLATE NOCASE
  `).all(...libraryIds) as { key: string; name: string; count: number }[];
}

/** The documents in these libraries that wear a tag, for its page. */
export function documentsWithTag(key: string, libraryIds: string[]): { id: string; title: string; documentDate: string | null; libraryName: string }[] {
  if (libraryIds.length === 0) return [];
  return db.prepare(`
    SELECT library_items.id AS id, COALESCE(document_items.title, document_items.relative_path) AS title,
           document_items.document_date AS documentDate, libraries.name AS libraryName
    FROM document_tags
    JOIN library_items ON library_items.id = document_tags.item_id AND library_items.deleted_at IS NULL
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    JOIN libraries ON libraries.id = library_items.library_id
    WHERE document_tags.key = ? AND library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
    ORDER BY title COLLATE NOCASE
  `).all(key, ...libraryIds) as { id: string; title: string; documentDate: string | null; libraryName: string }[];
}

/** The name a tag is written with on documents, or null when none wears it. */
export function documentTagName(key: string): string | null {
  return (db.prepare("SELECT name FROM document_tags WHERE key = ? LIMIT 1").get(key) as { name: string } | undefined)?.name ?? null;
}

// ── A tag renamed or merged on the admin Tags page ───────────────────────────

// The admin page renames a tag of the shared table. A document wearing the tag
// of the same key wears the same tag, so the new name (and, in a merge, the new
// key) must reach it here too, or the Tags pages would show the old tag again,
// worn by documents only.
//
// While documents are locked the real table cannot be reached: the rename is
// written down and applied at the next unlock. What is written down is the old
// key, the new key and the new name of a SHARED tag, all of which the main
// database already holds in the clear (the tags table, the activity log), so
// the list says nothing about documents that was not there before.
const PENDING_KEY = "documents.tag_renames_pending";
interface PendingRename { from: string; to: string; name: string }

function pendingRenames(): PendingRename[] {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(PENDING_KEY) as { value: string } | undefined;
  if (!row) return [];
  try {
    const list = JSON.parse(row.value) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter((entry): entry is PendingRename =>
      typeof entry === "object" && entry !== null
      && typeof (entry as PendingRename).from === "string"
      && typeof (entry as PendingRename).to === "string"
      && typeof (entry as PendingRename).name === "string");
  } catch {
    return [];
  }
}

function applyRename(fromKey: string, toKey: string, name: string): void {
  if (fromKey !== toKey) {
    // A document that wears both keeps one: the row it already has under the
    // new key stands, and the old one goes.
    db.prepare("INSERT OR IGNORE INTO document_tags (item_id, key, name) SELECT item_id, ?, ? FROM document_tags WHERE key = ?").run(toKey, name, fromKey);
    db.prepare("DELETE FROM document_tags WHERE key = ?").run(fromKey);
  }
  // One spelling for the tag, the one just chosen.
  db.prepare("UPDATE document_tags SET name = ? WHERE key = ? AND name <> ?").run(name, toKey, name);
}

/** A shared tag was renamed, or merged into another: do the same on every
 *  document that wears it. Keys are normalised names. Safe inside a transaction
 *  of the caller's. Locked, it is kept for the next unlock. */
export function renameDocumentTag(fromKey: string, toKey: string, name: string): void {
  if (!fromKey || !toKey) return;
  if (!documentsLocked()) {
    applyRename(fromKey, toKey, name);
    return;
  }
  const list = [...pendingRenames(), { from: fromKey, to: toKey, name }];
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(PENDING_KEY, JSON.stringify(list));
}

/** Apply the renames that waited for an unlock, in the order they were made.
 *  Does nothing while locked. Returns how many were applied. */
export function applyPendingDocumentTagRenames(): number {
  if (documentsLocked()) return 0;
  const list = pendingRenames();
  if (list.length === 0) return 0;
  db.transaction(() => {
    for (const rename of list) applyRename(rename.from, rename.to, rename.name);
    db.prepare("DELETE FROM app_settings WHERE key = ?").run(PENDING_KEY);
  })();
  return list.length;
}
