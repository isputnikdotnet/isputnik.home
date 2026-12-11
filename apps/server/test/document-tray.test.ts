// The "To file" tray (docs/documents-plan.md, phase D3): the scanner's folder,
// who may see what waits in it, and filing a paper into a library.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { setHeicConverter } from "../src/modules/library/shared/heic.js";
import { setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { addToGroup, grant, makeGroup, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 2)]);
const HTML = Buffer.from("<html><script>alert(1)</script></html>", "utf8");

let root: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;
const drop = () => path.join(root, "scanner");
const papers = () => path.join(root, "papers");

interface Tray {
  available: boolean;
  items: { id: string; fileName: string; folder: string; format: string | null; fileUrl: string; previewUrl: string | null }[];
  libraries: { id: string; name: string }[];
}

async function tray(who: string, opts: { remoteAddress?: string; kind?: "device" } = {}): Promise<Tray> {
  const cookie = await booted.signIn(who, opts.kind ? { kind: opts.kind } : {});
  const res = await app.inject({ method: "GET", url: "/api/library/document-tray", remoteAddress: opts.remoteAddress ?? HOME, headers: { cookie } });
  expect(res.statusCode).toBe(200);
  return res.json() as Tray;
}

async function as(who: string, method: "POST" | "PUT" | "DELETE" | "GET", url: string, payload?: unknown, remoteAddress = HOME) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-tray-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-tray-thumbs-"));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "jobs"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("DELETE FROM app_settings WHERE key = 'documents.tray'").run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  makeUser("guest");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  fs.mkdirSync(papers());
  fs.mkdirSync(path.join(drop(), "2026"), { recursive: true });
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = 'papers'").run(papers());
  grant("user", "mum", "papers", "contributor");
  grant("user", "dad", "papers", "viewer");
  grant("user", "admin", "papers", "manager");

  fs.writeFileSync(path.join(drop(), "scan0001.pdf"), PDF);
  fs.writeFileSync(path.join(drop(), "2026", "card.png"), PNG);
  fs.writeFileSync(path.join(drop(), "fake.pdf"), HTML);
  fs.writeFileSync(path.join(drop(), "notes.docx"), "x");
  fs.writeFileSync(path.join(drop(), ".hidden.pdf"), PDF);

  // No engine in these tests: filing queues reading, which then simply waits.
  setDocumentEngine({
    status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
    ensure: async () => { throw new (await import("../src/modules/library/document/text/engine-client.js")).NoDocumentEngineError("none"); },
    read: async () => { throw new Error("not in this test"); }
  });
  booted = await bootApp({ plugins: [documentPlugin] });
  app = booted.app;
  expect((await as("admin", "PUT", "/api/library/document-tray/settings", { path: drop() })).statusCode).toBe(200);
  expect((await as("admin", "POST", "/api/library/document-tray/filers", { subjectType: "user", subjectId: "mum" })).statusCode).toBe(200);
});

afterEach(async () => {
  setHeicConverter(null);
  setDocumentEngine(null);
  await app.close();
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("the scanner's folder", () => {
  it("must be a folder in a storage container, apart from every library", async () => {
    const put = (folder: string | null) => as("admin", "PUT", "/api/library/document-tray/settings", { path: folder });
    expect((await put(path.join(root, "nowhere"))).statusCode).toBe(400);
    expect((await put(os.tmpdir())).statusCode).toBe(400);
    expect((await put(papers())).statusCode).toBe(409);
    expect((await put(root)).statusCode).toBe(409);
    // Still the folder it was.
    expect((await as("admin", "GET", "/api/library/document-tray/settings")).json()).toMatchObject({ path: drop(), reachable: true, waiting: 3 });
    expect((await put(null)).json()).toMatchObject({ path: null, waiting: 0 });
    expect((await tray("admin")).available).toBe(false);
  });

  it("is set up by administrators only", async () => {
    expect((await as("mum", "GET", "/api/library/document-tray/settings")).statusCode).toBe(403);
    expect((await as("mum", "PUT", "/api/library/document-tray/settings", { path: drop() })).statusCode).toBe(403);
    expect((await as("mum", "POST", "/api/library/document-tray/filers", { subjectType: "user", subjectId: "dad" })).statusCode).toBe(403);
  });
});

describe("who sees the tray", () => {
  it("is administrators and the people named, with what waits and where it can go", async () => {
    const mine = await tray("mum");
    expect(mine.available).toBe(true);
    expect(mine.items.map((item) => [item.fileName, item.folder, item.format]).sort()).toEqual([
      ["card.png", "2026", "png"], ["fake.pdf", "", null], ["scan0001.pdf", "", "pdf"]
    ]);
    expect(mine.libraries).toEqual([{ id: "papers", name: "papers" }]);
    expect((await tray("admin")).items).toHaveLength(3);
    // No path in what is sent, only a stand-in for it.
    expect(JSON.stringify(mine)).not.toContain(drop().replace(/\\/g, "\\\\"));
    expect(mine.items.every((item) => /^[0-9a-f]{24}$/.test(item.id))).toBe(true);
  });

  it("is nobody else, and to them it looks as if there were no tray", async () => {
    const empty = { available: false, items: [], libraries: [], more: false };
    expect(await tray("dad")).toEqual(empty);
    expect(await tray("guest")).toEqual(empty);
    expect(await tray("mum", { remoteAddress: OUTSIDE })).toEqual(empty);
    expect(await tray("admin", { remoteAddress: OUTSIDE })).toEqual(empty);
    expect(await tray("mum", { kind: "device" })).toEqual(empty);
  });

  it("can be a group, and never Everyone or an administrator", async () => {
    makeGroup("parents", "admin");
    addToGroup("parents", "dad");
    const add = (subjectType: string, subjectId: string) => as("admin", "POST", "/api/library/document-tray/filers", { subjectType, subjectId });
    expect((await add("group", "parents")).statusCode).toBe(200);
    expect((await tray("dad")).available).toBe(true);
    expect((await add("group", "grp-everyone")).statusCode).toBe(400);
    expect((await add("user", "admin")).statusCode).toBe(409);
    expect((await add("user", "nobody")).statusCode).toBe(404);

    const removed = await as("admin", "DELETE", "/api/library/document-tray/filers/group/parents");
    expect((removed.json() as { filers: { subjectId: string }[] }).filers.map((filer) => filer.subjectId)).toEqual(["mum"]);
    expect((await tray("dad")).available).toBe(false);
  });
});

describe("a paper in the tray", () => {
  const idOf = async (name: string) => (await tray("mum")).items.find((item) => item.fileName === name)!.id;

  it("can be looked at by a filer, served as carefully as a filed one", async () => {
    const id = await idOf("scan0001.pdf");
    const url = `/api/library/document-tray/${id}/file`;
    const res = await app.inject({ method: "GET", url, remoteAddress: HOME, headers: { cookie: await booted.signIn("mum") } });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(PDF)).toBe(true);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cache-control"]).toBe("private, no-store");
    for (const [who, address] of [["dad", HOME], ["guest", HOME], ["mum", OUTSIDE]] as const) {
      expect((await app.inject({ method: "GET", url, remoteAddress: address, headers: { cookie: await booted.signIn(who) } })).statusCode).toBe(404);
    }
    // One that is not what its name says is never sent to a browser.
    const fake = await app.inject({ method: "GET", url: `/api/library/document-tray/${await idOf("fake.pdf")}/file`, remoteAddress: HOME, headers: { cookie: await booted.signIn("mum") } });
    expect(fake.statusCode).toBe(404);
  });

  it("shows a phone's HEIC photo as a picture made from it, to a filer only", async () => {
    const HEIC = Buffer.concat([Buffer.from("   ftypheic    mif1heic", "latin1"), Buffer.alloc(64, 6)]);
    const AS_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("made from the photo")]);
    fs.writeFileSync(path.join(drop(), "IMG_0042.HEIC"), HEIC);
    const handed: Buffer[] = [];
    setHeicConverter(async (bytes) => { handed.push(bytes); return AS_JPEG; });

    const items = (await tray("mum")).items;
    const photo = items.find((item) => item.fileName === "IMG_0042.HEIC")!;
    expect(photo.format).toBe("heic");
    expect(photo.previewUrl).toBe(`/api/library/document-tray/${photo.id}/preview`);
    // Only a kind a browser cannot show has one.
    expect(items.filter((item) => item.previewUrl !== null).map((item) => item.fileName)).toEqual(["IMG_0042.HEIC"]);

    const get = async (who: string, address = HOME, url = photo.previewUrl!) =>
      app.inject({ method: "GET", url, remoteAddress: address, headers: { cookie: await booted.signIn(who) } });
    const shown = await get("mum");
    expect(shown.statusCode).toBe(200);
    expect(shown.rawPayload.equals(AS_JPEG)).toBe(true);
    expect(shown.headers["content-type"]).toBe("image/jpeg");
    expect(shown.headers["cache-control"]).toBe("private, no-store");
    expect(handed.map((bytes) => bytes.equals(HEIC))).toEqual([true]);
    // The photo is left as it was, and nothing is written beside it.
    expect(fs.readFileSync(path.join(drop(), "IMG_0042.HEIC")).equals(HEIC)).toBe(true);
    expect(fs.readdirSync(drop()).filter((name) => /jpe?g$/i.test(name))).toEqual([]);

    for (const [who, address] of [["dad", HOME], ["guest", HOME], ["mum", OUTSIDE]] as const) {
      expect((await get(who, address)).statusCode).toBe(404);
    }
    expect((await get("mum", HOME, `/api/library/document-tray/${await idOf("scan0001.pdf")}/preview`)).statusCode).toBe(404);
    setHeicConverter(async () => null);
    expect((await get("mum")).statusCode).toBe(422);
  });

  it("is filed into a library: moved there, catalogued, named, and gone from the tray", async () => {
    const id = await idOf("scan0001.pdf");
    const res = await as("mum", "POST", `/api/library/document-tray/${id}/file-into`, { libraryId: "papers", title: "Boiler warranty" });
    expect(res.statusCode).toBe(201);
    const itemId = (res.json() as { id: string }).id;
    expect(fs.existsSync(path.join(drop(), "scan0001.pdf"))).toBe(false);
    expect(fs.readFileSync(path.join(papers(), "scan0001.pdf")).equals(PDF)).toBe(true);
    expect(db.prepare(`
      SELECT library_items.library_id, document_items.source, document_items.format, document_items.title, document_items.title_manual
      FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE library_items.id = ?
    `).get(itemId)).toEqual({ library_id: "papers", source: "drop", format: "pdf", title: "Boiler warranty", title_manual: 1 });
    expect((await tray("mum")).items.map((item) => item.fileName).sort()).toEqual(["card.png", "fake.pdf"]);
    // The log says a paper was filed, not what it was called.
    const logged = db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.filed'").all() as { detail: string }[];
    expect(logged).toEqual([{ detail: "Filed a paper from the To file tray." }]);
    // Reading it is queued for when there is an engine.
    expect(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type = 'SCAN_DOCUMENT_TEXT'").get()).toEqual({ n: 1 });
  });

  it("is filed with all its details at once, kept in the documents database", async () => {
    const id = await idOf("scan0001.pdf");
    const res = await as("mum", "POST", `/api/library/document-tray/${id}/file-into`, {
      libraryId: "papers", title: "Car insurance", documentDate: "2026-03-01", expiresOn: "2027-03-01", autoArchive: true,
      tags: ["Car", "Insurance"], correspondent: "Acme Insurance", note: "Renews by itself"
    });
    expect(res.statusCode).toBe(201);
    const itemId = (res.json() as { id: string }).id;
    expect(db.prepare("SELECT document_date FROM docs.document_items WHERE item_id = ?").get(itemId)).toEqual({ document_date: "2026-03-01" });
    expect(db.prepare("SELECT name FROM docs.document_tags WHERE item_id = ? ORDER BY name").all(itemId)).toEqual([{ name: "Car" }, { name: "Insurance" }]);
    expect(db.prepare("SELECT name FROM docs.document_item_correspondent WHERE item_id = ?").get(itemId)).toEqual({ name: "Acme Insurance" });
    expect(db.prepare("SELECT body FROM docs.document_notes WHERE item_id = ?").get(itemId)).toEqual({ body: "Renews by itself" });
    expect(db.prepare("SELECT expires_on, auto_archive FROM docs.document_lifecycle WHERE item_id = ?").get(itemId)).toEqual({ expires_on: "2027-03-01", auto_archive: 1 });
  });

  it("refuses a date that does not exist, and files nothing", async () => {
    const id = await idOf("scan0001.pdf");
    expect((await as("mum", "POST", `/api/library/document-tray/${id}/file-into`, { libraryId: "papers", documentDate: "2026-02-30" })).statusCode).toBe(400);
    expect(fs.existsSync(path.join(drop(), "scan0001.pdf"))).toBe(true);
  });

  it("never overwrites what the library already holds", async () => {
    fs.writeFileSync(path.join(papers(), "scan0001.pdf"), PDF);
    const res = await as("mum", "POST", `/api/library/document-tray/${await idOf("scan0001.pdf")}/file-into`, { libraryId: "papers" });
    expect(res.statusCode).toBe(201);
    expect(fs.readdirSync(papers()).sort()).toEqual(["scan0001 (2).pdf", "scan0001.pdf"]);
  });

  it("goes only where the filer may add documents", async () => {
    makeLibrary("other", { createdBy: "admin", type: "document" });
    fs.mkdirSync(path.join(root, "other"));
    db.prepare("UPDATE libraries SET source_path = ? WHERE id = 'other'").run(path.join(root, "other"));
    const id = await idOf("scan0001.pdf");
    expect((await as("mum", "POST", `/api/library/document-tray/${id}/file-into`, { libraryId: "other" })).statusCode).toBe(403);
    makeLibrary("books", { createdBy: "admin", type: "ebook" });
    grant("user", "mum", "books", "manager");
    expect((await as("mum", "POST", `/api/library/document-tray/${id}/file-into`, { libraryId: "books" })).statusCode).toBe(403);
    expect(fs.existsSync(path.join(drop(), "scan0001.pdf"))).toBe(true);
  });

  it("cannot be filed when it is not what its name says, only discarded", async () => {
    const id = await idOf("fake.pdf");
    const refused = await as("mum", "POST", `/api/library/document-tray/${id}/file-into`, { libraryId: "papers" });
    expect(refused.statusCode).toBe(415);
    expect(fs.existsSync(path.join(drop(), "fake.pdf"))).toBe(true);
    expect((await as("mum", "DELETE", `/api/library/document-tray/${id}`)).statusCode).toBe(200);
    expect(fs.existsSync(path.join(drop(), "fake.pdf"))).toBe(false);
  });

  it("is not filed or discarded by anyone the tray is closed to", async () => {
    const id = await idOf("scan0001.pdf");
    for (const [who, address] of [["dad", HOME], ["guest", HOME], ["mum", OUTSIDE], ["admin", OUTSIDE]] as const) {
      expect((await as(who, "POST", `/api/library/document-tray/${id}/file-into`, { libraryId: "papers" }, address)).statusCode).toBe(404);
      expect((await as(who, "DELETE", `/api/library/document-tray/${id}`, undefined, address)).statusCode).toBe(404);
    }
    expect(fs.existsSync(path.join(drop(), "scan0001.pdf"))).toBe(true);
    expect((await as("mum", "DELETE", "/api/library/document-tray/not-an-id")).statusCode).toBe(404);
  });
});
