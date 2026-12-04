// Folders the first run offers as one-click choices (docs/application-setup-proposal.md,
// "Detect, then confirm"). The places the container can see — the mounted folders, and
// any storage container already approved — and the folders one level inside them, kept
// when their name says what they hold: "Photos" for Gallery, "Books" for Ebooks.
//
// Only a suggestion: nothing is approved or created here. Folders already used by a
// library, and anything holding the app's own data, are left out. A place that does
// not answer quickly (a sleeping disk, a lost share) is skipped, not waited for.
import fs from "node:fs/promises";
import path from "node:path";
import { db } from "../../db.js";
import { config } from "../../config.js";
import { getSystemDataPath } from "../../core/system-data.js";
import type { StorageRootRow } from "../../db/rows.js";
import { findOverlappingLibrary } from "./shared/library-crud.js";
import { pathIsInside } from "./shared/storage-roots.js";
import { configuredThumbnailPathValue } from "./shared/thumbnail.js";
import { topLevel } from "./server-folders.js";

export type SuggestedFolderType = "gallery" | "ebook" | "audiobook" | "document";

/** Names that say what a folder holds, compared letters-only and lowercased
 *  ("Audio Books" and "audio_books" are "audiobooks"). Most likely first. */
const NAMES: Record<SuggestedFolderType, string[]> = {
  gallery: ["photos", "photo", "pictures", "pics", "images", "camera", "dcim", "фото", "фотографии", "снимки"],
  ebook: ["ebooks", "books", "ebook", "calibre", "книги", "электронныекниги"],
  audiobook: ["audiobooks", "audiobook", "аудиокниги"],
  document: ["documents", "docs", "papers", "paperwork", "scans", "paperless", "документы", "бумаги"]
};

const TYPES = Object.keys(NAMES) as SuggestedFolderType[];
const MAX_PER_TYPE = 3;
const PLACE_TIMEOUT_MS = 3000;

const letters = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Which kind of library a folder's name suggests, and how strongly (lower is better). */
export function matchFolderName(name: string): { type: SuggestedFolderType; rank: number } | null {
  const key = letters(name);
  for (const type of TYPES) {
    const rank = NAMES[type].indexOf(key);
    if (rank >= 0) return { type, rank };
  }
  return null;
}

/** A folder that holds, or sits in, the app's own data: never offered. */
function appOwned(folder: string, own: string[]): boolean {
  return own.some((mine) => pathIsInside(folder, mine) || pathIsInside(mine, folder));
}

async function childFolders(place: string): Promise<string[]> {
  const listing = fs.readdir(place, { withFileTypes: true })
    .then((entries) => entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(place, entry.name)))
    .catch(() => [] as string[]);
  const timeout = new Promise<string[]>((resolve) => setTimeout(() => resolve([]), PLACE_TIMEOUT_MS).unref());
  return Promise.race([listing, timeout]);
}

/** The places to look in: the mounted folders and the approved containers. "/" and a
 *  bare drive are not places — their children are the system's own folders. */
async function places(): Promise<string[]> {
  const mounts = await topLevel().catch(() => [] as string[]);
  const roots = (db.prepare("SELECT path FROM storage_roots").all() as Pick<StorageRootRow, "path">[]).map((row) => row.path);
  const top = process.platform === "win32" ? [] : mounts.filter((mount) => mount !== "/");
  return [...new Set([...roots, ...top])];
}

export async function suggestedFolders(
  lookIn?: string[]
): Promise<Record<SuggestedFolderType, string[]>> {
  const own = [getSystemDataPath(), configuredThumbnailPathValue(), path.dirname(path.resolve(config.dbPath))]
    .filter((value): value is string => Boolean(value))
    .map((value) => path.resolve(value));
  const found = new Map<string, { type: SuggestedFolderType; rank: number }>();
  const consider = (folder: string) => {
    if (found.has(folder) || appOwned(folder, own) || findOverlappingLibrary(folder)) return;
    const match = matchFolderName(path.basename(folder));
    if (match) found.set(folder, match);
  };

  // A place INSIDE the app's data is skipped; one that holds it (a /config mount) is
  // still looked in — its own name and its app-data children are refused one by one.
  const where = (lookIn ?? await places()).filter((place) => !own.some((mine) => pathIsInside(place, mine)));
  const children = await Promise.all(where.map(childFolders));
  where.forEach((place, index) => {
    consider(place);
    for (const child of children[index]) consider(child);
  });

  const result = Object.fromEntries(TYPES.map((type) => [type, [] as string[]])) as Record<SuggestedFolderType, string[]>;
  const ordered = [...found.entries()].sort(([leftPath, left], [rightPath, right]) => left.rank - right.rank || leftPath.localeCompare(rightPath));
  for (const [folder, { type }] of ordered) {
    if (result[type].length < MAX_PER_TYPE) result[type].push(folder);
  }
  return result;
}
