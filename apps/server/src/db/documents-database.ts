// The DOCUMENTS DATABASE (docs/documents-plan.md, 2.3 "The database", phase E3).
//
// Everything the app knows about what is IN a document library — file names,
// titles, dates, the text of every page and its search index, categories, tags —
// lives in a database file of its own, `documents.sqlite` beside the main one,
// attached to the app's one connection under the name `docs`. The main database
// keeps an opaque row per document (library_items: an id and a library) so that
// access rules, jobs and the activity log work as they always have and describe
// nothing.
//
// Attached, because then nothing else changes: SQLite looks an unqualified table
// name up in the main database first and then in attached ones, so every query
// that says `FROM document_items JOIN library_items …` runs as written and joins
// across the two files. What does change is that the file can be ENCRYPTED
// (SQLCipher 4 page encryption, through better-sqlite3-multiple-ciphers) and can
// be taken away:
//
//   stand-in    an empty in-memory database with the same tables. What is
//               attached while documents are LOCKED, and before anything has
//               been opened: every query still runs, and finds nothing.
//   plain       the file, unencrypted. Until encryption is set up.
//   encrypted   the file, with the key in the connection. From an unlock until
//               a lock or the end of the process.
//
// With a main database that is itself in memory (the test suite) there is no
// file until encryption asks for one: the stand-in is then the documents
// database, and behaves like the plain one.
//
// This file is the mechanics only: it knows nothing of passphrases or locks.
// modules/library/document/keys/database.ts decides when each state applies.
//
// No foreign keys reach across database files, so the tables here declare none
// to library_items: whoever deletes documents' rows from the main database
// removes theirs here (forgetDocuments), and sweepOrphanDocuments tidies what a
// crash left behind.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import DatabaseDriver from "better-sqlite3";
import { besideDatabase, config } from "../config.js";

export const DOCS = "docs";
const INCOMING = "docs_incoming";

/** The tables of the documents database. `schema` is the attached name. */
export function documentsSchema(schema: string = DOCS): string {
  return `
-- One FILE is one document: a library_items row of type 'document' in the main
-- database, and this row here. Deliberately NOT a row in document_files (the
-- book file table), so no reader, OPDS or send-to-e-reader route can reach a
-- document even by mistake (R1).
CREATE TABLE IF NOT EXISTS ${schema}.document_items (
  item_id       TEXT PRIMARY KEY,           -- library_items.id, in the main database
  relative_path TEXT NOT NULL,              -- within the library source_path; in an
                                            -- encrypted library, the name it came with
  -- What the document is called: its file name tidied up, until a person names
  -- it (title_manual), after which a rescan leaves it alone. Here, and not in
  -- the main database's item_metadata, which holds nothing that describes a
  -- document.
  title         TEXT,
  sort_title    TEXT,
  title_manual  INTEGER NOT NULL DEFAULT 0,
  format        TEXT NOT NULL CHECK (format IN ('pdf', 'jpeg', 'png', 'tiff', 'heic', 'text')),
  size          INTEGER NOT NULL DEFAULT 0,
  mtime_ms      INTEGER,
  -- Pages in the file; NULL until the engine has read it.
  page_count    INTEGER,
  -- The date ON the paper (YYYY-MM-DD), as a person entered it. NULL = not known.
  document_date TEXT,
  -- How the file arrived: found by a scan, uploaded, or filed from the scanner's folder.
  source        TEXT NOT NULL DEFAULT 'scan' CHECK (source IN ('scan', 'upload', 'drop')),
  status        TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'missing'))
);
CREATE INDEX IF NOT EXISTS ${schema}.idx_document_items_date ON document_items(document_date);
CREATE INDEX IF NOT EXISTS ${schema}.idx_document_items_path ON document_items(relative_path);

-- What a document SAYS, page by page. document_pages is the record of what was
-- read and how; the text itself lives only in the full-text index below.
CREATE TABLE IF NOT EXISTS ${schema}.document_pages (
  item_id TEXT NOT NULL,
  page    INTEGER NOT NULL,                 -- 1-based
  source  TEXT NOT NULL CHECK (source IN ('layer', 'ocr')),
  chars   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, page)
);

-- One row per page. unicode61 folds case for Latin and Cyrillic alike; it has no
-- stemmer, so the search turns a word into a prefix (document/text/search.ts).
CREATE VIRTUAL TABLE IF NOT EXISTS ${schema}.document_text USING fts5(
  body,
  item_id UNINDEXED,
  page UNINDEXED,
  tokenize = "unicode61 remove_diacritics 2"
);

-- Which category a document is in. The list of categories (names like Taxes,
-- which are not secret) is document_categories in the main database.
CREATE TABLE IF NOT EXISTS ${schema}.document_item_category (
  item_id     TEXT PRIMARY KEY,
  category_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ${schema}.idx_document_item_category ON document_item_category(category_id);

-- A document's free-form tags. Here rather than in the shared tags tables: a
-- tag name says what papers a household has. key = the name, normalised.
CREATE TABLE IF NOT EXISTS ${schema}.document_tags (
  item_id TEXT NOT NULL,
  key     TEXT NOT NULL,
  name    TEXT NOT NULL,
  PRIMARY KEY (item_id, key)
);
CREATE INDEX IF NOT EXISTS ${schema}.idx_document_tags_key ON document_tags(key);

-- Who a document is from (or to): a bank, a clinic, a tax office. One per
-- document, by name, like a tag — a list of them says as much about a household
-- as its titles do, so it lives here and is gone while documents are locked.
-- key = the name, normalised, so "Minnesota DPS" typed twice is one.
CREATE TABLE IF NOT EXISTS ${schema}.document_item_correspondent (
  item_id TEXT PRIMARY KEY,
  key     TEXT NOT NULL,
  name    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ${schema}.idx_document_item_correspondent ON document_item_correspondent(key);

-- Match words for a correspondent (filing.ts): when a document's title, file name
-- or text holds one, the correspondent is that one, as if its name were there
-- ("BRCL" or "Barclays plc" for "Barclays"). key = the correspondent's key in
-- document_item_correspondent, name = its spelling; word is stored in word form
-- (keywords.ts wordForm) and belongs to one correspondent only. Still only ever
-- used in a library where that correspondent is already on a document.
CREATE TABLE IF NOT EXISTS ${schema}.document_correspondent_words (
  word TEXT PRIMARY KEY,
  key  TEXT NOT NULL,
  name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ${schema}.idx_document_correspondent_words_key ON document_correspondent_words(key);

-- Which of a document's details the app filled in from its text (filing.ts):
-- its date, correspondent or category, until a person saves that detail. Lets the
-- details panel say "From the text" so a guess is not taken for a fact.
CREATE TABLE IF NOT EXISTS ${schema}.document_auto_filled (
  item_id TEXT NOT NULL,
  field   TEXT NOT NULL CHECK (field IN ('date', 'correspondent', 'category')),
  PRIMARY KEY (item_id, field)
);

-- A person's note on a document, free text.
CREATE TABLE IF NOT EXISTS ${schema}.document_notes (
  item_id TEXT PRIMARY KEY,
  body    TEXT NOT NULL
);

-- A document's lifecycle (docs/documents-plan.md, "Document lifecycle"): when it
-- stops being valid, whether it is archived, and — for L2 and L3, created now so
-- they need no change to an existing file — its deletion protection and its
-- retention rule. A document with no row has the defaults: no expiry, not
-- archived, not protected, kept forever. Dates on the paper are YYYY-MM-DD.
CREATE TABLE IF NOT EXISTS ${schema}.document_lifecycle (
  item_id          TEXT PRIMARY KEY,
  expires_on       TEXT,
  auto_archive     INTEGER NOT NULL DEFAULT 0,
  archived_at      TEXT,
  archived_by      TEXT,                    -- users.id; NULL when a rule archived it
  protected        INTEGER NOT NULL DEFAULT 0,
  protected_by     TEXT,
  protected_at     TEXT,
  retention        TEXT NOT NULL DEFAULT 'keep' CHECK (retention IN ('keep', 'category', 'delete')),
  retention_from   TEXT CHECK (retention_from IN ('expiry', 'archive', 'paper', 'added', 'date')),
  retention_months INTEGER,
  retention_days   INTEGER,
  dispose_on       TEXT
);
CREATE INDEX IF NOT EXISTS ${schema}.idx_document_lifecycle_expires ON document_lifecycle(expires_on);

-- Keywords that file a document under a category by themselves, as books have
-- (category_aliases): when a document's title, correspondent or text holds one,
-- and it has no category yet, it gets that category; the highest priority wins.
-- Here and not beside the category names: a keyword like a bank's or a clinic's
-- name says what papers a household has. keyword is stored normalised, one word
-- or phrase, unique across categories. category_id names a row of the main
-- database's document_categories; a keyword whose category is gone is ignored.
CREATE TABLE IF NOT EXISTS ${schema}.document_category_keywords (
  id          TEXT PRIMARY KEY,
  category_id TEXT NOT NULL,
  keyword     TEXT NOT NULL UNIQUE,
  priority    INTEGER NOT NULL DEFAULT 20
);

-- The recycle bin (docs/documents-plan.md, L2): a document that was deleted and
-- can still be restored until purge_after. While here its main row is marked
-- deleted, so it is in no list or count. original_path is where its file was in
-- an ordinary library (the file waits in <library>/.isputnik-bin/<item id>/); an
-- encrypted library's sealed file never moves. binned_by is NULL when a retention
-- rule put it here.
CREATE TABLE IF NOT EXISTS ${schema}.document_bin (
  item_id       TEXT PRIMARY KEY,
  binned_at     TEXT NOT NULL,
  binned_by     TEXT,
  purge_after   TEXT NOT NULL,
  reason        TEXT NOT NULL CHECK (reason IN ('manual', 'retention')),
  original_path TEXT NOT NULL
);

-- Expiry reminders already emailed: one per document, person, kind ('soon' or
-- 'expired') and valid-until date, so nobody is told twice and a new date is told
-- again. Here, not in the main database: which documents expire is the kind of
-- thing the documents database keeps.
-- Who has been told that a retention rule will send a document to the recycle
-- bin (reminders.ts, sendDisposalNotices), and for which date: a rule or date
-- that changes is told afresh. Here, not beside the mail log, for the same
-- reason as the expiry reminders below.
CREATE TABLE IF NOT EXISTS ${schema}.document_disposal_notices (
  item_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  dispose_on TEXT NOT NULL,
  sent_at    TEXT NOT NULL,
  PRIMARY KEY (item_id, user_id, dispose_on)
);

-- An email reminder set on one paper (docs/documents-plan.md, L1, "Email reminders
-- — per paper"): how many days before its valid-until date, whether again on the
-- day, and who — a JSON list of {"type": "user"|"group", "id"}. Who is told is
-- worked out when it goes out: the people still able to open the paper. Here, not
-- in the main database, for the same reason as the rest of a paper's lifecycle.
CREATE TABLE IF NOT EXISTS ${schema}.document_reminders (
  item_id    TEXT PRIMARY KEY,
  lead_days  INTEGER NOT NULL CHECK (lead_days > 0),
  on_day     INTEGER NOT NULL DEFAULT 1,
  recipients TEXT NOT NULL DEFAULT '[]',
  set_by     TEXT,
  set_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ${schema}.document_reminders_sent (
  item_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('soon', 'expired')),
  expires_on TEXT NOT NULL,
  sent_at    TEXT NOT NULL,
  PRIMARY KEY (item_id, user_id, kind, expires_on)
);

-- Which sealed file is which document's (an encrypted library): the file's own
-- id, from its authenticated header, checked on every open.
CREATE TABLE IF NOT EXISTS ${schema}.document_sealed_files (
  item_id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL
);

-- Documents of an encrypted library that have a picture of their first page,
-- sealed in the library's own folder.
CREATE TABLE IF NOT EXISTS ${schema}.document_sealed_covers (
  item_id TEXT PRIMARY KEY
);

-- What KIND of sensitive paper a document looks like (docs/sensitive-info-plan.md,
-- library/document/sensitive.ts): a passport, a bank card… Never the number that
-- matched. Here, not in the main database: which papers are passports says
-- what the household keeps, and goes with the rest while documents are locked.
CREATE TABLE IF NOT EXISTS ${schema}.document_sensitive (
  item_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  confidence TEXT NOT NULL CHECK (confidence IN ('checked', 'likely')),
  PRIMARY KEY (item_id, kind)
);

-- Which paper a document is, when its title says so (detector v4): a passport,
-- a W-2. At most one; its kind is among document_sensitive's rows.
CREATE TABLE IF NOT EXISTS ${schema}.document_sensitive_paper (
  item_id TEXT PRIMARY KEY,
  paper   TEXT NOT NULL
);

-- Which documents the detector has looked at, with which version of it, and
-- whether someone said "Not sensitive" (dismissed_at; then nothing is shown
-- until a new version finds a kind it did not find before).
CREATE TABLE IF NOT EXISTS ${schema}.document_sensitive_checked (
  item_id      TEXT PRIMARY KEY,
  version      INTEGER NOT NULL,
  dismissed_at TEXT,
  dismissed_by TEXT
);

-- Papers kept twice (docs/duplicate-documents-plan.md, library/document/duplicates/).
-- The SHA-256 of a document's file, plain bytes, sealed or not, and what it was
-- taken from (stamp: size and time of a plain file, the sealed file's id), so a
-- changed file is hashed again. Says only that two files are equal.
CREATE TABLE IF NOT EXISTS ${schema}.document_hashes (
  item_id TEXT PRIMARY KEY,
  stamp   TEXT NOT NULL,
  hash    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ${schema}.idx_document_hashes_hash ON document_hashes(hash);

-- What a document's text looks like, to find two scans of one paper: a MinHash
-- of its five-word runs (64 numbers, little-endian), how many words it has, and
-- the numbers and dates in it (JSON, sorted). Made whenever its text is stored.
CREATE TABLE IF NOT EXISTS ${schema}.document_fingerprints (
  item_id TEXT PRIMARY KEY,
  words   INTEGER NOT NULL,
  minhash BLOB,
  numbers TEXT NOT NULL DEFAULT '[]'
);

-- "Not duplicates": a pair someone said is two papers, not asked about again
-- unless either file changes (the stamps are their hashes, or stamps, then).
-- item_id is the smaller of the two ids.
CREATE TABLE IF NOT EXISTS ${schema}.document_duplicate_dismissed (
  item_id      TEXT NOT NULL,
  other_id     TEXT NOT NULL,
  stamp        TEXT NOT NULL,
  other_stamp  TEXT NOT NULL,
  dismissed_by TEXT,
  dismissed_at TEXT NOT NULL,
  PRIMARY KEY (item_id, other_id)
);

-- Which pairs the daily duplicates alert has already counted, so it opens
-- afresh only for NEW ones. Rewritten whole by each sweep.
CREATE TABLE IF NOT EXISTS ${schema}.document_duplicate_seen (
  item_id  TEXT NOT NULL,
  other_id TEXT NOT NULL,
  PRIMARY KEY (item_id, other_id)
);
`;
}

/** Every table above, for copying one documents database into another. The
 *  full-text index is copied by its columns: its shadow tables are its own. */
const PLAIN_TABLES = [
  "document_items", "document_pages", "document_item_category", "document_tags",
  "document_item_correspondent", "document_notes", "document_auto_filled", "document_lifecycle", "document_reminders", "document_reminders_sent", "document_disposal_notices", "document_bin", "document_sealed_files", "document_sealed_covers",
  "document_sensitive", "document_sensitive_paper", "document_sensitive_checked",
  "document_hashes", "document_fingerprints", "document_duplicate_dismissed", "document_duplicate_seen"
] as const;
/** Tables that belong to no one document: copied with the rest, but not
 *  forgotten or swept by document id. */
const LIST_TABLES = ["document_category_keywords", "document_correspondent_words"] as const;

const copyAll = (from: string, to: string) => [
  ...[...PLAIN_TABLES, ...LIST_TABLES].map((table) => `INSERT OR REPLACE INTO ${to}.${table} SELECT * FROM ${from}.${table};`),
  `INSERT INTO ${to}.document_text (body, item_id, page) SELECT body, item_id, page FROM ${from}.document_text;`
].join("\n");

export type DocumentsDatabaseState = "stand-in" | "plain" | "encrypted";

const states = new WeakMap<Database.Database, DocumentsDatabaseState>();

const attached = (db: Database.Database, name: string) =>
  (db.pragma("database_list") as { name: string }[]).some((entry) => entry.name === name);
const sqlPath = (file: string) => file.split(path.sep).join("/").replace(/'/g, "''");

/** Where the documents database file is: beside the main one. */
export function documentsDatabasePath(): string {
  return besideDatabase("documents.sqlite");
}

/** Whether the main database is on disk; in memory, so is the documents one
 *  until encryption asks for a file. */
const onDisk = () => config.dbPath !== ":memory:";

/** The documents database a restore replaced, renamed aside by db.ts. Nothing
 *  reads it again: the safety copy of the main database is filed without it. */
export function previousDocumentsDatabasePath(): string {
  return `${documentsDatabasePath()}.previous`;
}

/** Once encryption is on, a PLAIN documents database left aside by a restore is
 *  the one copy of every document's title and text still readable on disk: a
 *  copy of the server would carry it although the live file is ciphertext. It
 *  is deleted. An encrypted one is ciphertext and is left. Never throws; says
 *  whether one went. */
export function dropPlainPreviousDocumentsDatabase(): boolean {
  const previous = previousDocumentsDatabasePath();
  try {
    if (!fs.existsSync(previous) || !isPlainFile(previous)) return false;
    for (const ext of ["-wal", "-shm", ""]) fs.rmSync(`${previous}${ext}`, { force: true });
    return true;
  } catch {
    return false;
  }
}

function isPlainFile(file: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    const head = Buffer.alloc(16);
    return fs.readSync(fd, head, 0, 16, 0) === 16 && head.toString("latin1") === "SQLite format 3\0";
  } catch {
    return false;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function removeFile(file: string): void {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(`${file}${suffix}`, { force: true });
}

function detach(db: Database.Database, name: string): void {
  if (attached(db, name)) db.exec(`DETACH DATABASE ${name}`);
}

function attachStandIn(db: Database.Database): void {
  db.exec(`ATTACH DATABASE ':memory:' AS ${DOCS}`);
  db.exec(documentsSchema());
  states.set(db, "stand-in");
}

/** Attach the stand-in if nothing is attached yet. Called for every database
 *  the migrations build, so the document tables always exist to be queried. */
export function ensureDocumentsDatabase(db: Database.Database): void {
  if (!attached(db, DOCS)) attachStandIn(db);
}

export function documentsDatabaseState(db: Database.Database): DocumentsDatabaseState {
  return states.get(db) ?? "stand-in";
}

function attachFile(db: Database.Database, file: string, keyHex: string | null): void {
  if (keyHex) {
    // Page encryption as SQLCipher 4 does it, with the key given raw: the
    // passphrase was stretched once already, by Argon2id (keys/envelope.ts).
    db.pragma("cipher = 'sqlcipher'");
    db.pragma("legacy = 4");
    db.exec(`ATTACH DATABASE '${sqlPath(file)}' AS ${DOCS} KEY "x'${keyHex}'"`);
  } else {
    db.exec(`ATTACH DATABASE '${sqlPath(file)}' AS ${DOCS}`);
  }
  try {
    // The first read is what proves the key (or that the file is a database).
    db.prepare(`SELECT count(*) FROM ${DOCS}.sqlite_master`).get();
    db.exec(`PRAGMA ${DOCS}.journal_mode = WAL`);
    db.exec(`PRAGMA ${DOCS}.synchronous = NORMAL`);
    db.exec(documentsSchema());
    upgradeDocumentsSchema(db);
  } catch (err) {
    detach(db, DOCS);
    throw err;
  }
}

// A file made before a change to a table's rules keeps the old ones: CREATE TABLE
// IF NOT EXISTS leaves an existing table as it is. Each upgrade here looks at the
// table's own definition and is a no-op once done, so it runs on every attach.
//
// Plain text joined the formats (2026-12-11): document_items' format CHECK is
// widened by rebuilding the table. Nothing refers to it (no foreign keys, views or
// triggers in this database), so the copy keeps every row and column as they are,
// and documentsSchema() puts its indexes back.
export function upgradeDocumentsSchema(db: Database.Database, schema: string = DOCS): void {
  const row = db.prepare(`SELECT sql FROM ${schema}.sqlite_master WHERE type = 'table' AND name = 'document_items'`)
    .get() as { sql: string } | undefined;
  if (!row || row.sql.includes("'text'")) return;
  const widened = row.sql.replace(/'heic'\s*\)/, "'heic', 'text')");
  if (widened === row.sql) throw new Error("The documents database's document_items table has a format rule this version does not recognise.");
  db.transaction(() => {
    db.exec(widened.replace(/^CREATE TABLE\s+("?document_items"?)/i, `CREATE TABLE ${schema}.document_items_upgrade`));
    db.exec(`INSERT INTO ${schema}.document_items_upgrade SELECT * FROM ${schema}.document_items`);
    db.exec(`DROP TABLE ${schema}.document_items`);
    db.exec(`ALTER TABLE ${schema}.document_items_upgrade RENAME TO document_items`);
    db.exec(documentsSchema(schema));
  })();
}

/** Open the documents database unencrypted: the file, or, with the main
 *  database in memory, the stand-in itself. Throws if the file on disk is
 *  encrypted; the stand-in is then left attached. */
export function openPlainDocumentsDatabase(db: Database.Database): void {
  if (!onDisk()) {
    ensureDocumentsDatabase(db);
    states.set(db, "plain");
    return;
  }
  const file = documentsDatabasePath();
  if (fs.existsSync(file) && !isPlainFile(file) && fs.statSync(file).size > 0) {
    throw new Error("The documents database is encrypted, but document encryption is not set up on this server.");
  }
  // Whatever the stand-in gathered before this (nothing, in the app) goes along.
  const carried = documentsDatabaseState(db) === "stand-in" && attached(db, DOCS);
  if (carried) db.exec(`ATTACH DATABASE '${sqlPath(file)}' AS ${INCOMING}`);
  try {
    if (carried) {
      db.exec(documentsSchema(INCOMING));
      db.exec(copyAll(DOCS, INCOMING));
    }
  } finally {
    detach(db, INCOMING);
  }
  detach(db, DOCS);
  try {
    attachFile(db, file, null);
  } catch (err) {
    attachStandIn(db);
    throw err;
  }
  states.set(db, "plain");
}

/** Open the documents database with its key. If the file is not encrypted yet
 *  (encryption has just been set up) what is open now is first copied into a
 *  new encrypted file, which then takes the plain one's place. Throws when the
 *  key does not open the file; the stand-in is then left attached. */
export function openEncryptedDocumentsDatabase(db: Database.Database, keyHex: string): void {
  const file = documentsDatabasePath();
  const exists = fs.existsSync(file) && fs.statSync(file).size > 0;
  if (!exists || isPlainFile(file)) {
    const fresh = `${file}.encrypting`;
    removeFile(fresh);
    db.pragma("cipher = 'sqlcipher'");
    db.pragma("legacy = 4");
    db.exec(`ATTACH DATABASE '${sqlPath(fresh)}' AS ${INCOMING} KEY "x'${keyHex}'"`);
    try {
      db.exec(documentsSchema(INCOMING));
      // What is copied must be the plain FILE. After a set-up that stored its
      // keys and was interrupted before this point, the server starts locked
      // with the stand-in attached and the plain file beside it: copying the
      // stand-in would encrypt nothing and then delete every document's row.
      if (exists && documentsDatabaseState(db) !== "plain") {
        detach(db, DOCS);
        attachFile(db, file, null);
        states.set(db, "plain");
      }
      ensureDocumentsDatabase(db);
      db.exec(copyAll(DOCS, INCOMING));
    } catch (err) {
      detach(db, INCOMING);
      removeFile(fresh);
      // Locked again, and nothing of the plain file left attached. (With no
      // file — the main database in memory — what is attached IS the documents
      // database, and stays.)
      if (exists) {
        detach(db, DOCS);
        attachStandIn(db);
      }
      throw err;
    }
    detach(db, INCOMING);
    detach(db, DOCS);
    // The encrypted file takes the plain one's place in ONE step (a rename over
    // it), so there is never a moment with neither on disk. The plain file's
    // write-ahead log goes first: detaching folded it into the file, and a log
    // left behind would be read as the new file's. The plain file's bytes are
    // not scrubbed from the disk: that takes the disk's own encryption or
    // erasure (docs/documents-plan.md, 2.3).
    for (const suffix of ["-wal", "-shm", "-journal"]) fs.rmSync(`${file}${suffix}`, { force: true });
    fs.renameSync(fresh, file);
  } else {
    detach(db, DOCS);
  }
  try {
    attachFile(db, file, keyHex);
  } catch {
    attachStandIn(db);
    throw new Error("The documents database does not open with this key. It belongs to another set-up of document encryption.");
  }
  states.set(db, "encrypted");
}

/** Put the documents database file under a new key. Safe to run again after an
 *  interruption: a file that already opens with the new key is left alone. Does
 *  nothing when there is no encrypted file. The database must not be attached
 *  while this runs (rekeyDocumentsDatabase below sees to that). */
function rekeyFile(file: string, fromHex: string, toHex: string): void {
  const opens = (keyHex: string, then?: (solo: Database.Database) => void): boolean => {
    const solo = new DatabaseDriver(file);
    try {
      solo.pragma("cipher = 'sqlcipher'");
      solo.pragma("legacy = 4");
      solo.pragma(`key = "x'${keyHex}'"`);
      solo.prepare("SELECT count(*) FROM sqlite_master").get();
      then?.(solo);
      return true;
    } catch {
      return false;
    } finally {
      solo.close();
    }
  };
  if (opens(toHex)) return;
  if (!opens(fromHex, (solo) => { solo.pragma(`rekey = "x'${toHex}'"`); })) {
    throw new Error("The documents database opens with neither the old key nor the new one.");
  }
}

/** Re-key the documents database from one key to another, whatever is attached
 *  now, and leave it attached with the new key if it was open. */
export function rekeyDocumentsDatabase(db: Database.Database, fromHex: string, toHex: string): void {
  const file = documentsDatabasePath();
  if (!fs.existsSync(file) || isPlainFile(file)) return;
  const wasOpen = documentsDatabaseState(db) === "encrypted";
  if (wasOpen) {
    detach(db, DOCS);
    attachStandIn(db);
  }
  try {
    rekeyFile(file, fromHex, toHex);
  } catch (err) {
    // Not re-keyed: open again as it was, rather than leave documents unlocked
    // over an empty stand-in.
    if (wasOpen) openEncryptedDocumentsDatabase(db, fromHex);
    throw err;
  }
  if (wasOpen) openEncryptedDocumentsDatabase(db, toHex);
}

/** Take the documents database away and leave the stand-in: what a lock does.
 *  Returns false when the database could not be detached this moment (a query
 *  is still running on the connection); the caller tries again. */
export function closeDocumentsDatabase(db: Database.Database): boolean {
  if (documentsDatabaseState(db) === "stand-in" && attached(db, DOCS)) return true;
  try {
    detach(db, DOCS);
  } catch {
    return false;
  }
  attachStandIn(db);
  return true;
}

/** Remove everything known about these documents. For whoever deletes their
 *  rows from the main database: no foreign key reaches here to do it. */
export function forgetDocuments(db: Database.Database, itemIds: string[]): void {
  for (let start = 0; start < itemIds.length; start += 500) {
    const batch = itemIds.slice(start, start + 500);
    const marks = batch.map(() => "?").join(", ");
    for (const table of [...PLAIN_TABLES, "document_text"]) {
      db.prepare(`DELETE FROM ${DOCS}.${table} WHERE item_id IN (${marks})`).run(...batch);
    }
  }
}

/** Remove rows whose document no longer exists in the main database. */
export function sweepOrphanDocuments(db: Database.Database): number {
  let removed = 0;
  for (const table of [...PLAIN_TABLES, "document_text"]) {
    removed += db.prepare(`DELETE FROM ${DOCS}.${table} WHERE item_id NOT IN (SELECT id FROM main.library_items)`).run().changes;
  }
  return removed;
}

/** Bring over document tables an earlier preview build kept in the MAIN
 *  database, and drop them there. While they exist they shadow the attached
 *  ones (main is looked up first), so this must run as soon as a real documents
 *  database is open. Returns how many documents came over; 0 when there were none. */
export function adoptLegacyDocumentTables(db: Database.Database): number {
  const has = (name: string) => db.prepare("SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = ?").get(name) != null;
  if (!has("document_items")) return 0;
  let moved = 0;
  db.transaction(() => {
    for (const table of PLAIN_TABLES) {
      if (!has(table)) continue;
      // The older table has fewer columns than this one: copy the ones it has.
      const columns = (db.prepare(`PRAGMA main.table_info(${table})`).all() as { name: string }[]).map((column) => column.name)
        .filter((name) => (db.prepare(`PRAGMA ${DOCS}.table_info(${table})`).all() as { name: string }[]).some((column) => column.name === name));
      const changes = db.prepare(`INSERT OR REPLACE INTO ${DOCS}.${table} (${columns.join(", ")}) SELECT ${columns.join(", ")} FROM main.${table}`).run().changes;
      if (table === "document_items") moved = changes;
    }
    if (has("document_text")) {
      db.exec(`INSERT INTO ${DOCS}.document_text (body, item_id, page) SELECT body, item_id, page FROM main.document_text`);
    }
  })();
  // Outside the transaction: dropping a virtual table inside one that also
  // wrote to another database's index is asking for trouble.
  for (const table of ["document_text", ...PLAIN_TABLES]) {
    if (has(table)) db.exec(`DROP TABLE main.${table}`);
  }
  return moved;
}

/** Write a consistent copy of the documents database to `destination`, for a
 *  backup. An encrypted database is copied as it is — ciphertext, which is what
 *  a backup should hold. Returns what the copy is, or null when there is no
 *  documents database to copy. Synchronous on purpose: nothing can write
 *  between settling the file and copying it.
 *
 *  While documents are LOCKED the file cannot be opened, so its write-ahead log
 *  cannot be folded in. Usually there is none (detaching folds it in). After a
 *  server that stopped without closing — a crash, a power cut, a killed
 *  container — the newest changes are still in the log, and the file alone is
 *  the database as it was some time before. The log is then copied too, to
 *  `destination` + "-wal": the pair is the whole database, and SQLite reads it
 *  as such wherever the two are put side by side. */
export function snapshotDocumentsDatabase(db: Database.Database, destination: string): "plain" | "encrypted" | null {
  const file = documentsDatabasePath();
  const state = documentsDatabaseState(db);
  fs.rmSync(destination, { force: true });
  if (!fs.existsSync(file)) {
    // In memory (the main database is too): written out as a plain file.
    if (state !== "plain") return null;
    db.exec(`VACUUM ${DOCS} INTO '${sqlPath(destination)}'`);
    return "plain";
  }
  // Open: fold the write-ahead log into the file first. Locked: the file was
  // settled when it was detached.
  fs.rmSync(`${destination}-wal`, { force: true });
  if (state !== "stand-in") db.exec(`PRAGMA ${DOCS}.wal_checkpoint(TRUNCATE)`);
  fs.copyFileSync(file, destination);
  if (state === "stand-in") {
    let logBytes = 0;
    try { logBytes = fs.statSync(`${file}-wal`).size; } catch { /* none: the usual case */ }
    if (logBytes > 0) fs.copyFileSync(`${file}-wal`, `${destination}-wal`);
  }
  return isPlainFile(destination) ? "plain" : "encrypted";
}

/** Tests only: back to an empty stand-in, with no file on disk. */
export function resetDocumentsDatabaseForTest(db: Database.Database): void {
  detach(db, INCOMING);
  detach(db, DOCS);
  removeFile(documentsDatabasePath());
  removeFile(`${documentsDatabasePath()}.encrypting`);
  attachStandIn(db);
}
