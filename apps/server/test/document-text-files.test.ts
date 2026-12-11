// Plain text in a document library (2026-12-11): .txt and .md join the kinds a
// documents library holds. Text has no signature, so it is recognised by being
// readable UTF-8 with no binary bytes and none of the signed formats' headers; it
// is served as text/plain in a sandbox, and its words are searchable without the
// OCR engine. A documents database made before keeps its rows and learns the kind.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import multipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentsSchema, upgradeDocumentsSchema } from "../src/db/documents-database.js";
import { DOCUMENT_EXTENSIONS, contentMatches, formatById, looksLikeText } from "../src/modules/library/document/formats.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { NoDocumentEngineError, setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { processDocumentTextQueue } from "../src/modules/library/document/text/scanner.js";
import { defaultScanExtensions, normalizeLibrarySettings, uploadAcceptExtensions } from "../src/modules/library/shared/library-settings.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { multipart as body } from "./helpers/multipart.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const TEXT = formatById("text")!;
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");

describe("recognising plain text", () => {
  it("takes readable UTF-8 in any language, with or without a byte-order mark", () => {
    expect(contentMatches(Buffer.from("Boiler serviced 12 March.\r\nNext due 2027.\n"), TEXT)).toBe(true);
    expect(contentMatches(Buffer.from("﻿Договор аренды\tот 14 марта"), TEXT)).toBe(true);
    // A character cut in half by the 1 KB read is not a reason to refuse.
    const cut = Buffer.from("ж".repeat(600)).subarray(0, 1023);
    expect(looksLikeText(cut)).toBe(true);
  });

  it("refuses binary, broken UTF-8, empty files and the signed formats", () => {
    expect(contentMatches(Buffer.from([0x48, 0x69, 0x00, 0x21]), TEXT)).toBe(false);          // NUL
    expect(contentMatches(Buffer.from("MZ\x90\x00\x03", "latin1"), TEXT)).toBe(false);        // a program
    expect(contentMatches(Buffer.from([0x48, 0xc3, 0x28, 0x21]), TEXT)).toBe(false);          // not UTF-8
    expect(contentMatches(Buffer.alloc(0), TEXT)).toBe(false);
    expect(contentMatches(PDF, TEXT)).toBe(false);                                            // a PDF named .txt
    expect(contentMatches(Buffer.from("x"), formatById("pdf")!)).toBe(false);
  });

  it("is one list: what a documents library reports is what it accepts", () => {
    expect([...defaultScanExtensions("document")].sort()).toEqual([...DOCUMENT_EXTENSIONS].sort());
    // Whatever list was stored for it before (2026-12-11), it is not what it uses.
    const stored = normalizeLibrarySettings("document", JSON.stringify({ scan_extensions: ["pdf"], companion_extensions: ["xml"] }));
    expect([...uploadAcceptExtensions(stored)].sort()).toEqual([...DOCUMENT_EXTENSIONS].sort());
  });
});

describe("a documents database made before text", () => {
  it("learns the kind and keeps every row and index", () => {
    const conn = new Database(":memory:");
    conn.exec("ATTACH DATABASE ':memory:' AS old");
    conn.exec(documentsSchema("old").replace("'heic', 'text')", "'heic')"));
    conn.prepare("INSERT INTO old.document_items (item_id, relative_path, title, format) VALUES ('d1', 'Lease.pdf', 'Lease', 'pdf')").run();
    expect(() => conn.prepare("INSERT INTO old.document_items (item_id, relative_path, title, format) VALUES ('d2', 'a.txt', 'a', 'text')").run()).toThrow(/CHECK/);

    upgradeDocumentsSchema(conn, "old");
    upgradeDocumentsSchema(conn, "old"); // a no-op once done

    conn.prepare("INSERT INTO old.document_items (item_id, relative_path, title, format) VALUES ('d2', 'a.txt', 'a', 'text')").run();
    expect(conn.prepare("SELECT item_id, format FROM old.document_items ORDER BY item_id").all())
      .toEqual([{ item_id: "d1", format: "pdf" }, { item_id: "d2", format: "text" }]);
    const indexes = (conn.prepare("SELECT name FROM old.sqlite_master WHERE type = 'index' AND tbl_name = 'document_items' AND name LIKE 'idx_%'").all() as { name: string }[])
      .map((row) => row.name).sort();
    expect(indexes).toEqual(["idx_document_items_date", "idx_document_items_path"]);
    expect(() => conn.prepare("INSERT INTO old.document_items (item_id, relative_path, title, format) VALUES ('d3', 'b.exe', 'b', 'exe')").run()).toThrow(/CHECK/);
    conn.close();
  });
});

describe("text files in a library", () => {
  let dir: string;
  let thumbs: string;
  let booted: BootedApp;
  let app: FastifyInstance;

  beforeEach(async () => {
    delete process.env.TRUST_PROXY;
    delete process.env.TRUST_PROXY_HOPS;
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-txt-")));
    thumbs = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-txt-thumbs-")));
    resetDb();
    for (const table of ["document_items", "document_pages", "document_text", "jobs"]) db.prepare(`DELETE FROM ${table}`).run();
    makeUser("admin", "admin");
    makeUser("mum");
    db.prepare("DELETE FROM storage_roots").run();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
    db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
    makeLibrary("papers", { createdBy: "admin", type: "document" });
    // An extension list stored before: it must not decide anything.
    db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home', settings_json = ? WHERE id = 'papers'")
      .run(dir, JSON.stringify({ scan_extensions: ["pdf"] }));
    grant("user", "mum", "papers", "contributor");
    // No engine: text is read without one; the PDF waits for it.
    setDocumentEngine({
      status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
      ensure: async () => { throw new NoDocumentEngineError("No engine in this test."); },
      read: async () => { throw new Error("text is never sent to the engine"); }
    });
    booted = await bootApp({ plugins: [[multipart, { limits: { files: 5, fields: 10, fieldSize: 100 * 1024 } }], documentPlugin] });
    app = booted.app;
  });

  afterEach(async () => {
    // An upload's reading runs in the background: let it finish here, not in the
    // next test, whose fresh database it would find locked.
    await readAll();
    setDocumentEngine(null);
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(thumbs, { recursive: true, force: true });
  });

  async function upload(parts: { filename: string; data: Buffer }[]) {
    const form = body(parts);
    return app.inject({
      method: "POST", url: "/api/library/document-libraries/papers/upload", remoteAddress: HOME,
      headers: { cookie: await booted.signIn("mum"), ...form.headers }, payload: form.payload
    });
  }

  // An upload starts a reading run in the background; one still going when this
  // asks returns at once. Wait until nothing is left to read.
  async function readAll() {
    for (let tries = 0; tries < 100; tries += 1) {
      await processDocumentTextQueue();
      const waiting = db.prepare("SELECT 1 FROM jobs WHERE type = 'SCAN_DOCUMENT_TEXT' AND status IN ('pending', 'running')").get();
      if (!waiting) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("the reading queue never emptied");
  }

  const idOf = (relativePath: string) =>
    (db.prepare("SELECT item_id FROM document_items WHERE relative_path = ?").get(relativePath) as { item_id: string } | undefined)?.item_id;

  it("uploads a .txt and a .md, and refuses a binary file named .txt", async () => {
    const res = await upload([
      { filename: "boiler.txt", data: Buffer.from("Boiler serviced by Harbour Heating, next due March 2027.") },
      { filename: "wifi.md", data: Buffer.from("# Wi-Fi\n\nGuest network: harbour-guest") }
    ]);
    expect(res.statusCode).toBe(201);
    expect(db.prepare("SELECT relative_path, format FROM document_items ORDER BY 1").all())
      .toEqual([{ relative_path: "boiler.txt", format: "text" }, { relative_path: "wifi.md", format: "text" }]);

    const binary = await upload([{ filename: "photo.txt", data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]) }]);
    expect(binary.statusCode).toBe(415);
    expect(binary.json()).toMatchObject({ code: "document.content_mismatch" });
  });

  it("catalogues text found on disk, reads it without the engine, and finds it by its words", async () => {
    fs.writeFileSync(path.join(dir, "boiler.txt"), "Boiler serviced by Harbour Heating, next due March 2027.");
    fs.writeFileSync(path.join(dir, "Lease.pdf"), PDF);
    fs.writeFileSync(path.join(dir, "blob.txt"), Buffer.from([0x00, 0x01, 0x02]));
    enqueueDocumentScan("papers");
    await processDocumentScanQueue();
    await readAll();

    expect(db.prepare("SELECT relative_path, format FROM document_items ORDER BY 1").all())
      .toEqual([{ relative_path: "Lease.pdf", format: "pdf" }, { relative_path: "boiler.txt", format: "text" }]);
    expect(db.prepare("SELECT page, source FROM document_pages WHERE item_id = ?").all(idOf("boiler.txt"))).toEqual([{ page: 1, source: "layer" }]);
    // The PDF waits for an engine: not read, not failed, and the run says so.
    const job = db.prepare("SELECT payload FROM jobs WHERE type = 'SCAN_DOCUMENT_TEXT'").get() as { payload: string };
    expect(JSON.parse(job.payload).result).toMatchObject({ read: 1, waitingForEngine: 1 });
    expect(JSON.parse(job.payload).result.reason).toBeUndefined();
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_pages WHERE item_id = ?").get(idOf("Lease.pdf"))).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM item_model_scans WHERE item_id = ?").get(idOf("Lease.pdf"))).toEqual({ n: 0 });

    const found = await app.inject({
      method: "POST", url: "/api/library/documents/catalog", remoteAddress: HOME,
      headers: { cookie: await booted.signIn("mum") }, payload: { q: "Harbour Heating" }
    });
    expect((found.json() as { documents: { title: string }[] }).documents.map((doc) => doc.title)).toEqual(["boiler"]);
  });

  it("serves text as text/plain, sandboxed", async () => {
    await upload([{ filename: "note.txt", data: Buffer.from("<script>alert(1)</script>") }]);
    const res = await app.inject({
      method: "GET", url: `/api/library/documents/${idOf("note.txt")}/file`, remoteAddress: HOME,
      headers: { cookie: await booted.signIn("mum") }
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(res.headers["content-security-policy"])).toMatch(/^sandbox; default-src 'none'/);
    expect(res.body).toBe("<script>alert(1)</script>");
  });
});
