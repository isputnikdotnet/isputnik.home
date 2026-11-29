// "document" is a library type and nothing more: it is in neither list below, so it
// is not book-like (no feeds, categories, authors) and has no share namespace — a
// document is opened through its library's grants and no other way.
export const LIBRARY_TYPES = ["audiobook", "ebook", "gallery", "document"] as const;
export type LibraryType = typeof LIBRARY_TYPES[number];

// Library types whose items are rows in `library_items` with a primary category
// in `item_categories` — the cross-type "book-like" media. This is the single
// source of truth for the unified catalog-adjacent features that span types:
// the home feeds, the global Categories browse, and category re-match. A new
// digital library type joins them by (a) being added here and (b) having its
// scanner write item_metadata (title) + a primary item_categories row and store
// its subjects as tags — exactly what the audiobook and ebook scanners already do.
export const BOOK_LIBRARY_TYPES = ["audiobook", "ebook"] as const;
export type BookLibraryType = typeof BOOK_LIBRARY_TYPES[number];
/** The book-like types as a SQL list, for `libraries.type IN (…)`. `document_files`
 *  is the book file table (ebooks, audiobook companions); every query that serves a
 *  file from it carries this filter, so a row of another library type can never be
 *  streamed, sent or read through a book route (docs/documents-plan.md, R1). */
export const BOOK_TYPES_SQL = BOOK_LIBRARY_TYPES.map((type) => `'${type}'`).join(", ");

// Every media module namespace used by shares, item access, and collections. A
// superset of BookLibraryType — gallery items are shareable/collectable but are
// not "book-like" (no authors/categories/reading progress).
export const MEDIA_MODULES = ["audiobook", "ebook", "gallery"] as const;
export type MediaModule = typeof MEDIA_MODULES[number];

// Map a library type onto the share/collection module namespace it uses, or null
// for a type that has none. This is the single source of truth for the
// libraries.type → module mapping.
//
// It used to fold anything unexpected into "audiobook", which made every new
// library type shareable, collectable and downloadable as an audiobook without
// anyone deciding so (docs/documents-plan.md, R1). A type now joins those systems
// only by being listed in MEDIA_MODULES; callers treat null as "no such thing here".
export function mediaKind(libraryType: string | null | undefined): MediaModule | null {
  return (MEDIA_MODULES as readonly string[]).includes(libraryType ?? "") ? (libraryType as MediaModule) : null;
}
