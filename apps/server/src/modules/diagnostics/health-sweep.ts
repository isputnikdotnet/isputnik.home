// The health sweep (docs/admin-alerts-plan.md, A1): every few minutes, the
// checks the Diagnostics page makes when it opens — library folders, scans,
// backups, free space, the containers — turned into admin alerts that open when
// something goes wrong and clear when it is fine again. Also the place where
// security alerts that clear with time (a quiet hour, a lockout over) are
// cleared, and old alerts forgotten.
import type { FastifyInstance } from "fastify";
import { clearAlert, clearAlertsExcept, clearQuietAlerts, pruneAlerts, raiseAlert } from "../../core/alerts.js";
import { getSecurityPolicy } from "../../core/security.js";
import { appSettingsResolver } from "../apps/index.js";
import { APPS, appConfigured } from "../apps/registry.js";
import { probeSecretAs, probeServer } from "../apps/status.js";
import { db, type User } from "../../db.js";
import { maybeCheckForRelease } from "./release-check.js";
import { sweepDocumentsLockAlert } from "../library/document/keys/lock-alert.js";
import { maybeSendAlertDigest } from "./alert-digest.js";
import { groupByDisk, homeHoldings } from "../dashboard/overview.js";
import { homeOverview } from "./overview.js";
import { maybeSweepSensitiveAlerts } from "../library/sensitive-alerts.js";
import { maybeSweepDuplicateAlerts } from "../library/document/duplicates/alert.js";

export const SWEEP_EVERY_MS = 10 * 60_000;
const FIRST_SWEEP_MS = 60_000;
/** A drive under 5% or 10 GB free is nearly full; its alert clears once it is
 *  back above 10% and 10 GB (between the two an open alert stays open). */
export const FULL_SHARE = 0.05;
export const FULL_BYTES = 10 * 1024 ** 3;
export const ROOMY_SHARE = 0.1;
/** A container must fail this many sweeps in a row: a restart is not an alert. */
export const DOWN_SWEEPS = 2;

type Settings = ReturnType<typeof appSettingsResolver>;

/** Containers seen down at the last sweeps, and how many in a row. */
const downStreak = new Map<string, number>();

export async function sweepHealth(settings: Settings, at = new Date()): Promise<void> {
  // ── This server: library folders, scans and backups, as Diagnostics sees them.
  const home = await homeOverview();
  const seen: Record<"folderMissing" | "folderSlow" | "scanFailed", string[]> = { folderMissing: [], folderSlow: [], scanFailed: [] };
  let backupFailed = false;
  let noBackup = false;
  let backupOld = false;
  for (const problem of home.problems) {
    if (problem.kind === "folderMissing" || problem.kind === "folderSlow" || problem.kind === "scanFailed") {
      seen[problem.kind].push(problem.libraryId);
      raiseAlert(problem.kind, problem.libraryId, {
        level: problem.kind === "folderMissing" ? "critical" : "warning",
        params: { libraryId: problem.libraryId, library: problem.library },
        // A sweep is not an occurrence: the count says how many times it was
        // raised afresh, not how many sweeps saw it.
        count: 0
      });
    } else if (problem.kind === "backupFailed") {
      backupFailed = true;
      raiseAlert("backupFailed", "home", { level: "critical", params: {}, count: 0 });
    } else if (problem.kind === "noBackup") {
      noBackup = true;
      raiseAlert("noBackup", "home", { level: "warning", params: {}, count: 0 });
    } else if (problem.kind === "backupOld") {
      backupOld = true;
      raiseAlert("backupOld", "home", { level: "critical", params: { days: problem.days }, count: 0 });
    }
  }
  for (const kind of ["folderMissing", "folderSlow", "scanFailed"] as const) clearAlertsExcept(kind, seen[kind]);
  if (!backupFailed) clearAlert("backupFailed", "home");
  if (!noBackup) clearAlert("noBackup", "home");
  if (!backupOld) clearAlert("backupOld", "home");

  // ── Free space on each drive this server writes to.
  const low: string[] = [];
  for (const disk of groupByDisk(homeHoldings())) {
    if (disk.totalBytes <= 0) continue;
    const share = disk.freeBytes / disk.totalBytes;
    const full = share < FULL_SHARE || disk.freeBytes < FULL_BYTES;
    const roomy = share >= ROOMY_SHARE && disk.freeBytes >= FULL_BYTES;
    if (roomy) continue;
    low.push(disk.mount);
    if (full) {
      raiseAlert("diskLow", disk.mount, {
        level: "critical",
        params: { mount: disk.mount, freeBytes: disk.freeBytes, totalBytes: disk.totalBytes },
        count: 0
      });
    }
  }
  // A drive in between keeps an open alert (low) but raises none.
  clearAlertsExcept("diskLow", low);

  // ── The containers set up beside it: down for two sweeps in a row; up but
  // refusing this server's signature (asked as an administrator, as Overview does).
  const down: string[] = [];
  const refused: string[] = [];
  const signer = sweepSigner();
  await Promise.all(APPS.map(async (definition) => {
    const { upstream, secret } = settings(definition.id);
    if (!appConfigured(definition, upstream, secret).enabled) {
      downStreak.delete(definition.id);
      return;
    }
    const probe = await probeServer(definition, upstream);
    if (probe.ok) {
      downStreak.delete(definition.id);
      const accepted = signer ? await probeSecretAs(definition, upstream, secret, signer, { ip: "127.0.0.1", requestId: "health-sweep" }) : null;
      if (accepted === false) {
        refused.push(definition.id);
        raiseAlert("appSecretRefused", definition.id, { level: "warning", params: { app: definition.id }, count: 0 });
      } else if (accepted === null) {
        // Not known this time: an open alert stays open.
        refused.push(definition.id);
      }
      return;
    }
    const streak = (downStreak.get(definition.id) ?? 0) + 1;
    downStreak.set(definition.id, streak);
    // Still counts as down (not cleared) while the streak builds up again.
    down.push(definition.id);
    if (streak >= DOWN_SWEEPS) raiseAlert("appDown", definition.id, { level: "warning", params: { app: definition.id }, count: 0 });
  }));
  clearAlertsExcept("appDown", down);
  clearAlertsExcept("appSecretRefused", refused);

  // ── Security alerts that end with time.
  clearQuietAlerts("ipBlocked", new Date(at.getTime() - 60 * 60_000));
  clearQuietAlerts("accountLocked", new Date(at.getTime() - getSecurityPolicy().lockoutMinutes * 60_000));
  // ── Documents locked: nobody can open them until someone unlocks.
  sweepDocumentsLockAlert();
  // ── Once a day: papers and photos that look sensitive (A2).
  maybeSweepSensitiveAlerts(at);
  maybeSweepDuplicateAlerts(at);
  await maybeCheckForRelease(at);
  pruneAlerts(at);
  // ── Last, so it lists what this sweep found (A3).
  await maybeSendAlertDigest(at);
}

/** Who the sweep signs as when it asks a container: the longest-serving active
 *  administrator. None (a fresh install), no question. */
function sweepSigner(): User | null {
  return (db.prepare("SELECT * FROM users WHERE role = 'admin' AND is_active = 1 AND deleted_at IS NULL ORDER BY created_at LIMIT 1").get() as User | undefined) ?? null;
}

/** Starts the sweep: a minute after start, then every SWEEP_EVERY_MS. */
export function startHealthSweep(app: FastifyInstance, settings: Settings): void {
  let running = false;
  const run = () => {
    if (running) return;
    running = true;
    void sweepHealth(settings)
      .catch((err: unknown) => app.log.warn({ err }, "health sweep failed"))
      .finally(() => { running = false; });
  };
  const first = setTimeout(run, FIRST_SWEEP_MS);
  const every = setInterval(run, SWEEP_EVERY_MS);
  first.unref?.();
  every.unref?.();
  app.addHook("onClose", async () => {
    clearTimeout(first);
    clearInterval(every);
  });
}
