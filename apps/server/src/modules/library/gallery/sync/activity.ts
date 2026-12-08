// Transfer attempts, not receipt snapshots. Never record client paths, names or
// hashes here. Both owner AND library scope matter after a library is handed over.
import { db } from "../../../../db.js";
import { log } from "../../../../core/logger.js";
import { librarySize, personalQuota } from "../personal/service.js";
import { PHONE_SCOPE, type PhoneIdentity } from "./devices.js";
import { phoneStatuses, type PhoneProblem } from "./status.js";

export const ACTIVITY_RETENTION_DAYS = 90;
const DAY = 86_400_000;
const PAGE_SIZE = 20;
export type ActivityOutcome = "stored" | "present" | "failed" | "suppressed";
let prunedAt = 0;

/** Analytics must never turn a safely stored upload into an error. */
export function recordPhoneActivity(phone: PhoneIdentity, outcome: ActivityOutcome, bytes = 0, problem: PhoneProblem | null = null): void {
  const now = Date.now();
  const at = new Date(now).toISOString();
  const success = outcome === "stored" || outcome === "present";
  try {
    db.transaction(() => {
      db.prepare(`INSERT INTO photo_sync_activity (library_id, user_id, device_id, outcome, bytes, problem, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(phone.libraryId, phone.user.id, phone.deviceId, outcome, bytes, problem, at);
      db.prepare(`INSERT INTO photo_sync_activity_devices (library_id, user_id, device_id, started_at, last_success_at)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(library_id, user_id, device_id) DO UPDATE SET
        last_success_at = COALESCE(excluded.last_success_at, photo_sync_activity_devices.last_success_at)`)
        .run(phone.libraryId, phone.user.id, phone.deviceId, at, success ? at : null);
      // At most hourly, indexed by age. Reads also filter by retention, so an
      // idle server never exposes expired history while waiting for another PUT.
      if (now - prunedAt >= 3_600_000 || now < prunedAt) {
        db.prepare("DELETE FROM photo_sync_activity WHERE created_at < ?").run(new Date(now - ACTIVITY_RETENTION_DAYS * DAY).toISOString());
      }
    })();
    if (now - prunedAt >= 3_600_000 || now < prunedAt) prunedAt = now;
  } catch (err) {
    log.warn({ err }, "Unable to record phone backup activity");
  }
}

interface ActivityPhone {
  id: string;
  label: string | null;
  created_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

export function activityPhones(userId: string, libraryId: string): ActivityPhone[] {
  return db.prepare(`SELECT id, label, created_at, last_seen_at, revoked_at FROM api_tokens
    WHERE user_id = ? AND library_id = ? AND scope = ? ORDER BY revoked_at IS NOT NULL, label, id`)
    .all(userId, libraryId, PHONE_SCOPE) as ActivityPhone[];
}

const emptyTotals = () => ({ stored: { files: 0, bytes: 0 }, present: { files: 0, bytes: 0 }, failed: 0, suppressed: 0 });
type Totals = ReturnType<typeof emptyTotals>;
interface SumRow { outcome: ActivityOutcome; files: number; bytes: number }
function add(total: Totals, row: SumRow): void {
  if (row.outcome === "stored" || row.outcome === "present") total[row.outcome] = { files: row.files, bytes: row.bytes };
  else total[row.outcome] = row.files;
}

export function backupActivity(userId: string, libraryId: string, options: { days: number; phone?: string; page: number; result?: ActivityOutcome }) {
  const now = Date.now();
  const at = new Date(now).toISOString();
  // Calendar days in UTC, explicitly labelled in the UI; rolling 24h cards are
  // independent of the selected graph range and recent-activity result filter.
  const today = Date.parse(`${at.slice(0, 10)}T00:00:00.000Z`);
  const from = new Date(today - (options.days - 1) * DAY).toISOString();
  const phoneClause = options.phone ? " AND device_id = ?" : "";
  const scope = "user_id = ? AND library_id = ?" + phoneClause;
  const params = options.phone ? [userId, libraryId, options.phone] : [userId, libraryId];
  const day = emptyTotals();
  const daily = Array.from({ length: options.days }, (_, i) => ({ day: new Date(Date.parse(from) + i * DAY).toISOString().slice(0, 10), ...emptyTotals() }));
  const buckets = new Map(daily.map((row) => [row.day, row]));
  for (const row of db.prepare(`SELECT outcome, COUNT(*) AS files, SUM(bytes) AS bytes FROM photo_sync_activity
    WHERE ${scope} AND created_at >= ? AND created_at <= ? GROUP BY outcome`)
    .all(...params, new Date(now - DAY).toISOString(), at) as SumRow[]) add(day, row);
  for (const row of db.prepare(`SELECT substr(created_at, 1, 10) AS day, outcome, COUNT(*) AS files, SUM(bytes) AS bytes
    FROM photo_sync_activity WHERE ${scope} AND created_at >= ? AND created_at <= ? GROUP BY day, outcome`)
    .all(...params, from, at) as (SumRow & { day: string })[]) {
    const bucket = buckets.get(row.day);
    if (bucket) add(bucket, row);
  }
  const times = db.prepare(`SELECT MIN(started_at) AS startedAt, MAX(last_success_at) AS lastSuccessful
    FROM photo_sync_activity_devices WHERE ${scope}`).get(...params) as { startedAt: string | null; lastSuccessful: string | null };
  const phones = activityPhones(userId, libraryId);
  const selected = phones.filter((phone) => !options.phone || phone.id === options.phone);
  const statuses = phoneStatuses(selected.filter((phone) => !phone.revoked_at));
  const problems = selected.flatMap((phone) => {
    const status = statuses.get(phone.id);
    if (!status) return [];
    return status.problem?.current || status.stale
      ? [{ phoneId: phone.id, label: phone.label, code: status.problem?.current ? status.problem.code : "stale", at: status.problem?.current ? status.problem.at : status.lastContact }]
      : [];
  });
  const resultClause = options.result ? " AND outcome = ?" : "";
  const recentParams = [...params, from, at, ...(options.result ? [options.result] : [])];
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM photo_sync_activity WHERE ${scope} AND created_at >= ? AND created_at <= ?${resultClause}`)
    .get(...recentParams) as { n: number }).n;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(options.page, totalPages);
  const recent = db.prepare(`SELECT id, device_id AS phoneId, outcome, bytes, problem, created_at AS at
    FROM photo_sync_activity WHERE ${scope} AND created_at >= ? AND created_at <= ?${resultClause}
    ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(...recentParams, PAGE_SIZE, (page - 1) * PAGE_SIZE) as
    { id: number; phoneId: string; outcome: ActivityOutcome; bytes: number; problem: PhoneProblem | null; at: string }[];
  const library = db.prepare("SELECT name FROM libraries WHERE id = ?").get(libraryId) as { name: string };
  return {
    library: { id: libraryId, name: library.name, usedBytes: librarySize(libraryId).bytes, limitBytes: personalQuota(libraryId)?.limitBytes ?? null },
    phones: phones.map((phone) => ({ id: phone.id, label: phone.label, revoked: Boolean(phone.revoked_at) })),
    day, daily, ...times, retentionDays: ACTIVITY_RETENTION_DAYS, updatedAt: at,
    lastContact: selected.reduce<string | null>((latest, phone) => phone.last_seen_at && (!latest || phone.last_seen_at > latest) ? phone.last_seen_at : latest, null),
    problems, recent, page, totalPages, total
  };
}
