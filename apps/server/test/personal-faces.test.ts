// Face recognition in personal libraries, F1 (docs/personal-faces-plan.md): two switches,
// both off by default — the admin allows it, then the owner turns it on for their own
// library, which is the library's ordinary face setting. Off, or the admin withdrawing
// "allow", clears what the scan found and keeps hand tags. The admin never switches,
// scans or clears inside someone's personal library.
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { setFaceDetector, type FaceDetector } from "../src/modules/library/gallery/faces/detector.js";
import {
  enabledFaceLibraryIds, faceRecognitionEnabledForLibrary, setFaceRecognitionEnabledForLibrary
} from "../src/modules/library/gallery/faces/settings.js";
import { enqueueFaceScanBatches } from "../src/modules/library/gallery/faces/queue.js";
import { savePersonalSettings, type PersonalSettings } from "../src/modules/library/gallery/personal/settings.js";
import { personalLibraryRoutesPlugin } from "../src/modules/library/gallery/personal/routes.js";
import { galleryPeopleRoutesPlugin } from "../src/modules/library/gallery/people-routes.js";
import { bootApp } from "./helpers/boot.js";
import { makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const stubDetector = {
  status: async () => ({}),
  ensure: async () => "container",
  detect: async () => [],
  engine: {}
} as unknown as FaceDetector;

function settings(faces: boolean | undefined): PersonalSettings {
  return { enabled: true, storageRootId: "r1", folder: "Personal", sizeLimitGB: null, ...(faces === undefined ? {} : { faces }) };
}

function photo(id: string, libraryId: string): void {
  db.prepare("INSERT INTO library_items (id, library_id, type, folder_path, status) VALUES (?, ?, 'gallery', ?, 'ready')").run(id, libraryId, `${id}.jpg`);
  db.prepare("INSERT INTO gallery_details (item_id, kind, relative_path) VALUES (?, 'photo', ?)").run(id, `${id}.jpg`);
}

function face(id: string, itemId: string, source: "scan" | "manual"): void {
  db.prepare("INSERT INTO gallery_people (id, name) VALUES (?, 'Anna') ON CONFLICT DO NOTHING").run("anna");
  db.prepare("INSERT INTO gallery_faces (id, item_id, person_id, assignment, source) VALUES (?, ?, 'anna', 'confirmed', ?)").run(id, itemId, source);
}

const faceIds = () => (db.prepare("SELECT id FROM gallery_faces ORDER BY id").all() as { id: string }[]).map((row) => row.id);

beforeEach(() => {
  resetDb();
  makeUser("admin", "admin");
  makeUser("mia");
  db.prepare("INSERT OR REPLACE INTO storage_roots (id, name, path, created_by) VALUES ('r1', 'Media', '/media', 'admin')").run();
  makeLibrary("mine", { createdBy: "admin", type: "gallery" });
  db.prepare("UPDATE libraries SET name = 'Mia''s library', personal_user_id = 'mia', owner_id = 'mia', owner_type = 'user' WHERE id = 'mine'").run();
  makeLibrary("family", { createdBy: "admin", type: "gallery" });
  photo("p1", "mine");
  setFaceDetector(stubDetector);
});

afterEach(() => { setFaceDetector(null); });

describe("the scan gates", () => {
  it("scan a personal library only when the admin allows it and the owner turned it on", () => {
    setFaceRecognitionEnabledForLibrary("mine", true, "mia");
    savePersonalSettings(settings(false), "admin");
    expect(faceRecognitionEnabledForLibrary("mine")).toBe(false);
    expect(enabledFaceLibraryIds()).not.toContain("mine");
    expect(enqueueFaceScanBatches("mine")).toEqual([]);

    savePersonalSettings(settings(true), "admin");
    expect(faceRecognitionEnabledForLibrary("mine")).toBe(true);
    expect(enabledFaceLibraryIds()).toContain("mine");
    expect(enqueueFaceScanBatches("mine").length).toBeGreaterThan(0);

    setFaceRecognitionEnabledForLibrary("mine", false, "mia");
    expect(faceRecognitionEnabledForLibrary("mine")).toBe(false);
  });

  it("stop while the library is paused or its owner was removed", () => {
    savePersonalSettings(settings(true), "admin");
    setFaceRecognitionEnabledForLibrary("mine", true, "mia");
    db.prepare("UPDATE libraries SET personal_paused_at = '2026-12-11T00:00:00.000Z' WHERE id = 'mine'").run();
    expect(faceRecognitionEnabledForLibrary("mine")).toBe(false);
    db.prepare("UPDATE libraries SET personal_paused_at = NULL, personal_orphaned_at = '2026-12-11T00:00:00.000Z' WHERE id = 'mine'").run();
    expect(faceRecognitionEnabledForLibrary("mine")).toBe(false);
    expect(enabledFaceLibraryIds()).not.toContain("mine");
  });
});

describe("the owner's switch", () => {
  let app: FastifyInstance;
  let signIn: (id: string) => Promise<string>;

  beforeEach(async () => {
    ({ app, signIn } = await bootApp({ plugins: [async (instance: FastifyInstance) => {
      await instance.register(personalLibraryRoutesPlugin);
      await instance.register(galleryPeopleRoutesPlugin);
    }] }));
  });
  afterEach(async () => { await app.close(); });

  const url = "/api/profile/personal-library/faces";

  it("is refused until the admin allows it, then turns faces on", async () => {
    const mia = { cookie: await signIn("mia") };
    savePersonalSettings(settings(false), "admin");
    expect((await app.inject({ method: "GET", url: "/api/profile/personal-library", headers: mia })).json().faces)
      .toEqual({ allowed: false, enabled: false });
    const refused = await app.inject({ method: "PUT", url, headers: mia, payload: { enabled: true } });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().code).toBe("faces_not_allowed");

    savePersonalSettings(settings(true), "admin");
    const on = await app.inject({ method: "PUT", url, headers: mia, payload: { enabled: true } });
    expect(on.statusCode).toBe(200);
    expect(on.json().faces).toEqual({ allowed: true, enabled: true });
    expect(faceRecognitionEnabledForLibrary("mine")).toBe(true);
  });

  it("off removes what the scan found and keeps hand tags", async () => {
    savePersonalSettings(settings(true), "admin");
    setFaceRecognitionEnabledForLibrary("mine", true, "mia");
    face("f-scan", "p1", "scan");
    face("f-hand", "p1", "manual");
    const mia = { cookie: await signIn("mia") };
    const off = await app.inject({ method: "PUT", url, headers: mia, payload: { enabled: false } });
    expect(off.statusCode).toBe(200);
    expect(off.json().faces).toEqual({ allowed: true, enabled: false });
    expect(faceIds()).toEqual(["f-hand"]);
  });

  it("is only for a member with a personal library", async () => {
    savePersonalSettings(settings(true), "admin");
    const admin = { cookie: await signIn("admin") };
    expect((await app.inject({ method: "PUT", url, headers: admin, payload: { enabled: true } })).statusCode).toBe(404);
  });

  it("is never the admin's: no switching, clearing or reading inside it, one line in the list", async () => {
    savePersonalSettings(settings(true), "admin");
    setFaceRecognitionEnabledForLibrary("mine", true, "mia");
    face("f-scan", "p1", "scan");
    const admin = { cookie: await signIn("admin") };
    const patch = await app.inject({ method: "PATCH", url: "/api/library/gallery/faces/settings", headers: admin, payload: { libraryId: "mine", enabled: false } });
    expect(patch.statusCode).toBe(404);
    const clear = await app.inject({ method: "DELETE", url: "/api/library/gallery/faces/data", headers: admin, payload: { libraryId: "mine" } });
    expect(clear.statusCode).toBe(404);
    expect(faceIds()).toEqual(["f-scan"]);

    const list = (await app.inject({ method: "GET", url: "/api/library/gallery/faces/settings", headers: admin })).json().libraries as
      { id: string; personalOwner: string | null; enabled: boolean }[];
    expect(list.find((row) => row.id === "mine")).toMatchObject({ personalOwner: "mia", enabled: true });
    expect(list.find((row) => row.id === "family")).toMatchObject({ personalOwner: null });
  });
});

describe("the admin's allow", () => {
  let app: FastifyInstance;
  let signIn: (id: string) => Promise<string>;

  beforeEach(async () => {
    ({ app, signIn } = await bootApp({ plugins: [async (instance: FastifyInstance) => { await instance.register(personalLibraryRoutesPlugin); }] }));
  });
  afterEach(async () => { await app.close(); });

  const url = "/api/storage/personal-libraries/settings";

  it("withdrawn, switches every owner's off and clears what was found", async () => {
    savePersonalSettings(settings(true), "admin");
    setFaceRecognitionEnabledForLibrary("mine", true, "mia");
    face("f-scan", "p1", "scan");
    face("f-hand", "p1", "manual");
    const admin = { cookie: await signIn("admin") };
    expect((await app.inject({ method: "GET", url: "/api/storage/personal-libraries", headers: admin })).json().facesOn).toBe(1);

    const res = await app.inject({ method: "PUT", url, headers: admin, payload: settings(false) });
    expect(res.statusCode).toBe(200);
    expect(res.json().facesOn).toBe(0);
    expect(db.prepare("SELECT value FROM app_settings WHERE key = 'face_recognition.lib.mine'").get()).toEqual({ value: "false" });
    expect(faceIds()).toEqual(["f-hand"]);
  });

  it("an older client that does not send it keeps it as it was", async () => {
    savePersonalSettings(settings(true), "admin");
    setFaceRecognitionEnabledForLibrary("mine", true, "mia");
    const admin = { cookie: await signIn("admin") };
    const res = await app.inject({ method: "PUT", url, headers: admin, payload: settings(undefined) });
    expect(res.statusCode).toBe(200);
    expect(res.json().settings.faces).toBe(true);
    expect(faceRecognitionEnabledForLibrary("mine")).toBe(true);
  });
});
