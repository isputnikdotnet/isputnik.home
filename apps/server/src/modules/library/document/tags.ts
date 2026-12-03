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
import { NOT_ARCHIVED } from "./lifecycle.js";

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
    WHERE library_items.library_id IN (${libraryIds.map(() => "?").join(", ")}) AND ${NOT_ARCHIVED}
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
    WHERE document_tags.key = ? AND library_items.library_id IN (${libraryIds.map(() => "?").join(", ")}) AND ${NOT_ARCHIVED}
    ORDER BY title COLLATE NOCASE
  `).all(key, ...libraryIds) as { id: string; title: string; documentDate: string | null; libraryName: string }[];
}

/** Every tag key some document wears. Only while documents are open: locked,
 *  the stand-in database has no tags and this is empty. */
export function documentTagKeys(): Set<string> {
  return new Set((db.prepare("SELECT DISTINCT key FROM document_tags").all() as { key: string }[]).map((row) => row.key));
}

/** The name a tag is written with on documents, or null when none wears it. */
export function documentTagName(key: string): string | null {
  return (db.prepare("SELECT name FROM document_tags WHERE key = ? LIMIT 1").get(key) as { name: string } | undefined)?.name ?? null;
}

// ── A tag renamed, merged or deleted on the admin Tags page ──────────────────

// The admin page changes a tag of the shared table. A document wearing the tag
// of the same key wears the same tag, so the change must reach it here too:
// otherwise a renamed tag shows again under its old name, worn by documents
// only, and a deleted one is not gone.
//
// While documents are locked the real table cannot be reached: the change is
// written down and applied at the next unlock, in the order it was made. What
// is written down is the old key, the new key and the new name of a SHARED tag,
// or the key of one deleted — all of which the main database already holds in
// the clear (the tags table, the activity log), so the list says nothing about
// documents that was not there before.
const PENDING_KEY = "documents.tag_renames_pending";
type PendingChange = { from: string; to: string; name: string } | { deleted: string };

function isPendingChange(entry: unknown): entry is PendingChange {
  if (typeof entry !== "object" || entry === null) return false;
  const change = entry as Record<string, unknown>;
  if ("deleted" in change) return typeof change.deleted === "string";
  return typeof change.from === "string" && typeof change.to === "string" && typeof change.name === "string";
}

function pendingChanges(): PendingChange[] {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(PENDING_KEY) as { value: string } | undefined;
  if (!row) return [];
  try {
    const list = JSON.parse(row.value) as unknown;
    return Array.isArray(list) ? list.filter(isPendingChange) : [];
  } catch {
    return [];
  }
}

function applyChange(change: PendingChange): void {
  if ("deleted" in change) {
    db.prepare("DELETE FROM document_tags WHERE key = ?").run(change.deleted);
    return;
  }
  const { from, to, name } = change;
  if (from !== to) {
    // A document that wears both keeps one: the row it already has under the
    // new key stands, and the old one goes.
    db.prepare("INSERT OR IGNORE INTO document_tags (item_id, key, name) SELECT item_id, ?, ? FROM document_tags WHERE key = ?").run(to, name, from);
    db.prepare("DELETE FROM document_tags WHERE key = ?").run(from);
  }
  // One spelling for the tag, the one just chosen.
  db.prepare("UPDATE document_tags SET name = ? WHERE key = ? AND name <> ?").run(name, to, name);
}

/** Apply now, or keep for the next unlock. Safe inside a caller's transaction. */
function changeDocumentTags(change: PendingChange): void {
  if (!documentsLocked()) {
    applyChange(change);
    return;
  }
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(PENDING_KEY, JSON.stringify([...pendingChanges(), change]));
}

/** A shared tag was renamed, or merged into another: do the same on every
 *  document that wears it. Keys are normalised names. */
export function renameDocumentTag(fromKey: string, toKey: string, name: string): void {
  if (fromKey && toKey) changeDocumentTags({ from: fromKey, to: toKey, name });
}

/** A shared tag was deleted: take it off every document that wears it. */
export function deleteDocumentTag(key: string): void {
  if (key) changeDocumentTags({ deleted: key });
}

/** Apply the changes that waited for an unlock, in the order they were made.
 *  Does nothing while locked. Returns how many were applied. */
export function applyPendingDocumentTagChanges(): number {
  if (documentsLocked()) return 0;
  const list = pendingChanges();
  if (list.length === 0) return 0;
  db.transaction(() => {
    for (const change of list) applyChange(change);
    db.prepare("DELETE FROM app_settings WHERE key = ?").run(PENDING_KEY);
  })();
  return list.length;
}

/** Put these tags on a document, keeping the ones it has. Returns whether any was new. */
export function addDocumentTags(itemId: string, names: string[]): boolean {
  const insert = db.prepare("INSERT OR IGNORE INTO document_tags (item_id, key, name) VALUES (?, ?, ?)");
  let added = false;
  for (const raw of names) {
    const name = raw.replace(/\s+/g, " ").trim();
    const key = normalizeText(name);
    if (key && insert.run(itemId, key, name).changes === 1) added = true;
  }
  return added;
}

/** Take these tags off a document, by name however it was typed. Returns whether any was there. */
export function removeDocumentTags(itemId: string, names: string[]): boolean {
  const remove = db.prepare("DELETE FROM document_tags WHERE item_id = ? AND key = ?");
  let removed = false;
  for (const raw of names) {
    const key = normalizeText(raw.replace(/\s+/g, " ").trim());
    if (key && remove.run(itemId, key).changes > 0) removed = true;
  }
  return removed;
}

/** The tags these documents wear and on how many of them: what the bulk tag
 *  editor opens on (shared/tags/BulkTagEditor, the shape of itemTagCounts). */
export function documentTagCountsFor(itemIds: string[]): { items: number; tags: { name: string; count: number }[] } {
  const counts = new Map<string, { name: string; count: number }>();
  for (let start = 0; start < itemIds.length; start += 500) {
    const batch = itemIds.slice(start, start + 500);
    const rows = db.prepare(`
      SELECT key, MIN(name) AS name, COUNT(DISTINCT item_id) AS count FROM document_tags
      WHERE item_id IN (${batch.map(() => "?").join(", ")})
      GROUP BY key
    `).all(...batch) as { key: string; name: string; count: number }[];
    for (const row of rows) {
      const seen = counts.get(row.key);
      counts.set(row.key, { name: seen?.name ?? row.name, count: (seen?.count ?? 0) + row.count });
    }
  }
  return {
    items: itemIds.length,
    tags: [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  };
}
