// The documents database, phase E3 (docs/documents-plan.md, 2.3 "The database"):
// what document libraries hold lives in a file of its own, attached to the app's
// connection, encrypted once document encryption is set up. The rule this file
// owns: with encryption on, NO TITLE, FILE NAME OR WORD of a document is
// readable in any database file on disk or in a backup — and while documents
// are locked, all of Documents is closed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import multipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as formats from "../src/modules/library/document/formats.js";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import {
  adoptLegacyDocumentTables, documentsDatabasePath, documentsDatabaseState, previousDocumentsDatabasePath, snapshotDocumentsDatabase
} from "../src/db/documents-database.js";
import { startDocumentsDatabase } from "../src/modules/library/document/keys/database.js";
import { homePlugin } from "../src/modules/home/index.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { forgetForRestart, lockDocuments, setUpEncryption, unlockAtStart, unlockDocuments } from "../src/modules/library/document/keys/lock.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { setDocumentEngine, type DocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { processDocumentTextQueue } from "../src/modules/library/document/text/scanner.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const PASSPHRASE = "four unrelated plain words";
const NAME = "Deed for Linden street.pdf";
const WORDS = "zebrafinch covenant of the freehold";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");

let root: string;
let booted: BootedApp;
let app: FastifyInstance;
const papers = () => path.join(root, "papers");

async function as(who: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
const catalog = async (q = "") => (await as("admin", "POST", "/api/library/documents/catalog", { q, sort: "title" })).json() as { total: number; documents: { id: string; title: string }[]; locked: boolean };
/** Run the document queues until no job waits. Another runner (the job worker)
 *  may hold a queue meanwhile, so this waits on a clock, not a count of rounds,
 *  and says so when the jobs never finish: giving up quietly let a test go on
 *  mid-scan under a loaded full run. */
async function settle(deadlineMs = 10_000) {
  const until = Date.now() + deadlineMs;
  for (;;) {
    await processDocumentScanQueue();
    await processDocumentTextQueue();
    const waiting = db.prepare("SELECT type, status, error FROM jobs WHERE status IN ('pending', 'running')").all() as { type: string; status: string; error: string | null }[];
    if (waiting.length === 0) return;
    if (Date.now() > until) throw new Error(`Document jobs never settled: ${JSON.stringify(waiting)}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
/** Every file that makes up a database on disk: the file, its log, its index. */
const withSidecars = (file: string) => ["", "-wal", "-shm"].map((ext) => `${file}${ext}`).filter((entry) => fs.existsSync(entry));
const holds = (files: string[], ...needles: string[]) =>
  files.filter((file) => { const bytes = fs.readFileSync(file); return needles.some((needle) => bytes.includes(needle)); }).map((file) => path.basename(file));
const engine = (): DocumentEngine => ({
  status: async () => ({ available: true, version: "test", reason: null, pagesPerRequest: 4 }),
  ensure: async () => ({ pagesPerRequest: 4 }),
  read: async () => ({ pages: 1, results: [{ page: 1, source: "ocr", text: WORDS }], thumbnail: null })
});

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-db-")));
  fs.mkdirSync(papers());
  forgetForRestart();
  resetDb();
  for (const table of ["document_library_keys", "jobs"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.encryption', 'documents.tray', 'documents.categories_seeded')").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  forgetForRestart();
  makeUser("admin", "admin");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(path.join(root, "thumbs"));
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = 'papers'").run(papers());
  grant("user", "admin", "papers", "manager");
  fs.writeFileSync(path.join(papers(), NAME), PDF);
  setDocumentEngine(engine());
  booted = await bootApp({ plugins: [[multipart, { limits: { files: 1, fields: 10, fieldSize: 100 * 1024 } }], documentPlugin, homePlugin] });
  app = booted.app;
  enqueueDocumentScan("papers");
  await settle();
});

afterEach(async () => {
  fs.rmSync(previousDocumentsDatabasePath(), { force: true });
  setDocumentEngine(null);
  await app.close();
  forgetForRestart();
  resetDb();
  fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("where document tables live", () => {
  it("keeps them out of the main database, and still joins them with it", async () => {
    expect(db.prepare("SELECT COUNT(*) AS n FROM main.sqlite_master WHERE name IN ('document_items', 'document_pages', 'document_item_category') OR name LIKE 'document_text%'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM docs.sqlite_master WHERE name = 'document_items'").get()).toEqual({ n: 1 });
    expect(await catalog("zebrafinch")).toMatchObject({ total: 1, locked: false });
  });

  it("brings over tables an earlier build kept in the main database, and drops them there", () => {
    db.exec(`
      CREATE TABLE main.document_items (item_id TEXT PRIMARY KEY, relative_path TEXT NOT NULL, format TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0,
        mtime_ms INTEGER, page_count INTEGER, document_date TEXT, source TEXT NOT NULL DEFAULT 'scan', status TEXT NOT NULL DEFAULT 'available');
      CREATE TABLE main.document_pages (item_id TEXT NOT NULL, page INTEGER NOT NULL, source TEXT NOT NULL, chars INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (item_id, page));
      CREATE VIRTUAL TABLE main.document_text USING fts5(body, item_id UNINDEXED, page UNINDEXED);
      INSERT INTO main.document_items (item_id, relative_path, format) VALUES ('old1', 'Old lease.pdf', 'pdf');
      INSERT INTO main.document_pages VALUES ('old1', 1, 'ocr', 9);
      INSERT INTO main.document_text (body, item_id, page) VALUES ('an old lease', 'old1', 1);
    `);
    // While they exist they shadow the attached tables: that is why they must go at once.
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_items").get()).toEqual({ n: 1 });
    expect(adoptLegacyDocumentTables(db)).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM main.sqlite_master WHERE name LIKE 'document_text%' OR name IN ('document_items', 'document_pages')").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT relative_path FROM document_items WHERE item_id = 'old1'").get()).toEqual({ relative_path: "Old lease.pdf" });
    expect(db.prepare("SELECT item_id FROM document_text WHERE document_text MATCH 'lease'").all()).toEqual([{ item_id: "old1" }]);
    expect(adoptLegacyDocumentTables(db)).toBe(0);
  });

  it("removes a library's documents from it when the library is deleted", async () => {
    expect((await as("admin", "DELETE", "/api/library/document-libraries/papers")).statusCode).toBe(200);
    for (const table of ["document_items", "document_pages", "document_text"]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });
});

describe("with encryption set up", () => {
  it("keeps document metadata out of HTTP caches", async () => {
    const [doc] = (await catalog()).documents;
    const detail = await as("admin", "GET", `/api/library/documents/${doc.id}`);
    expect(detail.headers["cache-control"]).toBe("private, no-store");
    const list = await as("admin", "POST", "/api/library/documents/catalog", {});
    expect(list.headers["cache-control"]).toBe("private, no-store");
  });

  it("stops a scan at a lock without writing into the stand-in or losing papers on unlock", async () => {
    await setUpEncryption(PASSPHRASE, "admin");
    for (let i = 0; i < 55; i++) fs.writeFileSync(path.join(papers(), `new-${i}.pdf`), PDF);
    const verify = formats.verifiedFormat;
    let count = 0;
    let beforeLock = 0;
    const verifySpy = vi.spyOn(formats, "verifiedFormat").mockImplementation((...args) => {
      count++;
      if (count === 49) setImmediate(() => {
        beforeLock = (db.prepare("SELECT COUNT(*) AS n FROM docs.document_items").get() as { n: number }).n;
        lockDocuments();
      });
      return verify(...args);
    });
    enqueueDocumentScan("papers");
    await processDocumentScanQueue();
    expect(documentsDatabaseState(db)).toBe("stand-in");
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_items").get()).toEqual({ n: 0 });
    verifySpy.mockRestore();
    await unlockDocuments({ passphrase: PASSPHRASE });
    expect(beforeLock).toBe(49);
    expect(db.prepare("SELECT COUNT(*) AS n FROM docs.document_items").get()).toEqual({ n: beforeLock });
    await new Promise((resolve) => setImmediate(resolve));
    await settle();
    expect((await catalog()).total).toBe(56);
    expect(db.prepare("SELECT COUNT(*) AS n FROM library_items WHERE library_id = 'papers'").get()).toEqual({ n: 56 });
  });

  it("waits while locked to archive what expired, and does it at the unlock", async () => {
    const { runDocumentLifecycle } = await import("../src/modules/library/document/lifecycle.js");
    const [doc] = (await catalog()).documents;
    await as("admin", "PATCH", `/api/library/documents/${doc.id}`, { expiresOn: "2001-01-01", autoArchive: true });
    await setUpEncryption(PASSPHRASE, "admin");
    lockDocuments();
    expect(runDocumentLifecycle()).toEqual({ archived: 0, locked: true });
    // Nothing about it was written to the main database while it waited.
    expect(db.prepare("SELECT COUNT(*) AS n FROM main.activity_logs WHERE event = 'library.document.archived'").get()).toEqual({ n: 0 });

    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    // The unlock's catch-up runs on the next turn of the event loop.
    await new Promise((resolve) => setImmediate(resolve));
    expect(db.prepare("SELECT archived_at IS NOT NULL AS archived FROM docs.document_lifecycle WHERE item_id = ?").get(doc.id)).toEqual({ archived: 1 });
  });

  it("encrypts what was there, and leaves no title, name or word readable on disk", async () => {
    expect(documentsDatabaseState(db)).toBe("plain");
    await setUpEncryption(PASSPHRASE, "admin");
    expect(documentsDatabaseState(db)).toBe("encrypted");
    // Everything came along.
    expect((await catalog("zebrafinch")).documents.map((doc) => doc.title)).toEqual(["Deed for Linden street"]);
    await as("admin", "PATCH", `/api/library/documents/${(await catalog()).documents[0].id}`, { title: "Freehold of the corner house" });

    const files = withSidecars(documentsDatabasePath());
    expect(files.length).toBeGreaterThan(0);
    expect(holds(files, "Linden", "zebrafinch", "Freehold", "SQLite format 3")).toEqual([]);
    // And nothing was left behind from the conversion.
    expect(fs.existsSync(`${documentsDatabasePath()}.encrypting`)).toBe(false);
  });

  it("closes all of Documents while locked, the ordinary library included", async () => {
    await setUpEncryption(PASSPHRASE, "admin");
    const [doc] = (await catalog()).documents;
    lockDocuments();

    expect(documentsDatabaseState(db)).toBe("stand-in");
    expect(await catalog()).toMatchObject({ total: 0, documents: [], locked: true });
    expect((await as("admin", "GET", `/api/library/documents/${doc.id}`)).statusCode).toBe(404);
    expect((await as("admin", "GET", `/api/library/documents/${doc.id}/file`)).statusCode).toBe(404);
    // The queries still run, against nothing.
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_items").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_text WHERE document_text MATCH 'zebrafinch'").get()).toEqual({ n: 0 });
    // An administrator still sees that the library exists, marked locked.
    const managed = (await as("admin", "GET", "/api/library/document-libraries?manage=1")).json() as { libraries: { id: string; locked: boolean; encrypted: boolean }[] };
    expect(managed.libraries).toEqual([expect.objectContaining({ id: "papers", locked: true, encrypted: false })]);
    // Deleting a library now would strand its catalogue.
    expect((await as("admin", "DELETE", "/api/library/document-libraries/papers")).statusCode).toBe(423);
  });

  it("keeps the Documents card for someone who has documents, marked locked, and for nobody else", async () => {
    makeUser("mum");
    makeUser("guest");
    grant("user", "mum", "papers", "viewer");
    const card = async (who: string, remoteAddress = HOME) => {
      const session = await booted.session(who);
      return (await app.inject({ method: "GET", url: "/api/home/libraries", remoteAddress, headers: session.headers })).json() as { documents: number | null; documentsLocked?: boolean };
    };
    expect(await card("mum")).toMatchObject({ documents: 1 });
    expect(await card("mum")).not.toHaveProperty("documentsLocked");

    await setUpEncryption(PASSPHRASE, "admin");
    lockDocuments();
    // She has papers here: the card stays and says why it is empty.
    expect(await card("mum")).toMatchObject({ documents: null, documentsLocked: true });
    expect(await card("admin")).toMatchObject({ documents: null, documentsLocked: true });
    // Someone with no document library learns nothing, locked or not.
    expect(await card("guest")).toMatchObject({ documents: null });
    expect(await card("guest")).not.toHaveProperty("documentsLocked");
    // Nor does anyone from outside the home network.
    expect(await card("mum", "203.0.113.9")).not.toHaveProperty("documentsLocked");
    // And knowing it is locked opens nothing.
    expect(await catalog()).toMatchObject({ total: 0, documents: [] });

    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    expect(await card("mum")).toMatchObject({ documents: 1 });
    expect(await card("mum")).not.toHaveProperty("documentsLocked");
  });

  it("does not scan or read while locked, so nothing is catalogued twice", async () => {
    await setUpEncryption(PASSPHRASE, "admin");
    lockDocuments();
    fs.writeFileSync(path.join(papers(), "Arrived while locked.pdf"), PDF);
    enqueueDocumentScan("papers");
    await settle();
    expect(db.prepare("SELECT COUNT(*) AS n FROM library_items WHERE library_id = 'papers'").get()).toEqual({ n: 1 });

    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    enqueueDocumentScan("papers");
    await settle();
    expect((await catalog()).documents.map((doc) => doc.title)).toEqual(["Arrived while locked", "Deed for Linden street"]);
    expect((await catalog("zebrafinch")).total).toBe(2);
  });

  it("is closed after a restart and opens with the passphrase, unchanged", async () => {
    await setUpEncryption(PASSPHRASE, "admin");
    forgetForRestart();
    expect(unlockAtStart()).toBe("locked");
    expect((await catalog()).locked).toBe(true);
    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    expect((await catalog("zebrafinch")).documents.map((doc) => doc.title)).toEqual(["Deed for Linden street"]);
  });

  it("does not open with a key from another set-up, and stays locked", async () => {
    await setUpEncryption(PASSPHRASE, "admin");
    forgetForRestart();
    // Another server's settings beside this server's documents file.
    db.prepare("DELETE FROM app_settings WHERE key = 'documents.encryption'").run();
    const kept = `${documentsDatabasePath()}.kept`;
    fs.renameSync(documentsDatabasePath(), kept);
    forgetForRestart();
    await setUpEncryption("a different set of words", "admin");
    lockDocuments();
    fs.rmSync(documentsDatabasePath(), { force: true });
    fs.renameSync(kept, documentsDatabasePath());

    await expect(unlockDocuments({ passphrase: "a different set of words" })).rejects.toThrow(/does not open with this key/);
    expect(documentsDatabaseState(db)).toBe("stand-in");
    expect((await catalog()).locked).toBe(true);
  });
});

describe("a backup of the documents database", () => {
  it("is ciphertext when encryption is on, open or locked", async () => {
    await setUpEncryption(PASSPHRASE, "admin");
    const open = path.join(root, "open-copy.sqlite");
    expect(snapshotDocumentsDatabase(db, open)).toBe("encrypted");
    lockDocuments();
    const locked = path.join(root, "locked-copy.sqlite");
    expect(snapshotDocumentsDatabase(db, locked)).toBe("encrypted");
    expect(holds([open, locked], "Linden", "zebrafinch", "SQLite format 3")).toEqual([]);
    expect(fs.statSync(locked).size).toBe(fs.statSync(open).size);

    // The main database's copy holds the wrapped keys and no word of a document.
    const main = path.join(root, "main-copy.sqlite");
    await db.backup(main);
    expect(holds([main], "Linden", "zebrafinch")).toEqual([]);
    const copy = new Database(main, { readonly: true });
    try {
      expect(copy.prepare("SELECT COUNT(*) AS n FROM app_settings WHERE key = 'documents.encryption'").get()).toEqual({ n: 1 });
    } finally {
      copy.close();
    }
  });

  // The pre-upgrade copy (db/pre-upgrade.ts) is VACUUM INTO of the main
  // database, and the pre-restore copy is the main database's file: neither is
  // scrubbed the way a backup is. They need not be, because no title, file name
  // or word of a document is in the main database at all — personal library or
  // not, encryption or not. This is what holds that.
  it("leaves the main database without a word of a personal document, encryption or not", async () => {
    db.prepare("UPDATE libraries SET personal_user_id = 'admin' WHERE id = 'papers'").run();
    expect(await catalog("zebrafinch")).toMatchObject({ total: 1 });

    const preUpgrade = path.join(root, "pre-upgrade-copy.sqlite");
    db.prepare("VACUUM main INTO ?").run(preUpgrade);
    expect(holds([preUpgrade], "Linden", "zebrafinch", "covenant")).toEqual([]);
    // And the check can see them: they are where they belong.
    const documents = path.join(root, "documents-copy.sqlite");
    db.prepare("VACUUM docs INTO ?").run(documents);
    expect(holds([documents], "zebrafinch")).toEqual(["documents-copy.sqlite"]);
  });

  it("is an ordinary database when encryption is not set up", async () => {
    const copyPath = path.join(root, "plain-copy.sqlite");
    expect(snapshotDocumentsDatabase(db, copyPath)).toBe("plain");
    const copy = new Database(copyPath, { readonly: true });
    try {
      expect(copy.prepare("SELECT relative_path FROM document_items").all()).toEqual([{ relative_path: NAME }]);
    } finally {
      copy.close();
    }
  });
});

// A restore renames the documents database it replaces to documents.sqlite.previous
// (db.ts). Nothing reads it again. Plain, it is every title and word of every
// document, personal ones included; once encryption is on it would be the last
// readable copy on disk, so it goes.
describe("the documents database a restore left aside", () => {
  /** A plain copy of the documents database where a restore would leave it. */
  const leavePlainPrevious = () => {
    db.prepare("VACUUM docs INTO ?").run(previousDocumentsDatabasePath());
    expect(holds([previousDocumentsDatabasePath()], "zebrafinch")).toHaveLength(1);
  };

  it("is deleted when encryption is set up, if it is plain", async () => {
    leavePlainPrevious();
    await setUpEncryption(PASSPHRASE, "admin");
    expect(fs.existsSync(previousDocumentsDatabasePath())).toBe(false);
  });

  it("is deleted at a start with encryption on, locked", async () => {
    await setUpEncryption(PASSPHRASE, "admin");
    lockDocuments();
    // Plain, as a restore of an older backup with encryption off would leave it.
    const plain = new Database(previousDocumentsDatabasePath());
    plain.exec("CREATE TABLE t (body TEXT); INSERT INTO t VALUES ('zebrafinch');");
    plain.close();
    forgetForRestart();
    expect(startDocumentsDatabase()).toBe("locked");
    expect(fs.existsSync(previousDocumentsDatabasePath())).toBe(false);
  });

  it("is kept when it is encrypted: ciphertext gives nothing away", async () => {
    await setUpEncryption(PASSPHRASE, "admin");
    lockDocuments();
    fs.copyFileSync(documentsDatabasePath(), previousDocumentsDatabasePath());
    await unlockDocuments({ passphrase: PASSPHRASE });
    forgetForRestart();
    startDocumentsDatabase();
    expect(fs.existsSync(previousDocumentsDatabasePath())).toBe(true);
  });

  it("is kept while encryption is off: the live file is plain too", () => {
    leavePlainPrevious();
    expect(startDocumentsDatabase()).toBe("plain");
    expect(fs.existsSync(previousDocumentsDatabasePath())).toBe(true);
  });
});
