// Filing help (D5, docs/documents-plan.md): a document's date and correspondent
// read from what it says, beside the category its keywords give (keywords.ts).
//
// The rule is the keywords' rule: the app only fills an EMPTY detail, never
// changes one a person set, and marks what it filled (document_auto_filled) so
// the details panel can say "From the text" until someone saves that detail.
// Everything else it finds is offered as a suggestion, worked out when asked
// for and never stored.
//
// A correspondent is only ever one already used in the same library: a name from
// someone's private library must not turn up on another person's paper. Its match
// words (document_correspondent_words) count as its name. A name nobody has used
// yet is only offered, never filled in: the letterhead's (letterheadNames).
import { db } from "../../../db.js";
import { setDocumentCorrespondent } from "./details.js";
import { categorizeIfEmpty, listCategoryKeywords, matchDocumentCategory, wordForm, type CategoryKeyword } from "./keywords.js";
import { documentPagesText } from "./text/search.js";

export type AutoField = "date" | "correspondent" | "category";

const MAX_SUGGESTIONS = 6;

// ── Marks ─────────────────────────────────────────────────────────────────────

export function markAutoFilled(itemId: string, field: AutoField): void {
  db.prepare("INSERT OR IGNORE INTO document_auto_filled (item_id, field) VALUES (?, ?)").run(itemId, field);
}

/** A person saved these details: they are no longer the app's guess. */
export function clearAutoFilled(itemId: string, fields: AutoField[]): void {
  const clear = db.prepare("DELETE FROM document_auto_filled WHERE item_id = ? AND field = ?");
  for (const field of fields) clear.run(itemId, field);
}

export function autoFilledFields(itemId: string): AutoField[] {
  return (db.prepare("SELECT field FROM document_auto_filled WHERE item_id = ? ORDER BY field").all(itemId) as { field: AutoField }[])
    .map((row) => row.field);
}

// ── Dates ─────────────────────────────────────────────────────────────────────

const MONTHS: Record<string, number> = {};
const monthNames: [number, string[]][] = [
  [1, ["january", "jan", "января", "январь", "янв"]],
  [2, ["february", "feb", "февраля", "февраль", "фев"]],
  [3, ["march", "mar", "марта", "март", "мар"]],
  [4, ["april", "apr", "апреля", "апрель", "апр"]],
  [5, ["may", "мая", "май"]],
  [6, ["june", "jun", "июня", "июнь", "июн"]],
  [7, ["july", "jul", "июля", "июль", "июл"]],
  [8, ["august", "aug", "августа", "август", "авг"]],
  [9, ["september", "sep", "sept", "сентября", "сентябрь", "сен", "сент"]],
  [10, ["october", "oct", "октября", "октябрь", "окт"]],
  [11, ["november", "nov", "ноября", "ноябрь", "ноя"]],
  [12, ["december", "dec", "декабря", "декабрь", "дек"]]
];
for (const [month, names] of monthNames) for (const name of names) MONTHS[name] = month;

const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD if this is a real day between 1900 and today; otherwise null. */
function realDate(year: number, month: number, day: number, today: Date): string | null {
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const at = new Date(Date.UTC(year, month - 1, day));
  if (at.getUTCMonth() !== month - 1) return null;
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  return iso <= today.toISOString().slice(0, 10) ? iso : null;
}

function fullYear(raw: string, today: Date): number {
  if (raw.length === 4) return Number(raw);
  const short = Number(raw);
  return short <= today.getUTCFullYear() % 100 ? 2000 + short : 1900 + short;
}

const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?[»"”']?`;
const WORD = String.raw`([A-Za-zА-Яа-яЁё]{3,9})\.?`;
/** Every way of writing a date that is looked for, in one pattern so the dates
 *  come out in the order they stand in the text. */
const DATE_PATTERN = new RegExp([
  String.raw`(?<![\d])(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?![\d])`,                 // 2024-03-15
  String.raw`(?<![\d])(\d{1,2})([./-])(\d{1,2})\5(\d{4}|\d{2})(?![\d])`,             // 15.03.2024, 15/03/24
  String.raw`(?<![\dA-Za-zА-Яа-яЁё])${DAY}\s+(?:of\s+)?${WORD},?\s+(\d{4})(?![\d])`, // 15 March 2024, 15 марта 2024
  String.raw`(?<![A-Za-zА-Яа-яЁё])${WORD}\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?![\d])` // March 15, 2024
].join("|"), "giu");

/** What stands just before the end of a period: "to 31 December", "valid until",
 *  "по 31 декабря", "1 January – 31 January". Such a date is not the paper's own. */
const PERIOD_END = /(?:\b(?:until|till|to|through|thru|expires?|expiry)|(?:^|\s)(?:по|до)|[–—-])\s*[:.]?\s*$/iu;

interface FoundDate { date: string; periodEnd: boolean }

/** The dates written in this text, in the order they stand. A numeric date is
 *  read day first (15/03/2024), as across Europe, unless only the other way makes
 *  a real day (03/15/2024). A date after today is no paper's date. */
function findDates(text: string, today: Date): FoundDate[] {
  const found: FoundDate[] = [];
  for (const match of text.matchAll(DATE_PATTERN)) {
    const periodEnd = PERIOD_END.test(text.slice(Math.max(0, match.index - 20), match.index));
    const add = (date: string | null) => { if (date) found.push({ date, periodEnd }); };
    if (match[1]) {
      add(realDate(Number(match[1]), Number(match[2]), Number(match[3]), today));
    } else if (match[4]) {
      const first = Number(match[4]);
      const second = Number(match[6]);
      const year = fullYear(match[7], today);
      // Dots and dashes are written day first only; a slash may be either.
      if (match[5] === "/" && first <= 12 && second > 12) add(realDate(year, first, second, today));
      else add(realDate(year, second, first, today));
    } else if (match[8]) {
      const month = MONTHS[match[9].toLowerCase()];
      if (month) add(realDate(Number(match[10]), month, Number(match[8]), today));
    } else if (match[11]) {
      const month = MONTHS[match[11].toLowerCase()];
      if (month) add(realDate(Number(match[13]), month, Number(match[12]), today));
    }
  }
  return found;
}

/** The dates written in this text, in the order they stand, each once. */
export function datesInText(text: string, today = new Date()): string[] {
  return [...new Set(findDates(text, today).map((found) => found.date))];
}

/** The date a paper was written on, by its text: the LATEST date on it that is
 *  not the end of a period. A letter, receipt or certificate is written after
 *  what it mentions (a start of employment, a birth, a billing period), so its
 *  own date — often at the bottom — is the last one; "to 31 December" and
 *  "valid until" name when something ends, not when the paper was made. */
export function paperDate(text: string, today = new Date()): string | null {
  let best: string | null = null;
  for (const found of findDates(text, today)) if (!found.periodEnd && (best === null || found.date > best)) best = found.date;
  return best;
}

/** A date run together in a file name, as scanners write them: 20240315. Only
 *  in names — in a paper's text eight digits are an account number as often as not. */
function compactDateInName(name: string, today: Date): string | null {
  const match = /(?<!\d)((?:19|20)\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/.exec(name);
  return match ? realDate(Number(match[1]), Number(match[2]), Number(match[3]), today) : null;
}

interface Facts { libraryId: string; fileName: string; title: string | null; date: string | null; correspondent: string | null }

function factsOf(itemId: string): Facts | null {
  const row = db.prepare(`
    SELECT library_items.library_id AS libraryId, document_items.relative_path AS path, document_items.title AS title,
      document_items.document_date AS date, document_item_correspondent.name AS correspondent
    FROM document_items
    JOIN library_items ON library_items.id = document_items.item_id
    LEFT JOIN document_item_correspondent ON document_item_correspondent.item_id = document_items.item_id
    WHERE document_items.item_id = ?
  `).get(itemId) as { libraryId: string; path: string; title: string | null; date: string | null; correspondent: string | null } | undefined;
  return row ? { libraryId: row.libraryId, fileName: row.path.split("/").pop() ?? "", title: row.title, date: row.date, correspondent: row.correspondent } : null;
}

/** The dates on this document, the file name's first, then page by page; and the
 *  one to fill in: a date in the file name (whoever named it meant it), else the
 *  paper's date by its text (paperDate). */
function documentDates(facts: Facts, pages: string[], today: Date): { all: string[]; best: string | null } {
  const all: string[] = [];
  const add = (date: string | null) => { if (date && !all.includes(date)) all.push(date); };
  const named = compactDateInName(facts.fileName, today) ?? datesInText(facts.fileName, today)[0] ?? null;
  add(named);
  for (const page of pages) for (const date of datesInText(page, today)) add(date);
  return { all, best: named ?? paperDate(pages.join("\n"), today) };
}

// ── Correspondents ────────────────────────────────────────────────────────────

/** Correspondents already used in this library whose name, or one of whose match
 *  words, stands in the words; the longest match first ("Barclays Bank" before
 *  "Barclays"). */
function correspondentsIn(libraryId: string, haystack: string, exceptItem: string): string[] {
  const names = db.prepare(`
    SELECT document_item_correspondent.key AS key, MIN(document_item_correspondent.name) AS name
    FROM document_item_correspondent
    JOIN library_items ON library_items.id = document_item_correspondent.item_id AND library_items.deleted_at IS NULL
    WHERE library_items.library_id = ? AND document_item_correspondent.item_id <> ?
    GROUP BY document_item_correspondent.key
  `).all(libraryId, exceptItem) as { key: string; name: string }[];
  const wordsOf = new Map<string, string[]>();
  for (const row of db.prepare("SELECT key, word FROM document_correspondent_words").all() as { key: string; word: string }[]) {
    wordsOf.set(row.key, [...(wordsOf.get(row.key) ?? []), row.word]);
  }
  return names
    .map((row) => {
      // Two letters match too much ("AA", "ИП").
      const hits = [wordForm(row.name), ...(wordsOf.get(row.key) ?? [])]
        .filter((words) => words.length >= 3 && haystack.includes(` ${words} `));
      return { name: row.name, length: Math.max(0, ...hits.map((hit) => hit.length)) };
    })
    .filter((entry) => entry.length > 0)
    .sort((a, b) => b.length - a.length || a.name.localeCompare(b.name))
    .map((entry) => entry.name);
}

// What marks a line as an organisation's name, in the languages the app reads: a
// legal form, or a word such bodies are named with. Matched on the word form.
const ORGANISATION_WORDS = new Set([
  "ltd", "limited", "llc", "llp", "plc", "inc", "corp", "corporation", "company", "gmbh", "ag", "bv", "srl", "spa",
  "bank", "insurance", "assurance", "clinic", "hospital", "surgery", "medical", "dental", "university", "college",
  "school", "council", "authority", "agency", "department", "ministry", "services", "revenue", "utilities", "energy",
  "telecom", "airline", "airlines", "motors", "group", "holdings", "trust", "foundation", "association", "society",
  "ооо", "оао", "зао", "пао", "ао", "ип", "нко", "гуп", "муп", "фгуп", "ано"
]);
const ORGANISATION_STEMS = ["банк", "страхов", "клиник", "больниц", "поликлиник", "университет", "школ", "министерств",
  "управлени", "служб", "инспекци", "фонд", "администраци", "компани", "центр"];

function readsLikeOrganisation(line: string): boolean {
  return wordForm(line).split(" ").some((word) => ORGANISATION_WORDS.has(word) || ORGANISATION_STEMS.some((stem) => word.startsWith(stem)));
}

/** Names at the head of a first page that read like an organisation's — the
 *  letterhead of a bank, a clinic, a tax office. Offered only: a guess about a
 *  name nobody has used is never filled in by itself. */
export function letterheadNames(firstPage: string): string[] {
  const found: string[] = [];
  const lines = firstPage.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 10);
  for (const line of lines) {
    // A sentence, an address or phone line, or a long line is not a name.
    if (line.length < 4 || line.length > 60 || line.split(" ").length > 7) continue;
    if (/\d{3,}|@|https?:|www\./i.test(line) || /[!?:]$/.test(line)) continue;
    if (!readsLikeOrganisation(line)) continue;
    // Stray quotes and punctuation off the ends; a quoted name keeps its quotes.
    let name = line.replace(/[,;]+$/, "").trim();
    if (/^["'«“]/.test(name) && !/["'»”]$/.test(name)) name = name.slice(1).trim();
    if (/["'»”]$/.test(name) && !/["'«“]/.test(name.slice(0, -1))) name = name.slice(0, -1).trim();
    if (name.length >= 4 && !found.some((other) => wordForm(other) === wordForm(name))) found.push(name);
    if (found.length >= 2) break;
  }
  return found;
}

/** Known names first, then the letterhead's that are none of them. */
function withLetterhead(known: string[], firstPage: string): string[] {
  const keys = new Set(known.map(wordForm));
  return [...known, ...letterheadNames(firstPage).filter((name) => !keys.has(wordForm(name)))];
}

/** Tags already worn by other documents of this library whose name stands in
 *  the words, the longest first. Only ever offered, never put on by the app: a
 *  tag is a person's own label, and a word in passing is no reason for one. */
function tagsIn(libraryId: string, haystack: string, exceptItem: string): string[] {
  const names = db.prepare(`
    SELECT MIN(document_tags.name) AS name
    FROM document_tags
    JOIN library_items ON library_items.id = document_tags.item_id AND library_items.deleted_at IS NULL
    WHERE library_items.library_id = ? AND document_tags.item_id <> ?
    GROUP BY document_tags.key
  `).all(libraryId, exceptItem) as { name: string }[];
  return names
    .map((row) => ({ name: row.name, words: wordForm(row.name) }))
    .filter((entry) => entry.words.length >= 3 && haystack.includes(` ${entry.words} `))
    .sort((a, b) => b.words.length - a.words.length || a.name.localeCompare(b.name))
    .map((entry) => entry.name);
}

// ── Filling and suggesting ───────────────────────────────────────────────────

const pagesOf = (itemId: string) => documentPagesText(itemId).map((page) => page.text);
const haystackOf = (facts: Facts, pages: string[]) => ` ${wordForm([facts.title ?? "", facts.fileName, ...pages].join(" "))} `;

export interface Filled { date: boolean; correspondent: boolean; category: boolean }

/** Fill whatever of this document's date, correspondent and category is empty
 *  from what it says, and mark what was filled. */
export function fillFromText(itemId: string, keywords: CategoryKeyword[] = listCategoryKeywords(), today = new Date()): Filled {
  const filled: Filled = { date: false, correspondent: false, category: false };
  const facts = factsOf(itemId);
  if (!facts) return filled;
  const pages = pagesOf(itemId);
  if (!facts.date) {
    const date = documentDates(facts, pages, today).best;
    if (date) {
      db.prepare("UPDATE document_items SET document_date = ? WHERE item_id = ? AND document_date IS NULL").run(date, itemId);
      markAutoFilled(itemId, "date");
      filled.date = true;
    }
  }
  if (!facts.correspondent) {
    const name = correspondentsIn(facts.libraryId, haystackOf(facts, pages), itemId)[0];
    if (name) {
      setDocumentCorrespondent(itemId, name);
      markAutoFilled(itemId, "correspondent");
      filled.correspondent = true;
    }
  }
  // After the correspondent: its name is one of the words a keyword may match.
  filled.category = categorizeIfEmpty(itemId, keywords);
  return filled;
}

/** Fill in every document that has been read, or whose file name says something.
 *  Returns how many details of each kind were filled. */
export function fillAllFromText(today = new Date()): { dates: number; correspondents: number; categories: number } {
  const keywords = listCategoryKeywords();
  const ids = (db.prepare(`
    SELECT library_items.id FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    LEFT JOIN document_item_correspondent ON document_item_correspondent.item_id = library_items.id
    LEFT JOIN document_item_category ON document_item_category.item_id = library_items.id
    WHERE library_items.deleted_at IS NULL
      AND (document_items.document_date IS NULL OR document_item_correspondent.item_id IS NULL OR document_item_category.item_id IS NULL)
  `).all() as { id: string }[]).map((row) => row.id);
  const totals = { dates: 0, correspondents: 0, categories: 0 };
  for (const id of ids) {
    const filled = fillFromText(id, keywords, today);
    if (filled.date) totals.dates += 1;
    if (filled.correspondent) totals.correspondents += 1;
    if (filled.category) totals.categories += 1;
  }
  return totals;
}

export interface Suggestions {
  dates: string[];
  correspondents: string[];
  /** Tags of the library named in it (offered only, never added by the app). */
  tags: string[];
  /** The category the keywords point to, or null. */
  categoryId: string | null;
  /** Which details the app filled in and no one has saved since. */
  autoFilled: AutoField[];
}

/** What this document's own words suggest for its details, worked out now. The
 *  values it already has are included: the panel hides whatever is in the field
 *  at the moment, so a person who picked another can still go back. */
export function documentSuggestions(itemId: string, today = new Date()): Suggestions {
  const facts = factsOf(itemId);
  if (!facts) return { dates: [], correspondents: [], tags: [], categoryId: null, autoFilled: [] };
  const pages = pagesOf(itemId);
  const haystack = haystackOf(facts, pages);
  return {
    dates: documentDates(facts, pages, today).all.slice(0, MAX_SUGGESTIONS),
    correspondents: withLetterhead(correspondentsIn(facts.libraryId, haystack, itemId), pages[0] ?? "").slice(0, MAX_SUGGESTIONS),
    tags: tagsIn(facts.libraryId, haystack, itemId).slice(0, MAX_SUGGESTIONS * 2),
    categoryId: matchDocumentCategory(itemId),
    autoFilled: autoFilledFields(itemId)
  };
}
