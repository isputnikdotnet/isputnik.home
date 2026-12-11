// What a document library holds (docs/documents-plan.md, R5): a short list of file
// kinds, each recognised by its CONTENT as well as its extension. Plain text has no
// signature of its own: it is recognised by being readable UTF-8 with no binary
// bytes, and is served as text/plain in a sandbox, so it can never run as a page. A file whose first
// bytes are not what its extension promises is not catalogued and not accepted as
// an upload — "invoice.pdf" that is really an HTML page or a program never reaches
// a browser under this app's origin.
//
// Home never parses these files. It reads the first bytes to recognise them, and
// serves them back with the type from THIS table, never from the file or the client.
import fs from "node:fs";

export interface DocumentFormat {
  /** Stored in document_items.format. */
  id: "pdf" | "jpeg" | "png" | "tiff" | "heic" | "text";
  mime: string;
  extensions: readonly string[];
  /** A page image a browser shows directly; a PDF opens in its viewer instead. */
  image: boolean;
}

export const DOCUMENT_FORMATS: readonly DocumentFormat[] = [
  { id: "pdf", mime: "application/pdf", extensions: ["pdf"], image: false },
  { id: "jpeg", mime: "image/jpeg", extensions: ["jpg", "jpeg"], image: true },
  { id: "png", mime: "image/png", extensions: ["png"], image: true },
  { id: "tiff", mime: "image/tiff", extensions: ["tif", "tiff"], image: true },
  { id: "heic", mime: "image/heic", extensions: ["heic", "heif"], image: true },
  { id: "text", mime: "text/plain; charset=utf-8", extensions: ["txt", "md"], image: false }
];

/** Dotless lowercase extensions a document library scans and accepts. */
export const DOCUMENT_EXTENSIONS: string[] = DOCUMENT_FORMATS.flatMap((format) => [...format.extensions]);

export function formatForExtension(extension: string): DocumentFormat | null {
  const ext = extension.toLowerCase().replace(/^\./, "");
  return DOCUMENT_FORMATS.find((format) => format.extensions.includes(ext)) ?? null;
}

export function formatById(id: string): DocumentFormat | null {
  return DOCUMENT_FORMATS.find((format) => format.id === id) ?? null;
}

const ascii = (bytes: Buffer, start: number, end: number) => bytes.subarray(start, end).toString("latin1");

/** The format these leading bytes belong to, or null. Needs the first 1 KB at most. */
export function sniffDocumentFormat(head: Buffer): DocumentFormat["id"] | null {
  // "%PDF-" within the first kilobyte: real-world PDFs sometimes carry a few junk
  // bytes before the header, and readers accept that.
  if (head.subarray(0, 1024).includes("%PDF-", 0, "latin1")) return "pdf";
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg";
  if (head.length >= 8 && head[0] === 0x89 && ascii(head, 1, 4) === "PNG" && head[4] === 0x0d && head[5] === 0x0a) return "png";
  if (head.length >= 4) {
    const order = ascii(head, 0, 2);
    if ((order === "II" && head[2] === 0x2a && head[3] === 0x00) || (order === "MM" && head[2] === 0x00 && head[3] === 0x2a)) return "tiff";
  }
  // ISO base media: a box named "ftyp" whose brand is one of the HEIF family.
  if (head.length >= 12 && ascii(head, 4, 8) === "ftyp") {
    const brand = ascii(head, 8, 12);
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) return "heic";
  }
  return null;
}

// Tab, line feed, vertical tab, form feed, carriage return and escape are the
// only control bytes a text file has a reason to hold.
const TEXT_CONTROLS = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1b]);

/** Whether these leading bytes read as plain UTF-8 text: no NUL or other binary
 *  control bytes, and valid UTF-8 up to a character cut off at the end. */
export function looksLikeText(head: Buffer): boolean {
  if (head.length === 0) return false;
  for (const byte of head) {
    if ((byte < 0x20 && !TEXT_CONTROLS.has(byte)) || byte === 0x7f) return false;
  }
  try {
    // stream: a character cut off by the 1 KB read is not an error.
    new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}

/** Whether a file's leading bytes are what its claimed format says. */
export function contentMatches(head: Buffer, claimed: DocumentFormat): boolean {
  const sniffed = sniffDocumentFormat(head);
  // Text is what is left: readable, and not any of the signed formats.
  if (claimed.id === "text") return sniffed === null && looksLikeText(head);
  return sniffed === claimed.id;
}

/** Read a file's first kilobyte and check it against the format its extension
 *  claims. Returns the format, or null when the file is unreadable, empty, of an
 *  unlisted kind, or not what its name says. */
export function verifiedFormat(absolutePath: string, extension: string): DocumentFormat | null {
  const claimed = formatForExtension(extension);
  if (!claimed) return null;
  let head: Buffer;
  try {
    const fd = fs.openSync(absolutePath, "r");
    try {
      const buffer = Buffer.alloc(1024);
      const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
      head = buffer.subarray(0, read);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
  return contentMatches(head, claimed) ? claimed : null;
}
