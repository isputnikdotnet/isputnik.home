// Category keywords for documents: what books have as keyword mappings
// (shared/tagging.ts, category_aliases), made for papers.
//
// A keyword belongs to one category and has a priority. When a document has no
// category yet and its title, correspondent or text holds a keyword, it gets
// that keyword's category; if several match, the highest priority wins, then the
// longer keyword. A category someone chose is never changed: keywords only fill
// an empty one. This runs when a document's text has been read and when a paper
// is filed from the tray; "Apply" on the categories page does it for the
// documents already there, as books' Re-match all does.
//
// Unlike a book's genre, a paper's text is long, so a keyword matches whole
// words: "tax" finds "tax return" but not "taxi". The keywords live in the
// documents database (encrypted, absent while locked): a bank's or a clinic's
// name says what papers a household has.
import { nanoid } from "nanoid";
import { db } from "../../../db.js";
import { normalizeText } from "../shared/tagging.js";
import { setDocumentCategory } from "./categories.js";
import { documentPagesText } from "./text/search.js";

export const MAX_KEYWORD = 80;

export class KeywordError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "KeywordError";
  }
}

/** Text as keywords see it: case, accents and punctuation gone, single spaces. */
export function wordForm(value: string): string {
  return normalizeText(value).replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}

export interface CategoryKeyword {
  id: string;
  categoryId: string;
  keyword: string;
  priority: number;
}

/** Every keyword whose category still exists, by category, then keyword. */
export function listCategoryKeywords(): CategoryKeyword[] {
  return (db.prepare(`
    SELECT document_category_keywords.id, document_category_keywords.category_id AS categoryId,
      document_category_keywords.keyword, document_category_keywords.priority
    FROM document_category_keywords
    JOIN document_categories ON document_categories.id = document_category_keywords.category_id
    ORDER BY document_categories.sort_order, document_category_keywords.priority DESC, document_category_keywords.keyword
  `).all() as CategoryKeyword[]);
}

/** Add keywords to a category. A keyword another category already has is refused,
 *  naming it; the rest of the batch is added. Returns what was added. */
export function addCategoryKeywords(categoryId: string, words: string[], priority: number): { added: string[]; taken: string[] } {
  if (!db.prepare("SELECT 1 FROM document_categories WHERE id = ?").get(categoryId)) throw new KeywordError("No such category.", 404);
  const added: string[] = [];
  const taken: string[] = [];
  // Strays of a category deleted while documents were locked would hold their words.
  db.prepare("DELETE FROM document_category_keywords WHERE category_id NOT IN (SELECT id FROM document_categories)").run();
  const insert = db.prepare("INSERT INTO document_category_keywords (id, category_id, keyword, priority) VALUES (?, ?, ?, ?) ON CONFLICT(keyword) DO NOTHING");
  db.transaction(() => {
    for (const raw of words) {
      const keyword = wordForm(raw).slice(0, MAX_KEYWORD).trim();
      if (!keyword || added.includes(keyword)) continue;
      if (insert.run(nanoid(12), categoryId, keyword, priority).changes === 1) added.push(keyword);
      else taken.push(keyword);
    }
  })();
  return { added, taken };
}

export function updateCategoryKeyword(id: string, change: { keyword?: string; priority?: number }): void {
  const row = db.prepare("SELECT id FROM document_category_keywords WHERE id = ?").get(id);
  if (!row) throw new KeywordError("No such keyword.", 404);
  if (change.keyword !== undefined) {
    const keyword = wordForm(change.keyword).slice(0, MAX_KEYWORD).trim();
    if (!keyword) throw new KeywordError("A keyword needs a word.");
    if (db.prepare("SELECT 1 FROM document_category_keywords WHERE keyword = ? AND id <> ?").get(keyword, id)) {
      throw new KeywordError(`"${keyword}" is already a keyword.`, 409);
    }
    db.prepare("UPDATE document_category_keywords SET keyword = ? WHERE id = ?").run(keyword, id);
  }
  if (change.priority !== undefined) db.prepare("UPDATE document_category_keywords SET priority = ? WHERE id = ?").run(change.priority, id);
}

export function deleteCategoryKeyword(id: string): boolean {
  return db.prepare("DELETE FROM document_category_keywords WHERE id = ?").run(id).changes === 1;
}

/** The category a document's words point to, or null. */
export function matchDocumentCategory(itemId: string, keywords = listCategoryKeywords()): string | null {
  if (keywords.length === 0) return null;
  const facts = db.prepare(`
    SELECT document_items.title, document_items.relative_path, document_item_correspondent.name AS correspondent
    FROM document_items
    LEFT JOIN document_item_correspondent ON document_item_correspondent.item_id = document_items.item_id
    WHERE document_items.item_id = ?
  `).get(itemId) as { title: string | null; relative_path: string; correspondent: string | null } | undefined;
  if (!facts) return null;
  const pages = documentPagesText(itemId).map((page) => page.text);
  const haystack = ` ${wordForm([facts.title ?? "", facts.relative_path.split("/").pop() ?? "", facts.correspondent ?? "", ...pages].join(" "))} `;
  let best: CategoryKeyword | null = null;
  for (const keyword of keywords) {
    if (!haystack.includes(` ${keyword.keyword} `)) continue;
    if (!best || keyword.priority > best.priority || (keyword.priority === best.priority && keyword.keyword.length > best.keyword.length)) best = keyword;
  }
  return best?.categoryId ?? null;
}

/** Give a document the category its words point to, if it has none. True when it did. */
export function categorizeIfEmpty(itemId: string, keywords = listCategoryKeywords()): boolean {
  if (db.prepare("SELECT 1 FROM document_item_category WHERE item_id = ?").get(itemId)) return false;
  const categoryId = matchDocumentCategory(itemId, keywords);
  if (!categoryId) return false;
  setDocumentCategory(itemId, categoryId);
  // Marked as the app's guess until someone saves a category (filing.ts).
  db.prepare("INSERT OR IGNORE INTO document_auto_filled (item_id, field) VALUES (?, 'category')").run(itemId);
  return true;
}

/** Fill the category of every document that has none and whose words point to
 *  one. Returns how many got one. */
export function applyKeywordsToUncategorized(): number {
  const keywords = listCategoryKeywords();
  if (keywords.length === 0) return 0;
  const ids = (db.prepare(`
    SELECT library_items.id FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    LEFT JOIN document_item_category ON document_item_category.item_id = library_items.id
    WHERE library_items.deleted_at IS NULL AND document_item_category.item_id IS NULL
  `).all() as { id: string }[]).map((row) => row.id);
  let categorized = 0;
  for (const id of ids) if (categorizeIfEmpty(id, keywords)) categorized += 1;
  return categorized;
}
