// The one way a document's bytes leave this server (docs/documents-plan.md, R5,
// R6): the viewer's file route and the "To file" tray both send through here, so
// the headers that keep a hostile file harmless and a private one out of caches
// are written in a single place.
import fs from "node:fs";
import type { FastifyReply, FastifyRequest } from "fastify";
import { negotiateFileRequest, pipeFileToReply } from "../shared/document-stream.js";
import type { DocumentFormat } from "./formats.js";
import { onDocumentsLock } from "./sealed/library.js";
import type { SealedFile } from "./sealed/format.js";

export interface SendOptions {
  filePath: string;
  /** The format the file was VERIFIED as; its type is sent, never the file's own. */
  format: DocumentFormat;
  fileName: string;
  /** As an attachment rather than shown in the page. */
  download: boolean;
  /** Called once, when a transfer starts (not for each range of one): where the
   *  caller records that the document was opened. */
  onStart?: () => void;
}

/** A picture made for the page from a file a browser cannot show (a HEIC photo
 *  as a JPEG): whole, never cached, under the same headers as a file. */
export function sendDocumentPicture(reply: FastifyReply, jpeg: Buffer): void {
  reply.hijack();
  reply.raw.writeHead(200, {
    "Content-Type": "image/jpeg",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
    "Content-Length": jpeg.length,
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'self'"
  });
  reply.raw.end(jpeg);
}

function documentHeaders(format: DocumentFormat, fileName: string, download: boolean): Record<string, string | number> {
  const asciiName = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  return {
    // The type is ours, from the format the content was checked against — never
    // the file's or the client's — and the browser is told not to second-guess it.
    "Content-Type": format.mime,
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    // Shown only inside this app's own pages. An image or text gets the full
    // sandbox; a PDF cannot (a sandboxed frame has no PDF viewer), so it gets
    // everything short of it: no script, no network, no forms, no framing elsewhere.
    "Content-Security-Policy": format.image || format.id === "text"
      ? "sandbox; default-src 'none'; frame-ancestors 'self'"
      : "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; form-action 'none'"
  };
}

/** Sends the file, with range support. Answers 304/416 itself. The caller has
 *  already decided the asker may have it and that the file exists. */
export function sendDocument(request: FastifyRequest, reply: FastifyReply, options: SendOptions): void {
  const { filePath, format, fileName, download } = options;
  const stat = fs.statSync(filePath);
  // Nothing of a document stays in a browser cache.
  const negotiated = negotiateFileRequest(request, reply, stat, "private, no-store");
  if (!negotiated) return;
  const { range, validators } = negotiated;
  if (!range || range.start === 0) options.onStart?.();

  reply.hijack();
  const headers = { ...documentHeaders(format, fileName, download), ...validators };
  // Standard libraries share the Documents lock too. Stop their streams just
  // as for sealed files, and release the listener when a transfer finishes.
  const stopListening = onDocumentsLock(() => reply.raw.destroy());
  reply.raw.once("close", stopListening);
  if (range) {
    reply.raw.writeHead(206, { ...headers, "Content-Range": `bytes ${range.start}-${range.end}/${stat.size}`, "Content-Length": range.size });
    pipeFileToReply(reply, filePath, { start: range.start, end: range.end });
  } else {
    reply.raw.writeHead(200, { ...headers, "Content-Length": stat.size });
    pipeFileToReply(reply, filePath);
  }
}

// ── From an encrypted library ────────────────────────────────────────────────

// Every sealed document on its way to a browser. Lock now ends them all: a
// transfer in progress stops where it is (docs/documents-plan.md, 2.3).
const sealedTransfers = new Set<() => void>();
onDocumentsLock(() => {
  for (const end of [...sealedTransfers]) end();
});

/** How many sealed documents are being sent right now. For tests. */
export function sealedTransfersOpen(): number {
  return sealedTransfers.size;
}

/** Sends a document of an encrypted library: the same headers and range rules as
 *  a plain one, decrypting only the chunks the range touches. Takes the opened
 *  file and closes it, however the transfer ends. */
export function sendSealedDocument(request: FastifyRequest, reply: FastifyReply, options: Omit<SendOptions, "filePath"> & { file: SealedFile }): void {
  const { file, format, fileName, download } = options;
  const stat = { size: file.size, mtimeMs: file.mtimeMs, mtime: new Date(file.mtimeMs) } as fs.Stats;
  const negotiated = negotiateFileRequest(request, reply, stat, "private, no-store");
  if (!negotiated) { file.close(); return; }
  const { range, validators } = negotiated;
  if (!range || range.start === 0) options.onStart?.();

  reply.hijack();
  const raw = reply.raw;
  const headers = { ...documentHeaders(format, fileName, download), ...validators };
  const from = range ? range.start : 0;
  const to = range ? range.end : file.size - 1;
  if (range) raw.writeHead(206, { ...headers, "Content-Range": `bytes ${range.start}-${range.end}/${file.size}`, "Content-Length": range.size });
  else raw.writeHead(200, { ...headers, "Content-Length": file.size });

  const pieces = file.read(from, to);
  let over = false;
  const finish = (cut: boolean) => {
    if (over) return;
    over = true;
    sealedTransfers.delete(end);
    file.close();
    // A transfer cut short is torn down, not ended: the browser must not take
    // half a document for a whole one.
    if (cut) raw.destroy(); else raw.end();
  };
  const end = () => finish(true);
  sealedTransfers.add(end);
  raw.on("close", () => finish(true));

  // One chunk at a time, waiting whenever the browser is slower than the disk.
  const pump = () => {
    if (over) return;
    try {
      for (;;) {
        const next = pieces.next();
        if (next.done) { finish(false); return; }
        if (!raw.write(next.value)) { raw.once("drain", pump); return; }
      }
    } catch {
      finish(true);
    }
  };
  pump();
}
