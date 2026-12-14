// Photos of paper, sent from Gallery to Documents. Everyone has receipts, letters
// and passports in their camera roll; this is how they leave it.
//
// They go straight into a document library the person may add to (owner, 2026-12-13:
// needing a scanner's folder first was too much), filed as an upload is: sealed in
// an encrypted library, catalogued, read for their text, given the name and
// category the window asked for. Where a scanner's folder is set up, its "To file"
// tray is one more place to send them, for sorting later. Several photos become
// ONE PDF with a page each (a contract's three pages) or a document each (ten
// receipts) — the person says which.
//
// Then the photo leaves Gallery through its Recycle Bin (trashBook), so it can be
// brought back, folder locks hold, and Photo Sync knows it was deleted on purpose
// and does not send it again. Where the app may not delete — an external library,
// deleting turned off, a locked folder, or no delete right — the photo stays in
// Gallery and Documents gets a copy; the answer counts those.
//
// Every paper is kept before any photo leaves Gallery: a failure on the way takes
// back what was kept and leaves Gallery as it was.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { nanoid } from "nanoid";
import { db } from "../../../db.js";
import { can, parsePolicy, type AuthUser } from "../../../core/permissions.js";
import { canUserAccessLibrary } from "../shared/library-access.js";
import { validateLibrarySource } from "../shared/library-source.js";
import { pathIsInside } from "../shared/storage-roots.js";
import { renderInTurn } from "../shared/thumbnail.js";
import { lockCovering } from "../shared/folder-locks.js";
import { libraryAllowsDelete, trashBook } from "../shared/trash.js";
import { TrashError } from "../shared/trash-settings.js";
import { decodePhotoToJpeg } from "../gallery/media.js";
import { formatById, formatForExtension } from "./formats.js";
import { jpegsToPdf, type PdfPage } from "./images-pdf.js";
import { uniqueDocumentFileName } from "./routes.js";
import { trayFolder } from "./tray.js";
import { documentTargetsFor, storePaper, type DocumentTarget, type PaperSource } from "./file-into.js";
import { deleteDocument } from "./remove.js";
import { setDocumentCategory } from "./categories.js";
import { fillFromText } from "./filing.js";
import { checkDocumentSensitive } from "./sensitive.js";
import { enqueueDocumentTextScans, processDocumentTextQueue } from "./text/scanner.js";
import type { LibraryRow } from "../../../db/rows.js";

/** Photos in one send: a thick contract, or an afternoon's receipts. */
export const MAX_PHOTOS_PER_SEND = 50;
/** Long side of a page picture, in pixels: about 200 dpi for an A4 page, as the camera's. */
const PAGE_LONG_SIDE = 2400;
/** What a photo carried as its own file may be: a picture kind documents hold. */
const KEPT_AS_IS = new Set(["jpeg", "png", "tiff", "heic"]);

export class SendError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "SendError";
  }
}

/** Where the papers go: a document library, or the scanner's "To file" tray. */
export type Destination = { libraryId: string } | { tray: true };

export interface SendOptions {
  /** One PDF with a page per photo, rather than a document per photo. */
  together: boolean;
  destination: Destination;
  /** The name of the one paper this send makes (several photos together, or one
   *  photo); ignored when it makes several. The first photo's name when left out. */
  title?: string;
  /** A category from the managed list, for papers filed into a library. */
  categoryId?: string;
}

export interface SendResult {
  /** The papers' names (in the tray), or their titles' files (in a library). */
  files: string[];
  /** The new documents, when filed into a library. */
  documentIds: string[];
  /** The library they were filed into; null for the tray. */
  libraryId: string | null;
  /** Photos that left Gallery (into its Recycle Bin). */
  moved: number;
  /** Photos that stayed in Gallery, because the app may not delete them there. */
  kept: number;
}

/** Where this person may send photos: their document libraries, and the tray when
 *  it is open to them and set up. */
export interface SendPlaces {
  libraries: DocumentTarget[];
  tray: boolean;
}

export function sendPlacesFor(user: AuthUser, trayOpen: boolean): SendPlaces {
  return { libraries: documentTargetsFor(user), tray: trayOpen && trayReachable() !== null };
}

function trayReachable(): string | null {
  const folder = trayFolder();
  if (!folder) return null;
  try { return fs.statSync(folder).isDirectory() ? folder : null; } catch { return null; }
}

interface Photo {
  id: string;
  absolutePath: string;
  fileName: string;
  rotation: number;
  canMove: boolean;
}

type PhotoRow = {
  id: string;
  library_id: string;
  folder_path: string;
  kind: string;
  relative_path: string;
  rotation: number;
} & Pick<LibraryRow, "type" | "name" | "source_path" | "policy_json">;

/** The photos as asked for, in that order, or a refusal naming the first problem. */
function photosFor(user: AuthUser, itemIds: string[]): Photo[] {
  const seen = new Set<string>();
  const photos: Photo[] = [];
  for (const id of itemIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const row = db.prepare(`
      SELECT li.id, li.library_id, li.folder_path, gd.kind, gd.relative_path, gd.rotation,
             l.type, l.name, l.source_path, l.policy_json
      FROM library_items li
      JOIN libraries l ON l.id = li.library_id
      JOIN gallery_details gd ON gd.item_id = li.id
      WHERE li.id = ? AND li.deleted_at IS NULL
    `).get(id) as PhotoRow | undefined;
    // Missing and not-yours read the same, so the answer says nothing about photos
    // this person cannot see.
    if (!row || row.type !== "gallery" || !canUserAccessLibrary({ id: row.library_id }, user.id, user.role)) {
      throw new SendError("A photo in the selection was not found. Refresh the page and try again.", 404);
    }
    if (row.kind !== "photo") throw new SendError("Only photos can be sent to Documents. Leave videos and sound out of the selection.");
    let root: string;
    try {
      root = validateLibrarySource(row.source_path);
    } catch {
      throw new SendError(`The folder of "${row.name}" cannot be reached.`, 409);
    }
    const absolutePath = path.resolve(root, ...row.relative_path.split("/"));
    if (!pathIsInside(absolutePath, root) || !fs.existsSync(absolutePath)) {
      throw new SendError(`A photo's file is missing from "${row.name}".`, 409);
    }
    const canMove = libraryAllowsDelete(row.library_id)
      && lockCovering(row.library_id, row.folder_path) === null
      && can(user, { objectType: "library", objectId: row.library_id, policy: parsePolicy(row.policy_json) }, "delete");
    photos.push({
      id: row.id,
      absolutePath,
      fileName: path.basename(absolutePath),
      rotation: [90, 180, 270].includes(row.rotation) ? row.rotation : 0,
      canMove
    });
  }
  return photos;
}

/** A photo as a page: upright (its EXIF turn, then Gallery's), at most PAGE_LONG_SIDE,
 *  an RGB JPEG. Read into a Buffer first: libvips holds a file it opened by path,
 *  and this file is about to go to the Recycle Bin (CLAUDE.md, "libvips holds"). */
async function pageOf(photo: Photo): Promise<PdfPage> {
  const render = async (input: Buffer): Promise<PdfPage> => {
    let page: PdfPage | null = null;
    // One at a time with every other render (renderInTurn).
    await renderInTurn([async () => {
      const upright = sharp(input, { failOn: "none" }).rotate();
      const { data, info } = await (photo.rotation ? upright.rotate(photo.rotation) : upright)
        .resize(PAGE_LONG_SIDE, PAGE_LONG_SIDE, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .toColourspace("srgb")
        .jpeg({ quality: 85 })
        .toBuffer({ resolveWithObject: true });
      page = { jpeg: data, width: info.width, height: info.height };
    }]);
    return page!;
  };
  const bytes = await fs.promises.readFile(photo.absolutePath);
  try {
    return await render(bytes);
  } catch {
    // A kind sharp cannot read (HEIC, BMP): decoded to a JPEG first, as Gallery does.
    const decoded = await decodePhotoToJpeg(photo.absolutePath);
    if (!decoded) throw new SendError(`"${photo.fileName}" could not be read as a picture.`, 422);
    return render(decoded);
  }
}

const stemOf = (fileName: string) => path.basename(fileName, path.extname(fileName));
/** A typed name as a file name's stem: no path characters, no control characters. */
const cleanStem = (value: string) => Array.from(value).filter((ch) => ch.charCodeAt(0) >= 32).join("")
  .replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);

/** The papers this send makes, all made before any is kept. */
async function papersOf(photos: Photo[], options: SendOptions): Promise<PaperSource[]> {
  const named = options.title ? cleanStem(options.title) : "";
  if (options.together) {
    const pages: PdfPage[] = [];
    for (const photo of photos) pages.push(await pageOf(photo));
    return [{ fileName: `${named || stemOf(photos[0]!.fileName)}.pdf`, format: formatById("pdf")!, bytes: jpegsToPdf(pages) }];
  }
  const papers: PaperSource[] = [];
  for (const photo of photos) {
    // A single photo may be given a name too; several keep their own.
    const stem = photos.length === 1 && named ? named : stemOf(photo.fileName);
    const format = formatForExtension(path.extname(photo.fileName));
    if (format && KEPT_AS_IS.has(format.id) && photo.rotation === 0) {
      // The photo's own bytes: nothing is lost, and its date stays in its name.
      papers.push({ fileName: `${stem}${path.extname(photo.fileName).toLowerCase()}`, format, path: photo.absolutePath });
    } else {
      // Turned in Gallery, or a kind documents do not hold: drawn as a JPEG.
      const page = await pageOf(photo);
      papers.push({ fileName: `${stem}.jpg`, format: formatById("jpeg")!, bytes: page.jpeg });
    }
  }
  return papers;
}

/** Into the tray, each under a free name. Written under a hidden name first, which
 *  the tray does not list, so nobody files half a file. */
function intoTray(folder: string, papers: PaperSource[]): string[] {
  const written: string[] = [];
  try {
    for (const paper of papers) {
      const tmp = path.join(folder, `.sending-${nanoid(10)}`);
      try {
        if (paper.path !== undefined) fs.copyFileSync(paper.path, tmp, fs.constants.COPYFILE_EXCL);
        else fs.writeFileSync(tmp, paper.bytes, { flag: "wx" });
        const name = uniqueDocumentFileName(folder, paper.fileName);
        if (!name) throw new SendError("The name is unusable.");
        fs.renameSync(tmp, path.join(folder, name));
        written.push(name);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
  } catch (err) {
    for (const name of written) fs.rmSync(path.join(folder, name), { force: true });
    throw err;
  }
  return written;
}

/** Into a library, filed as an upload is; taken back whole if one fails. */
function intoLibrary(libraryId: string, papers: PaperSource[], options: SendOptions): string[] {
  const ids: string[] = [];
  try {
    for (const paper of papers) ids.push(storePaper(libraryId, paper, { source: "upload" }));
  } catch (err) {
    for (const id of ids) {
      try { deleteDocument(id); } catch { /* left for its owner to delete */ }
    }
    throw err;
  }
  const title = papers.length === 1 ? options.title?.trim() : undefined;
  db.transaction(() => {
    for (const id of ids) {
      if (title) {
        // A name a person gave: the next scan leaves it alone.
        db.prepare("UPDATE document_items SET title = ?, sort_title = ?, title_manual = 1 WHERE item_id = ?")
          .run(title, title.toLowerCase(), id);
      }
      if (options.categoryId) {
        // A category removed while the window was open files the paper without one.
        try { setDocumentCategory(id, options.categoryId); } catch { /* left in none */ }
      }
      // What was left empty: from the name now, from the text once it is read.
      fillFromText(id);
      checkDocumentSensitive(id);
    }
  })();
  if (enqueueDocumentTextScans([libraryId]).length > 0) void processDocumentTextQueue();
  return ids;
}

export async function sendPhotosToDocuments(user: AuthUser, itemIds: string[], options: SendOptions, trayOpen: boolean): Promise<SendResult> {
  if (itemIds.length > MAX_PHOTOS_PER_SEND) throw new SendError(`Send at most ${MAX_PHOTOS_PER_SEND} photos at a time.`);

  // Where to, settled before any work: a library this person may add to, or a tray
  // that is open to them and set up.
  let folder: string | null = null;
  let library: DocumentTarget | null = null;
  if ("tray" in options.destination) {
    folder = trayOpen ? trayReachable() : null;
    if (!folder) throw new SendError("The scanner's folder is not set up, or cannot be reached.", 409);
  } else {
    const wanted = options.destination.libraryId;
    library = documentTargetsFor(user).find((entry) => entry.id === wanted) ?? null;
    if (!library) throw new SendError("You can't add documents to that library.", 403);
  }

  const photos = photosFor(user, itemIds);
  if (photos.length === 0) throw new SendError("No photos were chosen.");
  const papers = await papersOf(photos, options);

  const files = papers.map((paper) => paper.fileName);
  const documentIds = library ? intoLibrary(library.id, papers, options) : [];
  const trayFiles = folder ? intoTray(folder, papers) : [];

  let moved = 0;
  let kept = 0;
  for (const photo of photos) {
    if (!photo.canMove) { kept += 1; continue; }
    try {
      trashBook(photo.id, user.id);
      moved += 1;
    } catch (err) {
      // Gone meanwhile, or locked since the check: the paper is kept either way.
      if (!(err instanceof TrashError)) throw err;
      kept += 1;
    }
  }
  return { files: folder ? trayFiles : files, documentIds, libraryId: library?.id ?? null, moved, kept };
}
