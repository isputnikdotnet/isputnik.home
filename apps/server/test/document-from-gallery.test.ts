// Photos of paper sent from Gallery to the "To file" tray (document/from-gallery.ts):
// one PDF or a paper each, the photo then in Gallery's Recycle Bin — or kept, where
// the app may not delete — and only for people who may open the tray.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";

let root: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;
const drop = () => path.join(root, "scanner");
const photos = () => path.join(root, "photos");
const outside = () => path.join(root, "immich");

async function as(who: string, method: "POST" | "GET", url: string, payload?: unknown, remoteAddress = HOME) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

const send = (who: string, itemIds: string[], together: boolean, extra: { title?: string; remoteAddress?: string } = {}) =>
  as(who, "POST", "/api/library/document-tray/from-gallery", { itemIds, together, ...(extra.title ? { title: extra.title } : {}) }, extra.remoteAddress);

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

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-from-gallery-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-from-gallery-thumbs-"));
  resetDb();
  db.prepare("DELETE FROM app_settings WHERE key = 'documents.tray'").run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  fs.mkdirSync(drop());
  fs.mkdirSync(photos());
  fs.mkdirSync(outside());
  makeLibrary("family", { createdBy: "admin", type: "gallery" });
  makeLibrary("immich", { createdBy: "admin", type: "gallery", policyJson: '{"mode":"external"}' });
  db.prepare("UPDATE libraries SET source_path = ? WHERE id = 'family'").run(photos());
  db.prepare("UPDATE libraries SET source_path = ? WHERE id = 'immich'").run(outside());
  grant("user", "mum", "family", "manager");
  grant("user", "mum", "immich", "viewer");
  grant("user", "dad", "family", "manager");

  setDocumentEngine({
    status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
    ensure: async () => { throw new (await import("../src/modules/library/document/text/engine-client.js")).NoDocumentEngineError("none"); },
    read: async () => { throw new Error("not in this test"); }
  });
  booted = await bootApp({ plugins: [documentPlugin] });
  app = booted.app;
  const session = await booted.session("admin");
  const put = await app.inject({ method: "PUT", url: "/api/library/document-tray/settings", remoteAddress: HOME, headers: session.headers, payload: { path: drop() } });
  expect(put.statusCode).toBe(200);
  expect((await as("admin", "POST", "/api/library/document-tray/filers", { subjectType: "user", subjectId: "mum" })).statusCode).toBe(200);
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("who is offered it", () => {
  it("is a filer on the home network, while the tray is set up", async () => {
    expect((await as("mum", "GET", "/api/library/document-tray/from-gallery")).json()).toEqual({ available: true });
    expect((await as("dad", "GET", "/api/library/document-tray/from-gallery")).json()).toEqual({ available: false });
    expect((await as("mum", "GET", "/api/library/document-tray/from-gallery", undefined, OUTSIDE)).json()).toEqual({ available: false });
    fs.rmSync(drop(), { recursive: true });
    expect((await as("mum", "GET", "/api/library/document-tray/from-gallery")).json()).toEqual({ available: false });
  });

  it("refuses anyone else, and leaves the photo where it was", async () => {
    await photo("p1", "family", photos(), "2026/receipt.jpg");
    expect((await send("dad", ["p1"], false)).statusCode).toBe(404);
    expect((await send("mum", ["p1"], false, { remoteAddress: OUTSIDE })).statusCode).toBe(404);
    expect(inTray()).toEqual([]);
    expect(live("p1")).toBe(true);
  });
});

describe("sending", () => {
  it("makes a paper of each photo, as its own file, and moves the photo to the Recycle Bin", async () => {
    const original = await photo("p1", "family", photos(), "2026/20261210_153542.jpg");
    const bytes = fs.readFileSync(original);
    await photo("p2", "family", photos(), "2026/letter.png", { bytes: await sharp({ create: { width: 50, height: 70, channels: 3, background: "#fff" } }).png().toBuffer() });

    const res = await send("mum", ["p1", "p2"], false);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ files: ["20261210_153542.jpg", "letter.png"], moved: 2, kept: 0 });
    expect(inTray()).toEqual(["20261210_153542.jpg", "letter.png"]);
    // The photo's own bytes, not a redrawing.
    expect(fs.readFileSync(path.join(drop(), "20261210_153542.jpg")).equals(bytes)).toBe(true);
    expect(live("p1")).toBe(false);
    expect(live("p2")).toBe(false);
    expect(binned()).toEqual(["2026/20261210_153542.jpg", "2026/letter.png"]);
    expect(fs.existsSync(original)).toBe(false);
  });

  it("makes one PDF with a page per photo, in the order chosen", async () => {
    await photo("p1", "family", photos(), "contract-1.jpg", { bytes: await jpeg(300, 400) });
    await photo("p2", "family", photos(), "contract-2.jpg", { bytes: await jpeg(300, 400) });
    await photo("p3", "family", photos(), "contract-3.jpg", { bytes: await jpeg(400, 300), rotation: 90 });

    const res = await send("mum", ["p2", "p1", "p3"], true, { title: "Lease 2027" });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ files: ["Lease 2027.pdf"], moved: 3, kept: 0 });
    const pdf = fs.readFileSync(path.join(drop(), "Lease 2027.pdf")).toString("latin1");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toContain("/Count 3");
    // Gallery's quarter turn is drawn in: the landscape photo became a portrait page.
    expect(pdf.match(/\/Width (\d+) \/Height (\d+)/g)).toEqual(["/Width 300 /Height 400", "/Width 300 /Height 400", "/Width 300 /Height 400"]);
    expect(["p1", "p2", "p3"].some(live)).toBe(false);
    // The tray lists it, as a PDF to file.
    const tray = (await as("mum", "GET", "/api/library/document-tray")).json() as { items: { fileName: string; format: string | null }[] };
    expect(tray.items).toEqual([expect.objectContaining({ fileName: "Lease 2027.pdf", format: "pdf" })]);
  });

  it("names the PDF after the first photo when no title is given, and never over a paper already waiting", async () => {
    fs.writeFileSync(path.join(drop(), "IMG_1.pdf"), "%PDF-1.4\n%%EOF\n");
    await photo("p1", "family", photos(), "IMG_1.jpg");
    expect((await send("mum", ["p1"], true)).json()).toEqual({ files: ["IMG_1 (2).pdf"], moved: 1, kept: 0 });
  });

  it("copies what the app may not delete, and says how many stayed in Gallery", async () => {
    const kept = await photo("i1", "immich", outside(), "Samsung A34/passport.jpg");
    await photo("p1", "family", photos(), "bill.jpg");
    const res = await send("mum", ["i1", "p1"], false);
    expect(res.json()).toEqual({ files: ["passport.jpg", "bill.jpg"], moved: 1, kept: 1 });
    expect(live("i1")).toBe(true);
    expect(fs.existsSync(kept)).toBe(true);
    expect(live("p1")).toBe(false);
  });

  it("takes photos only, and only ones this person can open", async () => {
    await photo("v1", "family", photos(), "clip.mp4", { kind: "video" });
    await photo("i1", "immich", outside(), "secret.jpg");
    await photo("p1", "family", photos(), "ok.jpg");
    expect((await send("mum", ["p1", "v1"], true)).statusCode).toBe(400);
    db.prepare("DELETE FROM assignments WHERE subject_id = 'mum' AND object_id = 'immich'").run();
    expect((await send("mum", ["p1", "i1"], false)).statusCode).toBe(404);
    // Nothing half-done: no paper in the tray, and the photo still in Gallery.
    expect(inTray()).toEqual([]);
    expect(live("p1")).toBe(true);
  });

  it("leaves Gallery untouched when a photo cannot be read", async () => {
    await photo("p1", "family", photos(), "good.jpg");
    await photo("p2", "family", photos(), "broken.jpg", { bytes: Buffer.from("not a picture") });
    const res = await send("mum", ["p1", "p2"], true);
    expect(res.statusCode).toBe(422);
    expect(inTray()).toEqual([]);
    expect(live("p1")).toBe(true);
    expect(live("p2")).toBe(true);
  });
});
