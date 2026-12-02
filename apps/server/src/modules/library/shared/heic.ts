// A phone's photo is often HEIC (the iPhone camera's default), which neither a
// browser nor the engine's image library can open. Wherever the server needs to
// LOOK at one — a Gallery thumbnail or face scan, a document's text or viewer —
// it becomes a JPEG first. The file on disk is never changed.
//
// From BYTES, never from a path: an encrypted document library has no plain file
// to point a decoder at, and must not get one (docs/documents-plan.md, 2.3
// "Files"). The decoder is libheif compiled to WebAssembly (`heic-decode`), which
// reads a buffer, tiled iPhone grids included. ffmpeg cannot stand in: the
// bundled 6.1 reads HEIF as a video container and finds no "moov" in a still
// photo, from a path or a pipe alike (tried 2026-12-01 on libheif's own example).
// sharp's prebuilt libvips reads a HEIC's header (size, EXIF) but has no HEVC
// decoder for its pixels.
//
// libheif decodes on the thread that calls it, about 80 ms a megapixel, so a
// 12-megapixel phone photo would stop the whole server for a second. It runs
// in a worker thread of its own: started on first use, one picture at a time,
// let go after a minute with nothing to do. sharp makes the JPEG on the main
// thread, as it does everywhere, off the event loop on its own threads.
//
// Documents and Gallery share it (library/shared): one worker and one queue, so
// a gallery scan and a document upload never hold two whole pictures at once.
// PDFs still never open here (docs/documents-plan.md, R5).
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import sharp from "sharp";
import { log } from "../../../core/logger.js";

/** Bigger than any phone takes (48 MP is the largest today), and small enough
 *  that one picture's pixels (4 bytes each) cannot exhaust the server. */
export const MAX_HEIC_PIXELS = 50_000_000;

export type HeicConverter = (bytes: Buffer) => Promise<Buffer | null>;

// The brands of an HEVC-coded HEIF (ISO/IEC 23008-12 Annex B). AVIF is HEIF
// too, but sharp reads it, so it is not this decoder's business.
const HEVC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs"]);

/** Whether these bytes open like a HEIC: an `ftyp` box first, naming an HEVC
 *  brand as its major or a compatible brand. Needs only the first 64 bytes. */
export function looksLikeHeic(head: Buffer): boolean {
  if (head.length < 16 || head.toString("latin1", 4, 8) !== "ftyp") return false;
  const boxEnd = Math.min(head.readUInt32BE(0), head.length);
  // major brand at 8, minor version at 12, compatible brands from 16
  if (HEVC_BRANDS.has(head.toString("latin1", 8, 12))) return true;
  for (let at = 16; at + 4 <= boxEnd; at += 4) {
    if (HEVC_BRANDS.has(head.toString("latin1", at, at + 4))) return true;
  }
  return false;
}

// The worker's code, with no file of its own to find. Node runs it as an ES
// module in the built server (this package is "type": "module") and as
// CommonJS under vitest, so it uses only what both have: dynamic import(), and
// no require, no top-level await. It is handed the decoder as a file URL, so
// nothing depends on where it resolves from.
const WORKER_SOURCE = `
(async () => {
const { parentPort, workerData } = await import("node:worker_threads");
const loaded = await import(workerData.decoder);
const decode = loaded.default ?? loaded;
parentPort.on("message", async ({ id, bytes, maxPixels }) => {
  let images = null;
  try {
    images = await decode.all({ buffer: new Uint8Array(bytes) });
    const first = images[0];
    if (!first) throw new Error("no picture in the file");
    if (first.width * first.height > maxPixels) throw new Error("the picture is too large: " + first.width + "x" + first.height);
    const { width, height, data } = await first.decode();
    const pixels = data.buffer;
    parentPort.postMessage({ id, width, height, pixels }, [pixels]);
  } catch (err) {
    parentPort.postMessage({ id, error: err && err.message ? err.message : String(err) });
  } finally {
    if (images) images.dispose();
  }
});
})();
`;

const IDLE_MS = 60_000;

interface Answer { id: number; width?: number; height?: number; pixels?: ArrayBuffer; error?: string }

let worker: Worker | null = null;
let idleTimer: NodeJS.Timeout | null = null;
let nextId = 0;
const waiting = new Map<number, (answer: Answer) => void>();
let turn: Promise<unknown> = Promise.resolve();

function stopWorker(): void {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  const stopping = worker;
  worker = null;
  if (stopping) void stopping.terminate();
}

function startWorker(): Worker {
  if (worker) return worker;
  const decoder = pathToFileURL(createRequire(import.meta.url).resolve("heic-decode")).href;
  const started = new Worker(WORKER_SOURCE, { eval: true, workerData: { decoder } });
  // Never what keeps the server, or a test run, from ending.
  started.unref();
  started.on("message", (answer: Answer) => {
    const resolve = waiting.get(answer.id);
    waiting.delete(answer.id);
    resolve?.(answer);
  });
  const lost = (why: string) => {
    if (worker === started) worker = null;
    for (const [id, resolve] of waiting) resolve({ id, error: why });
    waiting.clear();
  };
  started.on("error", (err: unknown) => lost(err instanceof Error ? err.message : String(err)));
  started.on("exit", (code) => lost(`the HEIC decoder stopped (exit ${code})`));
  worker = started;
  return started;
}

/** Decode in the worker; the RGBA pixels, or why not. */
function decodeInWorker(bytes: Buffer): Promise<Answer> {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  const running = startWorker();
  const id = nextId++;
  return new Promise<Answer>((resolve) => {
    waiting.set(id, resolve);
    // A copy the worker may own: the caller's buffer stays the caller's.
    const copy = new Uint8Array(bytes).buffer;
    running.postMessage({ id, bytes: copy, maxPixels: MAX_HEIC_PIXELS }, [copy]);
  }).finally(() => {
    if (waiting.size === 0 && worker) {
      idleTimer = setTimeout(stopWorker, IDLE_MS);
      idleTimer.unref();
    }
  });
}

const decodeHeic: HeicConverter = async (bytes) => {
  const answer = await decodeInWorker(bytes);
  if (answer.error || !answer.pixels || !answer.width || !answer.height) {
    log.warn(`HEIC: could not decode a photo: ${answer.error ?? "no picture came back"}`);
    return null;
  }
  try {
    return await sharp(Buffer.from(answer.pixels), { raw: { width: answer.width, height: answer.height, channels: 4 } })
      .jpeg({ quality: 90 })
      .toBuffer();
  } catch (err) {
    log.warn({ err }, "HEIC: could not make a JPEG of a decoded photo");
    return null;
  }
};

let converter: HeicConverter = decodeHeic;

/** The photo as a JPEG, or null when it cannot be decoded (a damaged file, a
 *  picture over MAX_HEIC_PIXELS). One at a time: each holds a whole picture's
 *  pixels in memory. Never throws. */
export function heicToJpeg(bytes: Buffer): Promise<Buffer | null> {
  const result = turn.then(() => converter(bytes)).catch(() => null);
  turn = result;
  return result;
}

/** Tests put a stand-in in place; null restores the real one. */
export function setHeicConverter(next: HeicConverter | null): void {
  converter = next ?? decodeHeic;
}

/** Tests: stop the worker now rather than after it has been idle a minute. */
export function stopHeicDecoder(): void {
  stopWorker();
}
