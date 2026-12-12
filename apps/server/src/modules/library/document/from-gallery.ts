// Photos of paper, sent from Gallery to the "To file" tray (tray.ts). Everyone has
// receipts, letters and passports in their camera roll; this is how they leave it.
//
// The photos land in the tray, not straight in a library: the tray's page is where
// a paper gets its library, title, category and the rest, and it already files into
// encrypted libraries. Several photos become ONE PDF with a page each (a contract's
// three pages) or a document each (ten receipts) — the person says which.
//
// Then the photo leaves Gallery through its Recycle Bin (trashBook), so it can be
// brought back, folder locks hold, and Photo Sync knows it was deleted on purpose
// and does not send it again. Where the app may not delete — an external library,
// deleting turned off, a locked folder, or no delete right — the photo stays in
// Gallery and the tray gets a copy; the answer counts those.
//
// Who may: whoever may open the tray (trayOpenTo — a filer, on the home network),
// and only photos they can open. What waits in the tray is seen by every filer,
// which the send window says before anything is sent.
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
import { formatForExtension } from "./formats.js";
import { jpegsToPdf, type PdfPage } from "./images-pdf.js";
import { uniqueDocumentFileName } from "./routes.js";
import { TrayError, trayFolder } from "./tray.js";
import type { LibraryRow } from "../../../db/rows.js";

/** Photos in one send: a thick contract, or an afternoon's receipts. */
export const MAX_PHOTOS_PER_SEND = 50;
/** Long side of a page picture, in pixels: about 200 dpi for an A4 page, as the camera's. */
const PAGE_LONG_SIDE = 2400;
/** What a photo carried as its own file may be: a picture kind documents hold. */
const KEPT_AS_IS = new Set(["jpeg", "png", "tiff", "heic"]);

export interface SendOptions {
  /** One PDF with a page per photo, rather than a document per photo. */
  together: boolean;
  /** The PDF's name when together; the first photo's name when left out. */
  title?: string;
}

export interface SendResult {
  /** The names the new papers have in the tray. */
  files: string[];
  /** Photos that left Gallery (into its Recycle Bin). */
  moved: number;
  /** Photos that stayed in Gallery, because the app may not delete them there. */
  kept: number;
}

interface Photo {
  id: string;
  libraryId: string;
  libraryName: string;
  folderPath: string;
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
      throw new TrayError("A photo in the selection was not found. Refresh the page and try again.", 404);
    }
    if (row.kind !== "photo") throw new TrayError("Only photos can be sent to Documents. Leave videos and sound out of the selection.");
    let root: string;
    try {
      root = validateLibrarySource(row.source_path);
    } catch {
      throw new TrayError(`The folder of "${row.name}" cannot be reached.`, 409);
    }
    const absolutePath = path.resolve(root, ...row.relative_path.split("/"));
    if (!pathIsInside(absolutePath, root) || !fs.existsSync(absolutePath)) {
      throw new TrayError(`A photo's file is missing from "${row.name}".`, 409);
    }
    const canMove = libraryAllowsDelete(row.library_id)
      && lockCovering(row.library_id, row.folder_path) === null
      && can(user, { objectType: "library", objectId: row.library_id, policy: parsePolicy(row.policy_json) }, "delete");
    photos.push({
      id: row.id,
      libraryId: row.library_id,
      libraryName: row.name,
      folderPath: row.folder_path,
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
    if (!decoded) throw new TrayError(`"${photo.fileName}" could not be read as a picture.`, 422);
    return render(decoded);
  }
}

/** A name in the tray for a new paper, free at the time of asking. */
function trayName(folder: string, wanted: string): string {
  const name = uniqueDocumentFileName(folder, wanted);
  if (!name) throw new TrayError("The name is unusable.");
  return name;
}

/** Puts these bytes in the tray under a free name. Written under a hidden name
 *  first, which the tray does not list, so nobody files half a file. */
function place(folder: string, wanted: string, write: (tmp: string) => void): string {
  const tmp = path.join(folder, `.sending-${nanoid(10)}`);
  try {
    write(tmp);
    const name = trayName(folder, wanted);
    fs.renameSync(tmp, path.join(folder, name));
    return name;
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

const stemOf = (fileName: string) => path.basename(fileName, path.extname(fileName));

export async function sendPhotosToTray(user: AuthUser, itemIds: string[], options: SendOptions): Promise<SendResult> {
  const folder = trayFolder();
  let reachable = false;
  try { reachable = !!folder && fs.statSync(folder).isDirectory(); } catch { reachable = false; }
  if (!folder || !reachable) throw new TrayError("The scanner's folder is not set up, or cannot be reached.", 409);
  if (itemIds.length > MAX_PHOTOS_PER_SEND) throw new TrayError(`Send at most ${MAX_PHOTOS_PER_SEND} photos at a time.`);

  const photos = photosFor(user, itemIds);
  if (photos.length === 0) throw new TrayError("No photos were chosen.");

  // Every paper is in the tray before any photo leaves Gallery: a failure on the
  // way takes back what was written and leaves Gallery as it was.
  const written: string[] = [];
  try {
    if (options.together) {
      const pages: PdfPage[] = [];
      for (const photo of photos) pages.push(await pageOf(photo));
      const pdf = jpegsToPdf(pages);
      const wanted = `${options.title?.trim() || stemOf(photos[0]!.fileName)}.pdf`;
      written.push(place(folder, wanted, (tmp) => fs.writeFileSync(tmp, pdf, { flag: "wx" })));
    } else {
      for (const photo of photos) {
        const format = formatForExtension(path.extname(photo.fileName));
        if (format && KEPT_AS_IS.has(format.id) && photo.rotation === 0) {
          // The photo's own bytes: nothing is lost, and its date stays in its name.
          written.push(place(folder, photo.fileName, (tmp) => fs.copyFileSync(photo.absolutePath, tmp, fs.constants.COPYFILE_EXCL)));
        } else {
          // Turned in Gallery, or a kind documents do not hold: drawn as a JPEG.
          const page = await pageOf(photo);
          written.push(place(folder, `${stemOf(photo.fileName)}.jpg`, (tmp) => fs.writeFileSync(tmp, page.jpeg, { flag: "wx" })));
        }
      }
    }
  } catch (err) {
    for (const name of written) fs.rmSync(path.join(folder, name), { force: true });
    throw err;
  }

  let moved = 0;
  let kept = 0;
  for (const photo of photos) {
    if (!photo.canMove) { kept += 1; continue; }
    try {
      trashBook(photo.id, user.id);
      moved += 1;
    } catch (err) {
      // Gone meanwhile, or locked since the check: the paper is in the tray either way.
      if (!(err instanceof TrashError)) throw err;
      kept += 1;
    }
  }
  return { files: written, moved, kept };
}

/** Whether this person could send photos at all: the tray is open to them and set up. */
export function sendingAvailable(): boolean {
  const folder = trayFolder();
  if (!folder) return false;
  try { return fs.statSync(folder).isDirectory(); } catch { return false; }
}
