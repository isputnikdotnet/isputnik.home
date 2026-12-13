// Finding a document by what it says (docs/documents-plan.md, phase D2): the
// app's first full-text search, over the `document_text` index.
//
// What a person types becomes an FTS5 query here and nowhere else, so nothing
// they type is ever FTS syntax: each word is quoted, and a quote inside it is
// doubled. A word of the query is a PREFIX of the words it finds, because
// unicode61 has no stemmer and Russian changes a word's ending with its case:
// "договор" must find "договора" and "договором". A longer Cyrillic word also
// loses its ending first, so "аренда" finds "аренды".
import { db } from "../../../../db.js";
import { storeFingerprint } from "../duplicates/store.js";

/** Words of a query worth searching for: letters and digits, two or more. */
function words(query: string): string[] {
  return (query.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]{2,}/gu) ?? []).slice(0, 12);
}

const CYRILLIC = /^[Ѐ-ӿ]+$/;
// Case and number endings, longest first; then a single final vowel, й or ь.
const ENDINGS = ["ями", "ами", "ого", "его", "ому", "ему", "ыми", "ими", "ом", "ем", "ам", "ям", "ах", "ях", "ов", "ев", "ей", "ой", "ый", "ий", "ая", "яя", "ое", "ее", "ые", "ие", "ую", "юю"];
const LAST_VOWEL = /[аеёиоуыэюяйь]$/;

/** The part of a word that stays the same through its forms: a Cyrillic word of
 *  five letters or more without its ending, never shorter than four letters. Not
 *  a linguist's stemmer: it only has to make "договором" and "договора" begin
 *  the same way, and a prefix search does the rest. */
export function stem(word: string): string {
  if (!CYRILLIC.test(word) || word.length < 5) return word;
  for (const ending of ENDINGS) {
    if (word.endsWith(ending) && word.length - ending.length >= 4) return word.slice(0, -ending.length);
  }
  return LAST_VOWEL.test(word) ? word.slice(0, -1) : word;
}

/** The FTS5 query for what a person typed, or null when there is nothing to
 *  search for. Every word must be found (in any order, anywhere on the page). */
export function ftsQuery(query: string): string | null {
  const terms = words(query).map((word) => `"${stem(word).replace(/"/g, '""')}"*`);
  return terms.length > 0 ? terms.join(" AND ") : null;
}

export interface TextMatch {
  itemId: string;
  /** The page the best match is on. */
  page: number;
  /** A few words around the match, the match itself between ‹ and ›. */
  snippet: string;
}

/** The documents whose text matches, with the best page of each.
 *  `libraryIds` is what the asker may open — the caller has already resolved it,
 *  network rule included; a page of any other library is never looked at. */
export function searchDocumentText(query: string, libraryIds: string[]): Map<string, TextMatch> {
  const match = ftsQuery(query);
  const found = new Map<string, TextMatch>();
  if (!match || libraryIds.length === 0) return found;
  const rows = db.prepare(`
    SELECT document_text.item_id AS item_id, document_text.page AS page,
           snippet(document_text, 0, '‹', '›', ' … ', 14) AS snippet
    FROM document_text
    JOIN library_items ON library_items.id = document_text.item_id AND library_items.deleted_at IS NULL
    WHERE document_text MATCH ?
      AND library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
    ORDER BY bm25(document_text)
    LIMIT 2000
  `).all(match, ...libraryIds) as { item_id: string; page: number; snippet: string }[];
  for (const row of rows) {
    // Best first, so the first page seen for a document is its best.
    if (!found.has(row.item_id)) found.set(row.item_id, { itemId: row.item_id, page: Number(row.page), snippet: row.snippet.replace(/\s+/g, " ").trim() });
  }
  return found;
}

/** Replace everything stored for one document's pages. */
export function storeDocumentPages(itemId: string, pages: { page: number; source: "layer" | "ocr"; text: string }[]): void {
  db.prepare("DELETE FROM document_text WHERE item_id = ?").run(itemId);
  db.prepare("DELETE FROM document_pages WHERE item_id = ?").run(itemId);
  const page = db.prepare("INSERT INTO document_pages (item_id, page, source, chars) VALUES (?, ?, ?, ?)");
  const text = db.prepare("INSERT INTO document_text (body, item_id, page) VALUES (?, ?, ?)");
  for (const entry of pages) {
    page.run(itemId, entry.page, entry.source, entry.text.length);
    if (entry.text.trim() !== "") text.run(entry.text, itemId, entry.page);
  }
  // What it says, as a fingerprint, to find two scans of one paper (duplicates/).
  storeFingerprint(itemId, [...pages].sort((a, b) => a.page - b.page).map((entry) => entry.text).join("\n"));
}

/** One document's text, page by page, for whoever may open it. */
export function documentPagesText(itemId: string): { page: number; source: "layer" | "ocr"; text: string }[] {
  return db.prepare(`
    SELECT document_pages.page AS page, document_pages.source AS source,
           COALESCE((SELECT body FROM document_text WHERE document_text.item_id = document_pages.item_id AND document_text.page = document_pages.page), '') AS text
    FROM document_pages WHERE document_pages.item_id = ? ORDER BY document_pages.page
  `).all(itemId) as { page: number; source: "layer" | "ocr"; text: string }[];
}

/** Remove the text of documents that are gone, or all of one library's. */
export function forgetDocumentText(libraryId?: string): number {
  if (libraryId) {
    return db.prepare("DELETE FROM document_text WHERE item_id IN (SELECT id FROM library_items WHERE library_id = ?)").run(libraryId).changes;
  }
  return db.prepare("DELETE FROM document_text WHERE item_id NOT IN (SELECT id FROM library_items)").run().changes;
}
