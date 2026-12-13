// Documents kept on a phone (docs/offline-documents-plan.md): a copy is made only
// at home, by someone who may download the document; Activity records it; page
// pictures come from the engine for a PDF and from the server for a picture; and
// a phone learns which of its copies it may no longer keep, from anywhere.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { NoDocumentEngineError, setDocumentEngine, type DocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { setDocumentCategory } from "../src/modules/library/document/categories.js";
import { setDocumentTags } from "../src/modules/library/document/tags.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;
let drawn: { from: number; count: number }[];

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string }).id;

async function as(who: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown, from = HOME) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: from, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

function engine(withPictures = true): DocumentEngine {
  const base: DocumentEngine = {
    status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
    ensure: async () => { throw new NoDocumentEngineError("none"); },
    read: async () => { throw new Error("not in this test"); }
  };
  if (!withPictures) return base;
  return {
    ...base,
    async pictures(_pdf, { from, count }) {
      drawn.push({ from, count });
      const jpeg = await sharp({ create: { width: 30, height: 40, channels: 3, background: "#eee" } }).jpeg().toBuffer();
      const pages = 6;
      return { pages, pictures: Array.from({ length: Math.max(0, Math.min(count, pages - from + 1)) }, (_, i) => ({ page: from + i, jpeg })) };
    }
  };
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  drawn = [];
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-offline-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-offline-thumbs-"));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "jobs", "activity_logs"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("DELETE FROM app_settings WHERE key = 'documents.offline'").run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  fs.mkdirSync(path.join(dir, "papers"));
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = 'papers'").run(path.join(dir, "papers"));
  grant("user", "mum", "papers", "member");
  grant("user", "dad", "papers", "viewer");
  fs.writeFileSync(path.join(dir, "papers", "Visa.pdf"), PDF);
  fs.writeFileSync(path.join(dir, "papers", "Ticket.jpg"), await sharp({ create: { width: 3000, height: 1500, channels: 3, background: "#ccd" } }).jpeg().toBuffer());

  setDocumentEngine(engine());
  booted = await bootApp({ plugins: [documentPlugin] });
  app = booted.app;
  enqueueDocumentScan("papers");
  await processDocumentScanQueue();
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("keeping a document on a phone", () => {
  it("gives what to keep with the copy, and records who took it and until when", async () => {
    const id = idOf("Visa.pdf");
    const res = await as("mum", "POST", `/api/library/documents/${id}/offline`, { keepUntil: "2026-12-24" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toContain("no-store");
    const body = res.json() as { copy: Record<string, unknown>; pictures: number; fileUrl: string };
    expect(body.copy).toMatchObject({ id, title: "Visa", format: "pdf", mime: "application/pdf", libraryName: expect.any(String), encrypted: false });
    expect(body.fileUrl).toBe(`/api/library/documents/${id}/file`);
    const line = db.prepare("SELECT actor_user_id, target_id, detail FROM activity_logs WHERE event = 'library.document.kept_offline'").get() as { actor_user_id: string; target_id: string; detail: string };
    expect(line).toMatchObject({ actor_user_id: "mum", target_id: id });
    expect(line.detail).toContain("until 2026-12-24");
    expect(line.detail).not.toContain("Visa");
  });

  it("needs leave to download, the home network, and the feature on", async () => {
    const id = idOf("Visa.pdf");
    expect((await as("dad", "POST", `/api/library/documents/${id}/offline`, {})).statusCode).toBe(403);
    expect((await as("mum", "POST", `/api/library/documents/${id}/offline`, {}, OUTSIDE)).statusCode).toBe(404);
    expect((await as("mum", "PUT", "/api/library/document-offline/settings", { on: false })).statusCode).toBe(403);
    expect((await as("admin", "PUT", "/api/library/document-offline/settings", { on: false })).json()).toEqual({ on: false });
    const off = await as("mum", "POST", `/api/library/documents/${id}/offline`, {});
    expect(off.statusCode).toBe(403);
    expect(off.json()).toMatchObject({ code: "documents.offline_off" });
    expect((await as("mum", "GET", `/api/library/documents/${id}/offline/pictures`)).statusCode).toBe(403);
    expect((await as("admin", "GET", "/api/library/document-offline/settings")).json()).toEqual({ on: false });
  });
});

describe("pictures of the pages", () => {
  it("asks the engine for a PDF's pages a few at a time", async () => {
    const id = idOf("Visa.pdf");
    const first = (await as("mum", "GET", `/api/library/documents/${id}/offline/pictures?from=1`)).json() as { pages: number; pictures: { page: number; jpeg: string }[] };
    expect(first.pages).toBe(6);
    expect(first.pictures.map((picture) => picture.page)).toEqual([1, 2, 3, 4]);
    const rest = (await as("mum", "GET", `/api/library/documents/${id}/offline/pictures?from=5`)).json() as { pictures: { page: number }[] };
    expect(rest.pictures.map((picture) => picture.page)).toEqual([5, 6]);
    expect(drawn).toEqual([{ from: 1, count: 4 }, { from: 5, count: 4 }]);
  });

  it("makes a picture document fit for a phone itself, with no engine", async () => {
    setDocumentEngine(engine(false));
    const id = idOf("Ticket.jpg");
    const body = (await as("mum", "GET", `/api/library/documents/${id}/offline/pictures`)).json() as { pages: number; pictures: { page: number; jpeg: string }[] };
    expect(body.pages).toBe(1);
    const meta = await sharp(Buffer.from(body.pictures[0].jpeg, "base64")).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 2000, 1000]);
    expect(drawn).toEqual([]);
  });

  it("says so when no engine can draw a PDF's pages, so the phone keeps the file alone", async () => {
    setDocumentEngine(engine(false));
    const res = await as("mum", "GET", `/api/library/documents/${idOf("Visa.pdf")}/offline/pictures`);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: "documents.no_pictures" });
  });
});

describe("a category or tag kept on a phone", () => {
  beforeEach(() => {
    db.prepare("DELETE FROM document_categories").run();
    db.prepare("INSERT INTO document_categories (id, key, name) VALUES ('travel', 'travel', 'Travel')").run();
    setDocumentCategory(idOf("Visa.pdf"), "travel");
    setDocumentTags(idOf("Ticket.jpg"), ["Italy 2026"]);
  });

  it("lists what it holds now, by id and date, for someone who may download", async () => {
    const category = await as("mum", "POST", "/api/library/documents/offline/group", { category: "travel" });
    expect(category.statusCode).toBe(200);
    expect(category.json()).toEqual({ name: "Travel", documents: [{ id: idOf("Visa.pdf"), updatedAt: expect.anything(), encrypted: false }], more: false });
    const tag = await as("mum", "POST", "/api/library/documents/offline/group", { tag: "italy 2026" });
    expect(tag.json()).toMatchObject({ name: "Italy 2026", documents: [{ id: idOf("Ticket.jpg") }] });
    // Someone who may only look at the library keeps nothing.
    expect((await as("dad", "POST", "/api/library/documents/offline/group", { category: "travel" })).json()).toMatchObject({ documents: [] });
  });

  it("refuses from outside, so the phone keeps what it has; and when switched off", async () => {
    const away = await as("mum", "POST", "/api/library/documents/offline/group", { category: "travel" }, OUTSIDE);
    expect(away.statusCode).toBe(409);
    expect(away.json()).toMatchObject({ code: "documents.away" });
    expect((await as("mum", "POST", "/api/library/documents/offline/group", { category: "nope" })).statusCode).toBe(404);
    expect((await as("mum", "POST", "/api/library/documents/offline/group", { category: "travel", tag: "x" })).statusCode).toBe(400);
    await as("admin", "PUT", "/api/library/document-offline/settings", { on: false });
    expect((await as("mum", "POST", "/api/library/documents/offline/group", { category: "travel" })).statusCode).toBe(403);
  });
});

describe("which copies a phone may keep", () => {
  it("answers from anywhere with ids only: deleted or no longer downloadable is gone, edited is changed", async () => {
    const visa = idOf("Visa.pdf");
    const ticket = idOf("Ticket.jpg");
    const updatedAt = (id: string) => (db.prepare("SELECT updated_at FROM library_items WHERE id = ?").get(id) as { updated_at: string }).updated_at;
    const copies = [{ id: visa, updatedAt: updatedAt(visa) }, { id: ticket, updatedAt: updatedAt(ticket) }, { id: "nope", updatedAt: null }];

    // From outside the library is absent everywhere else, but the check still knows it.
    const outside = (await as("mum", "POST", "/api/library/documents/offline/check", { copies }, OUTSIDE)).json();
    expect(outside).toEqual({ gone: ["nope"], changed: [] });

    db.prepare("UPDATE library_items SET updated_at = '2099-01-01T00:00:00.000Z' WHERE id = ?").run(ticket);
    expect((await as("mum", "POST", "/api/library/documents/offline/check", { copies })).json()).toEqual({ gone: ["nope"], changed: [ticket] });

    db.prepare("UPDATE library_items SET deleted_at = '2026-12-13T00:00:00.000Z' WHERE id = ?").run(visa);
    expect(((await as("mum", "POST", "/api/library/documents/offline/check", { copies })).json() as { gone: string[] }).gone).toEqual([visa, "nope"]);

    // A viewer may open but not download: nothing of theirs may be kept.
    expect(((await as("dad", "POST", "/api/library/documents/offline/check", { copies })).json() as { gone: string[] }).gone).toHaveLength(3);
  });
});
