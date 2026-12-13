// Which photos are photos of sensitive papers (docs/sensitive-info-plan.md, P2).
// Two steps, because a scene score alone cannot say it (scene/search.ts: SigLIP
// scores run low and no single floor separates "there" from "not there"):
//
// 1. Candidates, from the vector search by what a photo shows already keeps. A
//    photo is a candidate when it is nearer to papers — a passport, a card, a page
//    of text — than to anything ordinary a family photographs, by a margin. Rank
//    against rank, not against a floor; no call to the engine per photo.
// 2. Confirmation, by reading the candidate's text (the faces container's text
//    reader, as Documents uses) and running the same detector as Documents
//    (shared/sensitive.ts). A candidate whose text says nothing is not flagged:
//    a photo of a card's back may slip through, which is accepted.
//
// Nothing read is kept: the text is dropped as soon as the kinds are known.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { db } from "../../../../db.js";
import { log } from "../../../../core/logger.js";
import { renderInTurn } from "../../shared/thumbnail.js";
import { validateLibrarySource } from "../../shared/library-source.js";
import { pathIsInside } from "../../shared/storage-roots.js";
import { SENSITIVE_DETECTOR_VERSION, detectSensitive } from "../../shared/sensitive.js";
import { paperPhrases } from "../../shared/sensitive-phrases.js";
import { decodePhotoToJpeg } from "../media.js";
import { SCENE_DIMENSIONS, SCENE_MODEL } from "../scene/model-id.js";
import { sceneEngine } from "../scene/engine-client.js";
import { sceneLibraryIds, sceneSearchEnabled } from "../scene/settings.js";
import { DocumentEngineError, NoDocumentEngineError, documentEngine } from "../../document/text/engine-client.js";
import { photoCheckOn, recordPhotoFindings } from "./store.js";

/** Bumped when the phrases or the margin change, so every photo is looked at again. */
const CANDIDATE_VERSION = 1;
/** What a photo's check row records: the detector's version and the candidates'. */
export const PHOTO_CHECK_VERSION = SENSITIVE_DETECTOR_VERSION * 100 + CANDIDATE_VERSION;

// What papers look like, and what a family's photos usually are. A candidate is
// nearer its best paper phrase than its best ordinary one by CANDIDATE_MARGIN.
// Receipts and screenshots are papers here on purpose: the reader decides.
export const PAPER_PHRASES = [
  "a photo of a passport", "an identity card", "a driver's license", "a bank card", "a credit card",
  "a printed document", "a letter on paper", "a form filled in by hand", "a medical prescription",
  "a bank statement", "a receipt", "a page of text", "a certificate with a stamp", "a screenshot of text"
];
export const ORDINARY_PHRASES = [
  "people smiling", "a landscape", "food on a plate", "a pet", "a building", "a child playing",
  "a beach", "a car", "flowers", "a party", "a city street", "a sunset", "a room", "people playing sports"
];
/**
 * Measured 2026-12-13 against isputnik.faces 0.3.0 on the demo set: 319 ordinary
 * photos and 11 papers (scans, phone photos, a passport, a bank card, a bank letter).
 * Every paper scored 0.040 or more (phone photos of papers on a table about 0.10);
 * ordinary photos ran from -0.12 to 0.10, and those above 0.04 were mostly phone
 * pictures of screens and pages. At 0.02, 18 of the 319 (6%) are read, and every
 * paper clears it with room to spare. The reader is the real gate: of 120 ordinary
 * photos read, down to -0.03, none was flagged. Lower it to catch more, at the cost
 * of reading time; never raise it past the papers.
 */
export const CANDIDATE_MARGIN = 0.02;

/** Photos whose text is read in one run, at most; the rest wait for the next. */
const READS_PER_RUN = 300;
/** A run stops after this long; what is left continues the next night. */
const RUN_TIME_LIMIT_MS = 60 * 60 * 1000;
/** Long side of the picture sent to the reader: a page photographed at about 200 dpi. */
const READ_LONG_SIDE = 2400;

let phraseCache: { model: string; papers: Float32Array[]; ordinary: Float32Array[] } | null = null;

async function phraseVectors(): Promise<{ papers: Float32Array[]; ordinary: Float32Array[] }> {
  if (phraseCache?.model === SCENE_MODEL) return phraseCache;
  const engine = sceneEngine();
  const papers: Float32Array[] = [];
  const ordinary: Float32Array[] = [];
  // One at a time: the engine is shared with every other scan.
  for (const phrase of PAPER_PHRASES) papers.push(await engine.embedText(phrase));
  for (const phrase of ORDINARY_PHRASES) ordinary.push(await engine.embedText(phrase));
  phraseCache = { model: SCENE_MODEL, papers, ordinary };
  return phraseCache;
}

/** Forget the phrase vectors (tests; a different engine). */
export function clearPhotoCheckCache(): void {
  phraseCache = null;
}

/** How much nearer to papers than to ordinary photos a stored vector is. */
export function paperMargin(stored: Buffer, papers: Float32Array[], ordinary: Float32Array[]): number {
  const values = new Int8Array(stored.buffer, stored.byteOffset, SCENE_DIMENSIONS);
  let norm = 0;
  for (const value of values) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  const best = (phrases: Float32Array[]) => {
    let top = -Infinity;
    for (const phrase of phrases) {
      let sum = 0;
      for (let i = 0; i < SCENE_DIMENSIONS; i += 1) sum += phrase[i] * values[i];
      top = Math.max(top, sum / norm);
    }
    return top;
  };
  return best(papers) - best(ordinary);
}

export interface PhotoCheckResult {
  /** Photos looked at (scored) in this run. */
  checked: number;
  /** Of those, how many were read for text. */
  read: number;
  /** Of those read, how many look like a sensitive paper. */
  flagged: number;
  /** Candidates waiting for the reader (it was away, or the run ran out). */
  waiting: number;
  /** Why nothing, or less than everything, was done. */
  reason?: string;
}

const yieldToOthers = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The photo's file on disk, or null when it cannot be reached. */
function photoFile(itemId: string): { absolutePath: string; rotation: number } | null {
  const row = db.prepare(`
    SELECT gd.relative_path, gd.rotation, l.source_path
    FROM library_items li JOIN libraries l ON l.id = li.library_id JOIN gallery_details gd ON gd.item_id = li.id
    WHERE li.id = ? AND li.deleted_at IS NULL AND gd.kind = 'photo'
  `).get(itemId) as { relative_path: string; rotation: number | null; source_path: string } | undefined;
  if (!row) return null;
  let root: string;
  try { root = validateLibrarySource(row.source_path); } catch { return null; }
  const absolutePath = path.resolve(root, ...row.relative_path.split("/"));
  if (!pathIsInside(absolutePath, root) || !fs.existsSync(absolutePath)) return null;
  return { absolutePath, rotation: [90, 180, 270].includes(row.rotation ?? 0) ? row.rotation! : 0 };
}

/** The photo upright, as a JPEG the reader takes; null when it cannot be decoded.
 *  Read into a Buffer: libvips holds a file it opened by path (CLAUDE.md). */
async function readablePicture(file: { absolutePath: string; rotation: number }): Promise<Buffer | null> {
  const render = async (input: Buffer): Promise<Buffer | null> => {
    let out: Buffer | null = null;
    await renderInTurn([async () => {
      const upright = sharp(input, { failOn: "none" }).rotate();
      out = await (file.rotation ? upright.rotate(file.rotation) : upright)
        .resize(READ_LONG_SIDE, READ_LONG_SIDE, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .toColourspace("srgb")
        .jpeg({ quality: 85 })
        .toBuffer();
    }]);
    return out;
  };
  try {
    return await render(await fs.promises.readFile(file.absolutePath));
  } catch {
    const decoded = await decodePhotoToJpeg(file.absolutePath);
    if (!decoded) return null;
    try { return await render(decoded); } catch { return null; }
  }
}

/** Photos with a vector that this version of the check has not looked at, a batch at a time. */
function unchecked(after: string, limit: number): { id: string; vector: Buffer }[] {
  const libraries = sceneLibraryIds();
  if (libraries.length === 0) return [];
  return db.prepare(`
    SELECT v.item_id AS id, v.vector AS vector
    FROM gallery_scene_vectors v
    JOIN library_items li ON li.id = v.item_id AND li.deleted_at IS NULL
    JOIN gallery_details gd ON gd.item_id = li.id AND gd.kind = 'photo'
    LEFT JOIN gallery_sensitive_checked c ON c.item_id = v.item_id
    WHERE v.model = ? AND length(v.vector) = ${SCENE_DIMENSIONS}
      AND li.library_id IN (SELECT value FROM json_each(?))
      AND (c.item_id IS NULL OR c.version < ?)
      AND v.item_id > ?
    ORDER BY v.item_id LIMIT ?
  `).all(SCENE_MODEL, JSON.stringify(libraries), PHOTO_CHECK_VERSION, after, limit) as { id: string; vector: Buffer }[];
}

/** Look at every photo not yet looked at by this version of the check: score
 *  them all, read the candidates' text while the reader is there. */
export async function checkPhotos(options: { manual?: boolean } = {}): Promise<PhotoCheckResult> {
  const result: PhotoCheckResult = { checked: 0, read: 0, flagged: 0, waiting: 0 };
  if (!photoCheckOn()) return { ...result, reason: "The check for photos of sensitive papers is off." };
  if (!sceneSearchEnabled()) return { ...result, reason: "Search by what a photo shows is off: photos are checked only once they are described." };

  let phrases: { papers: Float32Array[]; ordinary: Float32Array[] };
  try {
    phrases = await phraseVectors();
  } catch (err) {
    return { ...result, reason: `The faces container cannot describe photos right now (${err instanceof Error ? err.message : String(err)}).` };
  }

  // The reader is asked for once. Without it photos are still scored, and the
  // candidates wait unmarked for a run when it is there.
  let readerAway: string | null = null;
  try {
    await documentEngine().ensure();
  } catch (err) {
    if (!(err instanceof NoDocumentEngineError)) throw err;
    readerAway = err.message;
  }

  const deadline = options.manual ? Number.POSITIVE_INFINITY : Date.now() + RUN_TIME_LIMIT_MS;
  let after = "";
  for (;;) {
    const batch = unchecked(after, 500);
    if (batch.length === 0) break;
    after = batch[batch.length - 1].id;
    for (const photo of batch) {
      // Switched off while this ran: stop, with what was done kept.
      if (!photoCheckOn()) return { ...result, reason: "The check was switched off while it ran." };
      const candidate = paperMargin(photo.vector, phrases.papers, phrases.ordinary) >= CANDIDATE_MARGIN;
      if (!candidate) {
        recordPhotoFindings(photo.id, [], PHOTO_CHECK_VERSION, false);
        result.checked += 1;
        continue;
      }
      if (readerAway || result.read >= READS_PER_RUN || Date.now() > deadline) { result.waiting += 1; continue; }
      const file = photoFile(photo.id);
      const picture = file ? await readablePicture(file) : null;
      let text = "";
      if (picture) {
        try {
          const read = await documentEngine().read(picture, "image/jpeg", { from: 1, count: 1 });
          text = read.results.map((page) => page.text).join("\n");
        } catch (err) {
          // Only "this picture cannot be read" is the photo's fault; anything else is
          // the reader's, and the rest wait for the next run.
          if (!(err instanceof DocumentEngineError && err.kind === "unreadable")) {
            readerAway = err instanceof Error ? err.message : String(err);
            result.waiting += 1;
            continue;
          }
        }
      }
      const findings = detectSensitive(text, paperPhrases());
      recordPhotoFindings(photo.id, findings, PHOTO_CHECK_VERSION, true);
      result.checked += 1;
      result.read += 1;
      if (findings.length > 0) result.flagged += 1;
    }
    await yieldToOthers();
  }
  if (readerAway && result.waiting > 0) {
    log.warn(`sensitive photos: ${result.waiting} photos wait for the text reader (${readerAway}).`);
    result.reason = `The text reader is not available (${readerAway}); ${result.waiting} photo${result.waiting === 1 ? "" : "s"} wait for it.`;
  }
  return result;
}

/** The scheduled job's report, in a sentence. */
export function describePhotoCheck(result: PhotoCheckResult): string {
  if (result.checked === 0 && result.waiting === 0) return result.reason ?? "Every described photo has been checked.";
  const parts = [`Checked ${result.checked} photo${result.checked === 1 ? "" : "s"}`];
  if (result.read > 0) parts.push(`read the text of ${result.read}`);
  parts.push(`${result.flagged} look${result.flagged === 1 ? "s" : ""} like a sensitive paper`);
  const sentence = `${parts.join("; ")}.`;
  if (result.reason) return `${sentence} ${result.reason}`;
  if (result.waiting > 0) return `${sentence} ${result.waiting} more wait for the next run.`;
  return sentence;
}
