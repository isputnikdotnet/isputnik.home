// Papers kept twice (docs/duplicate-documents-plan.md): what is stored to find
// them, how pairs are found, and what "Keep this one" and "Not duplicates" do.
//
//   the same file   the SHA-256 of the file (DD1), taken in the background, one
//                   file at a time; of the plain bytes for a sealed paper too
//   the same text   the text's MinHash and its numbers (DD2), made whenever a
//                   paper's text is stored (text/search.ts)
//
// Pairs are worked out over every document at once, in memory, and kept for a
// minute or until something they depend on changes; who may see which pair is
// decided per request (groupsFor). A paper in a library someone cannot open is
// never named to them.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "../../../../db.js";
import { log } from "../../../../core/logger.js";
import { pathIsInside } from "../../shared/storage-roots.js";
import { documentsLocked, documentsLockEpoch, openSealedDocument, DocumentsLockedError } from "../sealed/library.js";
import { fingerprintOf, candidatePairs, numberCandidates, numbersLevel, printFromBlob, printToBlob, textLevel, MIN_SET_WORDS, PRINT_BYTES, type Fingerprint } from "./fingerprint.js";
import { documentTags, setDocumentTags } from "../tags.js";
import { documentNote, setDocumentCorrespondent, setDocumentNote, MAX_NOTE } from "../details.js";
import { setDocumentCategory } from "../categories.js";
import { setDocumentExpiry } from "../lifecycle.js";
import { documentReminder, setDocumentReminder, MAX_REMINDER_RECIPIENTS } from "../reminders.js";
import { binDocument, isProtected } from "../bin.js";
import { clearAutoFilled } from "../filing.js";

export type DuplicateLevel = "file" | "text" | "maybe";
const STRENGTH: Record<DuplicateLevel, number> = { file: 3, text: 2, maybe: 1 };

export interface DuplicatePair { a: string; b: string; level: DuplicateLevel }

// ── What is stored ───────────────────────────────────────────────────────────

let generation = 0;
/** Something pairs depend on changed: work them out again next time. */
export function duplicatesChanged(): void {
  generation += 1;
}

/** The text's fingerprint, made when the text is stored. */
export function storeFingerprint(itemId: string, text: string): void {
  const print = fingerprintOf(text);
  db.prepare(`
    INSERT INTO document_fingerprints (item_id, words, minhash, numbers) VALUES (?, ?, ?, ?)
    ON CONFLICT(item_id) DO UPDATE SET words = excluded.words, minhash = excluded.minhash, numbers = excluded.numbers
  `).run(itemId, print.words, printToBlob(print), JSON.stringify(print.numbers));
  duplicatesChanged();
}

interface HashRow {
  id: string;
  library_id: string;
  source_path: string;
  relative_path: string;
  stamp: string;
  sealed: number;
}

/** Documents whose file has no hash yet, or changed since it was taken. */
function filesToHash(limit: number): HashRow[] {
  return db.prepare(`
    SELECT * FROM (
      SELECT library_items.id AS id, library_items.library_id AS library_id, libraries.source_path AS source_path,
        document_items.relative_path AS relative_path,
        CASE WHEN document_library_keys.library_id IS NOT NULL THEN 'sealed:' || ifnull(document_sealed_files.file_id, '')
          ELSE document_items.size || ':' || ifnull(document_items.mtime_ms, '') END AS stamp,
        (document_library_keys.library_id IS NOT NULL) AS sealed,
        document_hashes.stamp AS known
      FROM library_items
      JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
      JOIN libraries ON libraries.id = library_items.library_id AND libraries.type = 'document'
      LEFT JOIN document_library_keys ON document_library_keys.library_id = library_items.library_id
      LEFT JOIN document_sealed_files ON document_sealed_files.item_id = library_items.id
      LEFT JOIN document_hashes ON document_hashes.item_id = library_items.id
      WHERE library_items.deleted_at IS NULL
    ) WHERE known IS NULL OR known != stamp
    LIMIT ?
  `).all(limit) as HashRow[];
}

const unhashable = new Set<string>();

async function hashOne(row: HashRow): Promise<string | null> {
  const hash = crypto.createHash("sha256");
  if (row.sealed) {
    const file = openSealedDocument(row.library_id, row.source_path, row.id);
    try {
      for (const chunk of file.read(0, file.size - 1)) hash.update(chunk);
    } finally {
      file.close();
    }
    return hash.digest("hex");
  }
  const filePath = path.join(row.source_path, ...row.relative_path.split("/"));
  if (!pathIsInside(filePath, row.source_path)) return null;
  await new Promise<void>((resolve, reject) => {
    fs.createReadStream(filePath)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve())
      .on("error", reject);
  });
  return hash.digest("hex");
}

/** Hash what waits, one file at a time. Stops at a lock. Returns how many. */
export async function hashPendingDocuments(): Promise<number> {
  if (documentsLocked()) return 0;
  const epoch = documentsLockEpoch();
  let done = 0;
  for (;;) {
    const rows = filesToHash(200 + unhashable.size).filter((row) => !unhashable.has(`${row.id}:${row.stamp}`));
    if (rows.length === 0) break;
    for (const row of rows) {
      if (documentsLocked() || documentsLockEpoch() !== epoch) return done;
      let hash: string | null;
      try {
        hash = await hashOne(row);
      } catch (err) {
        if (err instanceof DocumentsLockedError) return done;
        hash = null;
      }
      if (documentsLocked() || documentsLockEpoch() !== epoch) return done;
      if (!hash) {
        unhashable.add(`${row.id}:${row.stamp}`);
        continue;
      }
      db.prepare(`
        INSERT INTO document_hashes (item_id, stamp, hash) VALUES (?, ?, ?)
        ON CONFLICT(item_id) DO UPDATE SET stamp = excluded.stamp, hash = excluded.hash
      `).run(row.id, row.stamp, hash);
      done += 1;
    }
    duplicatesChanged();
  }
  return done;
}

/** Papers read before fingerprints existed: made from their stored text. */
export function fingerprintReadDocuments(): number {
  if (documentsLocked()) return 0;
  const wanted = new Set((db.prepare(`
    SELECT DISTINCT document_pages.item_id AS id FROM document_pages
    LEFT JOIN document_fingerprints ON document_fingerprints.item_id = document_pages.item_id
    WHERE document_fingerprints.item_id IS NULL
      -- Made before the words' half existed (4.118.0): made again.
      OR (document_fingerprints.words >= ? AND ifnull(length(document_fingerprints.minhash), 0) != ?)
  `).all(MIN_SET_WORDS, PRINT_BYTES) as { id: string }[]).map((row) => row.id));
  if (wanted.size === 0) return 0;
  const texts = new Map<string, { page: number; body: string }[]>();
  for (const row of db.prepare("SELECT item_id AS id, page, body FROM document_text").iterate() as Iterable<{ id: string; page: number; body: string }>) {
    if (!wanted.has(row.id)) continue;
    const pages = texts.get(row.id) ?? [];
    pages.push({ page: row.page, body: row.body });
    texts.set(row.id, pages);
  }
  let made = 0;
  db.transaction(() => {
    for (const id of wanted) {
      const pages = (texts.get(id) ?? []).sort((x, y) => x.page - y.page);
      storeFingerprint(id, pages.map((page) => page.body).join("\n"));
      made += 1;
    }
  })();
  return made;
}

let working = false;
/** Everything that waits: fingerprints first (no files read), then hashes. */
export async function catchUpOnDuplicates(): Promise<void> {
  if (working) return;
  working = true;
  try {
    fingerprintReadDocuments();
    await hashPendingDocuments();
  } catch (err) {
    log.warn({ err }, "documents: looking for papers kept twice failed; tried again later.");
  } finally {
    working = false;
  }
}

/** Every few minutes, and once soon after start. */
export function startDuplicateWorker(): () => void {
  const first = setTimeout(() => { void catchUpOnDuplicates(); }, 20_000);
  const timer = setInterval(() => { void catchUpOnDuplicates(); }, 5 * 60_000);
  first.unref?.();
  timer.unref?.();
  return () => { clearTimeout(first); clearInterval(timer); };
}

// ── Finding pairs ────────────────────────────────────────────────────────────

interface Known {
  id: string;
  libraryId: string;
  hash: string | null;
  date: string | null;
  dateByPerson: boolean;
  print: Fingerprint | null;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

let cache: { generation: number; at: number; pairs: DuplicatePair[]; known: Map<string, Known> } | null = null;

function knownDocuments(): Map<string, Known> {
  const rows = db.prepare(`
    SELECT library_items.id AS id, library_items.library_id AS libraryId, document_hashes.hash AS hash,
      document_items.document_date AS date,
      EXISTS (SELECT 1 FROM document_auto_filled WHERE document_auto_filled.item_id = library_items.id AND document_auto_filled.field = 'date') AS autoDate,
      document_fingerprints.words AS words, document_fingerprints.minhash AS minhash, document_fingerprints.numbers AS numbers
    FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    JOIN libraries ON libraries.id = library_items.library_id AND libraries.type = 'document'
    LEFT JOIN document_hashes ON document_hashes.item_id = library_items.id
    LEFT JOIN document_fingerprints ON document_fingerprints.item_id = library_items.id
    WHERE library_items.deleted_at IS NULL
  `).all() as { id: string; libraryId: string; hash: string | null; date: string | null; autoDate: number; words: number | null; minhash: Buffer | null; numbers: string | null }[];
  const out = new Map<string, Known>();
  for (const row of rows) {
    let numbers: string[] = [];
    try { numbers = row.numbers ? JSON.parse(row.numbers) as string[] : []; } catch { numbers = []; }
    out.set(row.id, {
      id: row.id,
      libraryId: row.libraryId,
      hash: row.hash,
      date: row.date,
      dateByPerson: row.date !== null && row.autoDate === 0,
      print: row.words === null ? null : { words: row.words, ...printFromBlob(row.minhash), numbers }
    });
  }
  return out;
}

/** What a paper is, for "Not duplicates": its hash, or its id while it has none. */
const stampOf = (known: Known | undefined, id: string) => known?.hash ?? `id:${id}`;

function dismissedPairs(known: Map<string, Known>): Set<string> {
  const rows = db.prepare("SELECT item_id, other_id, stamp, other_stamp FROM document_duplicate_dismissed").all() as { item_id: string; other_id: string; stamp: string; other_stamp: string }[];
  const out = new Set<string>();
  for (const row of rows) {
    // A changed file is a different paper: the answer no longer holds.
    if (stampOf(known.get(row.item_id), row.item_id) !== row.stamp) continue;
    if (stampOf(known.get(row.other_id), row.other_id) !== row.other_stamp) continue;
    out.add(pairKey(row.item_id, row.other_id));
  }
  return out;
}

/** Every pair, over every document. */
export function allPairs(now = Date.now()): { pairs: DuplicatePair[]; known: Map<string, Known> } {
  if (cache && cache.generation === generation && now - cache.at < 60_000) return cache;
  const known = knownDocuments();
  const dismissed = dismissedPairs(known);
  const pairs: DuplicatePair[] = [];
  const seen = new Set<string>();
  const add = (a: string, b: string, level: DuplicateLevel) => {
    const key = pairKey(a, b);
    if (seen.has(key) || dismissed.has(key)) return;
    seen.add(key);
    pairs.push(a < b ? { a, b, level } : { a: b, b: a, level });
  };

  // The same file.
  const byHash = new Map<string, string[]>();
  for (const item of known.values()) {
    if (!item.hash) continue;
    const list = byHash.get(item.hash) ?? [];
    list.push(item.id);
    byHash.set(item.hash, list);
  }
  for (const ids of byHash.values()) {
    for (let i = 0; i < ids.length; i += 1) for (let j = i + 1; j < ids.length; j += 1) add(ids[i], ids[j], "file");
  }

  // The same text.
  const items = [...known.values()].filter((item) => item.print?.minhash);
  for (const [i, j] of candidatePairs(items.map((item) => item.print!.minhash))) {
    const a = items[i];
    const b = items[j];
    if (a.hash && a.hash === b.hash) continue;
    // Two dates a person set that differ: two papers, whatever the text says.
    if (a.dateByPerson && b.dateByPerson && a.date !== b.date) continue;
    const level = textLevel(a.print!, b.print!);
    if (level) add(a.id, b.id, level);
  }

  // The same numbers: a photo of a paper and its scan (fingerprint.ts).
  const counted = [...known.values()].filter((item) => item.print?.wordSet && item.print.numbers.length > 0);
  for (const [i, j] of numberCandidates(counted.map((item) => item.print!.numbers))) {
    const a = counted[i];
    const b = counted[j];
    if (a.hash && a.hash === b.hash) continue;
    if (a.dateByPerson && b.dateByPerson && a.date !== b.date) continue;
    if (numbersLevel(a.print!, b.print!)) add(a.id, b.id, "maybe");
  }
  cache = { generation, at: now, pairs, known };
  return cache;
}

export interface DuplicateGroup {
  /** The weakest link that joins it: how sure the whole group is. */
  level: DuplicateLevel;
  ids: string[];
}

/** The groups someone can see: every paper in them in a library they may open. */
export function groupsFor(libraryIds: Iterable<string>): DuplicateGroup[] {
  const allowed = new Set(libraryIds);
  const { pairs, known } = allPairs();
  const visible = pairs.filter((pair) => allowed.has(known.get(pair.a)?.libraryId ?? "") && allowed.has(known.get(pair.b)?.libraryId ?? ""));
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  for (const pair of visible) {
    if (!parent.has(pair.a)) parent.set(pair.a, pair.a);
    if (!parent.has(pair.b)) parent.set(pair.b, pair.b);
    const ra = find(pair.a);
    const rb = find(pair.b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const groups = new Map<string, DuplicateGroup>();
  for (const id of parent.keys()) {
    const root = find(id);
    const group = groups.get(root) ?? { level: "file" as DuplicateLevel, ids: [] };
    group.ids.push(id);
    groups.set(root, group);
  }
  for (const pair of visible) {
    const group = groups.get(find(pair.a))!;
    if (STRENGTH[pair.level] < STRENGTH[group.level]) group.level = pair.level;
  }
  return [...groups.values()]
    .map((group) => ({ ...group, ids: group.ids.sort() }))
    .sort((x, y) => STRENGTH[y.level] - STRENGTH[x.level] || x.ids[0].localeCompare(y.ids[0]));
}

/** The papers kept twice with this one, of those this person can see, and how sure. */
export function copiesOf(itemId: string, libraryIds: Iterable<string>): { id: string; level: DuplicateLevel }[] {
  const allowed = new Set(libraryIds);
  const { pairs, known } = allPairs();
  if (!allowed.has(known.get(itemId)?.libraryId ?? "")) return [];
  return pairs
    .filter((pair) => pair.a === itemId || pair.b === itemId)
    .map((pair) => ({ id: pair.a === itemId ? pair.b : pair.a, level: pair.level }))
    .filter((copy) => allowed.has(known.get(copy.id)?.libraryId ?? ""))
    .sort((x, y) => STRENGTH[y.level] - STRENGTH[x.level]);
}

/** Every paper in a group this person can see: the catalog's filter. */
export function duplicateIdsFor(libraryIds: Iterable<string>): string[] {
  return groupsFor(libraryIds).flatMap((group) => group.ids);
}

/** Pairs within one set of papers that are found as kept twice. */
export function pairsAmong(ids: string[]): DuplicatePair[] {
  const wanted = new Set(ids);
  return allPairs().pairs.filter((pair) => wanted.has(pair.a) && wanted.has(pair.b));
}

/** The hash of a document's file, once taken. */
export function documentHash(itemId: string): string | null {
  return (db.prepare("SELECT hash FROM document_hashes WHERE item_id = ?").get(itemId) as { hash: string } | undefined)?.hash ?? null;
}

/** The documents, of these libraries, whose file has this hash. */
export function documentsWithHash(hash: string, libraryIds: string[]): string[] {
  if (libraryIds.length === 0) return [];
  return (db.prepare(`
    SELECT library_items.id AS id FROM document_hashes
    JOIN library_items ON library_items.id = document_hashes.item_id AND library_items.deleted_at IS NULL
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    WHERE document_hashes.hash = ? AND library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
  `).all(hash, ...libraryIds) as { id: string }[]).map((row) => row.id);
}

// ── "Not duplicates" ─────────────────────────────────────────────────────────

/** Every pair among these papers is two papers: not asked about again. */
export function dismissDuplicates(ids: string[], userId: string): number {
  const { known } = allPairs();
  const insert = db.prepare(`
    INSERT INTO document_duplicate_dismissed (item_id, other_id, stamp, other_stamp, dismissed_by, dismissed_at)
    VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(item_id, other_id) DO UPDATE SET stamp = excluded.stamp, other_stamp = excluded.other_stamp,
      dismissed_by = excluded.dismissed_by, dismissed_at = excluded.dismissed_at
  `);
  const sorted = [...new Set(ids)].sort();
  let pairs = 0;
  db.transaction(() => {
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        insert.run(sorted[i], sorted[j], stampOf(known.get(sorted[i]), sorted[i]), stampOf(known.get(sorted[j]), sorted[j]), userId);
        pairs += 1;
      }
    }
  })();
  duplicatesChanged();
  return pairs;
}

// ── "Keep this one" ──────────────────────────────────────────────────────────

export interface Carried {
  tags: string[];
  category: boolean;
  correspondent: boolean;
  date: boolean;
  expiry: boolean;
  note: boolean;
  reminder: boolean;
  title: boolean;
  notSensitive: boolean;
}

interface Facts {
  title: string | null;
  titleManual: number;
  date: string | null;
  categoryId: string | null;
  correspondent: string | null;
  expiresOn: string | null;
  autoArchive: number | null;
  notSensitiveAt: string | null;
  notSensitiveBy: string | null;
}

function factsOf(itemId: string): Facts | null {
  return (db.prepare(`
    SELECT document_items.title AS title, document_items.title_manual AS titleManual, document_items.document_date AS date,
      document_item_category.category_id AS categoryId, document_item_correspondent.name AS correspondent,
      document_lifecycle.expires_on AS expiresOn, document_lifecycle.auto_archive AS autoArchive,
      document_sensitive_checked.dismissed_at AS notSensitiveAt, document_sensitive_checked.dismissed_by AS notSensitiveBy
    FROM document_items
    LEFT JOIN document_item_category ON document_item_category.item_id = document_items.item_id
    LEFT JOIN document_item_correspondent ON document_item_correspondent.item_id = document_items.item_id
    LEFT JOIN document_lifecycle ON document_lifecycle.item_id = document_items.item_id
    LEFT JOIN document_sensitive_checked ON document_sensitive_checked.item_id = document_items.item_id
    WHERE document_items.item_id = ?
  `).get(itemId) as Facts | undefined) ?? null;
}

/** Where the two disagree on a date both have: the confirmation asks which. */
export interface Conflicts { date: [string, string] | null; expiry: [string, string] | null }

export function conflictsOf(keepId: string, goId: string): Conflicts {
  const keep = factsOf(keepId);
  const go = factsOf(goId);
  if (!keep || !go) return { date: null, expiry: null };
  return {
    date: keep.date && go.date && keep.date !== go.date ? [keep.date, go.date] : null,
    expiry: keep.expiresOn && go.expiresOn && keep.expiresOn !== go.expiresOn ? [keep.expiresOn, go.expiresOn] : null
  };
}

export interface KeepChoices {
  /** Where both have a different date on the paper: whose. Default the kept copy's. */
  date?: "keep" | "other";
  expiry?: "keep" | "other";
}

/** What the copy that goes would give the one kept, without changing anything. */
export function carriedOver(keepId: string, goId: string, choices: KeepChoices = {}): Carried {
  const keep = factsOf(keepId);
  const go = factsOf(goId);
  const none: Carried = { tags: [], category: false, correspondent: false, date: false, expiry: false, note: false, reminder: false, title: false, notSensitive: false };
  if (!keep || !go) return none;
  const keptTags = new Set(documentTags(keepId).map((tag) => tag.toLowerCase()));
  const keepReminder = documentReminder(keepId);
  const goReminder = documentReminder(goId);
  const goNote = documentNote(goId).trim();
  return {
    tags: documentTags(goId).filter((tag) => !keptTags.has(tag.toLowerCase())),
    category: !keep.categoryId && go.categoryId !== null,
    correspondent: !keep.correspondent && go.correspondent !== null,
    date: go.date !== null && (keep.date === null || (keep.date !== go.date && choices.date === "other")),
    expiry: go.expiresOn !== null && (keep.expiresOn === null || (keep.expiresOn !== go.expiresOn && choices.expiry === "other")),
    note: goNote !== "" && !documentNote(keepId).includes(goNote),
    reminder: goReminder !== null && (keepReminder === null
      || goReminder.recipients.some((who) => !keepReminder.recipients.some((mine) => mine.type === who.type && mine.id === who.id))),
    title: keep.titleManual === 0 && go.titleManual === 1 && go.title !== null,
    notSensitive: keep.notSensitiveAt === null && go.notSensitiveAt !== null
  };
}

export class KeepError extends Error {
  constructor(message: string, readonly code: string, readonly status = 409) {
    super(message);
  }
}

/** Keep `keepId`; `goId` gives it what it does not have, then goes to the Bin. */
export function keepOne(keepId: string, goId: string, userId: string, choices: KeepChoices = {}, fromText = "From the other copy:"): Carried {
  if (keepId === goId) throw new KeepError("Choose two different papers.", "duplicates.same", 400);
  if (isProtected(goId)) throw new KeepError("The other copy is protected from deletion. Keep that one instead, or take its protection off first.", "duplicates.protected");
  const carried = carriedOver(keepId, goId, choices);
  const go = factsOf(goId)!;
  db.transaction(() => {
    if (carried.tags.length > 0) setDocumentTags(keepId, [...documentTags(keepId), ...carried.tags]);
    if (carried.category) { setDocumentCategory(keepId, go.categoryId); clearAutoFilled(keepId, ["category"]); }
    if (carried.correspondent) { setDocumentCorrespondent(keepId, go.correspondent); clearAutoFilled(keepId, ["correspondent"]); }
    if (carried.date) {
      db.prepare("UPDATE document_items SET document_date = ? WHERE item_id = ?").run(go.date, keepId);
      clearAutoFilled(keepId, ["date"]);
    }
    if (carried.expiry) setDocumentExpiry(keepId, go.expiresOn, go.autoArchive === 1);
    if (carried.note) {
      const mine = documentNote(keepId).trim();
      const theirs = documentNote(goId).trim();
      setDocumentNote(keepId, (mine ? `${mine}\n\n${fromText}\n${theirs}` : theirs).slice(0, MAX_NOTE));
    }
    if (carried.reminder) {
      const theirs = documentReminder(goId)!;
      const mine = documentReminder(keepId);
      const recipients = [...(mine?.recipients ?? [])];
      for (const who of theirs.recipients) {
        if (!recipients.some((r) => r.type === who.type && r.id === who.id)) recipients.push(who);
      }
      setDocumentReminder(keepId, { ...(mine ?? theirs), recipients: recipients.slice(0, MAX_REMINDER_RECIPIENTS) }, userId);
    }
    if (carried.title) db.prepare("UPDATE document_items SET title = ?, sort_title = ?, title_manual = 1 WHERE item_id = ?").run(go.title, go.title!.toLowerCase(), keepId);
    if (carried.notSensitive) {
      db.prepare(`
        INSERT INTO document_sensitive_checked (item_id, version, dismissed_at, dismissed_by) VALUES (?, 0, ?, ?)
        ON CONFLICT(item_id) DO UPDATE SET dismissed_at = excluded.dismissed_at, dismissed_by = excluded.dismissed_by
      `).run(keepId, go.notSensitiveAt, go.notSensitiveBy);
    }
    binDocument(goId, userId, "manual");
  })();
  duplicatesChanged();
  return carried;
}

/** Tests: forget the worked-out pairs and the files that could not be hashed. */
export function forgetDuplicateCache(): void {
  cache = null;
  unhashable.clear();
  generation += 1;
}

// ── The To file tray ─────────────────────────────────────────────────────────

const trayHashes = new Map<string, { stamp: string; hash: string }>();

/** The hash of a file waiting in the tray, kept while its size and time stay. */
export async function hashOfWaitingFile(absolutePath: string, stamp: string): Promise<string | null> {
  const known = trayHashes.get(absolutePath);
  if (known && known.stamp === stamp) return known.hash;
  try {
    const hash = crypto.createHash("sha256");
    await new Promise<void>((resolve, reject) => {
      fs.createReadStream(absolutePath).on("data", (chunk) => hash.update(chunk)).on("end", () => resolve()).on("error", reject);
    });
    const digest = hash.digest("hex");
    if (trayHashes.size > 2000) trayHashes.clear();
    trayHashes.set(absolutePath, { stamp, hash: digest });
    return digest;
  } catch {
    return null;
  }
}

/** Where a waiting file is already filed, of these libraries: by name. */
export function alreadyFiled(hash: string, libraryIds: string[]): { id: string; title: string; libraryName: string }[] {
  const ids = documentsWithHash(hash, libraryIds);
  if (ids.length === 0) return [];
  return db.prepare(`
    SELECT library_items.id AS id, COALESCE(document_items.title, document_items.relative_path) AS title, libraries.name AS libraryName
    FROM library_items JOIN document_items ON document_items.item_id = library_items.id JOIN libraries ON libraries.id = library_items.library_id
    WHERE library_items.id IN (${ids.map(() => "?").join(", ")})
    ORDER BY libraries.name COLLATE NOCASE
  `).all(...ids) as { id: string; title: string; libraryName: string }[];
}
