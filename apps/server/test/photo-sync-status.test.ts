// Photo Sync phase 4 (docs/photo-sync-plan.md): how each phone's backup is going, for
// its owner (everything) and for an admin (the phone and the library's size — never a
// count of what was sent, never a file, and only problems about the phone or server).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import ffmpegStatic from "ffmpeg-static";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, type User } from "../src/db.js";
import { authPlugin } from "../src/core/auth-routes.js";
import { backupActivity, recordPhoneActivity } from "../src/modules/library/gallery/sync/activity.js";
import { addSyncNetwork } from "../src/modules/library/gallery/sync/networks.js";
import { addPhone } from "../src/modules/library/gallery/sync/devices.js";
import { photoSyncDavPlugin } from "../src/modules/library/gallery/sync/dav.js";
import { photoSyncRoutesPlugin } from "../src/modules/library/gallery/sync/routes.js";
import { setFreeSpaceProbeForTests } from "../src/modules/library/gallery/sync/put.js";
import { isPhoneStale, phoneStatuses, resetPhoneStatusThrottleForTests, STALE_DAYS } from "../src/modules/library/gallery/sync/status.js";
import { personalLibrariesForAdmin } from "../src/modules/library/gallery/personal/service.js";
import { getPersonalSettings, savePersonalSettings } from "../src/modules/library/gallery/personal/settings.js";
import { thumbnailPathSettingKey } from "../src/modules/library/shared/thumbnail.js";
import { bootApp, cookiesFrom, type BootedApp } from "./helpers/boot.js";
import { makeLibrary, makeUser, resetDb } from "./helpers/seed.js";
import "./helpers/media-types.js";

const PHONE_IP = "192.168.1.36";

let booted: BootedApp;
let app: FastifyInstance;
let base: string;
let token: string;
let deviceId: string;

const basic = (password: string) => `Basic ${Buffer.from(`mia@test.local:${password}`).toString("base64")}`;

function dav(method: string, url: string, opts: { headers?: Record<string, string>; payload?: InjectOptions["payload"]; ip?: string } = {}) {
  return app.inject({
    method: method as InjectOptions["method"], url,
    headers: { authorization: basic(token), ...(opts.headers ?? {}) },
    payload: opts.payload, remoteAddress: opts.ip ?? PHONE_IP
  });
}

async function jpeg(seed = 1): Promise<Buffer> {
  const width = 40 + seed * 4;
  const height = 30;
  const data = Buffer.alloc(width * height * 3, seed * 17);
  for (let i = 0; i < data.length; i += 3) data[i] = (i * seed) % 256;
  return sharp(data, { raw: { width, height, channels: 3 } }).jpeg().toBuffer();
}

async function send(name: string, body: Buffer) {
  await dav("MKCOL", "/dav/Tab/");
  return dav("PUT", `/dav/Tab/${encodeURIComponent(name)}`, { headers: { "content-type": "image/jpeg" }, payload: body });
}

const activity = (event: string) =>
  db.prepare("SELECT event, target_type, target_id, detail FROM activity_logs WHERE event LIKE ?").all(event) as
    { event: string; target_type: string; target_id: string; detail: string }[];

beforeEach(async () => {
  resetDb();
  resetPhoneStatusThrottleForTests();
  delete process.env.TRUST_PROXY_HOPS;
  delete process.env.TRUST_PROXY;
  base = fs.mkdtempSync(path.join(os.tmpdir(), "photo-sync-status-"));
  const root = path.join(base, "mine");
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(base, "thumbs"));
  makeUser("admin", "admin");
  makeUser("mia");
  db.prepare("INSERT OR REPLACE INTO storage_roots (id, name, path, created_by) VALUES ('sr1', 'test', ?, 'admin')").run(fs.realpathSync(base));
  db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(thumbnailPathSettingKey, path.join(base, "thumbs"));
  makeLibrary("mine", { createdBy: "mia", type: "gallery" });
  db.prepare("UPDATE libraries SET source_path = ?, personal_user_id = 'mia', owner_id = 'mia', owner_type = 'user' WHERE id = 'mine'").run(root);
  addSyncNetwork("192.168.1.0/24", "Tablet Wi-Fi", "admin");
  const phone = addPhone({ id: "mia" }, "Mia's tablet", null);
  token = phone.raw;
  deviceId = phone.id;
  booted = await bootApp({ csrf: true, plugins: [authPlugin, photoSyncDavPlugin, photoSyncRoutesPlugin] });
  app = booted.app;
});

afterEach(async () => {
  vi.restoreAllMocks();
  setFreeSpaceProbeForTests(null);
  await app.close();
  fs.rmSync(base, { recursive: true, force: true });
});

const status = () => phoneStatuses([{ id: deviceId, last_seen_at: null, created_at: new Date().toISOString() }]).get(deviceId)!;

describe("administrator backup health", () => {
  it("does not let an orphaned library override the current library of a reissued account", async () => {
    await send("current.jpg", await jpeg(5));
    makeLibrary("orphan", { createdBy: "mia", type: "gallery" });
    db.prepare("UPDATE libraries SET personal_user_id = 'mia', personal_orphaned_at = ? WHERE id = 'orphan'").run(new Date().toISOString());
    const admin = booted.as(await booted.signIn("admin"));
    const read = async () => (await admin.get("/api/photo-sync/health")).json();
    expect((await read()).members).toContainEqual(expect.objectContaining({ id: "mia", state: "ok", lastSuccessful: expect.any(String), phones: [expect.objectContaining({ id: deviceId })] }));
    db.prepare("UPDATE libraries SET personal_orphaned_at = ? WHERE id = 'mine'").run(new Date().toISOString());
    expect((await read()).members).toContainEqual(expect.objectContaining({ id: "mia", state: "no_library", library: null, lastSuccessful: null, phones: [] }));
  });

  it("requires administrator access, including when previewing another user", async () => {
    expect((await booted.as().get("/api/photo-sync/health")).statusCode).toBe(401);
    expect((await booted.as(await booted.signIn("mia")).get("/api/photo-sync/health")).statusCode).toBe(403);
    const cookie = await booted.signIn("admin");
    const preview = await booted.as(cookie).post("/api/preview", { userId: "mia" });
    expect((await booted.as(`${cookie}; ${cookiesFrom(preview)}`).get("/api/photo-sync/health")).statusCode).toBe(403);
  });

  it("shows contact and verified success separately, without private transfer data", async () => {
    const admin = booted.as(await booted.signIn("admin"));
    const read = async () => (await admin.get("/api/photo-sync/health")).json();
    await dav("PROPFIND", "/dav/", { headers: { depth: "0" } });
    let member = (await read()).members.find((m: { id: string }) => m.id === "mia");
    expect(member).toMatchObject({ state: "waiting", lastSuccessful: null, lastContact: expect.any(String) });
    const photo = await jpeg(1);
    await send("private-photo.jpg", photo);
    await send("private-photo.jpg", photo);
    await dav("PUT", "/dav/Tab/private-raw.dng", { payload: Buffer.from("raw") });
    member = (await read()).members.find((m: { id: string }) => m.id === "mia");
    expect(member).toMatchObject({ state: "ok", lastSuccessful: expect.any(String), library: { usedBytes: photo.length }, phones: [{ problem: null, lastSuccessful: expect.any(String), network: "Tablet Wi-Fi" }] });
    expect(Object.keys(member).sort()).toEqual(["id", "lastContact", "lastSuccessful", "library", "name", "phones", "state"]);
    expect(Object.keys(member.phones[0]).sort()).toEqual(["id", "label", "lastContact", "lastSuccessful", "network", "problem", "stale"]);
    expect(JSON.stringify(member)).not.toMatch(/private-photo|private-raw|dng|"files"|"daily"|"recent"|"stored"|sha256/);
    setFreeSpaceProbeForTests(() => 0);
    await send("another.jpg", await jpeg(2));
    member = (await read()).members.find((m: { id: string }) => m.id === "mia");
    expect(member).toMatchObject({ state: "attention", phones: [{ problem: { code: "disk_full", current: true } }] });
  });

  it("includes users without setup, disabled accounts, quiet phones, quota warnings and backup off", async () => {
    makeUser("disabled");
    makeUser("removed");
    db.prepare("UPDATE users SET is_active = 0 WHERE id = 'disabled'").run();
    db.prepare("UPDATE users SET deleted_at = ? WHERE id = 'removed'").run(new Date().toISOString());
    const admin = booted.as(await booted.signIn("admin"));
    const read = async () => (await admin.get("/api/photo-sync/health")).json();
    let data = await read();
    expect(data.members).toContainEqual(expect.objectContaining({ id: "admin", state: "no_library", phones: [], library: null }));
    expect(data.members).toContainEqual(expect.objectContaining({ id: "disabled", state: "disabled" }));
    expect(data.members.some((m: { id: string }) => m.id === "removed")).toBe(false);
    db.prepare("UPDATE api_tokens SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(deviceId);
    expect((await read()).members).toContainEqual(expect.objectContaining({ id: "mia", state: "attention", phones: [expect.objectContaining({ stale: true })] }));
    const photo = await jpeg(3);
    await send("photo.jpg", photo);
    savePersonalSettings({ ...getPersonalSettings(), sizeLimitGB: (photo.length / .95) / 1024 ** 3 }, "admin");
    expect((await read()).members).toContainEqual(expect.objectContaining({ id: "mia", state: "attention", library: expect.objectContaining({ nearLimit: true }) }));
    db.prepare("DELETE FROM sync_networks").run();
    data = await read();
    expect(data.enabled).toBe(false);
    expect(data.members).toContainEqual(expect.objectContaining({ id: "mia", state: "off" }));
  });

  it("excludes revoked phones and does not reuse a previous owner's successful transfers", async () => {
    await send("photo.jpg", await jpeg(4));
    const admin = booted.as(await booted.signIn("admin"));
    const read = async () => (await admin.get("/api/photo-sync/health")).json();
    db.prepare("UPDATE api_tokens SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), deviceId);
    expect((await read()).members).toContainEqual(expect.objectContaining({ id: "mia", state: "no_phones", lastSuccessful: null, phones: [] }));
    db.prepare("UPDATE api_tokens SET revoked_at = NULL WHERE id = ?").run(deviceId);
    db.prepare("UPDATE libraries SET personal_user_id = 'admin' WHERE id = 'mine'").run();
    const data = await read();
    expect(data.members).toContainEqual(expect.objectContaining({ id: "mia", state: "no_library", lastSuccessful: null, phones: [] }));
    expect(data.members).toContainEqual(expect.objectContaining({ id: "admin", state: "no_phones", lastSuccessful: null, phones: [] }));
  });
});

describe("private backup activity", () => {
  const identity = () => ({ deviceId, label: "Mia's tablet", libraryId: "mine", user: db.prepare("SELECT * FROM users WHERE id = 'mia'").get() as User });
  const view = (extra: Partial<Parameters<typeof backupActivity>[2]> = {}) => backupActivity("mia", "mine", { days: 30, page: 1, ...extra });

  it("records attempts independently of receipts, and distinguishes contact from success", async () => {
    const me = booted.as(await booted.signIn("mia"));
    await dav("PROPFIND", "/dav/", { headers: { depth: "0" } });
    let data = (await me.get("/api/profile/backup-activity")).json();
    expect(data.lastContact).toEqual(expect.any(String));
    expect(data.lastSuccessful).toBeNull();
    expect(data.startedAt).toBeNull();
    expect(data.daily).toHaveLength(30);

    const photo = await jpeg(1);
    expect((await send("private-name.jpg", photo)).statusCode).toBe(201);
    expect((await send("private-name.jpg", photo)).statusCode).toBe(204);
    expect((await send("copy.jpg", photo)).statusCode).toBe(201);
    expect((await dav("PUT", "/dav/Tab/secret.dng", { payload: Buffer.from("raw") })).statusCode).toBe(415);
    data = (await me.get("/api/profile/backup-activity")).json();
    expect(data.day).toEqual({ stored: { files: 1, bytes: photo.length }, present: { files: 2, bytes: photo.length * 2 }, failed: 1, suppressed: 0 });
    expect(data.total).toBe(4);
    expect(data.lastSuccessful).toEqual(expect.any(String));
    expect(data.library.usedBytes).toBe(photo.length);
    expect(data.recent[0]).toMatchObject({ outcome: "failed", bytes: 0, problem: "type" });
    expect(JSON.stringify(data)).not.toMatch(/private-name|secret|copy\.jpg|sha256|client_path/);
    // Replacing a receipt does not rewrite history.
    const other = await jpeg(2);
    await send("private-name.jpg", other);
    expect(view().day.stored).toEqual({ files: 2, bytes: photo.length + other.length });
    expect(view().problems).toEqual([]);
    expect(view().day.failed).toBe(1);
  });

  it("does not turn a deliberately deleted file into a successful transfer", async () => {
    const photo = await jpeg(3);
    await send("deleted.jpg", photo);
    const previous = view().lastSuccessful;
    db.prepare("UPDATE photo_sync_files SET intentionally_deleted_at = '2026-01-01T00:00:00.000Z'").run();
    expect((await send("deleted.jpg", photo)).statusCode).toBe(204);
    expect(view().lastSuccessful).toBe(previous);
    expect(view().day).toMatchObject({ stored: { files: 1 }, present: { files: 0 }, suppressed: 1 });
    expect(view().recent[0].outcome).toBe("suppressed");
  });

  it("uses UTC calendar buckets and a separate rolling 24-hour window", () => {
    const now = Date.parse("2027-03-10T12:00:00.000Z");
    const clock = vi.spyOn(Date, "now");
    for (const [at, outcome] of [
      ["2027-03-03T23:59:59.999Z", "stored"],
      ["2027-03-04T00:00:00.000Z", "stored"],
      ["2027-03-09T11:59:59.999Z", "stored"],
      ["2027-03-09T12:00:00.000Z", "present"],
      ["2027-03-10T12:00:00.000Z", "failed"]
    ] as const) {
      clock.mockReturnValue(Date.parse(at));
      recordPhoneActivity(identity(), outcome, outcome === "failed" ? 0 : 100, outcome === "failed" ? "incomplete" : null);
    }
    clock.mockReturnValue(now);
    const data = view({ days: 7, result: "failed" });
    expect(data.daily).toHaveLength(7);
    expect(data.daily[0]).toMatchObject({ day: "2027-03-04", stored: { files: 1, bytes: 100 } });
    expect(data.daily[1]).toMatchObject({ stored: { files: 0 }, present: { files: 0 }, failed: 0 });
    expect(data.day).toMatchObject({ stored: { files: 0 }, present: { files: 1 }, failed: 1 });
    expect(data.recent).toHaveLength(1);
    expect(data.lastSuccessful).toBe("2027-03-09T12:00:00.000Z");
  });

  it("retains the last success when events expire, and prunes old history on a later transfer", () => {
    const now = Date.parse("2027-06-10T12:00:00.000Z");
    const old = now - 91 * 86_400_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(old);
    recordPhoneActivity(identity(), "stored", 100);
    clock.mockReturnValue(now);
    expect(view({ days: 90 }).total).toBe(0);
    recordPhoneActivity(identity(), "failed", 0, "disk_full");
    expect(db.prepare("SELECT COUNT(*) AS n FROM photo_sync_activity").get()).toEqual({ n: 1 });
    expect(view({ days: 90 })).toMatchObject({ startedAt: new Date(old).toISOString(), lastSuccessful: new Date(old).toISOString(), total: 1 });
  });

  it("filters and pages phone history, including revoked phones", async () => {
    const second = addPhone({ id: "mia" }, "Old phone", null);
    for (let i = 0; i < 23; i++) recordPhoneActivity(identity(), "stored", i);
    recordPhoneActivity({ ...identity(), deviceId: second.id }, "present", 400);
    db.prepare("UPDATE api_tokens SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), second.id);
    const data = view({ phone: deviceId, page: 99 });
    expect(data).toMatchObject({ total: 23, page: 2, totalPages: 2 });
    expect(data.recent).toHaveLength(3);
    expect(data.recent.map((row) => row.bytes)).toEqual([2, 1, 0]);
    const me = booted.as(await booted.signIn("mia"));
    const revoked = await me.get(`/api/profile/backup-activity?phone=${second.id}&days=7`);
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json()).toMatchObject({ total: 1, problems: [], day: { stored: { files: 0 }, present: { files: 1 } } });
    expect(revoked.json().phones).toContainEqual({ id: second.id, label: "Old phone", revoked: true });
  });

  it("denies anonymous, foreign-phone and administrator-preview access and validates filters", async () => {
    recordPhoneActivity(identity(), "stored", 100);
    expect((await booted.as().get("/api/profile/backup-activity")).statusCode).toBe(401);
    const me = booted.as(await booted.signIn("mia"));
    for (const query of ["days=1", "days=7.5", "page=0", "page=1.2", "result=unknown", "userId=admin"]) {
      expect((await me.get(`/api/profile/backup-activity?${query}`)).statusCode, query).toBe(400);
    }
    makeUser("other");
    makeLibrary("other-lib", { createdBy: "other", type: "gallery" });
    db.prepare("UPDATE libraries SET personal_user_id = 'other' WHERE id = 'other-lib'").run();
    const other = addPhone({ id: "other" }, "Other phone", null);
    expect((await me.get(`/api/profile/backup-activity?phone=${other.id}`)).statusCode).toBe(404);
    const otherSession = booted.as(await booted.signIn("other"));
    expect((await otherSession.get("/api/profile/backup-activity")).json().total).toBe(0);
    expect((await otherSession.get(`/api/profile/backup-activity?phone=${deviceId}`)).statusCode).toBe(404);
    const cookie = await booted.signIn("admin");
    const admin = booted.as(cookie);
    expect((await admin.get("/api/profile/backup-activity")).statusCode).toBe(404);
    const preview = await admin.post("/api/preview", { userId: "mia" });
    expect(preview.statusCode).toBe(200);
    expect((await booted.as(`${cookie}; ${cookiesFrom(preview)}`).get("/api/profile/backup-activity")).statusCode).toBe(403);
    // Reassigning a library cannot expose the former owner's activity.
    db.prepare("UPDATE libraries SET personal_user_id = NULL WHERE id = 'other-lib'").run();
    db.prepare("UPDATE libraries SET personal_user_id = 'other' WHERE id = 'mine'").run();
    expect((await otherSession.get("/api/profile/backup-activity")).json()).toMatchObject({ total: 0, lastSuccessful: null, startedAt: null, phones: [] });
  });

  it("does not fail a stored upload if recording analytics fails", async () => {
    db.exec("CREATE TRIGGER reject_activity BEFORE INSERT ON photo_sync_activity BEGIN SELECT RAISE(ABORT, 'test failure'); END");
    try {
      expect((await send("saved.jpg", await jpeg(4))).statusCode).toBe(201);
      expect(view().total).toBe(0);
      expect(view().library.usedBytes).toBeGreaterThan(0);
    } finally { db.exec("DROP TRIGGER reject_activity"); }
  });
});

describe("a phone's status", () => {
  it("counts what arrived, today and in all, and not the repeats", async () => {
    const a = await jpeg(1);
    const b = await jpeg(2);
    expect((await send("a.jpg", a)).statusCode).toBe(201);
    expect((await send("b.jpg", b)).statusCode).toBe(201);
    expect((await send("a.jpg", a)).statusCode).toBe(204);
    // An old record falls out of the last 24 hours but stays in the total.
    db.prepare("UPDATE photo_sync_files SET received_at = '2026-01-01T00:00:00.000Z' WHERE client_path = '/Tab/b.jpg'").run();
    const s = status();
    expect(s.total).toEqual({ files: 2, bytes: a.length + b.length });
    expect(s.day).toEqual({ files: 1, bytes: a.length });
    expect(s.lastReceived).not.toBe("2026-01-01T00:00:00.000Z");
    expect(s.problem).toBeNull();
  });

  it("does not count repeated MKCOLs or a 204 as problems", async () => {
    const a = await jpeg(1);
    await send("a.jpg", a);
    for (let i = 0; i < 3; i++) expect((await dav("MKCOL", "/dav/Tab/")).statusCode).toBe(405);
    expect((await send("a.jpg", a)).statusCode).toBe(204);
    expect(status().problem).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM photo_sync_device_status").get()).toEqual({ n: 0 });
  });

  it("keeps the last problem: the type, never the file name", async () => {
    const res = await dav("PUT", "/dav/Tab/IMG_0001_secret.dng", { payload: Buffer.from("raw") });
    expect(res.statusCode).toBe(415);
    const s = status();
    expect(s.problem).toEqual({ code: "type", detail: ".dng", at: expect.any(String), current: true });
    expect(JSON.stringify(db.prepare("SELECT * FROM photo_sync_device_status").all())).not.toContain("secret");
    // Not a device-level problem: the admin's log hears nothing of it.
    expect(activity("photo_sync.%").filter((row) => !["photo_sync.phone_added", "photo_sync.connected"].includes(row.event))).toEqual([]);
  });

  it("records a full disk, and logs it once for the admin with the phone as the target", async () => {
    setFreeSpaceProbeForTests(() => 0);
    for (let i = 0; i < 3; i++) expect((await send(`p${i}_holiday.jpg`, await jpeg(i + 1))).statusCode).toBe(507);
    expect(status().problem?.code).toBe("disk_full");
    const logged = activity("photo_sync.failed");
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ target_type: "photo_sync_device", target_id: deviceId });
    expect(logged[0]!.detail).not.toContain("holiday");
  });

  it("records a refusal from outside the networks against the phone, without counting it as contact", async () => {
    const res = await dav("PROPFIND", "/dav/", { ip: "10.9.9.9", headers: { depth: "0" } });
    expect(res.statusCode).toBe(403);
    expect(status().problem).toEqual({ code: "not_listed", detail: "10.9.9.9", at: expect.any(String), current: true });
    const row = db.prepare("SELECT last_seen_at FROM api_tokens WHERE id = ?").get(deviceId) as { last_seen_at: string | null };
    expect(row.last_seen_at).toBeNull();
    expect(activity("photo_sync.refused")).toHaveLength(1);
  });

  it("writes the same problem at most once a minute", async () => {
    for (let i = 0; i < 5; i++) await dav("PROPFIND", "/dav/", { ip: "10.9.9.9", headers: { depth: "0" } });
    const first = status().problem!.at;
    db.prepare("UPDATE photo_sync_device_status SET last_error_at = '2026-01-01T00:00:00.000Z'").run();
    await dav("PROPFIND", "/dav/", { ip: "10.9.9.9", headers: { depth: "0" } });
    expect(status().problem!.at).toBe("2026-01-01T00:00:00.000Z");
    expect(first).not.toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("who sees it", () => {
  it("shows the owner everything on their Phones list", async () => {
    await send("a.jpg", await jpeg(1));
    await dav("PUT", "/dav/Tab/x.dng", { payload: Buffer.from("raw") });
    const res = await booted.as(await booted.signIn("mia")).get("/api/profile/phones");
    const phone = res.json().phones[0];
    expect(phone.status.total.files).toBe(1);
    expect(phone.status.lastContact).toEqual(expect.any(String));
    expect(phone.status.problem.code).toBe("type");
  });

  it("shows an admin the phone, the library's size and device-level problems only", async () => {
    const photo = await jpeg(1);
    await send("a.jpg", photo);
    await dav("PUT", "/dav/Tab/x.dng", { payload: Buffer.from("raw") });
    const admin = booted.as(await booted.signIn("admin"));
    expect((await booted.as(await booted.signIn("mia")).get("/api/photo-sync/members/mia")).statusCode).toBe(403);

    let view = (await admin.get("/api/photo-sync/members/mia")).json();
    expect(view.library.sizeBytes).toBe(photo.length);
    expect(view.phones).toEqual([{ id: deviceId, label: "Mia's tablet", createdAt: expect.any(String), lastSeen: expect.any(String), problem: null, stale: false, links: [] }]);
    expect(JSON.stringify(view)).not.toMatch(/a\.jpg|Tab\/|files/);

    await dav("PROPFIND", "/dav/", { ip: "10.9.9.9", headers: { depth: "0" } });
    view = (await admin.get("/api/photo-sync/members/mia")).json();
    expect(view.phones[0].problem.code).toBe("not_listed");

    expect(personalLibrariesForAdmin()[0]).toMatchObject({ ownerId: "mia", phones: 1, sizeBytes: photo.length });

    const revoked = await admin.delete(`/api/photo-sync/members/mia/phones/${deviceId}`);
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().phones).toEqual([]);
    expect((await dav("PROPFIND", "/dav/", { headers: { depth: "0" } })).statusCode).toBe(401);
    expect(activity("photo_sync.phone_revoked")[0]!.detail).toContain("for a member");
    expect(personalLibrariesForAdmin()[0]!.phones).toBe(0);
  });
});

// Phase 5: the history in Logs, the end of a problem, out-of-touch phones, a library
// near its limit, and the admin's Security › Phone sync.
describe("phase 5: what happened and what is wrong now", () => {
  const VPN_IP = "192.168.12.2";

  it("ends a network refusal with the next contact, and says so in the log", async () => {
    await dav("PROPFIND", "/dav/", { ip: VPN_IP, headers: { depth: "0" } });
    expect(status().problem).toMatchObject({ code: "not_listed", detail: VPN_IP, current: true });
    addSyncNetwork("192.168.12.0/24", "VPN", "admin");
    expect((await dav("PROPFIND", "/dav/", { ip: VPN_IP, headers: { depth: "0" } })).statusCode).toBe(207);
    expect(status().problem).toMatchObject({ code: "not_listed", current: false });
    expect(activity("photo_sync.recovered")).toEqual([expect.objectContaining({ target_id: deviceId, detail: 'Phone "Mia\'s tablet" is backing up again.' })]);
    // Another request changes nothing more.
    await dav("PROPFIND", "/dav/", { ip: VPN_IP, headers: { depth: "0" } });
    expect(activity("photo_sync.recovered")).toHaveLength(1);
  });

  it("ends a file problem only when a file goes through, a repeat included", async () => {
    setFreeSpaceProbeForTests(() => 0);
    const photo = await jpeg(1);
    expect((await send("a.jpg", photo)).statusCode).toBe(507);
    setFreeSpaceProbeForTests(null);
    await dav("PROPFIND", "/dav/", { headers: { depth: "0" } });
    expect(status().problem).toMatchObject({ code: "disk_full", current: true });
    expect((await send("a.jpg", photo)).statusCode).toBe(201);
    expect(status().problem).toMatchObject({ code: "disk_full", current: false });
    expect(activity("photo_sync.recovered")).toHaveLength(1);
    // The same problem again is a new story: logged again, current again.
    setFreeSpaceProbeForTests(() => 0);
    expect((await send("b.jpg", await jpeg(2))).statusCode).toBe(507);
    expect(status().problem).toMatchObject({ code: "disk_full", current: true });
    expect(activity("photo_sync.failed")).toHaveLength(2);
  });

  it("logs a first contact and a move to another phone-sync network, not every request", async () => {
    addSyncNetwork("192.168.12.0/24", "UniFi VPN", "admin");
    await dav("PROPFIND", "/dav/", { headers: { depth: "0" } });
    await dav("PROPFIND", "/dav/", { headers: { depth: "0" } });
    await dav("PROPFIND", "/dav/", { ip: "192.168.1.40", headers: { depth: "0" } });
    await dav("PROPFIND", "/dav/", { ip: VPN_IP, headers: { depth: "0" } });
    expect(activity("photo_sync.connected").map((row) => row.detail)).toEqual([
      'Phone "Mia\'s tablet" made its first contact, from Tablet Wi-Fi (192.168.1.36).',
      'Phone "Mia\'s tablet" now connects from UniFi VPN (192.168.12.2).'
    ]);
  });

  it("logs a refused password from inside a network — a revoked phone by name, once an hour — but not a missing one", async () => {
    const admin = booted.as(await booted.signIn("admin"));
    await admin.delete(`/api/photo-sync/members/mia/phones/${deviceId}`);
    for (let i = 0; i < 3; i++) expect((await dav("PROPFIND", "/dav/", { headers: { depth: "0" } })).statusCode).toBe(401);
    const unknown = `Basic ${Buffer.from("x:isp_photo-sync_nothing").toString("base64")}`;
    expect((await dav("PROPFIND", "/dav/", { headers: { depth: "0", authorization: unknown } })).statusCode).toBe(401);
    expect((await app.inject({ method: "PROPFIND" as InjectOptions["method"], url: "/dav/", remoteAddress: PHONE_IP })).statusCode).toBe(401);
    const refused = activity("photo_sync.refused");
    expect(refused).toEqual([
      expect.objectContaining({ target_id: deviceId, detail: expect.stringContaining("its password was revoked") }),
      expect.objectContaining({ target_id: null, detail: "A phone was refused: its password matches no phone." })
    ]);
  });

  it("calls a phone stale after a week without contact", () => {
    const now = Date.parse("2026-11-20T00:00:00.000Z");
    const day = 86_400_000;
    expect(isPhoneStale({ last_seen_at: new Date(now - (STALE_DAYS - 1) * day).toISOString(), created_at: "2026-01-01T00:00:00.000Z" }, now)).toBe(false);
    expect(isPhoneStale({ last_seen_at: new Date(now - STALE_DAYS * day).toISOString(), created_at: "2026-01-01T00:00:00.000Z" }, now)).toBe(true);
    // Never seen: counted from when it was added.
    expect(isPhoneStale({ last_seen_at: null, created_at: new Date(now - day).toISOString() }, now)).toBe(false);
    expect(isPhoneStale({ last_seen_at: null, created_at: new Date(now - 8 * day).toISOString() }, now)).toBe(true);
  });

  it("warns the owner before the size limit, on the Phones view", async () => {
    const photo = await jpeg(1);
    await send("a.jpg", photo);
    const me = booted.as(await booted.signIn("mia"));
    expect((await me.get("/api/profile/phones")).json().usage).toBeNull();
    savePersonalSettings({ ...getPersonalSettings(), sizeLimitGB: (photo.length / 0.95) / 1024 ** 3 }, "admin");
    expect((await me.get("/api/profile/phones")).json().usage).toMatchObject({ usedBytes: photo.length, nearLimit: true, atLimit: false });
    savePersonalSettings({ ...getPersonalSettings(), sizeLimitGB: (photo.length * 2) / 1024 ** 3 }, "admin");
    expect((await me.get("/api/profile/phones")).json().usage).toMatchObject({ nearLimit: false, atLimit: false });
  });

  it("gives the admin every phone on Security › Phone sync, with the fix for an address on no list", async () => {
    expect((await booted.as(await booted.signIn("mia")).get("/api/photo-sync/phones")).statusCode).toBe(403);
    await send("a.jpg", await jpeg(1));
    await dav("PUT", "/dav/Tab/x.dng", { payload: Buffer.from("raw") });
    const admin = booted.as(await booted.signIn("admin"));
    let view = (await admin.get("/api/photo-sync/phones")).json();
    expect(view.networks).toHaveLength(1);
    expect(view.phones).toEqual([expect.objectContaining({
      id: deviceId, label: "Mia's tablet", member: { id: "mia", name: expect.any(String) }, lastIp: PHONE_IP,
      network: "Tablet Wi-Fi", problem: null, stale: false, nearLimit: false, suggestedRange: null
    })]);
    // The privacy line: no counts, no files, no file types.
    expect(JSON.stringify(view)).not.toMatch(/a\.jpg|\.dng|Tab\/|"files"|"total"/);

    await dav("PROPFIND", "/dav/", { ip: VPN_IP, headers: { depth: "0" } });
    view = (await admin.get("/api/photo-sync/phones")).json();
    expect(view.phones[0]).toMatchObject({ problem: { code: "not_listed", detail: VPN_IP, current: true }, suggestedRange: "192.168.12.0/24" });
    expect((await admin.post("/api/photo-sync/networks", { cidr: "192.168.12.0/24", label: "VPN" })).statusCode).toBe(201);
    view = (await admin.get("/api/photo-sync/phones")).json();
    expect(view.phones[0].suggestedRange).toBeNull();
  });

  it("files a Live Photo's clip beside its still, even when its date falls on the next day", async () => {
    const photo = await jpeg(5);
    const day1 = String(Date.parse("2026-11-05T23:59:59Z") / 1000);
    const day2 = String(Date.parse("2026-11-06T00:00:01Z") / 1000);
    await dav("MKCOL", "/dav/Tab/");
    expect((await dav("PUT", "/dav/Tab/IMG_0100.JPG", { headers: { "content-type": "image/jpeg", "x-oc-mtime": day1 }, payload: photo })).statusCode).toBe(201);
    const movPath = path.join(base, "clip.mov");
    execFileSync((ffmpegStatic as unknown as string | null) || "ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "testsrc=size=64x48:rate=10:duration=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mov", "-y", movPath
    ]);
    const res = await dav("PUT", "/dav/Tab/IMG_0100.MOV", { headers: { "content-type": "video/quicktime", "x-oc-mtime": day2 }, payload: fs.readFileSync(movPath) });
    expect(res.statusCode).toBe(201);
    const items = db.prepare(`
      SELECT li.folder_path, gd.motion_relative_path FROM library_items li JOIN gallery_details gd ON gd.item_id = li.id
      WHERE li.library_id = 'mine' AND li.deleted_at IS NULL
    `).all() as { folder_path: string; motion_relative_path: string | null }[];
    expect(items).toEqual([{
      folder_path: expect.stringMatching(/2026-11-05[/]IMG_0100[.]JPG$/),
      motion_relative_path: expect.stringMatching(/2026-11-05[/]IMG_0100[.]MOV$/)
    }]);
  });
});
