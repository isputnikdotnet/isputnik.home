// Photos of sensitive papers (docs/sensitive-info-plan.md, P2): the scene vector
// picks candidates, only those are read, the reader's text decides, and only the
// kind is kept. Shown only through the photo's own library, quieted by "Not
// sensitive" from whoever may edit it, and nothing while the check is off.
// The scene engine is a stand-in that puts every paper phrase on one axis and
// every ordinary phrase on another; the text reader answers what a test says.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { EVERYONE_GROUP_ID } from "../src/core/permissions.js";
import { ingestGalleryAsset } from "../src/modules/library/gallery/scanner.js";
import { SCENE_DIMENSIONS, SCENE_MODEL } from "../src/modules/library/gallery/scene/model-id.js";
import { encodeSceneVector } from "../src/modules/library/gallery/scene/vectors.js";
import { setSceneEngine, type SceneEngine } from "../src/modules/library/gallery/scene/engine-client.js";
import { setSceneSearchEnabled } from "../src/modules/library/gallery/scene/settings.js";
import { NoDocumentEngineError, setDocumentEngine, type DocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { ORDINARY_PHRASES, PAPER_PHRASES, PHOTO_CHECK_VERSION, checkPhotos, clearPhotoCheckCache } from "../src/modules/library/gallery/sensitive/check.js";
import { setPhotoCheck } from "../src/modules/library/gallery/sensitive/store.js";
import { galleryRoutesPlugin } from "../src/modules/library/gallery/routes.js";
import { gallerySensitiveRoutesPlugin } from "../src/modules/library/gallery/sensitive/routes.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const PAPER = 1;
const ORDINARY = 2;
const CARD = "Your new card 4111 1111 1111 1111 valid thru 12/29";

function axis(which: number): Float32Array {
  const v = new Float32Array(SCENE_DIMENSIONS);
  v[which] = 1;
  return v;
}

const sceneStandIn: SceneEngine = {
  async status() { return { available: true, version: "0.3.0", reason: null }; },
  async ensure() { /* there */ },
  async embedImage() { throw new Error("the check never sends a picture to be described"); },
  async embedText(text) {
    if (PAPER_PHRASES.includes(text)) return axis(PAPER);
    if (ORDINARY_PHRASES.includes(text)) return axis(ORDINARY);
    throw new Error(`unexpected phrase ${text}`);
  }
};

let readerText = "";
let reads = 0;
let readerAway = false;
const readerStandIn: DocumentEngine = {
  async status() { return { available: !readerAway, version: "0.3.0", reason: null, pagesPerRequest: 1 }; },
  async ensure() {
    if (readerAway) throw new NoDocumentEngineError("away");
    return { pagesPerRequest: 1 };
  },
  async read() {
    reads += 1;
    return { pages: 1, results: [{ page: 1, source: "ocr", text: readerText }], thumbnail: null };
  }
};

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;
let clock = Date.parse("2024-01-01T00:00:00Z");

/** A photo on disk, already described as a paper or an ordinary photo. */
async function photo(libraryId: string, name: string, looks: "paper" | "ordinary"): Promise<string> {
  clock += 60_000;
  const relativePath = `${name}.jpg`;
  const absolutePath = path.join(dir, libraryId, relativePath);
  fs.writeFileSync(absolutePath, await sharp({ create: { width: 40, height: 30, channels: 3, background: "#ffffff" } }).jpeg().toBuffer());
  const itemId = await ingestGalleryAsset(libraryId, {
    absolutePath, relativePath, fileName: relativePath, extension: ".jpg", kind: "photo", size: 1000, modifiedAtMs: clock
  }, false);
  db.prepare("INSERT INTO gallery_scene_vectors (item_id, model, vector) VALUES (?, ?, ?)")
    .run(itemId, SCENE_MODEL, encodeSceneVector(axis(looks === "paper" ? PAPER : ORDINARY)));
  return itemId;
}

async function as(who: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) {
  const session = await booted.session(who);
  return app.inject({ method, url, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

const timeline = async (who: string, filters: Record<string, unknown> = {}) =>
  (await as(who, "POST", "/api/library/gallery/timeline", { filters })).json() as { assets: { id: string; sensitive: { kind: string; confidence: string }[] }[] };
const facet = async (who: string) => ((await as(who, "GET", "/api/library/gallery/facets")).json() as { sensitive: { id: string; count: number }[] }).sensitive;

beforeEach(async () => {
  resetDb();
  clearPhotoCheckCache();
  readerText = "";
  reads = 0;
  readerAway = false;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gallery-sensitive-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-sensitive-thumbs-"));
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  for (const library of ["FAMILY", "PRIVATE"]) {
    fs.mkdirSync(path.join(dir, library));
    makeLibrary(library, { createdBy: "admin", type: "gallery" });
    db.prepare("UPDATE libraries SET source_path = ? WHERE id = ?").run(path.join(dir, library), library);
  }
  grant("group", EVERYONE_GROUP_ID, "FAMILY", "member");
  grant("user", "mum", "FAMILY", "contributor");
  grant("user", "mum", "PRIVATE", "contributor");
  setSceneEngine(sceneStandIn);
  setDocumentEngine(readerStandIn);
  setSceneSearchEnabled(true, "admin");
  booted = await bootApp({ plugins: [galleryRoutesPlugin, gallerySensitiveRoutesPlugin] });
  app = booted.app;
});

afterEach(async () => {
  setSceneEngine(null);
  setDocumentEngine(null);
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("photos of sensitive papers", () => {
  it("reads only the candidates, flags what the text confirms, and keeps only the kind", async () => {
    const card = await photo("FAMILY", "card", "paper");
    const beach = await photo("FAMILY", "beach", "ordinary");
    readerText = CARD;

    expect(await checkPhotos()).toEqual({ checked: 2, read: 1, flagged: 1, waiting: 0 });
    expect(reads).toBe(1);
    const stored = JSON.stringify(db.prepare("SELECT * FROM gallery_sensitive").all());
    expect(stored).not.toContain("4111");

    const assets = Object.fromEntries((await timeline("dad")).assets.map((asset) => [asset.id, asset.sensitive]));
    expect(assets[card]).toEqual([{ kind: "payment_card", confidence: "checked" }]);
    expect(assets[beach]).toEqual([]);
    expect(await facet("dad")).toEqual([{ id: "payment_card", count: 1 }]);
    expect((await timeline("dad", { sensitive: ["any"] })).assets.map((asset) => asset.id)).toEqual([card]);

    // Looked at once per version of the check.
    expect(await checkPhotos()).toEqual({ checked: 0, read: 0, flagged: 0, waiting: 0 });
    expect(db.prepare("SELECT version FROM gallery_sensitive_checked WHERE item_id = ?").get(card)).toEqual({ version: PHOTO_CHECK_VERSION });
  });

  it("does not flag a candidate whose text says nothing sensitive", async () => {
    await photo("FAMILY", "shopping-list", "paper");
    readerText = "milk bread eggs";
    expect(await checkPhotos()).toEqual({ checked: 1, read: 1, flagged: 0, waiting: 0 });
  });

  it("is shown only to people who open the photo's library", async () => {
    await photo("PRIVATE", "card", "paper");
    readerText = CARD;
    await checkPhotos();
    expect(await facet("mum")).toEqual([{ id: "payment_card", count: 1 }]);
    expect(await facet("dad")).toEqual([]);
    expect((await timeline("dad", { sensitive: ["any"] })).assets).toEqual([]);
  });

  it("is quieted by \"Not sensitive\" from someone who may edit the library, not by a member", async () => {
    const card = await photo("FAMILY", "card", "paper");
    readerText = CARD;
    await checkPhotos();
    expect((await as("dad", "GET", `/api/library/gallery/assets/${card}`)).json().asset.canDismissSensitive).toBe(false);
    expect((await as("dad", "POST", `/api/library/gallery/assets/${card}/not-sensitive`)).statusCode).toBe(403);
    const dismissed = await as("mum", "POST", `/api/library/gallery/assets/${card}/not-sensitive`);
    expect(dismissed.statusCode).toBe(200);
    expect(dismissed.json().asset.sensitive).toEqual([]);
    expect(await facet("mum")).toEqual([]);
  });

  it("scores photos while the reader is away, and reads the candidates once it is back", async () => {
    await photo("FAMILY", "card", "paper");
    await photo("FAMILY", "beach", "ordinary");
    readerText = CARD;
    readerAway = true;
    const first = await checkPhotos();
    expect(first).toMatchObject({ checked: 1, read: 0, flagged: 0, waiting: 1 });
    expect(first.reason).toContain("text reader");
    readerAway = false;
    expect(await checkPhotos()).toEqual({ checked: 1, read: 1, flagged: 1, waiting: 0 });
  });

  it("does nothing, and shows nothing, while it is off or photos are not described", async () => {
    const card = await photo("FAMILY", "card", "paper");
    readerText = CARD;
    setSceneSearchEnabled(false, "admin");
    expect((await checkPhotos()).reason).toContain("Search by what a photo shows");
    setSceneSearchEnabled(true, "admin");
    await checkPhotos();

    expect((await as("mum", "PUT", "/api/library/gallery/sensitive/settings", { on: false })).statusCode).toBe(403);
    expect((await as("admin", "PUT", "/api/library/gallery/sensitive/settings", { on: false })).json()).toEqual({ on: false, sceneSearch: true });
    expect((await timeline("mum")).assets.find((asset) => asset.id === card)?.sensitive).toEqual([]);
    expect(await facet("mum")).toEqual([]);
    expect((await checkPhotos()).reason).toContain("off");
    setPhotoCheck(true, "admin");
    expect(await facet("mum")).toEqual([{ id: "payment_card", count: 1 }]);
  });
});

describe("before sharing (P3)", () => {
  const ask = async (who: string, body: Record<string, unknown>) =>
    (await as(who, "POST", "/api/library/gallery/sensitive/before-share", body)).json() as { count: number; kinds: { kind: string; count: number }[]; shared: boolean };

  it("counts the chosen photos, and an album's, that look like a sensitive paper by a checked finding", async () => {
    const card = await photo("FAMILY", "card", "paper");
    const beach = await photo("FAMILY", "beach", "ordinary");
    readerText = CARD;
    await checkPhotos();

    expect(await ask("mum", { itemIds: [card, beach] })).toEqual({ count: 1, kinds: [{ kind: "payment_card", count: 1 }], shared: true });
    expect((await ask("mum", { itemIds: [beach] })).count).toBe(0);

    db.prepare("INSERT INTO gallery_albums (id, name, created_by) VALUES ('A1', 'Holiday', 'mum')").run();
    db.prepare("INSERT INTO gallery_album_items (album_id, item_id, position) VALUES ('A1', ?, 1), ('A1', ?, 2)").run(card, beach);
    expect((await ask("mum", { albumId: "A1" })).count).toBe(1);

    // A likely finding does not ask; nor does a photo someone said is not sensitive.
    db.prepare("UPDATE gallery_sensitive SET confidence = 'likely' WHERE item_id = ?").run(card);
    expect((await ask("mum", { itemIds: [card] })).count).toBe(0);
    db.prepare("UPDATE gallery_sensitive SET confidence = 'checked' WHERE item_id = ?").run(card);
    await as("mum", "POST", `/api/library/gallery/assets/${card}/not-sensitive`, {});
    expect((await ask("mum", { itemIds: [card] })).count).toBe(0);
  });

  it("counts only photos the asker can open, and nothing while the check is off", async () => {
    const card = await photo("PRIVATE", "card", "paper");
    readerText = CARD;
    await checkPhotos();
    expect((await ask("mum", { itemIds: [card] })).count).toBe(1);
    expect((await ask("dad", { itemIds: [card] })).count).toBe(0);
    setPhotoCheck(false, "admin");
    expect((await ask("mum", { itemIds: [card] })).count).toBe(0);
  });

  it("asks about adding to an album only when the album is shared", async () => {
    const card = await photo("FAMILY", "card", "paper");
    readerText = CARD;
    await checkPhotos();
    db.prepare("INSERT INTO gallery_albums (id, name, created_by) VALUES ('A2', 'Private', 'mum')").run();
    expect(await ask("mum", { itemIds: [card], intoAlbumId: "A2" })).toEqual({ count: 0, kinds: [], shared: false });
    db.prepare("INSERT INTO shares (id, module, resource_id, user_id, created_by) VALUES ('S1', 'gallery_album', 'A2', 'dad', 'mum')").run();
    expect(await ask("mum", { itemIds: [card], intoAlbumId: "A2" })).toEqual({ count: 1, kinds: [{ kind: "payment_card", count: 1 }], shared: true });
    db.prepare("UPDATE shares SET revoked_at = '2024-01-01T00:00:00Z'").run();
    db.prepare("INSERT INTO share_links (id, module, resource_id, token_hash, expires_at, created_by) VALUES ('L1', 'gallery_album', 'A2', 'h', '2999-01-01T00:00:00Z', 'mum')").run();
    expect((await ask("mum", { itemIds: [card], intoAlbumId: "A2" })).shared).toBe(true);
  });
});
