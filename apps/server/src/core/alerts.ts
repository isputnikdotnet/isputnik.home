import { nanoid } from "nanoid";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../db.js";
import { parseBody, parseQuery } from "./shared.js";
import { isMailConfigured } from "./mail.js";

// Admin alerts (docs/admin-alerts-plan.md, A1): one list of what needs an
// administrator, kept in the app so it is there whether or not mail is set up.
// Platform infrastructure: anything may raise one, through raiseAlert(); the
// words are the web's (the server stores a kind and its parameters), so an
// alert reads in the admin's own language.
//
// One row per thing — a kind and a roll-up key (an IP, a library, a container) —
// so forty failed sign-ins are one alert counting forty. A thing that happens
// again after it was cleared or dismissed opens the same row afresh.

export type AlertLevel = "critical" | "warning" | "info";
export type AlertState = "open" | "cleared" | "dismissed";

/** Every kind there is. The web words each one and links it to its page. */
export const ALERT_KINDS = [
  // Security (core/security-alerts.ts)
  "ipBlocked", "ipBlockedForGood", "accountLocked", "mfaFailures", "newAdmin", "mfaDisabled", "remoteDeviceLinked",
  // Health (modules/diagnostics/health-sweep.ts)
  "folderMissing", "folderSlow", "scanFailed", "backupFailed", "noBackup", "backupOld", "diskLow", "appDown",
  // A2: a scheduled job failing run after run (modules/maintenance/scheduler.ts),
  // and papers or photos that look sensitive (modules/library/sensitive-alerts.ts)
  "jobFailing", "sensitiveFound",
  // A3: a container that answers but refuses this server's signature, and a new
  // release of the app (modules/diagnostics)
  "appSecretRefused", "newRelease",
  // Documents locked: nobody can open them (modules/library/document/keys/lock-alert.ts)
  "documentsLocked",
  // Papers kept twice (modules/library/document/duplicates/alert.ts)
  "duplicatesFound"
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export type AlertValue = string | number | boolean | null | string[] | { [key: string]: AlertValue };
export type AlertParams = Record<string, AlertValue>;

/** Who is reading the list. */
export interface AlertViewer { id: string; role: string }

/** How an alert reads to one administrator: itself, a narrower copy (counts
 *  only from libraries they may open), or null when there is nothing in it for
 *  them. A module registers one for a kind whose alert spans libraries. */
export type AlertView = (alert: AdminAlert, viewer: AlertViewer) => AdminAlert | null;
const views = new Map<AlertKind, AlertView>();

export function registerAlertView(kind: AlertKind, view: AlertView): void {
  views.set(kind, view);
}

function viewFor(alert: AdminAlert, viewer: AlertViewer): AdminAlert | null {
  const view = views.get(alert.kind);
  if (!view) return alert;
  try {
    return view(alert, viewer);
  } catch {
    return null;
  }
}

export interface AdminAlert {
  id: string;
  kind: AlertKind;
  key: string;
  level: AlertLevel;
  params: AlertParams;
  firstAt: string;
  lastAt: string;
  count: number;
  state: AlertState;
  closedAt: string | null;
  closedBy: string | null;
}

interface AlertRow {
  id: string; kind: AlertKind; roll_key: string; level: AlertLevel; params: string;
  first_at: string; last_at: string; count: number; state: AlertState; closed_at: string | null; closed_by: string | null;
}

// ── Settings (System Settings › Alerts) ──────────────────────────────────────

export interface AlertSettings {
  /** A daily email to each administrator of what is open, when mail works. */
  digest: boolean;
  /** When, local "HH:MM". */
  digestTime: string;
  /** Ask GitHub once a day whether a newer release is out. */
  releaseCheck: boolean;
  /** Kinds an administrator chose not to hear about: never raised. */
  muted: AlertKind[];
}

const SETTINGS_KEY = "alerts.settings";
/** The summary is off until someone turns it on (owner question 3, as proposed):
 *  critical alerts already go by email as they happen. */
export const DEFAULT_ALERT_SETTINGS: AlertSettings = { digest: false, digestTime: "08:00", releaseCheck: true, muted: [] };

export function alertSettings(): AlertSettings {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SETTINGS_KEY) as { value: string } | undefined;
  if (!row) return { ...DEFAULT_ALERT_SETTINGS };
  try {
    const saved = settingsSchema.partial().parse(JSON.parse(row.value));
    return { ...DEFAULT_ALERT_SETTINGS, ...saved };
  } catch {
    return { ...DEFAULT_ALERT_SETTINGS };
  }
}

function saveAlertSettings(next: AlertSettings, userId: string): void {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(SETTINGS_KEY, JSON.stringify(next), userId);
}

const settingsSchema = z.object({
  digest: z.boolean(),
  digestTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  releaseCheck: z.boolean(),
  muted: z.array(z.enum(ALERT_KINDS)).max(ALERT_KINDS.length)
});

/** Cleared and dismissed alerts stay in the list this long, greyed. */
export const CLOSED_KEPT_DAYS = 30;
/** And nothing is kept longer than this. */
export const ALERT_KEPT_DAYS = 90;

const now = () => new Date().toISOString();

function toAlert(row: AlertRow): AdminAlert {
  let params: AlertParams = {};
  try {
    params = JSON.parse(row.params) as AlertParams;
  } catch {
    params = {};
  }
  return {
    id: row.id, kind: row.kind, key: row.roll_key, level: row.level, params,
    firstAt: row.first_at, lastAt: row.last_at, count: row.count, state: row.state,
    closedAt: row.closed_at, closedBy: row.closed_by
  };
}

export interface RaiseOptions {
  level: AlertLevel;
  params?: AlertParams;
  /** How much this occurrence adds to the count (default 1). 0 for a sweep that
   *  sees the same thing again: a new or reopened alert still counts 1. */
  count?: number;
  /** Merge into the open alert's parameters (true) or replace them (default). */
  merge?: (previous: AlertParams, next: AlertParams) => AlertParams;
}

/**
 * Raises an alert, or counts one more on the open alert for the same thing.
 * Its level may only rise while it is open: a critical alert that repeats as a
 * warning stays critical. Never throws: an alert must not break what raised it.
 */
export function raiseAlert(kind: AlertKind, key: string, options: RaiseOptions): AdminAlert | null {
  try {
    if (alertSettings().muted.includes(kind)) return null;
    const at = now();
    const params = options.params ?? {};
    const add = options.count ?? 1;
    return db.transaction(() => {
      const existing = db.prepare("SELECT * FROM admin_alerts WHERE kind = ? AND roll_key = ?").get(kind, key) as AlertRow | undefined;
      if (!existing) {
        const id = nanoid(16);
        db.prepare(`
          INSERT INTO admin_alerts (id, kind, roll_key, level, params, first_at, last_at, count, state)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')
        `).run(id, kind, key, options.level, JSON.stringify(params), at, at, Math.max(add, 1));
        return toAlert(db.prepare("SELECT * FROM admin_alerts WHERE id = ?").get(id) as AlertRow);
      }
      if (existing.state !== "open") {
        // It happened again: the same row, opened afresh.
        db.prepare(`
          UPDATE admin_alerts SET level = ?, params = ?, first_at = ?, last_at = ?, count = ?, state = 'open', closed_at = NULL, closed_by = NULL
          WHERE id = ?
        `).run(options.level, JSON.stringify(params), at, at, Math.max(add, 1), existing.id);
      } else {
        const previous = toAlert(existing).params;
        const merged = options.merge ? options.merge(previous, params) : params;
        const rank: Record<AlertLevel, number> = { info: 0, warning: 1, critical: 2 };
        const level = rank[options.level] > rank[existing.level] ? options.level : existing.level;
        db.prepare("UPDATE admin_alerts SET level = ?, params = ?, last_at = ?, count = count + ? WHERE id = ?")
          .run(level, JSON.stringify(merged), at, add, existing.id);
      }
      return toAlert(db.prepare("SELECT * FROM admin_alerts WHERE id = ?").get(existing.id) as AlertRow);
    })();
  } catch {
    return null;
  }
}

/** Brings an OPEN alert's parameters up to date without counting an
 *  occurrence or reopening a closed one: a daily check whose figures moved
 *  while nothing new happened. False when no alert is open. */
export function refreshOpenAlert(kind: AlertKind, key: string, params: AlertParams): boolean {
  try {
    return db.prepare("UPDATE admin_alerts SET params = ? WHERE kind = ? AND roll_key = ? AND state = 'open'")
      .run(JSON.stringify(params), kind, key).changes > 0;
  } catch {
    return false;
  }
}

/** The thing is fine again: its open alert, if any, is cleared. */
export function clearAlert(kind: AlertKind, key: string): boolean {
  try {
    return db.prepare("UPDATE admin_alerts SET state = 'cleared', closed_at = ? WHERE kind = ? AND roll_key = ? AND state = 'open'")
      .run(now(), kind, key).changes > 0;
  } catch {
    return false;
  }
}

/** Clears open alerts of a kind whose key is not among \`still\`: a sweep that
 *  saw everything wrong now clears whatever it no longer sees. */
export function clearAlertsExcept(kind: AlertKind, still: Iterable<string>): number {
  const keep = new Set(still);
  const open = db.prepare("SELECT roll_key FROM admin_alerts WHERE kind = ? AND state = 'open'").all(kind) as { roll_key: string }[];
  let cleared = 0;
  for (const row of open) if (!keep.has(row.roll_key) && clearAlert(kind, row.roll_key)) cleared += 1;
  return cleared;
}

/** Clears open alerts of a kind that have been quiet since \`before\`. */
export function clearQuietAlerts(kind: AlertKind, before: Date): number {
  return db.prepare("UPDATE admin_alerts SET state = 'cleared', closed_at = ? WHERE kind = ? AND state = 'open' AND last_at < ?")
    .run(now(), kind, before.toISOString()).changes;
}

/** Forgets what has been closed long enough, and anything too old. */
export function pruneAlerts(at = new Date()): number {
  const closedBefore = new Date(at.getTime() - CLOSED_KEPT_DAYS * 86400_000).toISOString();
  const before = new Date(at.getTime() - ALERT_KEPT_DAYS * 86400_000).toISOString();
  return db.prepare("DELETE FROM admin_alerts WHERE (state != 'open' AND closed_at < ?) OR last_at < ?").run(closedBefore, before).changes;
}

export function listAlerts(): AdminAlert[] {
  const rows = db.prepare(`
    SELECT * FROM admin_alerts
    ORDER BY state = 'open' DESC, CASE level WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, last_at DESC
  `).all() as AlertRow[];
  return rows.map(toAlert);
}

/** The list as one administrator sees it (registerAlertView). */
export function listAlertsFor(viewer: AlertViewer): AdminAlert[] {
  return listAlerts().map((alert) => viewFor(alert, viewer)).filter((alert): alert is AdminAlert => alert !== null);
}

/** Open alerts by level: what the badge counts. With a viewer, only what is in
 *  their list. */
export function openAlertCounts(viewer?: AlertViewer): Record<AlertLevel, number> {
  const counts: Record<AlertLevel, number> = { critical: 0, warning: 0, info: 0 };
  if (viewer) {
    for (const alert of listAlertsFor(viewer)) if (alert.state === "open") counts[alert.level] += 1;
    return counts;
  }
  for (const row of db.prepare("SELECT level, COUNT(*) AS n FROM admin_alerts WHERE state = 'open' GROUP BY level").all() as { level: AlertLevel; n: number }[]) {
    counts[row.level] = row.n;
  }
  return counts;
}

const dismissSchema = z.object({ ids: z.array(z.string().min(1).max(32)).min(1).max(200) });
const listQuery = z.object({});

export async function alertsPlugin(app: FastifyInstance) {
  // The list: open first, worst first; then what was cleared or dismissed lately.
  app.get("/api/admin/alerts", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseQuery(listQuery, request.query);
    if (parsed.error) return reply.code(400).send({ error: "Invalid query", details: parsed.error });
    pruneAlerts();
    const viewer = { id: request.user!.id, role: request.user!.role };
    const alerts = listAlertsFor(viewer);
    // Who dismissed each: a name, for the list.
    const names = new Map((db.prepare("SELECT id, display_name FROM users").all() as { id: string; display_name: string }[]).map((user) => [user.id, user.display_name]));
    return reply.header("cache-control", "no-store").send({
      alerts: alerts.map((alert) => ({ ...alert, closedByName: alert.closedBy ? names.get(alert.closedBy) ?? null : null })),
      open: openAlertCounts(viewer)
    });
  });

  // The badge: how many are open, by level. Asked as pages change.
  app.get("/api/admin/alerts/count", { preHandler: app.requireAdmin }, async (request, reply) =>
    reply.header("cache-control", "no-store").send({ open: openAlertCounts({ id: request.user!.id, role: request.user!.role }) }));

  app.get("/api/admin/alerts/settings", { preHandler: app.requireAdmin }, async (_request, reply) =>
    reply.send({ settings: alertSettings(), mailConfigured: isMailConfigured() }));

  app.put("/api/admin/alerts/settings", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(settingsSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Those alert settings can't be saved.", details: parsed.error });
    const user = request.user!;
    const before = alertSettings();
    const next = { ...parsed.data, muted: [...new Set(parsed.data.muted)] };
    saveAlertSettings(next, user.id);
    // A kind just muted leaves the list now, not at its next sweep.
    const newlyMuted = next.muted.filter((kind) => !before.muted.includes(kind));
    if (newlyMuted.length > 0) {
      db.prepare(`UPDATE admin_alerts SET state = 'cleared', closed_at = ? WHERE state = 'open' AND kind IN (${newlyMuted.map(() => "?").join(", ")})`).run(now(), ...newlyMuted);
    }
    logActivity({
      event: "admin.alert_settings",
      actorUserId: user.id,
      targetType: "settings",
      targetId: SETTINGS_KEY,
      detail: `Alert settings: daily summary ${next.digest ? `on at ${next.digestTime}` : "off"}, release check ${next.releaseCheck ? "on" : "off"}, ${next.muted.length} kind${next.muted.length === 1 ? "" : "s"} muted.`,
      ipAddress: request.ip
    });
    return reply.send({ settings: alertSettings(), mailConfigured: isMailConfigured() });
  });

  // Dismissed by one admin, dismissed for all; who did it goes to Activity.
  app.post("/api/admin/alerts/dismiss", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(dismissSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose the alerts to dismiss.", details: parsed.error });
    const user = request.user!;
    const stamp = now();
    const update = db.prepare("UPDATE admin_alerts SET state = 'dismissed', closed_at = ?, closed_by = ? WHERE id = ? AND state = 'open'");
    let dismissed = 0;
    for (const id of parsed.data.ids) dismissed += update.run(stamp, user.id, id).changes;
    if (dismissed > 0) {
      logActivity({
        event: "admin.alerts_dismissed",
        actorUserId: user.id,
        targetType: "system",
        detail: `Dismissed ${dismissed} alert${dismissed === 1 ? "" : "s"}.`,
        ipAddress: request.ip
      });
    }
    return reply.send({ dismissed, open: openAlertCounts({ id: user.id, role: user.role }) });
  });
}
