// The one way a document's bytes leave this server (docs/documents-plan.md, R5,
// R6): the viewer's file route and the "To file" tray both send through here, so
// the headers that keep a hostile file harmless and a private one out of caches
// are written in a single place.
import fs from "node:fs";
import type { FastifyReply, FastifyRequest } from "fastify";
import { negotiateFileRequest, pipeFileToReply } from "../shared/document-stream.js";
import type { DocumentFormat } from "./formats.js";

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

  const asciiName = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  reply.hijack();
  const headers: Record<string, string | number> = {
    // The type is ours, from the format the content was checked against — never
    // the file's or the client's — and the browser is told not to second-guess it.
    "Content-Type": format.mime,
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    // Shown only inside this app's own pages. An image gets the full sandbox; a
    // PDF cannot (a sandboxed frame has no PDF viewer), so it gets everything
    // short of it: no script, no network, no forms, no framing elsewhere.
    "Content-Security-Policy": format.image
      ? "sandbox; default-src 'none'; frame-ancestors 'self'"
      : "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; form-action 'none'",
    ...validators
  };
  if (range) {
    reply.raw.writeHead(206, { ...headers, "Content-Range": `bytes ${range.start}-${range.end}/${stat.size}`, "Content-Length": range.size });
    pipeFileToReply(reply, filePath, { start: range.start, end: range.end });
  } else {
    reply.raw.writeHead(200, { ...headers, "Content-Length": stat.size });
    pipeFileToReply(reply, filePath);
  }
}
