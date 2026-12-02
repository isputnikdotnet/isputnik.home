// What documents say (docs/documents-plan.md, phase D2): the text pass with a
// stand-in engine, full-text search and who it answers, and the rule that the
// text of personal documents stays out of backups.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { scrubBackupCopy, scrubDocumentsCopy } from "../src/modules/backups/run.js";
import { excludedThumbnailBuckets } from "../src/modules/backups/exclusions.js";
import { snapshotDocumentsDatabase } from "../src/db/documents-database.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import {
  DocumentEngineError, NoDocumentEngineError, setDocumentEngine, type DocumentEngine, type ReadResult
} from "../src/modules/library/document/text/engine-client.js";
import { OCR_MODEL } from "../src/modules/library/document/text/model-id.js";
import { documentTextTotals, enqueueDocumentTextScans, processDocumentTextQueue } from "../src/modules/library/document/text/scanner.js";
import { ftsQuery, stem } from "../src/modules/library/document/text/search.js";
import { setHeicConverter } from "../src/modules/library/document/heic.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";
const PDF = (marker: string) => Buffer.from(`%PDF-1.7\n% ${marker}\n1 0 obj\n<<>>\nendobj\n%%EOF\n`, "latin1");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 2)]);
const JPEG_THUMB = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 3)]);

/** What the stand-in engine says each file says, by a marker in its bytes. */
const SAYS: Record<string, string[]> = {
  lease: ["Договор аренды жилого помещения от 14 марта 2026 года", "Арендная плата вносится на счёт № 4471 0092 3358"],
  policy: ["Home insurance policy HX-2026/118734 for the house on Harbour Street"],
  bad: []
};

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;
let calls: { type: string; from: number; count: number; thumbnail: boolean }[];
let engineUp: boolean;

function engine(): DocumentEngine {
  return {
    status: async () => ({ available: engineUp, version: "t", reason: engineUp ? null : "down", pagesPerRequest: 1 }),
    ensure: async () => {
      if (!engineUp) throw new NoDocumentEngineError("The isputnik.faces container did not answer.");
      return { pagesPerRequest: 1 };
    },
    async read(bytes, type, options): Promise<ReadResult> {
      calls.push({ type, from: options.from, count: options.count, thumbnail: Boolean(options.thumbnail) });
      const marker = Object.keys(SAYS).find((key) => bytes.includes(`% ${key}`));
      if (type === "image/png") return { pages: 1, results: [{ page: 1, source: "ocr", text: "Receipt total 62.40" }], thumbnail: options.thumbnail ? JPEG_THUMB : null };
      if (!marker || marker === "bad") throw new DocumentEngineError("The file could not be opened as a PDF.", "unreadable");
      const pages = SAYS[marker];
      return {
        pages: pages.length,
        results: pages.slice(options.from - 1, options.from - 1 + options.count).map((text, i) => ({ page: options.from + i, source: "layer" as const, text })),
        thumbnail: options.thumbnail ? JPEG_THUMB : null
      };
    }
  };
}

function write(root: string, relative: string, bytes: Buffer): void {
  const file = path.join(root, ...relative.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

async function scanAndRead(libraryId = "papers") {
  enqueueDocumentScan(libraryId);
  await processDocumentScanQueue();
  await processDocumentTextQueue();
  const job = db.prepare("SELECT status, payload FROM jobs WHERE type = 'SCAN_DOCUMENT_TEXT' ORDER BY created_at DESC LIMIT 1").get() as { status: string; payload: string } | undefined;
  return job ? (JSON.parse(job.payload) as { result?: Record<string, unknown> }).result : undefined;
}

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string } | undefined)?.id;

async function search(who: string, q: string, remoteAddress = HOME) {
  const res = await app.inject({ method: "POST", url: "/api/library/documents/catalog", remoteAddress, headers: { cookie: await booted.signIn(who) }, payload: { q } });
  return (res.json() as { total: number; documents: { title: string; match: { page: number; snippet: string } | null; coverUrl: string | null; pageCount: number | null }[] });
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-text-")));
  thumbs = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-text-thumbs-")));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "jobs"]) db.prepare(`DELETE FROM ${table}`).run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("guest");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  fs.mkdirSync(path.join(dir, "papers"));
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = 'papers'").run(path.join(dir, "papers"));
  grant("user", "mum", "papers", "contributor");

  write(dir, "papers/Lease.pdf", PDF("lease"));
  write(dir, "papers/Insurance.pdf", PDF("policy"));
  write(dir, "papers/Broken.pdf", PDF("bad"));
  write(dir, "papers/receipt.png", PNG);

  calls = [];
  engineUp = true;
  setDocumentEngine(engine());
  booted = await bootApp({ plugins: [documentPlugin] });
  app = booted.app;
});

afterEach(async () => {
  setDocumentEngine(null);
  setHeicConverter(null);
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("turning what was typed into a search", () => {
  it("finds a word in its other forms, and never lets what was typed be syntax", () => {
    expect(stem("аренда")).toBe("аренд");
    expect(stem("договором")).toBe("договор");
    expect(stem("договора")).toBe("договор");
    expect(stem("аренды")).toBe("аренд");
    expect(stem("помещения")).toBe("помещени");
    expect(stem("счёт")).toBe("счёт");
    expect(stem("insurance")).toBe("insurance");
    expect(ftsQuery("Договор аренды")).toBe('"договор"* AND "аренд"*');
    expect(ftsQuery('policy" OR NEAR(x) *')).toBe('"policy"* AND "or"* AND "near"*');
    expect(ftsQuery(" - ")).toBeNull();
  });
});

describe("the text pass", () => {
  it("reads every document a scan found, a page at a time, and keeps a picture of the first", async () => {
    const result = await scanAndRead();
    expect(result).toMatchObject({ documents: 4, read: 3, failed: 1 });
    expect(documentTextTotals()).toEqual({ documents: 4, read: 3, failed: 0 });

    const lease = idOf("Lease.pdf")!;
    expect(db.prepare("SELECT page, source, chars FROM document_pages WHERE item_id = ? ORDER BY page").all(lease))
      .toEqual([{ page: 1, source: "layer", chars: SAYS.lease[0].length }, { page: 2, source: "layer", chars: SAYS.lease[1].length }]);
    expect(db.prepare("SELECT page_count FROM document_items WHERE item_id = ?").get(lease)).toEqual({ page_count: 2 });
    expect(db.prepare("SELECT status, model FROM item_model_scans WHERE item_id = ? AND pass = 'ocr'").get(lease)).toEqual({ status: "ok", model: OCR_MODEL });

    // Asked for page by page here (the stand-in takes one), the picture with the first.
    const leaseCalls = calls.filter((call) => call.type === "application/pdf").slice(0, 6);
    expect(leaseCalls.some((call) => call.from === 2 && !call.thumbnail)).toBe(true);
    const cover = db.prepare("SELECT cover_storage_key FROM item_metadata WHERE item_id = ?").get(lease) as { cover_storage_key: string };
    expect(cover.cover_storage_key).toMatch(/^papers\/.+-cover\.jpg$/);
    expect(fs.readFileSync(path.join(thumbs, ...cover.cover_storage_key.split("/"))).equals(JPEG_THUMB)).toBe(true);
  });

  it("fails nothing while the engine is away, and reads when it is back", async () => {
    engineUp = false;
    const result = await scanAndRead();
    expect(result).toMatchObject({ skipped: true, documents: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM item_model_scans WHERE pass = 'ocr'").get()).toEqual({ n: 0 });

    engineUp = true;
    enqueueDocumentTextScans();
    await processDocumentTextQueue();
    expect(documentTextTotals().read).toBe(3);
  });

  it("gives up on a file the engine cannot open after a few tries, and does not hold up the rest", async () => {
    await scanAndRead();
    for (let i = 0; i < 4; i += 1) {
      enqueueDocumentTextScans();
      await processDocumentTextQueue();
    }
    expect(db.prepare("SELECT status, attempts FROM item_model_scans WHERE item_id = ?").get(idOf("Broken.pdf"))).toEqual({ status: "failed", attempts: 3 });
    expect(documentTextTotals()).toEqual({ documents: 4, read: 3, failed: 1 });
    expect(enqueueDocumentTextScans()).toEqual([]);
  });

  it("reads a document again when its file changes", async () => {
    await scanAndRead();
    const before = calls.length;
    write(dir, "papers/Insurance.pdf", Buffer.concat([PDF("policy"), Buffer.from("% a second edition\n")]));
    const result = await scanAndRead();
    expect(result).toMatchObject({ read: 1 });
    expect(calls.length).toBeGreaterThan(before);
  });
});

describe("a HEIC photo of a paper", () => {
  const HEIC = Buffer.from("   ftypheic     heic picture bytes", "latin1");
  const AS_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("converted")]);

  it("is turned into a JPEG for the reader, and its text found like any other", async () => {
    write(dir, "papers/phone.heic", HEIC);
    const converted: boolean[] = [];
    // Handed the photo's bytes, not a path: nothing is decoded from disk.
    setHeicConverter(async (bytes) => { converted.push(bytes.equals(HEIC)); return AS_JPEG; });
    const sent: { type: string; bytes: Buffer }[] = [];
    const real = engine();
    setDocumentEngine({ ...real, read: async (bytes, type, options) => {
      sent.push({ type, bytes });
      if (bytes.equals(AS_JPEG)) return { pages: 1, results: [{ page: 1, source: "ocr", text: "Vehicle registration certificate" }], thumbnail: JPEG_THUMB };
      return real.read(bytes, type, options);
    } });
    await scanAndRead();
    expect(converted).toEqual([true]);
    // The engine was sent the JPEG, never the HEIC bytes.
    expect(sent.some((call) => call.type === "image/jpeg" && call.bytes.equals(AS_JPEG))).toBe(true);
    expect(sent.some((call) => call.bytes.equals(HEIC))).toBe(false);
    expect((await search("mum", "vehicle registration")).documents.map((d) => d.title)).toEqual(["phone"]);
  });

  it("is left to try again when it cannot be converted, without holding up the rest", async () => {
    write(dir, "papers/phone.heic", HEIC);
    setHeicConverter(async () => null);
    const result = await scanAndRead();
    expect(result).toMatchObject({ read: 3, failed: 2 });
    expect(db.prepare("SELECT status, attempts FROM item_model_scans WHERE item_id = ?").get(idOf("phone.heic"))).toEqual({ status: "failed", attempts: 1 });
  });

  it("is shown in the viewer as a picture made from it, to whoever may open it", async () => {
    write(dir, "papers/phone.heic", HEIC);
    setHeicConverter(async () => AS_JPEG);
    await scanAndRead();
    const id = idOf("phone.heic")!;
    const get = async (who: string, remoteAddress = HOME, target = id) =>
      app.inject({ method: "GET", url: `/api/library/documents/${target}/preview`, remoteAddress, headers: { cookie: await booted.signIn(who) } });
    const shown = await get("mum");
    expect(shown.statusCode).toBe(200);
    expect(shown.rawPayload.equals(AS_JPEG)).toBe(true);
    expect(shown.headers["content-type"]).toBe("image/jpeg");
    expect(shown.headers["cache-control"]).toBe("private, no-store");
    expect(shown.headers["x-content-type-options"]).toBe("nosniff");
    expect((await get("guest")).statusCode).toBe(404);
    expect((await get("mum", OUTSIDE)).statusCode).toBe(404);
    // Only a HEIC has one: every other kind is shown as the file it is.
    expect((await get("mum", HOME, idOf("Lease.pdf")!)).statusCode).toBe(404);
    const detail = await app.inject({ method: "GET", url: `/api/library/documents/${id}`, remoteAddress: HOME, headers: { cookie: await booted.signIn("mum") } });
    expect((detail.json() as { document: { previewUrl: string | null } }).document.previewUrl).toBe(`/api/library/documents/${id}/preview`);
    setHeicConverter(async () => null);
    expect((await get("mum")).statusCode).toBe(422);
  });
});

describe("finding a document by what it says", () => {
  beforeEach(async () => { await scanAndRead(); });

  it("finds words of the text, in another form too, and shows where", async () => {
    const lease = await search("mum", "аренда жилое");
    expect(lease.documents.map((d) => d.title)).toEqual(["Lease"]);
    expect(lease.documents[0].match).toMatchObject({ page: 1 });
    expect(lease.documents[0].match!.snippet).toContain("‹аренды›");
    expect(lease.documents[0].pageCount).toBe(2);
    expect(lease.documents[0].coverUrl).toMatch(/^\/api\/library\/covers\/papers\//);

    expect((await search("mum", "4471 0092")).documents[0].match).toMatchObject({ page: 2 });
    expect((await search("mum", "harbour insurance")).documents.map((d) => d.title)).toEqual(["Insurance"]);
    expect((await search("mum", "62.40")).documents.map((d) => d.title)).toEqual(["receipt"]);
  });

  it("still finds by title, with no text match to show", async () => {
    const found = await search("mum", "broken");
    expect(found.documents.map((d) => [d.title, d.match])).toEqual([["Broken", null]]);
  });

  it("finds nothing for someone with no grant, and nothing from outside", async () => {
    expect((await search("guest", "аренда")).total).toBe(0);
    expect((await search("mum", "аренда", OUTSIDE)).total).toBe(0);
  });

  it("gives the text of one document to whoever may open it, and to nobody else", async () => {
    const id = idOf("Lease.pdf")!;
    const text = async (who: string, remoteAddress = HOME) =>
      app.inject({ method: "GET", url: `/api/library/documents/${id}/text`, remoteAddress, headers: { cookie: await booted.signIn(who) } });
    const mine = await text("mum");
    expect(mine.headers["cache-control"]).toBe("private, no-store");
    expect(mine.json()).toEqual({ state: "read", pages: SAYS.lease.map((body, i) => ({ page: i + 1, source: "layer", text: body })) });
    expect((await text("guest")).statusCode).toBe(404);
    expect((await text("mum", OUTSIDE)).statusCode).toBe(404);
    const broken = await app.inject({ method: "GET", url: `/api/library/documents/${idOf("Broken.pdf")}/text`, remoteAddress: HOME, headers: { cookie: await booted.signIn("mum") } });
    expect(broken.json()).toEqual({ state: "failed", pages: [] });
  });

  it("forgets the text with the library", async () => {
    const session = await booted.session("admin");
    grant("user", "admin", "papers", "manager");
    const res = await app.inject({ method: "DELETE", url: "/api/library/document-libraries/papers", remoteAddress: HOME, headers: session.headers });
    expect(res.statusCode).toBe(200);
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_text").get()).toEqual({ n: 0 });
  });
});

describe("a backup and the pictures of first pages", () => {
  it("leaves every document library's page pictures out, and has them drawn again after a restore", async () => {
    await scanAndRead();
    const lease = idOf("Lease.pdf")!;
    const key = (db.prepare("SELECT cover_storage_key FROM item_metadata WHERE item_id = ?").get(lease) as { cover_storage_key: string }).cover_storage_key;
    expect(key).toBeTruthy();
    // Out of the thumbnail store's share of a backup, whatever its kind…
    expect([...excludedThumbnailBuckets()]).toContain("papers");

    // …and the copy of the database does not point at pictures it does not carry.
    const copyPath = path.join(dir, "pictures-copy.sqlite");
    await db.backup(copyPath);
    expect(scrubBackupCopy(copyPath)).toContain("the page pictures of documents");
    const copy = new Database(copyPath, { readonly: true });
    try {
      expect(copy.prepare("SELECT cover_storage_key FROM item_metadata WHERE item_id = ?").get(lease)).toEqual({ cover_storage_key: null });
      // Not "read" in the copy: a restore reads the document again, which draws its picture.
      expect(copy.prepare("SELECT COUNT(*) AS n FROM item_model_scans WHERE item_id = ?").get(lease)).toEqual({ n: 0 });
    } finally {
      copy.close();
    }
    // The live database still has its picture.
    expect(db.prepare("SELECT cover_storage_key FROM item_metadata WHERE item_id = ?").get(lease)).toEqual({ cover_storage_key: key });
  });
});

describe("a backup and personal documents", () => {
  it("carries the text of shared libraries and leaves a member's personal text out", async () => {
    fs.mkdirSync(path.join(dir, "mine"));
    makeLibrary("mine", { createdBy: "admin", type: "document" });
    db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home', personal_user_id = 'mum' WHERE id = 'mine'").run(path.join(dir, "mine"));
    write(dir, "mine/Private lease.pdf", PDF("lease"));
    await scanAndRead();
    await scanAndRead("mine");
    const personal = idOf("Private lease.pdf")!;
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_text WHERE item_id = ?").get(personal)).toEqual({ n: 2 });

    const said = () => (db.prepare(`SELECT COUNT(*) AS n FROM document_text WHERE document_text MATCH '"аренд"*'`).get() as { n: number }).n;
    expect(said()).toBe(4);
    // A backup copies two files: the main database, and the documents database
    // where the text is (db/documents-database.ts).
    const copyPath = path.join(dir, "backup-copy.sqlite");
    await db.backup(copyPath);
    scrubBackupCopy(copyPath);
    const documentsPath = path.join(dir, "backup-documents.sqlite");
    expect(snapshotDocumentsDatabase(db, documentsPath)).toBe("plain");
    expect(scrubDocumentsCopy(documentsPath)).toEqual(["the text of personal documents"]);

    const main = new Database(copyPath, { readonly: true });
    try {
      // Not "read" in the copy, so a restore reads the file again.
      expect(main.prepare("SELECT COUNT(*) AS n FROM item_model_scans WHERE item_id = ?").get(personal)).toEqual({ n: 0 });
      expect(main.prepare("SELECT cover_storage_key FROM item_metadata WHERE item_id = ?").get(personal)).toEqual({ cover_storage_key: null });
      // And the main database has no table of document text at all.
      expect(main.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'document_text%' OR name = 'document_items'").get()).toEqual({ n: 0 });
    } finally {
      main.close();
    }
    const copy = new Database(documentsPath, { readonly: true });
    try {
      expect(copy.prepare("SELECT COUNT(*) AS n FROM document_text WHERE item_id = ?").get(personal)).toEqual({ n: 0 });
      expect(copy.prepare("SELECT COUNT(*) AS n FROM document_pages WHERE item_id = ?").get(personal)).toEqual({ n: 0 });
      // The shared library's text is what a backup is for.
      expect((copy.prepare("SELECT COUNT(*) AS n FROM document_text WHERE item_id = ?").get(idOf("Lease.pdf")) as { n: number }).n).toBe(2);
      // And the words themselves are gone from the file, not merely unlisted.
      expect((copy.prepare("SELECT COUNT(*) AS n FROM document_text WHERE document_text MATCH '\"аренд\"*'").get() as { n: number }).n).toBe(2);
    } finally {
      copy.close();
    }
    // The live database is untouched.
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_text WHERE item_id = ?").get(personal)).toEqual({ n: 2 });
  });
});
