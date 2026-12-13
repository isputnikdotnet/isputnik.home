// Admin alerts A3 (docs/admin-alerts-plan.md): the settings (System Settings ›
// Alerts), muting a kind, the daily email summary, the release check.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("../src/core/mail.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/core/mail.js")>();
  return { ...actual, isMailConfigured: () => true, sendMail: vi.fn(async (mail: { to: string; subject: string; text: string }) => { sent.push(mail); }) };
});

import type { FastifyInstance } from "fastify";
import { db } from "../src/db.js";
import { ALERT_KINDS, alertSettings, alertsPlugin, listAlerts, raiseAlert, type AdminAlert } from "../src/core/alerts.js";
import { digestLine, maybeSendAlertDigest } from "../src/modules/diagnostics/alert-digest.js";
import { checkForRelease, compareVersions, setReleaseFetcher } from "../src/modules/diagnostics/release-check.js";
import { registerSensitiveAlertView } from "../src/modules/library/sensitive-alerts.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { makeUser, resetDb } from "./helpers/seed.js";

let booted: BootedApp;
let app: FastifyInstance;

beforeEach(async () => {
  resetDb();
  sent.length = 0;
  makeUser("admin", "admin");
  makeUser("boss", "admin");
  makeUser("mum");
  db.prepare("UPDATE users SET email = id || '@example.test'").run();
  registerSensitiveAlertView();
  booted = await bootApp({ plugins: [alertsPlugin] });
  app = booted.app;
});

afterEach(async () => {
  setReleaseFetcher(null);
  await app.close();
});

const put = async (who: string, body: unknown) =>
  app.inject({ method: "PUT", url: "/api/admin/alerts/settings", headers: (await booted.session(who)).headers, payload: body as object });

describe("the settings", () => {
  it("start with the summary off and the release check on, and are for admins only", async () => {
    const response = await app.inject({ method: "GET", url: "/api/admin/alerts/settings", headers: (await booted.session("admin")).headers });
    expect(response.json().settings).toEqual({ digest: false, digestTime: "08:00", releaseCheck: true, muted: [] });
    expect((await put("mum", { digest: true, digestTime: "07:30", releaseCheck: true, muted: [] })).statusCode).toBe(403);
    expect((await put("admin", { digest: true, digestTime: "7:30", releaseCheck: true, muted: [] })).statusCode).toBe(400);
  });

  it("muting a kind clears what is open of it and raises no more", async () => {
    raiseAlert("folderSlow", "books", { level: "warning", params: { library: "Books" } });
    const response = await put("admin", { digest: false, digestTime: "08:00", releaseCheck: true, muted: ["folderSlow"] });
    expect(response.statusCode).toBe(200);
    expect(listAlerts()[0].state).toBe("cleared");
    expect(raiseAlert("folderSlow", "books", { level: "warning" })).toBeNull();
    expect(listAlerts()[0].state).toBe("cleared");
  });
});

describe("the daily summary", () => {
  it("goes once a day, after its time, to each admin with something open — none when off", async () => {
    raiseAlert("noBackup", "home", { level: "warning" });
    raiseAlert("diskLow", "/data", { level: "critical", params: { mount: "/data", freeBytes: 2 * 1024 ** 3, totalBytes: 100 * 1024 ** 3 } });
    const morning = new Date(2026, 11, 14, 9, 0);
    expect(await maybeSendAlertDigest(morning)).toBe(false); // off
    await put("admin", { digest: true, digestTime: "08:30", releaseCheck: true, muted: [] });
    expect(await maybeSendAlertDigest(new Date(2026, 11, 14, 8, 20))).toBe(false); // too early
    expect(await maybeSendAlertDigest(morning)).toBe(true);
    expect(sent.map((mail) => mail.to).sort()).toEqual(["admin@example.test", "boss@example.test"]);
    expect(sent[0].subject).toBe("[iSputnik] 2 open alerts");
    // Critical first.
    expect(sent[0].text.indexOf("/data is nearly full: 2.0 GB free of 100.0 GB")).toBeLessThan(sent[0].text.indexOf("No backup has been made yet"));
    expect(await maybeSendAlertDigest(new Date(2026, 11, 14, 18, 0))).toBe(false); // already today
  });

  it("names only the libraries an admin may open, and skips an admin with nothing open", async () => {
    await put("admin", { digest: true, digestTime: "08:00", releaseCheck: true, muted: [] });
    raiseAlert("sensitiveFound", "outstanding", {
      level: "info",
      params: { libraries: { NOBODYS: { documentCount: 1, photoCount: 0, documents: { identity: 1 }, photos: {}, fresh: 1 } } }
    });
    await maybeSendAlertDigest(new Date(2026, 11, 15, 9, 0));
    expect(sent).toEqual([]);
  });

  it("has an English line for every kind", () => {
    for (const kind of ALERT_KINDS) {
      const line = digestLine({ kind, params: {}, level: "info" } as unknown as AdminAlert);
      expect(line, kind).toMatch(/\S/);
    }
  });
});

describe("the release check", () => {
  it("compares versions part by part", () => {
    expect(compareVersions("4.114.0", "4.113.9")).toBe(1);
    expect(compareVersions("v4.9.0", "4.10.0")).toBe(-1);
    expect(compareVersions("4.113.0", "4.113.0-beta")).toBe(0);
  });

  it("raises an Info alert for a newer release, clears it when current, and when turned off", async () => {
    setReleaseFetcher(async () => ({ tag: "v4.200.0", url: "https://example.test/r" }));
    expect(await checkForRelease("4.113.0")).toBe("newer");
    expect(listAlerts()[0]).toMatchObject({ kind: "newRelease", level: "info", state: "open", params: { version: "4.200.0", running: "4.113.0" } });
    expect(await checkForRelease("4.200.0")).toBe("current");
    expect(listAlerts()[0].state).toBe("cleared");

    expect(await checkForRelease("4.113.0")).toBe("newer");
    await put("admin", { ...alertSettings(), releaseCheck: false });
    expect(await checkForRelease("4.113.0")).toBe("off");
    expect(listAlerts()[0].state).toBe("cleared");
  });

  it("leaves things as they are when GitHub does not answer", async () => {
    setReleaseFetcher(async () => { throw new Error("offline"); });
    expect(await checkForRelease("4.113.0")).toBe("unknown");
    expect(listAlerts()).toEqual([]);
  });
});
