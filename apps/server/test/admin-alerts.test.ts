// Admin alerts (docs/admin-alerts-plan.md, A1): one row per thing with its
// repeats counted, reopened rather than duplicated, cleared when the thing is
// fine; filed by the security events and by the health sweep; listed and
// dismissed by admins only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { alertsPlugin, clearAlert, listAlerts, openAlertCounts, pruneAlerts, raiseAlert } from "../src/core/alerts.js";
import { alertIpAutoBlocked, alertMfaDisabled, alertNewAdmin } from "../src/core/security-alerts.js";
import { sweepHealth } from "../src/modules/diagnostics/health-sweep.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

let booted: BootedApp;
let app: FastifyInstance;
let dir: string;
const noContainers = () => ({ upstream: "", secret: "", source: "none" as const, urlSource: "none" as const });

beforeEach(async () => {
  resetDb();
  db.prepare("DELETE FROM admin_alerts").run();
  db.prepare("DELETE FROM activity_logs").run();
  makeUser("admin", "admin");
  makeUser("mum");
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "admin-alerts-")));
  booted = await bootApp({ plugins: [alertsPlugin] });
  app = booted.app;
});

afterEach(async () => {
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const get = async (who: string, url: string) => app.inject({ method: "GET", url, headers: (await booted.session(who)).headers });

describe("raising and clearing", () => {
  it("counts repeats on one alert, lets its level only rise, and reopens the same row", () => {
    const first = raiseAlert("ipBlocked", "recent", { level: "info", params: { ips: ["1.1.1.1"] } })!;
    raiseAlert("ipBlocked", "recent", { level: "critical", params: { ips: ["2.2.2.2"] } });
    raiseAlert("ipBlocked", "recent", { level: "info", params: { ips: ["3.3.3.3"] } });
    let [alert] = listAlerts();
    expect(alert).toMatchObject({ id: first.id, count: 3, level: "critical", state: "open", params: { ips: ["3.3.3.3"] } });

    expect(clearAlert("ipBlocked", "recent")).toBe(true);
    expect(openAlertCounts()).toEqual({ critical: 0, warning: 0, info: 0 });
    raiseAlert("ipBlocked", "recent", { level: "info" });
    [alert] = listAlerts();
    expect(alert).toMatchObject({ id: first.id, count: 1, level: "info", state: "open" });
  });

  it("forgets what has been closed a month, and anything three months old", () => {
    raiseAlert("noBackup", "home", { level: "warning" });
    clearAlert("noBackup", "home");
    expect(pruneAlerts(new Date(Date.now() + 29 * 86400_000))).toBe(0);
    expect(pruneAlerts(new Date(Date.now() + 31 * 86400_000))).toBe(1);
    raiseAlert("backupOld", "home", { level: "warning" });
    expect(pruneAlerts(new Date(Date.now() + 91 * 86400_000))).toBe(1);
  });
});

describe("the security events", () => {
  it("roll every automatic block into one alert, critical once sign-ins were tried", () => {
    alertIpAutoBlocked("203.0.113.1", { description: "scanner", counts: { signin: 0, probe: 20, token: 0, total: 20 } });
    expect(listAlerts()[0]).toMatchObject({ kind: "ipBlocked", level: "info", count: 1 });
    alertIpAutoBlocked("203.0.113.2", { description: "guesses", counts: { signin: 6, probe: 0, token: 0, total: 6 } });
    expect(listAlerts()).toHaveLength(1);
    expect(listAlerts()[0]).toMatchObject({ level: "critical", count: 2, params: { ips: ["203.0.113.2", "203.0.113.1"], signIns: 6 } });
  });

  it("make a new admin critical, and two-factor turned off critical only for an admin", () => {
    alertNewAdmin("new@example.test", "setup");
    db.prepare("UPDATE users SET email = 'boss@example.test' WHERE id = 'admin'").run();
    db.prepare("UPDATE users SET email = 'mum@example.test' WHERE id = 'mum'").run();
    alertMfaDisabled("boss@example.test", false);
    alertMfaDisabled("mum@example.test", true);
    const byKind = Object.fromEntries(listAlerts().map((alert) => [`${alert.kind}:${alert.key}`, alert.level]));
    expect(byKind).toEqual({ "newAdmin:new@example.test": "critical", "mfaDisabled:boss@example.test": "critical", "mfaDisabled:mum@example.test": "info" });
  });
});

describe("the health sweep", () => {
  it("opens an alert for a library folder that is gone and clears it once it is back", async () => {
    const folder = path.join(dir, "books");
    makeLibrary("books", { createdBy: "admin" });
    db.prepare("UPDATE libraries SET source_path = ? WHERE id = 'books'").run(folder);
    await sweepHealth(noContainers);
    expect(listAlerts().find((alert) => alert.kind === "folderMissing")).toMatchObject({ key: "books", level: "critical", state: "open", params: { library: "books" } });
    // Seen again by the next sweep: still one alert, counted once.
    await sweepHealth(noContainers);
    expect(listAlerts().filter((alert) => alert.kind === "folderMissing")).toMatchObject([{ count: 1 }]);

    fs.mkdirSync(folder);
    await sweepHealth(noContainers);
    expect(listAlerts().find((alert) => alert.kind === "folderMissing")).toMatchObject({ state: "cleared" });
  });

  it("clears an attack an hour after it went quiet", async () => {
    raiseAlert("ipBlocked", "recent", { level: "critical" });
    await sweepHealth(noContainers, new Date(Date.now() + 30 * 60_000));
    expect(listAlerts().find((alert) => alert.kind === "ipBlocked")!.state).toBe("open");
    await sweepHealth(noContainers, new Date(Date.now() + 61 * 60_000));
    expect(listAlerts().find((alert) => alert.kind === "ipBlocked")!.state).toBe("cleared");
  });
});

describe("the list", () => {
  it("is for admins: open first and worst first, with the badge's counts", async () => {
    raiseAlert("diskLow", "/data", { level: "warning", params: { mount: "/data" } });
    raiseAlert("newAdmin", "x@example.test", { level: "critical" });
    raiseAlert("appDown", "video", { level: "warning" });
    clearAlert("appDown", "video");
    expect((await get("mum", "/api/admin/alerts")).statusCode).toBe(403);
    const res = await get("admin", "/api/admin/alerts");
    expect(res.statusCode).toBe(200);
    const body = res.json() as { alerts: { kind: string; state: string }[]; open: Record<string, number> };
    expect(body.alerts.map((alert) => `${alert.kind}:${alert.state}`)).toEqual(["newAdmin:open", "diskLow:open", "appDown:cleared"]);
    expect(body.open).toEqual({ critical: 1, warning: 1, info: 0 });
    expect((await get("admin", "/api/admin/alerts/count")).json()).toEqual({ open: { critical: 1, warning: 1, info: 0 } });
  });

  it("is dismissed for everyone by one admin, and Activity says who", async () => {
    const alert = raiseAlert("newAdmin", "x@example.test", { level: "critical" })!;
    const session = await booted.session("admin");
    const res = await app.inject({ method: "POST", url: "/api/admin/alerts/dismiss", headers: session.headers, payload: { ids: [alert.id] } });
    expect(res.json()).toMatchObject({ dismissed: 1, open: { critical: 0 } });
    expect(listAlerts()[0]).toMatchObject({ state: "dismissed", closedBy: "admin" });
    const line = db.prepare("SELECT actor_user_id FROM activity_logs WHERE event = 'admin.alerts_dismissed'").get() as { actor_user_id: string };
    expect(line.actor_user_id).toBe("admin");
    // It happens again: open again, for everyone.
    raiseAlert("newAdmin", "x@example.test", { level: "critical" });
    expect(listAlerts()[0].state).toBe("open");
  });
});
