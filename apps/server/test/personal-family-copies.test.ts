// Profile › My library › "Already in a family library" (personal/family-copies.ts):
// the owner's own check for photos in their personal library that are byte copies of
// photos in a family library they can open — over REAL files, since reading them is
// half of it — and deleting only the owner's copies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { EVERYONE_GROUP_ID } from "../src/core/permissions.js";
import { thumbnailPathSettingKey } from "../src/modules/library/shared/thumbnail.js";
import {
  deleteFamilyCopies, familyCopiesView, familyCopyTargets, resetFamilyCopyState, runFamilyCopyCheck
} from "../src/modules/library/gallery/personal/family-copies.js";
import { personalLibraryRoutesPlugin } from "../src/modules/library/gallery/personal/routes.js";
import { bootApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";
import "./helpers/media-types.js";

const mia = { id: "mia", role: "member" };     // owns "mine"
const olga = { id: "olga", role: "member" };
const admin = { id: "admin", role: "admin" };

let base = "";
const roots: Record<string, string> = {};

function file(id: string, library: string, relativePath: string, bytes: string): void {
  const absolutePath = path.join(roots[library], relativePath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, bytes);
  db.prepare(`
    INSERT INTO library_items (id, library_id, type, folder_path, status, discovered_at)
    VALUES (?, ?, 'gallery', ?, 'ready', '2024-01-01T00:00:00.000Z')
  `).run(id, library, relativePath);
  db.prepare("INSERT INTO gallery_details (item_id, kind, relative_path, size, modified_at) VALUES (?, 'photo', ?, ?, ?)")
    .run(id, relativePath, Buffer.byteLength(bytes), new Date(fs.statSync(absolutePath).mtimeMs).toISOString());
}

const hashOf = (id: string): string | null =>
  (db.prepare("SELECT content_hash FROM gallery_details WHERE item_id = ?").get(id) as { content_hash: string | null }).content_hash;
const exists = (id: string): boolean =>
  db.prepare("SELECT 1 FROM library_items WHERE id = ? AND deleted_at IS NULL").get(id) != null;
const copyIds = (user = mia): string[] => (familyCopiesView(user)?.copies ?? []).map((copy) => copy.itemId).sort();

beforeEach(() => {
  resetDb();
  resetFamilyCopyState();
  base = fs.mkdtempSync(path.join(os.tmpdir(), "family-copies-"));
  for (const id of ["archive", "other", "secret", "inbox", "mine", "olgas"]) {
    roots[id] = path.join(base, id);
    fs.mkdirSync(roots[id]);
  }
  fs.mkdirSync(path.join(base, "thumbs"));
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)").run(thumbnailPathSettingKey, path.join(base, "thumbs"));

  makeUser("admin", "admin");
  makeUser("mia");
  makeUser("olga");
  db.prepare("INSERT OR REPLACE INTO storage_roots (id, name, path, created_by) VALUES ('sr1', 'test', ?, 'admin')").run(base);
  // Two family libraries everyone opens, one only the admin opens, the Inbox, and a
  // personal library each for Mia and Olga.
  for (const id of ["archive", "other", "secret", "mine", "olgas"]) makeLibrary(id, { createdBy: "admin", type: "gallery" });
  makeLibrary("inbox", { createdBy: "admin", type: "gallery", role: "inbox" });
  grant("group", EVERYONE_GROUP_ID, "archive", "member");
  grant("group", EVERYONE_GROUP_ID, "other", "member");
  grant("group", EVERYONE_GROUP_ID, "inbox", "member");
  grant("user", "admin", "secret", "manager");
  db.prepare("UPDATE libraries SET personal_user_id = 'mia', owner_id = 'mia', owner_type = 'user' WHERE id = 'mine'").run();
  db.prepare("UPDATE libraries SET personal_user_id = 'olga', owner_id = 'olga', owner_type = 'user' WHERE id = 'olgas'").run();
  for (const id of Object.keys(roots)) db.prepare("UPDATE libraries SET source_path = ? WHERE id = ?").run(roots[id], id);

  file("m-beach", "mine", "Phone/2019/beach.jpg", "BEACH-PHOTO");
  file("m-cake", "mine", "Phone/2020/cake.jpg", "CAKE-PHOTO!");      // same size as beach, other bytes
  file("m-solo", "mine", "Phone/2021/solo.jpg", "ONLY IN MY OWN LIBRARY, NOWHERE ELSE");
  file("m-hidden", "mine", "Phone/2022/hidden.jpg", "IN A LIBRARY MIA CAN'T OPEN");
  file("m-review", "mine", "Phone/2023/review.jpg", "WAITING IN THE INBOX");
  file("a-beach", "archive", "Holidays/beach.jpg", "BEACH-PHOTO");
  file("o-beach", "other", "Old/beach copy.jpg", "BEACH-PHOTO");
  file("a-other", "archive", "Holidays/sea.jpg", "SEA-PHOTO--");      // same size as beach, other bytes
  file("s-hidden", "secret", "hidden.jpg", "IN A LIBRARY MIA CAN'T OPEN");
  file("i-review", "inbox", "review.jpg", "WAITING IN THE INBOX");
  file("x-olga", "olgas", "beach.jpg", "BEACH-PHOTO");
});

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

describe("what the check compares", () => {
  it("compares with the family libraries the member opens — not a library closed to them, the Inbox or a personal library", () => {
    expect(familyCopyTargets(mia).map((target) => target.id)).toEqual(["archive", "other"]);
    expect(familyCopyTargets(admin).map((target) => target.id)).toEqual(["archive", "other", "secret"]);
  });

  it("finds the byte copies, says where each one also is, and reads only files that could match", async () => {
    expect(familyCopiesView(mia)).toMatchObject({ total: 0, pending: 2 }); // beach + cake, by size
    await runFamilyCopyCheck(mia);

    const view = familyCopiesView(mia)!;
    expect(view).toMatchObject({ libraryId: "mine", total: 1, totalBytes: 11, pending: 0, checking: null, lastError: null });
    expect(view.copies).toHaveLength(1);
    expect(view.copies[0]).toMatchObject({ itemId: "m-beach", relativePath: "Phone/2019/beach.jpg" });
    expect(view.copies[0].matches.map((match) => `${match.libraryName}:${match.relativePath}`))
      .toEqual(["archive:Holidays/beach.jpg", "other:Old/beach copy.jpg"]);

    // Nothing whose size occurs on one side only was opened.
    expect(hashOf("m-solo")).toBeNull();
    expect(hashOf("m-hidden")).toBeNull();
    expect(hashOf("s-hidden")).toBeNull();
    expect(hashOf("x-olga")).toBeNull();
  });

  it("is nothing for a member without a personal library", () => {
    expect(familyCopiesView(admin)).toBeNull();
  });

  it("is gone while the library is paused", async () => {
    db.prepare("UPDATE libraries SET personal_paused_at = '2026-12-01T00:00:00.000Z' WHERE id = 'mine'").run();
    expect(familyCopiesView(mia)).toBeNull();
    expect(await deleteFamilyCopies(mia, null)).toBeNull();
  });
});

describe("deleting the member's copies", () => {
  it("moves only the personal copy to the Recycle Bin and leaves the family copies alone", async () => {
    await runFamilyCopyCheck(mia);
    const counts = await deleteFamilyCopies(mia, null);
    expect(counts).toMatchObject({ done: 1, notCopies: 0, missing: 0, failed: 0 });
    expect(exists("m-beach")).toBe(false);
    expect(fs.existsSync(path.join(roots.mine, "Phone/2019/beach.jpg"))).toBe(false);
    for (const id of ["a-beach", "o-beach", "m-cake", "m-solo"]) expect(exists(id)).toBe(true);
    expect(db.prepare("SELECT source, library_id FROM trashed_items").all()).toEqual([{ source: "duplicate_cleanup", library_id: "mine" }]);
    expect(copyIds()).toEqual([]);
  });

  it("reads both sides again first: a file changed since the check is not deleted", async () => {
    await runFamilyCopyCheck(mia);
    // Same size, new bytes, newer mtime — the stored digest no longer describes it.
    const archived = path.join(roots.archive, "Holidays/beach.jpg");
    const other = path.join(roots.other, "Old/beach copy.jpg");
    for (const target of [archived, other]) {
      fs.writeFileSync(target, "BEACH-EDIT!");
      fs.utimesSync(target, new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
    }
    const counts = await deleteFamilyCopies(mia, ["m-beach"]);
    expect(counts).toMatchObject({ done: 0, notCopies: 1 });
    expect(exists("m-beach")).toBe(true);
  });

  it("never deletes outside the member's own library, whatever ids are sent", async () => {
    await runFamilyCopyCheck(mia);
    const counts = await deleteFamilyCopies(mia, ["a-beach", "x-olga", "s-hidden", "nope"]);
    expect(counts).toMatchObject({ done: 0, missing: 4 });
    for (const id of ["a-beach", "x-olga", "s-hidden"]) expect(exists(id)).toBe(true);
  });
});

describe("the routes", () => {
  let app: FastifyInstance;
  let signIn: (userId: string) => Promise<string>;

  beforeEach(async () => {
    ({ app, signIn } = await bootApp({
      plugins: [async (instance: FastifyInstance) => { await instance.register(personalLibraryRoutesPlugin); }]
    }));
  });

  afterEach(async () => { await app.close(); });

  it("answer the owner alone, check, and delete", async () => {
    const miaH = { cookie: await signIn("mia") };
    const adminH = { cookie: await signIn("admin") };
    const url = "/api/profile/personal-library/family-copies";

    // The admin has no personal library: there is nothing of Mia's to be had.
    expect((await app.inject({ method: "GET", url, headers: adminH })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `${url}/check`, headers: adminH })).statusCode).toBe(404);

    const started = await app.inject({ method: "POST", url: `${url}/check`, headers: miaH });
    expect(started.statusCode, started.body).toBe(202);
    for (let tries = 0; tries < 50 && familyCopiesView(mia)?.checking; tries += 1) await new Promise((resolve) => setTimeout(resolve, 20));

    const view = await app.inject({ method: "GET", url, headers: miaH });
    expect(view.json()).toMatchObject({ total: 1, copies: [{ itemId: "m-beach" }] });
    expect(JSON.stringify((await app.inject({ method: "GET", url, headers: adminH })).json())).not.toContain("beach");

    expect((await app.inject({ method: "POST", url: `${url}/delete`, headers: miaH, payload: {} })).statusCode).toBe(400);
    const deleted = await app.inject({ method: "POST", url: `${url}/delete`, headers: miaH, payload: { itemIds: ["m-beach"] } });
    expect(deleted.statusCode, deleted.body).toBe(200);
    expect(deleted.json()).toMatchObject({ done: 1 });
    expect(exists("a-beach")).toBe(true);
  });

  it("are refused to someone not signed in", async () => {
    expect((await app.inject({ method: "GET", url: "/api/profile/personal-library/family-copies" })).statusCode).toBe(401);
    void olga;
  });
});
