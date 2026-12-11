// The owner makes their personal library an ordinary one (personal/service.ts,
// releasePersonalLibrary). It stays private — only they hold a grant — but is in the
// admin's reach again (Duplicate cleanup lists it); their phones skip what it holds and
// back up into a new personal library made in its place, or wait for one.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { createApiToken } from "../src/core/api-tokens.js";
import { canUserAccessLibrary } from "../src/modules/library/shared/library-access.js";
import { galleryLibraryOptions } from "../src/modules/library/gallery/duplicates/jobs.js";
import { personalLibraryIdOf, personalLibraryOf } from "../src/modules/library/gallery/personal/personal-libraries.js";
import { myLibraryView, releasePersonalLibrary, turnOnPersonalLibraryFor } from "../src/modules/library/gallery/personal/service.js";
import { savePersonalSettings } from "../src/modules/library/gallery/personal/settings.js";
import { personalLibraryRoutesPlugin } from "../src/modules/library/gallery/personal/routes.js";
import { thumbnailPathSettingKey } from "../src/modules/library/shared/thumbnail.js";
import { PHONE_SCOPE } from "../src/modules/library/gallery/sync/devices.js";
import { bootApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

let root = "";

function phone(userId: string, libraryId: string, label: string): string {
  return createApiToken(userId, label, PHONE_SCOPE, libraryId).id;
}
const tokenLibrary = (id: string) => (db.prepare("SELECT library_id FROM api_tokens WHERE id = ?").get(id) as { library_id: string }).library_id;
const linksOf = (id: string) => (db.prepare("SELECT library_id FROM photo_sync_library_links WHERE device_id = ?").all(id) as { library_id: string }[])
  .map((row) => row.library_id);
const libraryRow = (id: string) => db.prepare("SELECT personal_user_id, personal_adopted_at, owner_id, owner_type FROM libraries WHERE id = ?").get(id);

function personalOn(): void {
  savePersonalSettings({ enabled: true, storageRootId: "r1", folder: "Personal", sizeLimitGB: null }, "admin");
}

beforeEach(() => {
  resetDb();
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "personal-release-")));
  makeUser("admin", "admin");
  makeUser("mia");
  makeUser("olga");
  fs.mkdirSync(path.join(root, "_thumbs"));
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)").run(thumbnailPathSettingKey, path.join(root, "_thumbs"));
  db.prepare("INSERT OR REPLACE INTO storage_roots (id, name, path, created_by) VALUES ('r1', 'Media', ?, 'admin')").run(root);
  // Mia's old phone history, adopted as her personal library.
  makeLibrary("history", { createdBy: "admin", type: "gallery" });
  db.prepare("UPDATE libraries SET source_path = ?, personal_user_id = 'mia', personal_adopted_at = '2026-11-20T00:00:00.000Z', owner_id = 'mia', owner_type = 'user' WHERE id = 'history'")
    .run(path.join(root, "history"));
  fs.mkdirSync(path.join(root, "history"));
  grant("user", "olga", "history", "manager"); // left over: counts for nothing, before or after
});

afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe("making a personal library ordinary", () => {
  it("keeps it private to its owner, puts it back in the admin's reach, and gives the phones a new personal library", () => {
    personalOn();
    const pixel = phone("mia", "history", "Pixel");
    const before = galleryLibraryOptions().map((library) => library.id);
    expect(before).not.toContain("history");

    const result = releasePersonalLibrary("mia", "private", null);

    expect(libraryRow("history")).toEqual({ personal_user_id: null, personal_adopted_at: null, owner_id: "mia", owner_type: "user" });
    expect(canUserAccessLibrary({ id: "history" }, "mia", "member")).toBe(true);
    expect(canUserAccessLibrary({ id: "history" }, "olga", "member")).toBe(false);
    expect(galleryLibraryOptions().map((library) => library.id)).toContain("history");

    expect(result).toMatchObject({ libraryId: "history", phones: 1 });
    expect(result.newLibraryId).toBeTruthy();
    expect(personalLibraryIdOf("mia")).toBe(result.newLibraryId);
    expect(tokenLibrary(pixel)).toBe(result.newLibraryId);
    // The phone skips what it already sent.
    expect(linksOf(pixel)).toEqual(["history"]);
    expect(myLibraryView({ id: "mia" }).library).toMatchObject({ id: result.newLibraryId, items: 0, adoptedAt: null });
  });

  it("with personal libraries off, the phones wait — and move to the next one an admin turns on", () => {
    const pixel = phone("mia", "history", "Pixel");
    const result = releasePersonalLibrary("mia", "private", null);
    expect(result.newLibraryId).toBeNull();
    expect(personalLibraryOf("mia")).toBeNull();
    expect(myLibraryView({ id: "mia" })).toMatchObject({ library: null, releaseMakesNew: false });
    expect(tokenLibrary(pixel)).toBe("history");

    personalOn();
    const turnedOn = turnOnPersonalLibraryFor("mia", "admin", null);
    expect(tokenLibrary(pixel)).toBe(turnedOn);
    expect(linksOf(pixel)).toEqual(["history"]);
  });

  it("is refused to someone without a live personal library", () => {
    expect(() => releasePersonalLibrary("olga", "private", null)).toThrow(/no personal library/);
    db.prepare("UPDATE libraries SET personal_paused_at = '2026-12-01T00:00:00.000Z' WHERE id = 'history'").run();
    expect(() => releasePersonalLibrary("mia", "private", null)).toThrow(/no personal library/);
  });

  it("as a public library, lets every member view it and keeps its owner the manager", () => {
    releasePersonalLibrary("mia", "public", null);
    expect(canUserAccessLibrary({ id: "history" }, "olga", "member")).toBe(true);
    expect(db.prepare("SELECT subject_type, subject_id, role FROM assignments WHERE object_type = 'library' AND object_id = 'history' ORDER BY subject_type").all())
      .toEqual([{ subject_type: "group", subject_id: expect.any(String), role: "member" }, { subject_type: "user", subject_id: "mia", role: "manager" }]);
  });
});

describe("the route", () => {
  let app: FastifyInstance;
  let signIn: (userId: string) => Promise<string>;

  beforeEach(async () => {
    ({ app, signIn } = await bootApp({ plugins: [async (instance: FastifyInstance) => { await instance.register(personalLibraryRoutesPlugin); }] }));
  });
  afterEach(async () => { await app.close(); });

  it("acts only on the signed-in member's own library — an admin can't release someone else's", async () => {
    const url = "/api/profile/personal-library/release";
    const admin = await app.inject({ method: "POST", url, headers: { cookie: await signIn("admin") }, payload: { visibility: "private" } });
    expect(admin.statusCode).toBe(404);
    expect(libraryRow("history")).toMatchObject({ personal_user_id: "mia" });

    const miaH = { cookie: await signIn("mia") };
    expect((await app.inject({ method: "POST", url, headers: miaH, payload: {} })).statusCode).toBe(400);
    const mia = await app.inject({ method: "POST", url, headers: miaH, payload: { visibility: "private" } });
    expect(mia.statusCode, mia.body).toBe(200);
    expect(mia.json()).toMatchObject({ libraryId: "history", newLibraryId: null, phones: 0 });
    expect(libraryRow("history")).toMatchObject({ personal_user_id: null });
  });
});
