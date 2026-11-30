// Deleting a document, for good (docs/documents-plan.md). There is no recycle
// bin for documents: a bin would be a second place where papers lie around, and
// in an ordinary library it would have to hold plain files.
//
// The file goes first. If it cannot be removed, nothing else is: a document
// whose file is still in an ordinary library's folder would be catalogued again
// by the next scan, and one left in an encrypted library would be a sealed file
// nobody can account for. Then the picture of its first page, what was read
// from it, and its rows in both databases.
//
// As everywhere: deleting a file does not scrub the disk under it.
import fs from "node:fs";
import path from "node:path";
import { db } from "../../../db.js";
import { forgetDocuments } from "../../../db/documents-database.js";
import { pathIsInside } from "../shared/storage-roots.js";
import { thumbnailAbsolutePath } from "../shared/thumbnail.js";
import { isEncryptedLibrary, removeSealedDocument } from "./sealed/library.js";
import type { DocumentItemRow, ItemMetadataRow, LibraryItemRow, LibraryRow } from "../../../db/rows.js";

export class RemoveError extends Error {
  constructor(message: string, readonly statusCode = 500) {
    super(message);
    this.name = "RemoveError";
  }
}

type Row = Pick<LibraryItemRow, "id" | "library_id"> & Pick<DocumentItemRow, "relative_path"> & Pick<LibraryRow, "source_path"> &
  { cover_storage_key: ItemMetadataRow["cover_storage_key"] | null };

/** Delete one document and its file. Returns false when there is no such
 *  document; throws RemoveError when its file could not be removed, in which
 *  case the document is exactly as it was. */
export function deleteDocument(itemId: string): boolean {
  const row = db.prepare(`
    SELECT library_items.id, library_items.library_id, document_items.relative_path, libraries.source_path, item_metadata.cover_storage_key
    FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id
    JOIN libraries ON libraries.id = library_items.library_id AND libraries.type = 'document'
    LEFT JOIN item_metadata ON item_metadata.item_id = library_items.id
    WHERE library_items.id = ?
  `).get(itemId) as Row | undefined;
  if (!row) return false;

  try {
    if (isEncryptedLibrary(row.library_id)) {
      removeSealedDocument(row.source_path, row.id);
    } else {
      const file = path.join(row.source_path, ...row.relative_path.split("/"));
      // A path that leaves the library is not this library's file to delete.
      if (pathIsInside(file, row.source_path)) fs.rmSync(file, { force: true });
    }
  } catch {
    throw new RemoveError("The document's file could not be deleted. Nothing was changed.");
  }
  if (row.cover_storage_key) {
    try { fs.rmSync(thumbnailAbsolutePath(row.cover_storage_key), { force: true }); } catch { /* a stray picture is swept with its library */ }
  }
  db.transaction(() => {
    forgetDocuments(db, [row.id]);
    // Its bookmarks, reading status and picture row go with it by foreign key.
    db.prepare("DELETE FROM library_items WHERE id = ?").run(row.id);
  })();
  return true;
}
