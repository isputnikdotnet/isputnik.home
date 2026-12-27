// Uploads in pieces (modules/uploads/pieces.ts), through the two routes that take
// them: a gallery library's own upload (the Photo Inbox's, among others) and a
// guest's drop link. A file opened with its name and size, sent as a run of raw
// PUTs at stated offsets, then filed as a batch by naming the files — so a phone's
// video gets past a proxy that caps a request at 100 MB (a Cloudflare tunnel).
//
// What is checked from the outside: the happy path files the file exactly as a
// multipart upload would (dated folder, catalogued, the staging gone); a piece at
// the wrong place is refused with where the file ends, and a re-sent piece carries
// on from there; a piece that runs past the stated size is cut back off; an
// unfinished file can't be filed; the policy (type, size, personal quota, the
// link's bytes) is applied when the file is opened; and pieces belong to whoever
// opened them — another member, or another link, finds nothing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const queueInboxCheck = vi.hoisted(() => vi.fn());
vi.mock("../src/modules/library/gallery/duplicates/inbox-check.js", () => ({ queueInboxCheck }));

import type { FastifyInstance } from "fastify";
import multipart from "@fastify/multipart";
import { db } from "../src/db.js";
import { sha256 } from "../src/crypto.js";
import { EVERYONE_GROUP_ID } from "../src/core/permissions.js";
import { galleryRoutesPlugin } from "../src/modules/library/gallery/routes.js";
import { galleryDropRoutesPlugin } from "../src/modules/library/gallery/drop-routes.js";
import { thumbnailPathSettingKey } from "../src/modules/library/shared/thumbnail.js";
import { sweepStalePieces } from "../src/modules/uploads/pieces.js";
import { bootApp } from "./helpers/boot.js";
import { futureIso, grant, grantReviewer, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

let base = "";
let app: FastifyInstance;
let signIn: (userId: string) => Promise<string>;
let photo: Buffer;

beforeAll(async () => {
  photo = await sharp({ create: { width: 60, height: 40, channels: 3, background: { r: 200, g: 120, b: 30 } } }).jpeg().toBuffer();
});

function makeGallery(id: string, policy: object, role?: "inbox"): void {
  makeLibrary(id, { createdBy: "owner", type: "gallery", policyJson: JSON.stringify(policy), role });
  fs.mkdirSync(path.join(base, id), { recursive: true });
  db.prepare("UPDATE libraries SET source_path = ? WHERE id = ?").run(path.join(base, id), id);
  if (role === "inbox") grantReviewer("group", EVERYONE_GROUP_ID, "details");
  grant("group", EVERYONE_GROUP_ID, id, "member");
}

beforeEach(async () => {
  resetDb();
  db.prepare("DELETE FROM share_link_drops").run();
  db.prepare("DELETE FROM storage_roots").run();
  queueInboxCheck.mockReset();
  base = fs.mkdtempSync(path.join(os.tmpdir(), "upload-pieces-"));
  fs.mkdirSync(path.join(base, "thumbs"));
  makeUser("owner", "admin");
  makeUser("olga", "member");
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('sr1', 'test', ?, 'owner')").run(base);
  db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?)").run(thumbnailPathSettingKey, path.join(base, "thumbs"));
  makeGallery("INBOX", { mode: "managed" }, "inbox");
  makeGallery("SMALL", { mode: "managed", maxUploadMB: 1 });
  ({ app, signIn } = await bootApp({
    plugins: [[multipart, { limits: { files: 1, fields: 10, fieldSize: 100 * 1024 } }], galleryRoutesPlugin, galleryDropRoutesPlugin]
  }));
});

afterEach(async () => {
  await app.close();
  fs.rmSync(base, { recursive: true, force: true });
});

const galleryBase = (library: string) => `/api/library/gallery-libraries/${library}/assets/upload`;

async function open(url: string, name: string, size: number, cookie?: string) {
  return app.inject({ method: "POST", url, headers: cookie ? { cookie } : {}, payload: { name, size } });
}
async function piece(url: string, offset: number, data: Buffer, cookie?: string) {
  return app.inject({
    method: "PUT",
    url: `${url}?offset=${offset}`,
    headers: { "content-type": "application/octet-stream", ...(cookie ? { cookie } : {}) },
    payload: data
  });
}
async function file(url: string, ids: string[], cookie?: string) {
  return app.inject({ method: "POST", url, headers: cookie ? { cookie } : {}, payload: { pieces: ids } });
}

const piecesLeft = (library: string) => {
  const dir = path.join(base, library, ".upload-pieces");
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

describe("a gallery upload in pieces", () => {
  it("files the file as a multipart upload would, and leaves no staging", async () => {
    const cookie = await signIn("olga");
    const opened = await open(`${galleryBase("INBOX")}/pieces`, "IMG_9935.JPG", photo.length, cookie);
    expect(opened.statusCode).toBe(201);
    const { id, pieceBytes } = opened.json() as { id: string; pieceBytes: number };
    expect(pieceBytes).toBe(32 * 1024 * 1024);

    const half = Math.floor(photo.length / 2);
    const first = await piece(`${galleryBase("INBOX")}/pieces/${id}`, 0, photo.subarray(0, half), cookie);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ received: half });
    const second = await piece(`${galleryBase("INBOX")}/pieces/${id}`, half, photo.subarray(half), cookie);
    expect(second.json()).toEqual({ received: photo.length });

    const filed = await file(galleryBase("INBOX"), [id], cookie);
    expect(filed.statusCode).toBe(201);
    expect(filed.json()).toMatchObject({ uploaded: 1 });
    const item = db.prepare("SELECT folder_path FROM library_items WHERE library_id = 'INBOX'").get() as { folder_path: string };
    expect(item.folder_path).toMatch(/^\d{4}\/\d{4}-\d{2}-\d{2}\/IMG_9935\.JPG$/);
    expect(fs.readFileSync(path.join(base, "INBOX", ...item.folder_path.split("/")))).toEqual(photo);
    expect(piecesLeft("INBOX")).toEqual([]);
    await vi.waitFor(() => expect(queueInboxCheck).toHaveBeenCalledWith("INBOX", undefined));
  });

  it("refuses a piece at the wrong place with where the file ends, and takes it again from there", async () => {
    const cookie = await signIn("olga");
    const { id } = (await open(`${galleryBase("INBOX")}/pieces`, "a.jpg", photo.length, cookie)).json() as { id: string };
    const url = `${galleryBase("INBOX")}/pieces/${id}`;
    await piece(url, 0, photo.subarray(0, 100), cookie);

    // The same piece again — its answer was lost on the way back.
    const again = await piece(url, 0, photo.subarray(0, 100), cookie);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ received: 100 });

    expect((await piece(url, 100, photo.subarray(100), cookie)).json()).toEqual({ received: photo.length });
    expect((await file(galleryBase("INBOX"), [id], cookie)).statusCode).toBe(201);
  });

  it("cuts back a piece that runs past the stated size, and won't file an unfinished file", async () => {
    const cookie = await signIn("olga");
    const { id } = (await open(`${galleryBase("INBOX")}/pieces`, "a.jpg", 50, cookie)).json() as { id: string };
    const url = `${galleryBase("INBOX")}/pieces/${id}`;
    await piece(url, 0, photo.subarray(0, 20), cookie);

    expect((await piece(url, 20, photo.subarray(20, 80), cookie)).statusCode).toBe(400);
    const unfinished = await file(galleryBase("INBOX"), [id], cookie);
    expect(unfinished.statusCode).toBe(409);
    // Still at 20: the refused piece left nothing behind.
    expect((await piece(url, 0, photo.subarray(0, 5), cookie)).json()).toMatchObject({ received: 20 });
  });

  it("applies the library's policy when the file is opened", async () => {
    const cookie = await signIn("olga");
    expect((await open(`${galleryBase("INBOX")}/pieces`, "notes.exe", 10, cookie)).statusCode).toBe(415);
    expect((await open(`${galleryBase("SMALL")}/pieces`, "big.mov", 2 * 1024 * 1024, await signIn("owner"))).statusCode).toBe(413);
    expect((await open(`${galleryBase("INBOX")}/pieces`, "a.jpg", 0, cookie)).statusCode).toBe(400);
    expect((await open(`${galleryBase("INBOX")}/pieces`, "a.jpg", 10)).statusCode).toBe(401);
  });

  it("keeps one member's pieces from another", async () => {
    const { id } = (await open(`${galleryBase("INBOX")}/pieces`, "a.jpg", photo.length, await signIn("olga"))).json() as { id: string };
    const owner = await signIn("owner");
    expect((await piece(`${galleryBase("INBOX")}/pieces/${id}`, 0, photo, owner)).statusCode).toBe(404);
    expect((await file(galleryBase("INBOX"), [id], owner)).statusCode).toBe(404);
    // Nor are their own reachable through another library.
    const mine = (await open(`${galleryBase("INBOX")}/pieces`, "b.jpg", photo.length, owner)).json() as { id: string };
    expect((await piece(`${galleryBase("SMALL")}/pieces/${mine.id}`, 0, photo, owner)).statusCode).toBe(404);
  });

  it("clears away a file left unfinished for a day", async () => {
    const cookie = await signIn("olga");
    await open(`${galleryBase("INBOX")}/pieces`, "a.jpg", photo.length, cookie);
    expect(piecesLeft("INBOX")).toHaveLength(1);
    expect(sweepStalePieces(path.join(base, "INBOX"), Date.now() + 23 * 3600_000)).toBe(0);
    expect(sweepStalePieces(path.join(base, "INBOX"), Date.now() + 25 * 3600_000)).toBe(1);
    expect(piecesLeft("INBOX")).toEqual([]);
  });
});

describe("a drop link's upload in pieces", () => {
  function makeLink(token: string, maxBytes: number | null = null): string {
    const id = `link-${token}`;
    db.prepare(`
      INSERT INTO share_links (id, module, resource_id, token_hash, permission, label, expires_at, created_by, max_files, max_bytes, one_time)
      VALUES (?, 'gallery-inbox', 'INBOX', ?, 'edit', 'Aunt Olga', ?, 'owner', NULL, ?, 0)
    `).run(id, sha256(token), futureIso(), maxBytes);
    return id;
  }

  it("lands the file in <label>/<date> and counts it against the link", async () => {
    const linkId = makeLink("guest-token");
    const opened = await open("/api/drop/guest-token/pieces", "clip.jpg", photo.length);
    expect(opened.statusCode).toBe(201);
    const { id } = opened.json() as { id: string };
    expect((await piece(`/api/drop/guest-token/pieces/${id}`, 0, photo)).json()).toEqual({ received: photo.length });

    const filed = await file("/api/drop/guest-token/upload", [id]);
    expect(filed.statusCode).toBe(201);
    expect(filed.json()).toMatchObject({ ok: true, received: 1 });
    const today = new Date().toISOString().slice(0, 10);
    expect(fs.existsSync(path.join(base, "INBOX", "Aunt Olga", today, "clip.jpg"))).toBe(true);
    expect(db.prepare("SELECT size_bytes FROM share_link_drops WHERE share_link_id = ?").get(linkId)).toEqual({ size_bytes: photo.length });
    expect(piecesLeft("INBOX")).toEqual([]);
  });

  it("refuses a file bigger than the link may still take, and keeps links' pieces apart", async () => {
    makeLink("small-token", 100);
    expect((await open("/api/drop/small-token/pieces", "clip.jpg", 500)).statusCode).toBe(413);

    makeLink("other-token");
    const { id } = (await open("/api/drop/small-token/pieces", "clip.jpg", 50)).json() as { id: string };
    expect((await piece(`/api/drop/other-token/pieces/${id}`, 0, photo.subarray(0, 50))).statusCode).toBe(404);
    expect((await open("/api/drop/no-such-token/pieces", "clip.jpg", 50)).statusCode).toBe(404);
  });
});
