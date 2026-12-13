// Admin alerts (docs/admin-alerts-plan.md, A1): one row per thing with its
// repeats counted, reopened rather than duplicated, cleared when the thing is
// fine; filed by the security events and by the health sweep; listed and
// dismissed by admins only.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { alertsPlugin, clearAlert, listAlerts, openAlertCounts, pruneAlerts, raiseAlert } from "../src/core/alerts.js";
import { alertIpAutoBlocked, alertMfaDisabled, alertNewAdmin } from "../src/core/security-alerts.js";
import { sweepHealth } from "../src/modules/diagnostics/health-sweep.js";
import { setReleaseFetcher } from "../src/modules/diagnostics/release-check.js";
import { noteJobOutcome } from "../src/modules/maintenance/scheduler.js";
import { sensitiveAlertView, sweepSensitiveAlerts } from "../src/modules/library/sensitive-alerts.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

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
  // The sweep asks GitHub once a day: never from a test.
  setReleaseFetcher(async () => null);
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

describe("a container refusing the pairing secret (A3)", () => {
  it("raises a warning while it answers but refuses, and clears once it takes the signature", async () => {
    let accept = false;
    const server = http.createServer((request, response) => {
      if (request.url?.endsWith("/api/health")) return void response.end(JSON.stringify({ ok: true, version: "1.0.0" }));
      const signed = request.headers["x-isputnik-gateway"] === "right";
      response.statusCode = signed && accept ? 200 : 401;
      response.end("{}");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const upstream = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const gamesOnly = (id: string) => (id === "games"
      ? { upstream, secret: "right", source: "env" as const, urlSource: "env" as const }
      : noContainers());
    try {
      await sweepHealth(gamesOnly as never);
      expect(listAlerts().find((alert) => alert.kind === "appSecretRefused")).toMatchObject({ key: "games", level: "warning", state: "open" });
      accept = true;
      await sweepHealth(gamesOnly as never);
      expect(listAlerts().find((alert) => alert.kind === "appSecretRefused")?.state).toBe("cleared");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe("a scheduled job failing (A2)", () => {
  const job = { key: "nightly_thing", label: "Nightly thing" } as Parameters<typeof noteJobOutcome>[0];
  const run = (failed: boolean) => {
    db.prepare("INSERT INTO activity_logs (id, event, target_type, target_id, detail) VALUES (?, ?, 'scheduled_job', ?, 'run')")
      .run(Math.random().toString(36).slice(2), failed ? "maintenance.job_failed" : "maintenance.job_ran", job.key);
    noteJobOutcome(job, failed ? "error" : "success");
  };

  it("raises a warning on the third failure in a row, and clears on a run that works", () => {
    run(true);
    run(true);
    expect(listAlerts()).toEqual([]);
    run(true);
    expect(listAlerts()[0]).toMatchObject({ kind: "jobFailing", key: "nightly_thing", level: "warning", params: { label: "Nightly thing", failed: 3 } });
    run(false);
    expect(listAlerts()[0].state).toBe("cleared");
  });

  it("starts counting again after a success", () => {
    run(true);
    run(true);
    run(false);
    run(true);
    run(true);
    expect(listAlerts()).toEqual([]);
  });
});

describe("papers and photos that look sensitive (A2)", () => {
  const photo = (id: string, library: string, kinds: string[]) => {
    db.prepare("INSERT INTO library_items (id, library_id, type, folder_path) VALUES (?, ?, 'gallery', ?)").run(id, library, id);
    for (const kind of kinds) db.prepare("INSERT INTO gallery_sensitive (item_id, kind, confidence) VALUES (?, ?, 'checked')").run(id, kind);
  };

  beforeEach(() => {
    // resetDb clears library_items with foreign keys off: these would stay.
    db.prepare("DELETE FROM gallery_sensitive").run();
    db.prepare("DELETE FROM gallery_sensitive_checked").run();
    makeUser("dad");
    makeLibrary("FAMILY", { createdBy: "admin", type: "gallery" });
    grant("user", "mum", "FAMILY", "member");
  });

  it("opens when new ones are found, keeps its figures up to date, and clears when none are left", () => {
    photo("p1", "FAMILY", ["identity", "tax_social"]);
    expect(sweepSensitiveAlerts()).toEqual({ flagged: 1, fresh: 1 });
    const [alert] = listAlerts();
    expect(alert).toMatchObject({ kind: "sensitiveFound", level: "info", count: 1, state: "open" });

    // Dismissed, and nothing new the next day: it stays dismissed.
    db.prepare("UPDATE admin_alerts SET state = 'dismissed', closed_at = ?").run(new Date().toISOString());
    expect(sweepSensitiveAlerts()).toEqual({ flagged: 1, fresh: 0 });
    expect(listAlerts()[0].state).toBe("dismissed");

    // Something new: open again.
    photo("p2", "FAMILY", ["payment_card"]);
    expect(sweepSensitiveAlerts()).toEqual({ flagged: 2, fresh: 1 });
    expect(listAlerts()[0]).toMatchObject({ state: "open", count: 1 });

    // Marked "Not sensitive", both: cleared.
    for (const id of ["p1", "p2"]) db.prepare("INSERT INTO gallery_sensitive_checked (item_id, version, dismissed_at) VALUES (?, 3, ?)").run(id, new Date().toISOString());
    expect(sweepSensitiveAlerts()).toEqual({ flagged: 0, fresh: 0 });
    expect(listAlerts()[0].state).toBe("cleared");
  });

  it("reads to each person only from the libraries they may open, a photo of two kinds once", () => {
    photo("p1", "FAMILY", ["identity", "tax_social"]);
    sweepSensitiveAlerts();
    const [alert] = listAlerts();
    expect(sensitiveAlertView(alert, { id: "mum", role: "member" })?.params).toEqual({
      documentCount: 0, photoCount: 1, documents: {}, photos: { identity: 1, tax_social: 1 }, fresh: 1
    });
    expect(sensitiveAlertView(alert, { id: "dad", role: "member" })).toBeNull();
    // Stores counts by kind and library, never which photo.
    expect(JSON.stringify(alert.params)).not.toContain("p1");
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
