// This server's calls to the engine for what a document SAYS (isputnik.faces,
// POST /faces/api/document/read; docs/documents-plan.md, phase D2). A PDF or a
// picture of a page goes out, its text comes back page by page, and the engine
// keeps nothing. The same container, address and secret as face detection and
// scene search, signed the same way.
//
// Home never opens a PDF itself (R5): the bytes leave here unread, and only text
// and a small picture of the first page come back.
import { identityHeaders } from "../../../apps/gateway.js";
import { appConfigured, appDefinition } from "../../../apps/registry.js";
import { resolveAppSecret } from "../../../apps/pairing.js";
import { SYSTEM_ACTOR } from "../../gallery/faces/engine-client.js";
import { OCR_MODEL } from "./model-id.js";
import { documentTransportProblem } from "./transport.js";

const FACES = appDefinition("faces");

/** A scanned page takes a few seconds on a desktop and several times that on a
 *  small server; a request carries a handful of pages. */
const READ_TIMEOUT_MS = 10 * 60_000;
const PROBE_TIMEOUT_MS = 5_000;
/** What the engine takes in one body (its DETECT_BODY_LIMIT). */
export const MAX_DOCUMENT_BYTES = 64 * 1024 * 1024;
/** Pages asked for per request when the engine does not say how many it takes. */
const DEFAULT_PAGES_PER_REQUEST = 8;

const NOT_PAIRED = "Reading documents needs the isputnik.faces container: pair it on Control panel → Infrastructure › Services.";

/** `unreadable`: this file's own fault (damaged, locked, not a picture). Anything
 *  else is the engine's, and the pass stops instead of blaming documents. */
export type DocumentEngineProblem = "unavailable" | "unreadable" | "refused" | "other";

export class DocumentEngineError extends Error {
  constructor(message: string, readonly kind: DocumentEngineProblem) {
    super(message);
  }
}

/** Thrown when nothing can read documents right now. */
export class NoDocumentEngineError extends Error {}

export interface DocumentEngineStatus {
  available: boolean;
  version: string | null;
  /** Why not, in words a settings page shows; null when available. */
  reason: string | null;
  /** Pages the engine reads per request. */
  pagesPerRequest: number;
}

export interface ReadPage {
  page: number;
  source: "layer" | "ocr";
  text: string;
}

export interface ReadResult {
  /** Pages in the whole document. */
  pages: number;
  results: ReadPage[];
  /** A JPEG of the first page asked for; null unless asked. */
  thumbnail: Buffer | null;
}

interface HealthWire {
  ok?: boolean;
  version?: string;
  ocr?: { model?: string; modelsPresent?: boolean; maxPages?: number };
}

interface ReadWire {
  model?: string;
  pages?: number;
  results?: { page?: number; source?: string; text?: string }[];
  thumbnail?: string | null;
  error?: string;
}

export interface DocumentEngine {
  status(): Promise<DocumentEngineStatus>;
  /** Refuses with NoDocumentEngineError when documents cannot be read; otherwise
   *  says how many pages a request may ask for. Called once per pass. */
  ensure(): Promise<{ pagesPerRequest: number }>;
  /** `type` is the bytes' media type; `from` is 1-based. */
  read(bytes: Buffer, type: string, options: { from: number; count: number; thumbnail?: boolean }): Promise<ReadResult>;
  /** A PDF's pages drawn as JPEGs, `from` 1-based, a few per call (engine 0.4.0
   *  and later; an older one refuses as "unavailable"). Optional so a stand-in
   *  that has no pictures need not pretend. */
  pictures?(pdf: Buffer, options: { from: number; count: number }): Promise<{ pages: number; pictures: { page: number; jpeg: Buffer }[] }>;
}

/** Pages the engine draws per request (its MAX_PICTURE_PAGES). */
export const PICTURE_PAGES_PER_REQUEST = 4;

interface PicturesWire {
  pages?: number;
  pictures?: { page?: number; jpeg?: string }[];
  error?: string;
}

export interface DocumentEngineOptions {
  target?: () => { upstream: string; secret: string };
  fetch?: typeof fetch;
}

const fetchImpl: typeof fetch = (...args) => fetch(...args);

function problemIn(health: HealthWire): string | null {
  if (health.ok !== true) return "The isputnik.faces container answered, but says it is not well.";
  if (!health.ocr) return "The isputnik.faces container is too old to read documents: update it.";
  if (health.ocr.modelsPresent !== true) return "The isputnik.faces container has no text reader in it: it needs a rebuilt image.";
  if (health.ocr.model !== OCR_MODEL) {
    return `The isputnik.faces container reads with a different model (${health.ocr.model ?? "unnamed"}) than this server expects (${OCR_MODEL}): update whichever is older.`;
  }
  return null;
}

export function createDocumentEngine(options: DocumentEngineOptions = {}): DocumentEngine {
  const target = options.target ?? (() => {
    const resolved = resolveAppSecret("faces");
    return { upstream: resolved.upstream, secret: resolved.secret };
  });
  const doFetch = options.fetch ?? fetchImpl;

  const base = () => {
    const { upstream, secret } = target();
    if (!appConfigured(FACES, upstream, secret).enabled) throw new NoDocumentEngineError(NOT_PAIRED);
    const problem = documentTransportProblem(upstream);
    if (problem) throw new NoDocumentEngineError(problem);
    return { upstream, secret };
  };

  const health = async (): Promise<HealthWire> => {
    const { upstream } = base();
    let response: Response;
    try {
      response = await doFetch(`${upstream}${FACES.prefix}/api/health`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), redirect: "error" });
    } catch (err) {
      throw new NoDocumentEngineError(`The isputnik.faces container did not answer (${err instanceof Error ? err.message : String(err)}).`);
    }
    if (!response.ok) throw new NoDocumentEngineError(`The isputnik.faces container answered ${response.status}.`);
    return (await response.json().catch(() => ({}))) as HealthWire;
  };

  const pagesOf = (answer: HealthWire) => {
    const max = answer.ocr?.maxPages;
    return typeof max === "number" && max >= 1 ? Math.floor(max) : DEFAULT_PAGES_PER_REQUEST;
  };

  return {
    async status() {
      try {
        const answer = await health();
        const reason = problemIn(answer);
        return { available: reason === null, version: answer.version ?? null, reason, pagesPerRequest: pagesOf(answer) };
      } catch (err) {
        return { available: false, version: null, reason: err instanceof Error ? err.message : String(err), pagesPerRequest: DEFAULT_PAGES_PER_REQUEST };
      }
    },

    async ensure() {
      const answer = await health();
      const problem = problemIn(answer);
      if (problem) throw new NoDocumentEngineError(problem);
      return { pagesPerRequest: pagesOf(answer) };
    },

    async read(bytes, type, { from, count, thumbnail }) {
      const { upstream, secret } = base();
      const query = new URLSearchParams({ from: String(from), count: String(count), thumb: thumbnail ? "1" : "0" });
      let response: Response;
      try {
        response = await doFetch(`${upstream}${FACES.prefix}/api/document/read?${query}`, {
          method: "POST",
          // Never resend decrypted bytes or identity headers to another address,
          // including an HTTPS → HTTP redirect.
          redirect: "error",
          headers: {
            ...identityHeaders(SYSTEM_ACTOR, secret, { ip: "127.0.0.1", requestId: `home-${Date.now().toString(36)}` }),
            "content-type": type
          },
          // A copy with its own ArrayBuffer: a Buffer's slice of the pool is not
          // what fetch's BodyInit types accept.
          body: new Blob([new Uint8Array(bytes)], { type }),
          signal: AbortSignal.timeout(READ_TIMEOUT_MS)
        });
      } catch (err) {
        throw new DocumentEngineError(`The isputnik.faces container did not answer (${err instanceof Error ? err.message : String(err)}).`, "unavailable");
      }
      if (response.status === 401) throw new DocumentEngineError("The isputnik.faces container refused this server's secret. Check Infrastructure › Services.", "refused");
      const payload = (await response.json().catch(() => ({}))) as ReadWire;
      // 413: larger than the engine takes. 415/422: not something it can open.
      if (response.status === 413 || response.status === 415 || response.status === 422) {
        throw new DocumentEngineError(payload.error ?? `The engine could not open the file (${response.status}).`, "unreadable");
      }
      // 404: an engine from before documents has no such route. 503: no reader in it.
      if (response.status === 404 || response.status === 503) {
        throw new DocumentEngineError(payload.error ?? "The isputnik.faces container cannot read documents: update it.", "unavailable");
      }
      if (!response.ok || !Array.isArray(payload.results) || typeof payload.pages !== "number") {
        throw new DocumentEngineError(payload.error ?? `The engine answered ${response.status}.`, "other");
      }
      // Text from another model would be stored under this server's model id.
      if (payload.model !== OCR_MODEL) {
        throw new DocumentEngineError(`The engine answered with model ${payload.model ?? "unnamed"}, not ${OCR_MODEL}.`, "unavailable");
      }
      const results: ReadPage[] = [];
      for (const entry of payload.results) {
        if (typeof entry.page !== "number" || typeof entry.text !== "string") continue;
        results.push({ page: entry.page, source: entry.source === "layer" ? "layer" : "ocr", text: entry.text });
      }
      return {
        pages: payload.pages,
        results,
        thumbnail: typeof payload.thumbnail === "string" && payload.thumbnail ? Buffer.from(payload.thumbnail, "base64") : null
      };
    },

    async pictures(pdf, { from, count }) {
      const { upstream, secret } = base();
      const query = new URLSearchParams({ from: String(from), count: String(Math.min(count, PICTURE_PAGES_PER_REQUEST)) });
      let response: Response;
      try {
        response = await doFetch(`${upstream}${FACES.prefix}/api/document/pictures?${query}`, {
          method: "POST",
          redirect: "error",
          headers: {
            ...identityHeaders(SYSTEM_ACTOR, secret, { ip: "127.0.0.1", requestId: `home-${Date.now().toString(36)}` }),
            "content-type": "application/pdf"
          },
          body: new Blob([new Uint8Array(pdf)], { type: "application/pdf" }),
          signal: AbortSignal.timeout(READ_TIMEOUT_MS)
        });
      } catch (err) {
        throw new DocumentEngineError(`The isputnik.faces container did not answer (${err instanceof Error ? err.message : String(err)}).`, "unavailable");
      }
      if (response.status === 401) throw new DocumentEngineError("The isputnik.faces container refused this server's secret. Check Infrastructure › Services.", "refused");
      const payload = (await response.json().catch(() => ({}))) as PicturesWire;
      if (response.status === 413 || response.status === 415 || response.status === 422) {
        throw new DocumentEngineError(payload.error ?? `The engine could not open the file (${response.status}).`, "unreadable");
      }
      // 404: an engine from before 0.4.0 draws no pages for home.
      if (response.status === 404 || response.status === 503) {
        throw new DocumentEngineError(payload.error ?? "The isputnik.faces container cannot draw a document's pages: update it.", "unavailable");
      }
      if (!response.ok || !Array.isArray(payload.pictures) || typeof payload.pages !== "number") {
        throw new DocumentEngineError(payload.error ?? `The engine answered ${response.status}.`, "other");
      }
      const pictures: { page: number; jpeg: Buffer }[] = [];
      for (const entry of payload.pictures) {
        if (typeof entry.page === "number" && typeof entry.jpeg === "string" && entry.jpeg) pictures.push({ page: entry.page, jpeg: Buffer.from(entry.jpeg, "base64") });
      }
      return { pages: payload.pages, pictures };
    }
  };
}

let shared: DocumentEngine | null = null;

/** The engine the text pass and the settings page share. */
export function documentEngine(): DocumentEngine {
  shared ??= createDocumentEngine();
  return shared;
}

/** Tests put a stand-in in place; null restores the real one. */
export function setDocumentEngine(engine: DocumentEngine | null): void {
  shared = engine;
}
