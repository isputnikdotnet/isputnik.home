// An upload into an ENCRYPTED document library. The ordinary receiver
// (modules/uploads) streams each file to a temp file and checks it afterwards;
// here a plain copy must never reach the disk, so each file is checked from its
// first bytes as they arrive and sealed as it streams (library.ts). What waits
// in the library's incoming folder for the batch to finish is ciphertext.
//
// All or nothing, as the ordinary upload is: one file that is not what its name
// says, or too large, discards every file of the batch.
import path from "node:path";
import type { FastifyRequest } from "fastify";
import { UploadError, type UploadPolicy } from "../../../uploads/index.js";
import { formatForExtension, sniffDocumentFormat, type DocumentFormat } from "../formats.js";
import { DocumentsLockedError, beginIncoming, discardIncoming, documentsLocked, documentsLockEpoch, type IncomingDocument } from "./library.js";
import type { SealWriter } from "./format.js";

export interface SealedUpload extends IncomingDocument {
  filename: string;
  format: DocumentFormat;
}

/** The first bytes a format is recognised by (formats.ts reads a kilobyte). */
const HEAD_BYTES = 1024;

function safeName(name: string): string {
  const base = path.basename(name || "")
    // eslint-disable-next-line no-control-regex -- stripping control characters from the name is the point
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/^[\s.]+|[\s.]+$/g, "");
  return base || "upload";
}

const megabytes = (bytes: number) => (bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export async function receiveSealedBatch(
  request: FastifyRequest,
  policy: UploadPolicy,
  library: { id: string; root: string },
  maxFiles: number
): Promise<SealedUpload[]> {
  if (!request.isMultipart()) throw new UploadError("Expected a multipart/form-data upload.", 415);
  const epoch = documentsLockEpoch();
  const checkLock = () => {
    if (documentsLocked() || epoch !== documentsLockEpoch()) throw new DocumentsLockedError();
  };
  const accept = policy.accept.map((ext) => ext.toLowerCase());
  const received: SealedUpload[] = [];
  let writing: { writer: SealWriter; path: string } | null = null;
  try {
    for await (const part of request.files({ limits: { files: maxFiles + 1, fields: 10, fileSize: Infinity } })) {
      const filename = safeName(part.filename);
      const extension = path.extname(filename).slice(1).toLowerCase();
      const claimed = accept.includes(extension) ? formatForExtension(extension) : null;
      if (received.length >= maxFiles) {
        part.file.resume();
        throw new UploadError(`Too many files — at most ${maxFiles} per upload.`, 413);
      }
      if (!claimed) {
        part.file.resume();
        throw new UploadError(`Unsupported file type "${filename}". Allowed: ${policy.accept.join(", ")}.`, 415);
      }

      // Held until there is enough to tell what the file is; nothing is written,
      // sealed or not, for a file that is not what its name says.
      let head: Buffer[] = [];
      let headBytes = 0;
      let bytes = 0;
      const start = () => {
        const first = Buffer.concat(head);
        head = [];
        if (sniffDocumentFormat(first.subarray(0, HEAD_BYTES)) !== claimed.id) {
          const err = new UploadError(`"${filename}" is not what its name says: its content is not a .${extension} file. Nothing was uploaded.`, 415);
          (err as UploadError & { code?: string }).code = "document.content_mismatch";
          throw err;
        }
        writing = beginIncoming(library.id, library.root, filename, claimed.id);
        writing.writer.write(first);
      };
      for await (const chunk of part.file as AsyncIterable<Buffer>) {
        checkLock();
        bytes += chunk.length;
        if (policy.maxBytes != null && bytes > policy.maxBytes) {
          part.file.resume();
          throw new UploadError(`"${filename}" is larger than the ${megabytes(policy.maxBytes)} limit.`, 413);
        }
        if (writing) { (writing as { writer: SealWriter }).writer.write(chunk); continue; }
        head.push(chunk);
        headBytes += chunk.length;
        if (headBytes >= HEAD_BYTES) start();
      }
      if (bytes === 0) throw new UploadError(`The uploaded file "${filename}" is empty.`, 400);
      checkLock();
      if (!writing) start();
      const done = writing as unknown as { writer: SealWriter; path: string };
      const { size, fileId } = done.writer.finish();
      received.push({ path: done.path, size, fileId, filename, format: claimed });
      writing = null;
    }
  } catch (err) {
    const open = writing as { writer: SealWriter; path: string } | null;
    open?.writer.abort();
    for (const file of received) discardIncoming(file);
    if (err instanceof UploadError) throw err;
    // The library's own refusals (locked) keep their status.
    const statusCode = (err as { statusCode?: unknown }).statusCode;
    const wrapped = new UploadError(err instanceof Error ? err.message : "Upload failed.", typeof statusCode === "number" ? statusCode : 400);
    (wrapped as UploadError & { code?: unknown }).code = (err as { code?: unknown }).code;
    throw wrapped;
  }
  if (received.length === 0) throw new UploadError("No files were uploaded.", 400);
  return received;
}
