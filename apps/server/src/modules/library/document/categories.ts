// Document categories: what kind of paper a document is (Taxes, Medical, House).
// One per document, from a list an administrator keeps — the same shape a book's
// primary category has, in a list of its own (schema.sql says why). Free-form tags
// are the shared tag system's (shared/tagging.ts), entity type 'library_item'.
import { nanoid } from "nanoid";
import { db } from "../../../db.js";
import { normalizeText } from "../shared/tagging.js";
import type { DocumentCategoryRow } from "../../../db/rows.js";

export class CategoryError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "CategoryError";
  }
}

export interface DocumentCategory {
  id: string;
  name: string;
  sortOrder: number;
  /** A key from the web app's category icon set; null: the default. */
  icon: string | null;
}

/** What an icon key looks like (lucide names, kebab-case). Unknown keys draw the default. */
export const ICON_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The starters' icons, by key. */
const STARTER_ICONS: Record<string, string> = {
  identity: "id-card", taxes: "landmark", banking: "piggy-bank", insurance: "shield",
  medical: "stethoscope", house: "house", car: "car", work: "briefcase",
  education: "graduation-cap", legal: "scale", "receipts and warranties": "receipt", other: "folder"
};

/** What a new install starts with. An administrator renames, removes and adds;
 *  nothing here is special once it exists. */
const STARTERS = [
  "Identity", "Taxes", "Banking", "Insurance", "Medical", "House", "Car",
  "Work", "Education", "Legal", "Receipts and warranties", "Other"
];

/** Give an install with no categories the starter list. Runs once when the module
 *  starts; an administrator who empties the list on purpose is not second-guessed,
 *  because the marker below says the list was seeded before. */
export function seedDocumentCategories(): void {
  const seeded = db.prepare("SELECT 1 FROM app_settings WHERE key = 'documents.categories_seeded'").get();
  if (seeded) { seedCategoryIcons(); return; }
  db.transaction(() => {
    const any = db.prepare("SELECT 1 FROM document_categories LIMIT 1").get();
    if (!any) {
      const insert = db.prepare("INSERT INTO document_categories (id, key, name, sort_order) VALUES (?, ?, ?, ?)");
      STARTERS.forEach((name, index) => insert.run(nanoid(12), normalizeText(name), name, (index + 1) * 10));
    }
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('documents.categories_seeded', '1')").run();
  })();
  seedCategoryIcons();
}

/** Give the starters still called by their starter names an icon, once — also on
 *  installs seeded before icons existed. A category already with one, or renamed,
 *  is left alone. */
function seedCategoryIcons(): void {
  if (db.prepare("SELECT 1 FROM app_settings WHERE key = 'documents.category_icons_seeded'").get()) return;
  db.transaction(() => {
    const insert = db.prepare("INSERT OR IGNORE INTO document_category_icons (category_id, icon) VALUES (?, ?)");
    for (const row of db.prepare("SELECT id, key FROM document_categories").all() as Pick<DocumentCategoryRow, "id" | "key">[]) {
      const icon = STARTER_ICONS[row.key];
      if (icon) insert.run(row.id, icon);
    }
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('documents.category_icons_seeded', '1')").run();
  })();
}

/** Set a category's icon, or put it back to the default (null). */
export function setDocumentCategoryIcon(id: string, icon: string | null): void {
  if (!db.prepare("SELECT 1 FROM document_categories WHERE id = ?").get(id)) throw new CategoryError("No such category.", 404);
  if (icon === null) {
    db.prepare("DELETE FROM document_category_icons WHERE category_id = ?").run(id);
    return;
  }
  if (!ICON_KEY.test(icon) || icon.length > 40) throw new CategoryError("Not an icon.");
  db.prepare(`
    INSERT INTO document_category_icons (category_id, icon) VALUES (?, ?)
    ON CONFLICT(category_id) DO UPDATE SET icon = excluded.icon
  `).run(id, icon);
}

export function listDocumentCategories(): DocumentCategory[] {
  return (db.prepare(`
    SELECT document_categories.id, document_categories.name, document_categories.sort_order, document_category_icons.icon
    FROM document_categories
    LEFT JOIN document_category_icons ON document_category_icons.category_id = document_categories.id
    ORDER BY document_categories.sort_order, document_categories.name COLLATE NOCASE
  `).all() as (Pick<DocumentCategoryRow, "id" | "name" | "sort_order"> & { icon: string | null })[])
    .map((row) => ({ id: row.id, name: row.name, sortOrder: row.sort_order, icon: row.icon }));
}

/** The list for the page that manages it: with how many documents are in each,
 *  across the whole server (an administrator's view). */
export function listDocumentCategoriesWithCounts(): (DocumentCategory & { documents: number })[] {
  return (db.prepare(`
    SELECT document_categories.id, document_categories.name, document_categories.sort_order, document_category_icons.icon,
      (SELECT COUNT(*) FROM document_item_category
        JOIN library_items ON library_items.id = document_item_category.item_id AND library_items.deleted_at IS NULL
        WHERE document_item_category.category_id = document_categories.id) AS documents
    FROM document_categories
    LEFT JOIN document_category_icons ON document_category_icons.category_id = document_categories.id
    ORDER BY document_categories.sort_order, document_categories.name COLLATE NOCASE
  `).all() as (Pick<DocumentCategoryRow, "id" | "name" | "sort_order"> & { icon: string | null; documents: number })[])
    .map((row) => ({ id: row.id, name: row.name, sortOrder: row.sort_order, icon: row.icon, documents: row.documents }));
}

function cleanName(name: string): { name: string; key: string } {
  const clean = name.replace(/\s+/g, " ").trim();
  const key = normalizeText(clean);
  if (!key) throw new CategoryError("A category needs a name.");
  return { name: clean, key };
}

export function createDocumentCategory(input: string): DocumentCategory {
  const { name, key } = cleanName(input);
  if (db.prepare("SELECT 1 FROM document_categories WHERE key = ?").get(key)) {
    throw new CategoryError(`There is already a category called "${name}".`, 409);
  }
  const last = (db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS n FROM document_categories").get() as { n: number }).n;
  const id = nanoid(12);
  db.prepare("INSERT INTO document_categories (id, key, name, sort_order) VALUES (?, ?, ?, ?)").run(id, key, name, last + 10);
  return { id, name, sortOrder: last + 10, icon: null };
}

export function renameDocumentCategory(id: string, input: string): DocumentCategory {
  const { name, key } = cleanName(input);
  const row = db.prepare("SELECT id, sort_order FROM document_categories WHERE id = ?").get(id) as Pick<DocumentCategoryRow, "id" | "sort_order"> | undefined;
  if (!row) throw new CategoryError("No such category.", 404);
  if (db.prepare("SELECT 1 FROM document_categories WHERE key = ? AND id != ?").get(key, id)) {
    throw new CategoryError(`There is already a category called "${name}".`, 409);
  }
  db.prepare("UPDATE document_categories SET key = ?, name = ? WHERE id = ?").run(key, name, id);
  const icon = (db.prepare("SELECT icon FROM document_category_icons WHERE category_id = ?").get(id) as { icon: string } | undefined)?.icon ?? null;
  return { id, name, sortOrder: row.sort_order, icon };
}

/** Put the list in the given order. Ids left out keep their place after it. */
export function orderDocumentCategories(ids: string[]): void {
  const update = db.prepare("UPDATE document_categories SET sort_order = ? WHERE id = ?");
  db.transaction(() => {
    ids.forEach((id, index) => update.run((index + 1) * 10, id));
    const rest = db.prepare(`SELECT id FROM document_categories WHERE id NOT IN (${ids.map(() => "?").join(", ") || "''"}) ORDER BY sort_order, name COLLATE NOCASE`)
      .all(...ids) as Pick<DocumentCategoryRow, "id">[];
    rest.forEach((row, index) => update.run((ids.length + index + 1) * 10, row.id));
  })();
}

/** Remove a category. Its documents are left with none; no document is touched
 *  otherwise. Returns how many were in it. */
export function deleteDocumentCategory(id: string): number {
  if (!db.prepare("SELECT 1 FROM document_categories WHERE id = ?").get(id)) throw new CategoryError("No such category.", 404);
  return db.transaction(() => {
    const documents = db.prepare("DELETE FROM document_item_category WHERE category_id = ?").run(id).changes;
    // Its keywords go with it (keywords.ts). While documents are locked they are
    // out of reach; addCategoryKeywords sweeps those strays later.
    db.prepare("DELETE FROM document_category_keywords WHERE category_id = ?").run(id);
    db.prepare("DELETE FROM document_categories WHERE id = ?").run(id);
    return documents;
  })();
}

/** Put a document in a category, or in none. Throws for a category that is not there. */
export function setDocumentCategory(itemId: string, categoryId: string | null): void {
  if (categoryId === null) {
    db.prepare("DELETE FROM document_item_category WHERE item_id = ?").run(itemId);
    return;
  }
  if (!db.prepare("SELECT 1 FROM document_categories WHERE id = ?").get(categoryId)) throw new CategoryError("No such category.", 404);
  db.prepare(`
    INSERT INTO document_item_category (item_id, category_id) VALUES (?, ?)
    ON CONFLICT(item_id) DO UPDATE SET category_id = excluded.category_id
  `).run(itemId, categoryId);
}
