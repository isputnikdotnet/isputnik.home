// Putting one paper into a document library: the step the To file tray's "File"
// and Gallery's "Send to Documents" share. Where the paper comes from differs —
// a file in the scanner's folder, a photo's own file, a PDF made in memory — and
// so does what happens to the source; how it is kept does not. An encrypted
// library seals it as it arrives (no plain copy is written into that library), an
// ordinary one gets the file under a free name; either way it is catalogued and
// its text queued for reading.
import fs from "node:fs";
import path from "node:path";
import { db } from "../../../db.js";
import { can, parsePolicy } from "../../../core/permissions.js";
import { accessibleLibraryIds } from "../shared/library-access.js";
import { validateLibrarySource } from "../shared/library-source.js";
import { normaliseRelativePath } from "../shared/storage-roots.js";
import type { DocumentFormat } from "./formats.js";
import { uniqueDocumentFileName } from "./routes.js";
import { ingestDocumentFile } from "./scanner.js";
import { moveFile } from "./tray.js";
import {
  DocumentsLockedError, beginIncoming, discardIncoming, documentsLocked, isEncryptedLibrary,
  placeIncoming, sealIncomingFile, uniqueCatalogName, type IncomingDocument
} from "./sealed/library.js";
import type { DocumentItemRow, LibraryRow } from "../../../db/rows.js";

export interface DocumentTarget {
  id: string;
  name: string;
  encrypted: boolean;
}

/** The document libraries this person may add papers to. */
export function documentTargetsFor(user: { id: string; role: string }): DocumentTarget[] {
  const allowed = accessibleLibraryIds(user.id, user.role, "document");
  const rows = db.prepare("SELECT id, name, policy_json FROM libraries WHERE type = 'document' ORDER BY name COLLATE NOCASE")
    .all() as Pick<LibraryRow, "id" | "name" | "policy_json">[];
  return rows
    .filter((row) => allowed.has(row.id) && can(user, { objectType: "library", objectId: row.id, policy: parsePolicy(row.policy_json) }, "upload"))
    .map((row) => ({ id: row.id, name: row.name, encrypted: isEncryptedLibrary(row.id) }));
}

export class FileIntoError extends Error {
  constructor(message: string, readonly statusCode = 500, readonly code?: string) {
    super(message);
    this.name = "FileIntoError";
  }
}

/** A paper to keep: a file on disk, or bytes made in memory. */
export type PaperSource =
  | { fileName: string; format: DocumentFormat; path: string; bytes?: undefined }
  | { fileName: string; format: DocumentFormat; bytes: Buffer; path?: undefined };

export interface StoreOptions {
  /** A file on disk is moved in (the scanner's folder) rather than copied (a photo,
   *  which leaves Gallery its own way). */
  move?: boolean;
  source?: DocumentItemRow["source"];
}

/** Keeps one paper in the library and catalogues it; the document's id. The text is
 *  not queued here: a caller filing several asks once (queueReading). */
export function storePaper(libraryId: string, paper: PaperSource, options: StoreOptions = {}): string {
  const row = db.prepare("SELECT source_path FROM libraries WHERE id = ? AND type = 'document'").get(libraryId) as Pick<LibraryRow, "source_path"> | undefined;
  if (!row) throw new FileIntoError("Document library not found", 404);
  let root: string;
  try {
    root = validateLibrarySource(row.source_path);
  } catch (err) {
    throw new FileIntoError(err instanceof Error ? err.message : "The library's folder is unavailable.", 400);
  }
  const how = options.source ?? "drop";

  if (isEncryptedLibrary(libraryId)) {
    if (documentsLocked()) throw new DocumentsLockedError();
    let incoming: IncomingDocument;
    try {
      if (paper.path !== undefined) {
        incoming = sealIncomingFile(libraryId, root, paper.path, paper.fileName, paper.format.id);
      } else {
        const writing = beginIncoming(libraryId, root, paper.fileName, paper.format.id);
        try {
          writing.writer.write(paper.bytes);
          const { size, fileId } = writing.writer.finish();
          incoming = { path: writing.path, size, fileId };
        } catch (err) {
          writing.writer.abort();
          throw err;
        }
      }
    } catch (err) {
      if (err instanceof DocumentsLockedError) throw err;
      throw new FileIntoError("Could not store the file in the library.");
    }
    try {
      const name = uniqueCatalogName(libraryId, paper.fileName);
      const id = ingestDocumentFile(libraryId, { relativePath: name, fileName: name, size: incoming.size, mtimeMs: Date.now() }, paper.format, how);
      placeIncoming(root, id, incoming);
      // Sealed: the plain file in the scanner's folder goes now.
      if (paper.path !== undefined && options.move) fs.rmSync(paper.path, { force: true });
      return id;
    } catch (err) {
      discardIncoming(incoming);
      if (err instanceof DocumentsLockedError) throw err;
      throw new FileIntoError(err instanceof Error ? err.message : "Could not store the file in the library.");
    }
  }

  const finalName = uniqueDocumentFileName(root, paper.fileName);
  if (!finalName) throw new FileIntoError("That file's name cannot be used.", 400);
  const finalPath = path.join(root, finalName);
  try {
    if (paper.path === undefined) fs.writeFileSync(finalPath, paper.bytes, { flag: "wx" });
    else if (options.move) moveFile(paper.path, finalPath);
    else fs.copyFileSync(paper.path, finalPath, fs.constants.COPYFILE_EXCL);
  } catch (err) {
    throw new FileIntoError(err instanceof Error ? err.message : "Could not put the file into the library.");
  }
  try {
    const stat = fs.statSync(finalPath);
    return ingestDocumentFile(libraryId, {
      relativePath: normaliseRelativePath(path.relative(root, finalPath)),
      fileName: finalName,
      size: stat.size,
      mtimeMs: Math.floor(stat.mtimeMs)
    }, paper.format, how);
  } catch (err) {
    // Not catalogued: a file this call wrote or copied is taken back. A moved one
    // stays where it now is, for the next scan to find.
    if (!options.move || paper.path === undefined) fs.rmSync(finalPath, { force: true });
    if (err instanceof DocumentsLockedError) throw err;
    throw new FileIntoError(err instanceof Error ? err.message : "Could not store the file in the library.");
  }
}
