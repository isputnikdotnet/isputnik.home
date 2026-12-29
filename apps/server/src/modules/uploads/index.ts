import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { nanoid } from "nanoid";
import type { FastifyRequest } from "fastify";
import type { MultipartFile } from "@fastify/multipart";

// Generic, streaming file-upload primitive shared by every module that accepts
// uploads (backups, library media). The defining rule: the file is streamed
// straight to a temp file on disk and never buffered in memory, so a 600 MB
// audiobook costs the same memory as a 1 KB note. Each caller supplies its
// own policy (allowed extensions + max size); the route owns what happens to the
// temp file afterwards (validate, move into place) and final cleanup.
//
// @fastify/multipart is registered globally in index.ts; this just drives its
// request.file() / request.files() streams with explicit, version-agnostic size
// enforcement. The global registration allows one file per request; batch callers
// (receiveUploadBatch) raise that per request. NOTE: the plugin defaults its
// per-file size cap to fastify's bodyLimit (1 MiB) — far too small for media —
// so both receivers lift it to Infinity and the policy's maxBytes check below is
// the single point of size enforcement.

export interface UploadPolicy {
  // Dotless, lowercase extensions, e.g. ["zip", "sqlite"]. Matched case-insensitively.
  accept: string[];
  // Hard cap in bytes per file, or null for no limit (enforced while streaming).
  maxBytes: number | null;
}

export interface ReceivedUpload {
  // Temp file the upload was streamed into; caller moves it into place, then ensures
  // it is removed (receiveUpload already removes it on every failure path).
  tmpPath: string;
  // Sanitized original filename as sent by the client (basename only).
  filename: string;
  // Dotless, lowercase extension derived from filename.
  extension: string;
  sizeBytes: number;
}

// Thrown for client-correctable problems; statusCode maps straight onto the reply.
export class UploadError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "UploadError";
    this.statusCode = statusCode;
  }
}

export function formatLimit(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${Math.round(mb)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// Whitespace and dots off both ends. Walked rather than matched: a regex anchored
// at the end (/[\s.]+$/) retries from every character of a long run of spaces, so a
// crafted name of a few tens of KB would hold the whole server for seconds.
function trimSpacesAndDots(name: string): string {
  const trimmable = (at: number) => /[\s.]/.test(name.charAt(at));
  let start = 0;
  let end = name.length;
  while (start < end && trimmable(start)) start++;
  while (end > start && trimmable(end - 1)) end--;
  return name.slice(start, end);
}

// Strip any path components and filesystem-hostile characters so a client can't
// influence where the file lands. Unicode (Cyrillic titles, accents) is preserved —
// audiobook track names become chapter titles, so mangling them matters.
export function sanitizeFilename(name: string): string {
  const base = path.basename(name || "")
    // eslint-disable-next-line no-control-regex -- stripping control characters from the name is the point
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_");
  return trimSpacesAndDots(base) || "upload";
}

// Streams one multipart file part into a temp file under destDir, enforcing the
// policy. Shared by the single and batch receivers.
async function receivePart(part: MultipartFile, policy: UploadPolicy, destDir: string): Promise<ReceivedUpload> {
  const filename = sanitizeFilename(part.filename);
  const extension = path.extname(filename).slice(1).toLowerCase();
  const accept = policy.accept.map((ext) => ext.toLowerCase());
  if (!accept.includes(extension)) {
    part.file.resume(); // drain the stream so the request can complete cleanly
    throw new UploadError(`Unsupported file type "${filename}". Allowed: ${policy.accept.join(", ")}.`, 415);
  }

  fs.mkdirSync(destDir, { recursive: true });
  const tmpPath = path.join(destDir, `.upload-${nanoid(12)}.${extension}`);

  let bytes = 0;
  let tooLarge = false;
  part.file.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (policy.maxBytes != null && bytes > policy.maxBytes && !tooLarge) {
      tooLarge = true;
      part.file.destroy(); // stop reading; pipeline below rejects, we map to 413
    }
  });

  try {
    await pipeline(part.file, fs.createWriteStream(tmpPath));
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    if (tooLarge) {
      throw new UploadError(`"${filename}" is larger than the ${formatLimit(policy.maxBytes!)} limit.`, 413);
    }
    throw new UploadError(err instanceof Error ? err.message : "Upload failed.", 400);
  }

  // destroy() can land after pipeline resolves on the last chunk — re-check.
  if (tooLarge) {
    fs.rmSync(tmpPath, { force: true });
    throw new UploadError(`"${filename}" is larger than the ${formatLimit(policy.maxBytes!)} limit.`, 413);
  }
  if (bytes === 0) {
    fs.rmSync(tmpPath, { force: true });
    throw new UploadError(`The uploaded file "${filename}" is empty.`, 400);
  }

  return { tmpPath, filename, extension, sizeBytes: bytes };
}

// Streams the single uploaded file into a temp file under destDir, enforcing the
// policy. Resolves with the temp file's details; rejects with UploadError on a
// policy violation (and always removes the partial temp file first).
export async function receiveUpload(
  request: FastifyRequest,
  policy: UploadPolicy,
  destDir: string
): Promise<ReceivedUpload> {
  if (!request.isMultipart()) {
    throw new UploadError("Expected a multipart/form-data upload.", 415);
  }

  const part = await request.file({ limits: { fileSize: Infinity } });
  if (!part) {
    throw new UploadError("No file was uploaded.", 400);
  }

  return receivePart(part, policy, destDir);
}

// Streams every uploaded file of a multipart request into temp files under destDir
// (overriding the global one-file-per-request limit for this request only). All-or-
// nothing: any policy violation or stream failure removes every temp file already
// written and rejects, so the caller never deals with a partial batch.
export async function receiveUploadBatch(
  request: FastifyRequest,
  policy: UploadPolicy,
  destDir: string,
  maxFiles: number
): Promise<ReceivedUpload[]> {
  if (!request.isMultipart()) {
    throw new UploadError("Expected a multipart/form-data upload.", 415);
  }

  const received: ReceivedUpload[] = [];
  try {
    // files: maxFiles + 1 lets the loop see the overflow part and raise the
    // friendlier UploadError below instead of busboy's terse "reach files limit".
    for await (const part of request.files({ limits: { files: maxFiles + 1, fields: 10, fileSize: Infinity } })) {
      if (received.length >= maxFiles) {
        part.file.resume();
        throw new UploadError(`Too many files — at most ${maxFiles} per upload.`, 413);
      }
      received.push(await receivePart(part, policy, destDir));
    }
  } catch (err) {
    for (const file of received) {
      fs.rmSync(file.tmpPath, { force: true });
    }
    if (err instanceof UploadError) throw err;
    // @fastify/multipart raises FST_*-coded errors that carry their own status.
    const statusCode = (err as { statusCode?: unknown }).statusCode;
    throw new UploadError(
      err instanceof Error ? err.message : "Upload failed.",
      typeof statusCode === "number" ? statusCode : 400
    );
  }

  if (received.length === 0) {
    throw new UploadError("No files were uploaded.", 400);
  }
  return received;
}
