// Photos of paper sent from Gallery to Documents (document/from-gallery.ts): into a
// document library the person may add to (encrypted ones sealed), or into the "To
// file" tray where one is set up; one PDF or a paper each; the photo then in
// Gallery's Recycle Bin — or kept, where the app may not delete.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { createDocumentCategory } from "../src/modules/library/document/categories.js";
import { forgetForRestart, setUpEncryption } from "../src/modules/library/document/keys/lock.js";
import { setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";

let root: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;
let vaultId: string;
const drop = () => path.join(root, "scanner");
const photos = () => path.join(root, "photos");
const outside = () => path.join(root, "immich");
const papers = () => path.join(root, "papers");
const vault = () => path.join(root, "vault");

async function as(who: string, method: "POST" | "GET", url: string, payload?: unknown, remoteAddress = HOME) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

type Where = { libraryId: string } | { toTray: true };
const send = (who: string, itemIds: string[], together: boolean, where: Where, extra: { title?: string; categoryId?: string; remoteAddress?: string } = {}) =>
  as(who, "POST", "/api/library/document-tray/from-gallery", {
    itemIds, together, ...where,
    ...(extra.title ? { title: extra.title } : {}),
    ...(extra.categoryId ? { categoryId: extra.categoryId } : {})
  }, extra.remoteAddress);
const places = async (who: string, remoteAddress = HOME) =>
  (await as(who, "GET", "/api/library/document-tray/from-gallery", undefined, remoteAddress)).json() as { available: boolean; libraries: { id: string; name: string; encrypted: boolean }[]; tray: boolean };

/** A real JPEG, so the page render has something to draw. */
async function jpeg(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 240, g: 240, b: 230 } } }).jpeg().toBuffer();
}

async function photo(id: string, library: string, dir: string, relativePath: string, opts: { kind?: string; rotation?: number; bytes?: Buffer } = {}) {
  const abs = path.join(dir, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, opts.bytes ?? await jpeg(400, 300));
  db.prepare(`INSERT INTO library_items (id, library_id, type, folder_path, status) VALUES (?, ?, 'gallery', ?, 'ready')`)
    .run(id, library, relativePath);
  db.prepare(`INSERT INTO gallery_details (item_id, kind, relative_path, size, rotation) VALUES (?, ?, ?, ?, ?)`)
    .run(id, opts.kind ?? "photo", relativePath, fs.statSync(abs).size, opts.rotation ?? 0);
  return abs;
}

const inTray = () => fs.readdirSync(drop()).sort();
const live = (id: string) => (db.prepare("SELECT 1 FROM library_items WHERE id = ? AND deleted_at IS NULL").get(id) ?? null) !== null;
const binned = () => (db.prepare("SELECT origin_path FROM trashed_items ORDER BY origin_path").all() as { origin_path: string }[]).map((row) => row.origin_path);
const documentsIn = (libraryId: string) => db.prepare(`
  SELECT d.item_id AS id, d.title, d.title_manual, d.relative_path FROM document_items d
  JOIN library_items li ON li.id = d.item_id WHERE li.library_id = ? ORDER BY d.relative_path
`).all(libraryId) as { id: string; title: string; title_manual: number; relative_path: string }[];
function everyFile(dir: string): Buffer[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? everyFile(full) : [fs.readFileSync(full)];
  });
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-from-gallery-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-from-gallery-thumbs-"));
  resetDb();
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.encryption', 'documents.tray', 'documents.categories_seeded')").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  forgetForRestart();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  for (const dir of [drop(), photos(), outside(), papers(), vault()]) fs.mkdirSync(dir);
  makeLibrary("family", { createdBy: "admin", type: "gallery" });
  makeLibrary("immich", { createdBy: "admin", type: "gallery", policyJson: '{"mode":"external"}' });
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ? WHERE id = 'family'").run(photos());
  db.prepare("UPDATE libraries SET source_path = ? WHERE id = 'immich'").run(outside());
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = 'papers'").run(papers());
  grant("user", "mum", "family", "manager");
  grant("user", "mum", "immich", "viewer");
  grant("user", "mum", "papers", "contributor");
  grant("user", "dad", "family", "manager");
  grant("user", "admin", "papers", "manager");

  setDocumentEngine({
    status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
    ensure: async () => { throw new (await import("../src/modules/library/document/text/engine-client.js")).NoDocumentEngineError("none"); },
    read: async () => { throw new Error("not in this test"); }
  });
  booted = await bootApp({ plugins: [documentPlugin] });
  app = booted.app;
  await setUpEncryption("four unrelated plain words", "admin");
  const made = await as("admin", "POST", "/api/library/document-libraries", { name: "Vault", sourcePath: vault(), encrypted: true });
  expect(made.statusCode).toBe(201);
  vaultId = (made.json() as { library: { id: string } }).library.id;
  grant("user", "mum", vaultId, "contributor");
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  forgetForRestart();
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("where photos can go", () => {
  it("is the document libraries this person may add to, with no scanner's folder needed", async () => {
    expect(await places("mum")).toEqual({
      available: true,
      libraries: [{ id: "papers", name: "papers", encrypted: false }, { id: vaultId, name: "Vault", encrypted: true }],
      tray: false
    });
    // Manager of the photos, but no document library: nowhere to send them.
    expect(await places("dad")).toEqual({ available: false, libraries: [], tray: false });
  });

  it("adds To file for those who sort scans, once the folder is set up", async () => {
    expect((await as("admin", "POST", "/api/library/document-tray/filers", { subjectType: "user", subjectId: "mum" })).statusCode).toBe(200);
    expect((await places("mum")).tray).toBe(false);
    expect((await as("admin", "POST", "/api/library/document-tray/filers", { subjectType: "user", subjectId: "dad" })).statusCode).toBe(200);
    const session = await booted.session("admin");
    expect((await app.inject({ method: "PUT", url: "/api/library/document-tray/settings", remoteAddress: HOME, headers: session.headers, payload: { path: drop() } })).statusCode).toBe(200);
    expect((await places("mum")).tray).toBe(true);
    // Only To file, and that is somewhere.
    expect(await places("dad")).toEqual({ available: true, libraries: [], tray: true });
    expect((await places("mum", OUTSIDE)).tray).toBe(false);
  });

  it("refuses a library this person may not add to, and leaves the photo where it was", async () => {
    await photo("p1", "family", photos(), "2026/receipt.jpg");
    expect((await send("dad", ["p1"], false, { libraryId: "papers" })).statusCode).toBe(403);
    expect((await send("mum", ["p1"], false, { toTray: true })).statusCode).toBe(409);
    expect((await as("mum", "POST", "/api/library/document-tray/from-gallery", { itemIds: ["p1"], together: false })).statusCode).toBe(400);
    expect((await as("mum", "POST", "/api/library/document-tray/from-gallery", { itemIds: ["p1"], together: false, libraryId: "papers", toTray: true })).statusCode).toBe(400);
    expect(live("p1")).toBe(true);
    expect(documentsIn("papers")).toEqual([]);
  });
});

describe("into a library", () => {
  it("files a document for each photo, as its own file, and moves the photo to the Recycle Bin", async () => {
    const original = await photo("p1", "family", photos(), "2026/20261210_153542.jpg");
    const bytes = fs.readFileSync(original);
    await photo("p2", "family", photos(), "2026/letter.png", { bytes: await sharp({ create: { width: 50, height: 70, channels: 3, background: "#fff" } }).png().toBuffer() });

    const res = await send("mum", ["p1", "p2"], false, { libraryId: "papers" });
    expect(res.statusCode).toBe(201);
    const result = res.json() as { documentIds: string[]; libraryId: string; moved: number; kept: number };
    expect(result).toMatchObject({ libraryId: "papers", moved: 2, kept: 0 });
    expect(documentsIn("papers").map((doc) => doc.relative_path)).toEqual(["20261210_153542.jpg", "letter.png"]);
    expect(result.documentIds.sort()).toEqual(documentsIn("papers").map((doc) => doc.id).sort());
    // The photo's own bytes, not a redrawing.
    expect(fs.readFileSync(path.join(papers(), "20261210_153542.jpg")).equals(bytes)).toBe(true);
    expect(live("p1")).toBe(false);
    expect(live("p2")).toBe(false);
    expect(binned()).toEqual(["2026/20261210_153542.jpg", "2026/letter.png"]);
    expect(fs.existsSync(original)).toBe(false);
  });

  it("files one PDF with a page per photo, in the order chosen, with its name and category", async () => {
    await photo("p1", "family", photos(), "card-front.jpg", { bytes: await jpeg(300, 400) });
    await photo("p2", "family", photos(), "card-back.jpg", { bytes: await jpeg(400, 300), rotation: 90 });
    const category = createDocumentCategory("Cards from the wallet");

    const res = await send("mum", ["p2", "p1"], true, { libraryId: "papers" }, { title: "Insurance card", categoryId: category.id });
    expect(res.statusCode).toBe(201);
    const [doc] = documentsIn("papers");
    expect(documentsIn("papers")).toHaveLength(1);
    expect(doc).toMatchObject({ relative_path: "Insurance card.pdf", title: "Insurance card", title_manual: 1 });
    const pdf = fs.readFileSync(path.join(papers(), "Insurance card.pdf")).toString("latin1");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toContain("/Count 2");
    // Gallery's quarter turn is drawn in: the landscape photo became a portrait page.
    expect(pdf.match(/\/Width (\d+) \/Height (\d+)/g)).toEqual(["/Width 300 /Height 400", "/Width 300 /Height 400"]);
    expect((db.prepare("SELECT category_id FROM document_item_category WHERE item_id = ?").get(doc!.id) as { category_id: string }).category_id).toBe(category.id);
    expect(["p1", "p2"].some(live)).toBe(false);
  });

  it("seals what goes into an encrypted library: no plain copy of the photo is written there", async () => {
    const bytes = await jpeg(320, 240);
    await photo("p1", "family", photos(), "passport.jpg", { bytes });
    await photo("p2", "family", photos(), "visa.jpg");
    expect((await send("mum", ["p1"], false, { libraryId: vaultId })).statusCode).toBe(201);
    expect((await send("mum", ["p2"], true, { libraryId: vaultId })).statusCode).toBe(201);
    expect(documentsIn(vaultId).map((doc) => doc.relative_path)).toEqual(["passport.jpg", "visa.pdf"]);
    const stored = everyFile(vault());
    expect(stored.some((file) => file.includes(bytes.subarray(200, 264)))).toBe(false);
    expect(stored.some((file) => file.includes(Buffer.from("%PDF-")))).toBe(false);
    expect(live("p1")).toBe(false);
  });

  it("copies what the app may not delete, and says how many stayed in Gallery", async () => {
    const kept = await photo("i1", "immich", outside(), "Samsung A34/passport.jpg");
    await photo("p1", "family", photos(), "bill.jpg");
    const res = await send("mum", ["i1", "p1"], false, { libraryId: "papers" });
    expect(res.json()).toMatchObject({ moved: 1, kept: 1 });
    expect(documentsIn("papers").map((doc) => doc.relative_path)).toEqual(["bill.jpg", "passport.jpg"]);
    expect(live("i1")).toBe(true);
    expect(fs.existsSync(kept)).toBe(true);
    expect(live("p1")).toBe(false);
  });

  it("takes photos only, and only ones this person can open", async () => {
    await photo("v1", "family", photos(), "clip.mp4", { kind: "video" });
    await photo("i1", "immich", outside(), "secret.jpg");
    await photo("p1", "family", photos(), "ok.jpg");
    expect((await send("mum", ["p1", "v1"], true, { libraryId: "papers" })).statusCode).toBe(400);
    db.prepare("DELETE FROM assignments WHERE subject_id = 'mum' AND object_id = 'immich'").run();
    expect((await send("mum", ["p1", "i1"], false, { libraryId: "papers" })).statusCode).toBe(404);
    expect(documentsIn("papers")).toEqual([]);
    expect(live("p1")).toBe(true);
  });

  it("leaves Gallery and the library untouched when a photo cannot be read", async () => {
    await photo("p1", "family", photos(), "good.jpg");
    await photo("p2", "family", photos(), "broken.jpg", { bytes: Buffer.from("not a picture") });
    const res = await send("mum", ["p1", "p2"], true, { libraryId: "papers" });
    expect(res.statusCode).toBe(422);
    expect(documentsIn("papers")).toEqual([]);
    expect(live("p1")).toBe(true);
    expect(live("p2")).toBe(true);
  });
});

describe("into To file", () => {
  beforeEach(async () => {
    const session = await booted.session("admin");
    expect((await app.inject({ method: "PUT", url: "/api/library/document-tray/settings", remoteAddress: HOME, headers: session.headers, payload: { path: drop() } })).statusCode).toBe(200);
    expect((await as("admin", "POST", "/api/library/document-tray/filers", { subjectType: "user", subjectId: "mum" })).statusCode).toBe(200);
  });

  it("puts the papers in the tray to be filed later, never over one already waiting", async () => {
    fs.writeFileSync(path.join(drop(), "IMG_1.pdf"), "%PDF-1.4\n%%EOF\n");
    await photo("p1", "family", photos(), "IMG_1.jpg");
    await photo("p2", "family", photos(), "receipt.jpg");
    expect((await send("mum", ["p1"], true, { toTray: true })).json()).toMatchObject({ files: ["IMG_1 (2).pdf"], libraryId: null, moved: 1 });
    expect((await send("mum", ["p2"], false, { toTray: true })).json()).toMatchObject({ files: ["receipt.jpg"], moved: 1 });
    expect(inTray()).toEqual(["IMG_1 (2).pdf", "IMG_1.pdf", "receipt.jpg"]);
    expect(documentsIn("papers")).toEqual([]);
  });

  it("is refused from outside the home network", async () => {
    await photo("p1", "family", photos(), "receipt.jpg");
    expect((await send("mum", ["p1"], false, { toTray: true }, { remoteAddress: OUTSIDE })).statusCode).toBe(409);
    expect(inTray()).toEqual([]);
    expect(live("p1")).toBe(true);
  });
});
