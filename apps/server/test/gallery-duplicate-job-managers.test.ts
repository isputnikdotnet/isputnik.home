// Duplicate cleanup for managers (docs/library-ownership-duplicates-plan.md, part 3):
// anyone who manages a gallery library runs their own cleanup over the libraries they
// manage; an admin's choice is every ordinary library and their own personal one. A
// job's results are its owner's, and an admin's only when every library in it is one
// the admin could choose too — never one over a member's personal library.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/modules/library/gallery/duplicates/scan-queue.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/modules/library/gallery/duplicates/scan-queue.js")>();
  return { ...actual, processDuplicateScanQueue: vi.fn(async () => {}) };
});

import type { FastifyInstance } from "fastify";
import { db } from "../src/db.js";
import { EVERYONE_GROUP_ID } from "../src/core/permissions.js";
import { galleryDuplicateJobRoutesPlugin } from "../src/modules/library/gallery/duplicates/job-routes.js";
import { galleryLibraryOptions } from "../src/modules/library/gallery/duplicates/jobs.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";
import "./helpers/media-types.js";

const BASE = "/api/library/gallery/duplicate-jobs";
let booted: BootedApp;
let app: FastifyInstance;

const ids = (list: Array<{ id: string }>) => list.map((entry) => entry.id).sort();

beforeEach(async () => {
  resetDb();
  makeUser("admin", "admin");
  makeUser("mia");
  makeUser("olga");
  makeLibrary("family", { createdBy: "admin", type: "gallery" });
  makeLibrary("archive", { createdBy: "admin", type: "gallery" });
  makeLibrary("mias", { createdBy: "admin", type: "gallery" });
  db.prepare("UPDATE libraries SET personal_user_id = 'mia', owner_id = 'mia', owner_type = 'user' WHERE id = 'mias'").run();
  makeLibrary("admins", { createdBy: "admin", type: "gallery" });
  db.prepare("UPDATE libraries SET personal_user_id = 'admin', owner_id = 'admin', owner_type = 'user' WHERE id = 'admins'").run();
  grant("group", EVERYONE_GROUP_ID, "family", "member");
  grant("user", "mia", "archive", "manager");
  grant("user", "mia", "mias", "manager");
  grant("user", "admin", "admins", "manager");
  booted = await bootApp({ csrf: true, plugins: [galleryDuplicateJobRoutesPlugin] });
  app = booted.app;
});

afterEach(async () => { await app.close(); });

describe("which libraries a cleanup may compare", () => {
  it("gives a manager what they manage, an admin every ordinary library and their own personal one", () => {
    expect(ids(galleryLibraryOptions({ id: "mia", role: "member" }))).toEqual(["archive", "mias"]);
    expect(ids(galleryLibraryOptions({ id: "olga", role: "member" }))).toEqual([]);
    expect(ids(galleryLibraryOptions({ id: "admin", role: "admin" }))).toEqual(["admins", "archive", "family"]);
    // The Photo Inbox check's own scope: never a personal library.
    expect(ids(galleryLibraryOptions())).toEqual(["archive", "family"]);
  });
});

describe("a manager's own cleanup", () => {
  it("runs over their libraries, refuses one they only view, and stays theirs alone", async () => {
    const mia = booted.as(await booted.signIn("mia"));
    expect((await mia.post(BASE, JSON.stringify({ libraryIds: ["family"] }), { "content-type": "application/json" })).statusCode).toBe(400);

    const created = await mia.post(BASE, JSON.stringify({ libraryIds: ["mias", "archive"] }), { "content-type": "application/json" });
    expect(created.statusCode, created.body).toBe(201);
    const job = created.json().activeJob;
    expect(job.libraries.map((library: { libraryId: string }) => library.libraryId).sort()).toEqual(["archive", "mias"]);

    // The admin is told it is running, but can't open it: Mia's personal library is in it.
    const admin = booted.as(await booted.signIn("admin"));
    const page = (await admin.get(BASE)).json();
    expect(page.activeJob).toBeNull();
    expect(page.others).toEqual([expect.objectContaining({ id: job.id, ownerName: expect.any(String), readable: false })]);
    expect((await admin.get(`${BASE}?job=${job.id}`)).json().activeJob).toBeNull();
    expect((await admin.get(`${BASE}/${job.id}`)).statusCode).toBe(404);
    expect((await admin.get(`${BASE}/${job.id}/results`)).statusCode).toBe(404);
    // Nor take it over, which would show it to them.
    const taken = await admin.post(`${BASE}/${job.id}/reassign`, JSON.stringify({ userId: "admin" }), { "content-type": "application/json" });
    expect(taken.statusCode).toBe(403);
    // But may cancel it.
    expect((await admin.post(`${BASE}/${job.id}/cancel`, JSON.stringify({}), { "content-type": "application/json" })).statusCode).toBe(200);
  });

  it("can't be seen by another member", async () => {
    const mia = booted.as(await booted.signIn("mia"));
    const job = (await mia.post(BASE, JSON.stringify({ libraryIds: ["archive"] }), { "content-type": "application/json" })).json().activeJob;
    grant("user", "olga", "family", "manager");
    const olga = booted.as(await booted.signIn("olga"));
    expect((await olga.get(BASE)).json()).toMatchObject({ activeJob: null, others: [] });
    expect((await olga.get(`${BASE}/${job.id}/results`)).statusCode).toBe(404);
    expect((await olga.post(`${BASE}/${job.id}/cancel`, JSON.stringify({}), { "content-type": "application/json" })).statusCode).toBe(404);
  });

  it("stops working once the owner no longer manages a library in it", async () => {
    const mia = booted.as(await booted.signIn("mia"));
    const job = (await mia.post(BASE, JSON.stringify({ libraryIds: ["archive", "mias"] }), { "content-type": "application/json" })).json().activeJob;
    db.prepare("DELETE FROM assignments WHERE object_id = 'archive' AND subject_id = 'mia'").run();
    const scan = await mia.post(`${BASE}/${job.id}/scan`, JSON.stringify({}), { "content-type": "application/json" });
    expect(scan.statusCode).toBe(403);
    expect(scan.json().error).toMatch(/no longer manage/);
  });

  it("an admin may open another admin's cleanup over ordinary libraries", async () => {
    makeUser("admin2", "admin");
    const other = booted.as(await booted.signIn("admin2"));
    const job = (await other.post(BASE, JSON.stringify({ libraryIds: ["family"] }), { "content-type": "application/json" })).json().activeJob;
    const admin = booted.as(await booted.signIn("admin"));
    expect((await admin.get(`${BASE}?job=${job.id}`)).json()).toMatchObject({ activeJob: { id: job.id }, isOwner: false });
    expect((await admin.get(`${BASE}/${job.id}/results`)).statusCode).toBe(200);
  });
});
