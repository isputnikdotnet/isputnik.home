import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { nanoid } from "nanoid";
import { formatLimit, sanitizeFilename, UploadError, type ReceivedUpload, type UploadPolicy } from "./index.js";

// Uploads in pieces. A proxy in front of the app may cap a request's body — a
// Cloudflare tunnel refuses anything over 100 MB — and a phone's video is often
// bigger than that. So a file can come as a run of PUTs instead of one multipart
// request: the route opens it (name, size, checked against its policy), the pieces
// are appended in order, and the route that takes a whole batch then files the
// finished files exactly as it files a multipart batch (it gets the same
// ReceivedUpload list).
//
// Generic, like the multipart receiver: the caller says WHERE the pieces wait — a
// hidden folder under the destination's own root, so filing is a rename on one
// volume — and WHO they belong to (an owner string: a user, a drop link). Pieces
// of someone else's file, or of a file in another root, are simply not found.
//
// On disk: <root>/.upload-pieces/<id>/meta.json and data.<ext>. Each piece is
// written at the offset the client says, which must be where the file ends now: a
// piece that arrived but whose answer was lost is re-sent, refused with the size
// already held (409), and the client carries on from there. A piece cut off half
// way is cut back off the file. Files left unfinished go after a day.

/** The most one PUT may carry. The web client sends 32 MiB pieces. */
export const PIECE_MAX_BYTES = 64 * 1024 * 1024;
/** What the client is told to send. */
export const PIECE_BYTES = 32 * 1024 * 1024;

const FOLDER = ".upload-pieces";
const STALE_MS = 24 * 60 * 60 * 1000;
const ID_PATTERN = /^[A-Za-z0-9_-]{21}$/;

interface PiecesMeta {
  owner: string;
  filename: string;
  extension: string;
  size: number;
  createdAt: string;
}

/** A piece sent for the wrong place in the file; `received` is where it ends now. */
export class PieceOffsetError extends UploadError {
  received: number;
  constructor(received: number) {
    super("That piece isn't the next one.", 409);
    this.received = received;
  }
}

const folderOf = (root: string) => path.join(root, FOLDER);
const dataPath = (dir: string, meta: PiecesMeta) => path.join(dir, `data.${meta.extension}`);

function readMeta(dir: string): PiecesMeta | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")) as PiecesMeta;
  } catch {
    return null;
  }
}

/** The file's folder and record, when `id` is one of `owner`'s in this root. */
function openPieces(root: string, owner: string, id: string): { dir: string; meta: PiecesMeta } {
  const dir = ID_PATTERN.test(id) ? path.join(folderOf(root), id) : null;
  const meta = dir ? readMeta(dir) : null;
  if (!dir || !meta || meta.owner !== owner) throw new UploadError("This upload isn't open any more. Start it again.", 404);
  return { dir, meta };
}

/** Removes files nobody finished within a day. Returns how many went. */
export function sweepStalePieces(root: string, now = Date.now()): number {
  let removed = 0;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(folderOf(root), { withFileTypes: true }); } catch { return 0; }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(folderOf(root), entry.name);
    const meta = readMeta(dir);
    const born = meta ? Date.parse(meta.createdAt) : fs.statSync(dir).mtimeMs;
    if (!Number.isFinite(born) || now - born > STALE_MS) {
      fs.rmSync(dir, { recursive: true, force: true });
      removed++;
    }
  }
  return removed;
}

/** Opens a file to come in pieces, after the policy's checks on its name and size. */
export function startPieces(root: string, owner: string, input: { name: string; size: number }, policy: UploadPolicy): { id: string } {
  const filename = sanitizeFilename(input.name);
  const extension = path.extname(filename).slice(1).toLowerCase();
  if (!policy.accept.map((ext) => ext.toLowerCase()).includes(extension)) {
    throw new UploadError(`Unsupported file type "${filename}". Allowed: ${policy.accept.join(", ")}.`, 415);
  }
  if (!Number.isSafeInteger(input.size) || input.size <= 0) throw new UploadError(`The uploaded file "${filename}" is empty.`, 400);
  if (policy.maxBytes != null && input.size > policy.maxBytes) {
    throw new UploadError(`"${filename}" is larger than the ${formatLimit(policy.maxBytes)} limit.`, 413);
  }
  sweepStalePieces(root);
  const id = nanoid(21);
  const dir = path.join(folderOf(root), id);
  fs.mkdirSync(dir, { recursive: true });
  const meta: PiecesMeta = { owner, filename, extension, size: input.size, createdAt: new Date().toISOString() };
  fs.writeFileSync(dataPath(dir, meta), "");
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta));
  return { id };
}

/** Appends one piece at `offset`; resolves with how much of the file is now held. */
export async function appendPiece(root: string, owner: string, id: string, offset: number, body: Readable): Promise<number> {
  const { dir, meta } = openPieces(root, owner, id);
  const file = dataPath(dir, meta);
  const held = fs.statSync(file).size;
  if (offset !== held) throw new PieceOffsetError(held);

  const out = fs.createWriteStream(file, { flags: "a" });
  let bytes = 0;
  let refused: UploadError | null = null;
  try {
    for await (const chunk of body) {
      const buffer = chunk as Buffer;
      bytes += buffer.length;
      if (bytes > PIECE_MAX_BYTES) refused = new UploadError(`A piece may be at most ${formatLimit(PIECE_MAX_BYTES)}.`, 413);
      else if (held + bytes > meta.size) refused = new UploadError(`"${meta.filename}" is longer than it said it would be.`, 400);
      if (refused) break;
      if (!out.write(buffer)) await new Promise<void>((resolve) => out.once("drain", resolve));
    }
  } catch {
    refused = new UploadError("The piece was cut off. Send it again.", 400);
  } finally {
    await new Promise<void>((resolve) => out.end(resolve));
  }
  if (refused) {
    // Back to where it was, so the piece can simply be sent again.
    fs.truncateSync(file, held);
    throw refused;
  }
  return held + bytes;
}

/** The finished files, ready to file as a received batch. All or nothing: one
 *  unfinished or unknown file refuses the lot (nothing is removed). */
export function takePieces(root: string, owner: string, ids: string[]): ReceivedUpload[] {
  if (new Set(ids).size !== ids.length) throw new UploadError("The same file was sent twice.", 400);
  return ids.map((id) => {
    const { dir, meta } = openPieces(root, owner, id);
    const file = dataPath(dir, meta);
    if (fs.statSync(file).size !== meta.size) throw new UploadError(`"${meta.filename}" hasn't finished uploading.`, 409);
    return { tmpPath: file, filename: meta.filename, extension: meta.extension, sizeBytes: meta.size };
  });
}

/** Removes these files' pieces (after filing, or on giving up). */
export function dropPieces(root: string, ids: string[]): void {
  for (const id of ids) {
    if (ID_PATTERN.test(id)) fs.rmSync(path.join(folderOf(root), id), { recursive: true, force: true });
  }
}
