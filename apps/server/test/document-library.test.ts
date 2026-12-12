// The documents library, phase D1 (docs/documents-plan.md): what a scan catalogues
// and refuses, what the list and the file routes answer, and the plan's R8 matrix
// for a document library — every way in, asked from inside and from outside.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { EVERYONE_GROUP_ID } from "../src/core/permissions.js";
import { createApiToken } from "../src/core/api-tokens.js";
import { documentRoutesPlugin } from "../src/modules/library/document/routes.js";
import { sniffDocumentFormat } from "../src/modules/library/document/formats.js";
import { enqueueDocumentScan, processDocumentScanQueue, titleFromFileName } from "../src/modules/library/document/scanner.js";
import { getShareableBook } from "../src/modules/library/shared/shares/grants.js";
import { getReadableDocument } from "../src/modules/library/shared/library-access.js";
import { resolveSendableDocument } from "../src/modules/library/shared/send-to-ereader.js";
import { opdsPlugin } from "../src/modules/library/ebook/opds.js";
import { coversPlugin } from "../src/modules/library/covers.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";

const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n", "latin1");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 2)]);
const HTML = Buffer.from("<html><script>alert(document.cookie)</script></html>", "utf8");

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;

function write(relative: string, bytes: Buffer): void {
  const file = path.join(dir, ...relative.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

async function scan(libraryId = "papers") {
  const jobId = enqueueDocumentScan(libraryId);
  await processDocumentScanQueue();
  const job = db.prepare("SELECT status, payload, error FROM jobs WHERE id = ?").get(jobId) as { status: string; payload: string; error: string | null };
  return { status: job.status, error: job.error, result: (JSON.parse(job.payload) as { result?: Record<string, number> }).result };
}

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string } | undefined)?.id;

async function catalog(cookie: string, remoteAddress: string, body: Record<string, unknown> = {}) {
  return app.inject({ method: "POST", url: "/api/library/documents/catalog", remoteAddress, headers: { cookie }, payload: body });
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-thumbs-"));
  resetDb();
  db.prepare("DELETE FROM document_items").run();
  db.prepare("DELETE FROM jobs").run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("guest");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = 'papers'").run(dir);
  grant("user", "mum", "papers", "contributor");
  grant("user", "admin", "papers", "manager");

  write("Passport.pdf", PDF);
  write("Taxes/2024_tax-return.pdf", PDF);
  write("Taxes/receipt.JPG", JPEG);
  write("card.png", PNG);
  write("evil.pdf", HTML);            // says PDF, is a web page
  write("notes.docx", Buffer.from("x")); // not a listed kind
  write(".trash/t1/Old.pdf", PDF);    // the app's own folder

  booted = await bootApp({ plugins: [documentRoutesPlugin, opdsPlugin, coversPlugin] });
  app = booted.app;
});

afterEach(async () => {
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("recognising a document by its content", () => {
  it("knows the listed kinds by their first bytes", () => {
    expect(sniffDocumentFormat(PDF)).toBe("pdf");
    expect(sniffDocumentFormat(JPEG)).toBe("jpeg");
    expect(sniffDocumentFormat(PNG)).toBe("png");
    expect(sniffDocumentFormat(Buffer.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]))).toBe("tiff");
    expect(sniffDocumentFormat(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0", "latin1"))).toBe("heic");
  });

  it("knows nothing else", () => {
    expect(sniffDocumentFormat(HTML)).toBeNull();
    expect(sniffDocumentFormat(Buffer.from("MZ\x90\0", "latin1"))).toBeNull();
    expect(sniffDocumentFormat(Buffer.from("PK\x03\x04", "latin1"))).toBeNull();
    expect(sniffDocumentFormat(Buffer.alloc(0))).toBeNull();
  });

  it("titles a paper from its file name", () => {
    expect(titleFromFileName("2024_tax-return.pdf")).toBe("2024 tax-return");
    expect(titleFromFileName("Паспорт.pdf")).toBe("Паспорт");
  });
});

describe("a document library scan", () => {
  it("catalogues one document per file, and skips what is not what it says", async () => {
    const run = await scan();
    expect(run.status).toBe("completed");
    expect(run.result).toEqual({ documents: 4, skipped: 1, removed: 0 });

    const rows = db.prepare(`
      SELECT document_items.relative_path AS folder_path, library_items.type, document_items.format, document_items.title
      FROM library_items JOIN document_items ON document_items.item_id = library_items.id
      ORDER BY document_items.relative_path
    `).all();
    expect(rows).toEqual([
      { folder_path: "Passport.pdf", type: "document", format: "pdf", title: "Passport" },
      { folder_path: "Taxes/2024_tax-return.pdf", type: "document", format: "pdf", title: "2024 tax-return" },
      { folder_path: "Taxes/receipt.JPG", type: "document", format: "jpeg", title: "receipt" },
      { folder_path: "card.png", type: "document", format: "png", title: "card" }
    ]);
    // Never in the book file table: no book route can reach a document.
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_files").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT scan_status FROM libraries WHERE id = 'papers'").get()).toEqual({ scan_status: "idle" });
  });

  it("drops a document whose file is gone and brings it back with the file", async () => {
    await scan();
    const id = idOf("card.png");
    fs.rmSync(path.join(dir, "card.png"));
    expect((await scan()).result).toMatchObject({ documents: 3, removed: 1 });
    expect(idOf("card.png")).toBeUndefined();

    write("card.png", PNG);
    await scan();
    expect(idOf("card.png")).toBe(id);
  });

  it("keeps a title a person gave across a rescan", async () => {
    await scan();
    const id = idOf("Passport.pdf")!;
    const cookie = await booted.signIn("mum", { remoteAddress: HOME });
    const res = await app.inject({
      method: "PATCH", url: `/api/library/documents/${id}`, remoteAddress: HOME, headers: { cookie },
      payload: { title: "Mum's passport", documentDate: "2019-06-03" }
    });
    expect(res.statusCode).toBe(200);
    await scan();
    expect(db.prepare("SELECT title FROM document_items WHERE item_id = ?").get(id)).toEqual({ title: "Mum's passport" });
    // The main database says nothing of it: no title, and a path that is only its id.
    expect(db.prepare("SELECT title FROM item_metadata WHERE item_id = ?").get(id)).toEqual({ title: null });
    expect(db.prepare("SELECT folder_path FROM library_items WHERE id = ?").get(id)).toEqual({ folder_path: id });
    expect(db.prepare("SELECT document_date FROM document_items WHERE item_id = ?").get(id)).toEqual({ document_date: "2019-06-03" });
  });
});

describe("browsing and opening documents at home", () => {
  beforeEach(async () => { await scan(); });

  it("lists what the person may open, searched, filtered and counted", async () => {
    const cookie = await booted.signIn("mum");
    const all = (await catalog(cookie, HOME, { sort: "title" })).json() as { total: number; documents: { title: string }[]; facets: { formats: { id: string; count: number }[] } };
    expect(all.total).toBe(4);
    expect(all.documents.map((d) => d.title)).toEqual(["2024 tax-return", "card", "Passport", "receipt"]);
    expect(all.facets.formats).toEqual([{ id: "pdf", count: 2 }, { id: "jpeg", count: 1 }, { id: "png", count: 1 }]);

    const found = (await catalog(cookie, HOME, { q: "tax" })).json() as { documents: { title: string; folder: string }[] };
    expect(found.documents.map((d) => d.folder)).toEqual(["Taxes", "Taxes"]);

    const images = (await catalog(cookie, HOME, { filters: { formats: ["jpeg", "png"] } })).json() as { total: number };
    expect(images.total).toBe(2);
  });

  it("shows nothing to someone with no grant on the library", async () => {
    const res = (await catalog(await booted.signIn("guest"), HOME)).json() as { total: number; facets: { libraries: unknown[] } };
    expect(res).toMatchObject({ total: 0, documents: [], facets: { libraries: [] } });
    const file = await app.inject({ method: "GET", url: `/api/library/documents/${idOf("Passport.pdf")}/file`, remoteAddress: HOME, headers: { cookie: await booted.signIn("guest") } });
    expect(file.statusCode).toBe(404);
  });

  it("serves the file with a type of its own, uncached, and records the open without naming it", async () => {
    const id = idOf("Passport.pdf")!;
    const cookie = await booted.signIn("mum");
    const res = await app.inject({ method: "GET", url: `/api/library/documents/${id}/file`, remoteAddress: HOME, headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(PDF)).toBe(true);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(String(res.headers["content-disposition"])).toMatch(/^inline;/);
    expect(String(res.headers["content-security-policy"])).toContain("default-src 'none'");

    const image = await app.inject({ method: "GET", url: `/api/library/documents/${idOf("card.png")}/file`, remoteAddress: HOME, headers: { cookie } });
    expect(String(image.headers["content-security-policy"])).toMatch(/^sandbox;/);

    const logged = db.prepare("SELECT event, target_type, target_id, detail FROM activity_logs WHERE target_id = ?").all(id);
    expect(logged).toEqual([{ event: "library.document.viewed", target_type: "document", target_id: id, detail: "Opened a document (home network)." }]);
  });

  it("downloads only with the library's download right, and says so in the log", async () => {
    const id = idOf("Passport.pdf")!;
    db.prepare("UPDATE assignments SET role = 'viewer' WHERE subject_id = 'mum'").run();
    const cookie = await booted.signIn("mum");
    const refused = await app.inject({ method: "GET", url: `/api/library/documents/${id}/file?download=1`, remoteAddress: HOME, headers: { cookie } });
    expect(refused.statusCode).toBe(403);

    db.prepare("UPDATE assignments SET role = 'member' WHERE subject_id = 'mum'").run();
    const ok = await app.inject({ method: "GET", url: `/api/library/documents/${id}/file?download=1`, remoteAddress: HOME, headers: { cookie } });
    expect(ok.statusCode).toBe(200);
    expect(String(ok.headers["content-disposition"])).toMatch(/^attachment;/);
    expect(db.prepare("SELECT event FROM activity_logs WHERE target_id = ?").all(id)).toEqual([{ event: "library.document.downloaded" }]);
  });

  it("lets a viewer read but not edit", async () => {
    db.prepare("UPDATE assignments SET role = 'viewer' WHERE subject_id = 'mum'").run();
    const res = await app.inject({
      method: "PATCH", url: `/api/library/documents/${idOf("Passport.pdf")}`, remoteAddress: HOME,
      headers: { cookie: await booted.signIn("mum") }, payload: { title: "x" }
    });
    expect(res.statusCode).toBe(403);
  });

  it("refuses a date that does not exist", async () => {
    const res = await app.inject({
      method: "PATCH", url: `/api/library/documents/${idOf("Passport.pdf")}`, remoteAddress: HOME,
      headers: { cookie: await booted.signIn("mum") }, payload: { documentDate: "2023-02-30" }
    });
    expect(res.statusCode).toBe(400);
  });
});

// R8. A new way into library content that forgets documents fails here.
describe("every other way in", () => {
  let id: string;
  beforeEach(async () => {
    await scan();
    id = idOf("Passport.pdf")!;
  });

  it("is closed from outside: list, details, file, edit, libraries — for a member and an admin", async () => {
    for (const who of ["mum", "admin"]) {
      const cookie = await booted.signIn(who);
      const list = (await catalog(cookie, OUTSIDE)).json() as { total: number; facets: { libraries: unknown[] } };
      expect(list).toMatchObject({ total: 0, documents: [], facets: { libraries: [] }, outside: true });
      for (const url of [`/api/library/documents/${id}`, `/api/library/documents/${id}/file`, `/api/library/documents/${id}/file?download=1`]) {
        expect((await app.inject({ method: "GET", url, remoteAddress: OUTSIDE, headers: { cookie } })).statusCode).toBe(404);
      }
      const edit = await app.inject({ method: "PATCH", url: `/api/library/documents/${id}`, remoteAddress: OUTSIDE, headers: { cookie }, payload: { title: "x" } });
      expect(edit.statusCode).toBe(404);
      for (const url of ["/api/library/document-libraries", "/api/library/document-libraries?manage"]) {
        const libraries = await app.inject({ method: "GET", url, remoteAddress: OUTSIDE, headers: { cookie } });
        expect(libraries.json()).toEqual({ libraries: [] });
      }
    }
    expect(db.prepare("SELECT COUNT(*) AS n FROM activity_logs WHERE event LIKE 'library.document.%'").get()).toEqual({ n: 0 });
  });

  it("says why the list is empty only to someone who has documents at home", async () => {
    expect((await catalog(await booted.signIn("mum"), HOME)).json()).toMatchObject({ outside: false });
    expect((await catalog(await booted.signIn("guest"), OUTSIDE)).json()).toMatchObject({ total: 0, outside: false });
  });

  it("is closed behind a proxy whose trust is not configured", async () => {
    const cookie = await booted.signIn("mum");
    const res = await app.inject({ method: "GET", url: `/api/library/documents/${id}/file`, remoteAddress: HOME, headers: { cookie, "x-forwarded-for": "10.0.0.5" } });
    expect(res.statusCode).toBe(404);
  });

  it("is closed to a linked display, at home too", async () => {
    const cookie = await booted.signIn("mum", { kind: "device" });
    expect((await catalog(cookie, HOME)).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/library/documents/${id}/file`, remoteAddress: HOME, headers: { cookie } })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/library/document-libraries", remoteAddress: HOME, headers: { cookie } })).statusCode).toBe(404);
  });

  it("is closed without a session", async () => {
    expect((await app.inject({ method: "GET", url: `/api/library/documents/${id}/file`, remoteAddress: HOME })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/library/documents/catalog", remoteAddress: HOME, payload: {} })).statusCode).toBe(401);
  });

  it("cannot be shared, by link or with a person, even at home by its manager", () => {
    expect(getShareableBook(id, "admin", "admin")).toBe("not_found");
    expect(getShareableBook(id, "mum", "member")).toBe("not_found");
  });

  it("is not reachable through the book file routes or an OPDS token, at home", async () => {
    expect(getReadableDocument(id, id, { id: "mum", role: "member" })).toBeNull();
    expect(resolveSendableDocument(id)).toBeNull();
    // Even a row forged into the book file table is not served: the type filter holds.
    db.prepare("INSERT INTO document_files (id, item_id, role, relative_path, format, mime_type, size, status) VALUES ('forged', ?, 'content', 'Passport.pdf', 'pdf', 'application/pdf', 10, 'available')").run(id);
    expect(getReadableDocument(id, "forged", { id: "mum", role: "member" })).toBeNull();
    const { raw } = createApiToken("mum", "reader", "opds");
    const opds = await app.inject({ method: "GET", url: `/opds/${raw}/document/${id}/forged`, remoteAddress: HOME });
    expect(opds.statusCode).toBe(404);
    const feed = await app.inject({ method: "GET", url: `/opds/${raw}/all`, remoteAddress: HOME });
    expect(feed.statusCode).toBe(200);
    expect(feed.body).not.toContain("Passport");
  });

  it("is not opened by an Everyone grant on some other library", async () => {
    makeLibrary("books", { createdBy: "admin", type: "ebook" });
    grant("group", EVERYONE_GROUP_ID, "books", "member");
    const res = await app.inject({ method: "GET", url: `/api/library/documents/${id}/file`, remoteAddress: HOME, headers: { cookie: await booted.signIn("guest") } });
    expect(res.statusCode).toBe(404);
  });
});

describe("creating a document library", () => {
  it("makes it private and home-only, and scans it", async () => {
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-new-")));
    db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root2', 'Root 2', ?, 'admin')").run(other);
    fs.writeFileSync(path.join(other, "Deed.pdf"), PDF);
    try {
      const session = await booted.session("admin");
      const res = await app.inject({
        method: "POST", url: "/api/library/document-libraries", remoteAddress: HOME, headers: session.headers,
        payload: { name: "House papers", sourcePath: other }
      });
      expect(res.statusCode).toBe(201);
      const libraryId = (res.json() as { library: { id: string } }).library.id;
      expect(db.prepare("SELECT type, network_rule FROM libraries WHERE id = ?").get(libraryId)).toEqual({ type: "document", network_rule: "home" });
      // Its maker owns it, so somebody can open it…
      expect(db.prepare("SELECT role FROM assignments WHERE object_id = ? AND subject_id = 'admin'").get(libraryId)).toEqual({ role: "manager" });
      // …and it is private: no Everyone grant.
      expect(db.prepare("SELECT COUNT(*) AS n FROM assignments WHERE object_id = ? AND subject_id = ?").get(libraryId, EVERYONE_GROUP_ID)).toEqual({ n: 0 });

      await processDocumentScanQueue();
      const listed = await app.inject({ method: "GET", url: "/api/library/document-libraries?manage", remoteAddress: HOME, headers: session.headers });
      const library = (listed.json() as { libraries: { id: string; networkRule: string; bookCount: number }[] }).libraries.find((l) => l.id === libraryId);
      expect(library).toMatchObject({ networkRule: "home" });
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  });
});
