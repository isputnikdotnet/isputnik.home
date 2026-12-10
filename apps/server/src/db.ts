import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { nanoid } from "nanoid";
import { config, mfaKeyFilePath } from "./config.js";
import { migrate } from "./db/migrate.js";
import { documentsDatabasePath } from "./db/documents-database.js";
import { recordBootedVersion, stagePreUpgradeCopy } from "./db/pre-upgrade.js";
import { log } from "./core/logger.js";
import { seed } from "./db/seed.js";
import { isPreviewing } from "./core/viewer-context.js";
import type { UserRow } from "./db/rows.js";

export type Role = UserRow["role"];
// Which second factor an account uses: a rolling code from an authenticator app,
// or a one-time code emailed at sign-in. Handling lives in core/mfa.ts.
export type MfaMethod = UserRow["mfa_method"];
// A new theme also needs a palette in the TV app (paletteFor in isputnik.tv), or TVs show the default.
export const THEME_PREFERENCES = ["system", "light", "dark", "plain-light", "plain-dark", "minimalist", "orbit", "thanksgiving", "christmas"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
// Interface languages the web app ships strings for (apps/web/src/locales).
export const LANGUAGE_PREFERENCES = ["en", "ru"] as const;
export type LanguagePreference = (typeof LANGUAGE_PREFERENCES)[number];

// A `users` row as the app reads it. theme and language are validated in code
// rather than by a CHECK (so a new one needs no schema change), and mfa_enabled
// is only ever written 0 or 1 — the columns themselves are plain TEXT / INTEGER.
export interface User extends Omit<UserRow, "theme" | "language" | "mfa_enabled"> {
  theme: ThemePreference;
  language: LanguagePreference;
  mfa_enabled: 0 | 1;
}

export interface ActivityInput {
  event: string;
  actorUserId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  detail: string;
  ipAddress?: string | null;
  /** The sign-in events only: the request's User-Agent, see userAgentOf(). */
  userAgent?: string | null;
}

// The browser or device behind a request, for the sign-in events: a failed
// attempt has no session to read it off later, so the event carries it itself.
// Capped, because a User-Agent is whatever the client chose to send and the log
// is not the place to keep a kilobyte of it.
export function userAgentOf(headers: { "user-agent"?: string | string[] | undefined }): string | null {
  const value = headers["user-agent"];
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === "string" && text.length > 0 ? text.slice(0, 512) : null;
}

// Canonical timestamp helper. Matches the SQL column default in schema.sql
// (strftime('%Y-%m-%dT%H:%M:%fZ','now')), so a column never holds two formats.
export const nowIso = (): string => new Date().toISOString();

/** Where the restore's safety snapshot waits for the backups plugin to file it. */
export function preRestoreSnapshotPath(dbPath: string): string {
  return `${dbPath}.pre-restore`;
}

function fileStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
if (config.thumbnailPath) {
  fs.mkdirSync(config.thumbnailPath, { recursive: true });
}

// Apply a staged restore (set by the Backup screen) before opening the DB. We
// can't swap the file while better-sqlite3 holds it open, so a restore is staged
// as "<dbPath>.restore" and applied here on the next startup. The current DB is
// kept first as an automatic safety snapshot: staged beside the database as
// "<dbPath>.pre-restore", and filed into the backups folder by the backups plugin
// once the server is up — that folder may be App storage's Backups room, which
// can't be looked up before the database is open (see adoptPreRestoreSnapshot).
const restoredThisBoot = (function applyPendingRestore(): boolean {
  const restoreFile = `${config.dbPath}.restore`;
  if (!fs.existsSync(restoreFile)) {
    return false;
  }
  try {
    if (fs.existsSync(config.dbPath)) {
      const snapshot = preRestoreSnapshotPath(config.dbPath);
      if (fs.existsSync(snapshot)) {
        // One from an earlier restore was never filed (that boot failed): it is the
        // older database, and must not be overwritten — park it where it always went.
        fs.mkdirSync(config.backupPath, { recursive: true });
        fs.renameSync(snapshot, path.join(config.backupPath, `isputnik-${fileStamp(fs.statSync(snapshot).mtime)}.sqlite`));
      }
      fs.copyFileSync(config.dbPath, snapshot);
    }
    for (const ext of ["-wal", "-shm"]) {
      fs.rmSync(`${config.dbPath}${ext}`, { force: true });
    }
    fs.renameSync(restoreFile, config.dbPath);

    // The MFA key travels with the database it decrypts, so it lands in the same
    // breath — after the swap succeeded, never before. The outgoing key is kept as
    // mfa.key.previous: the safety snapshot taken above is the OLD database, and
    // restoring that later needs the OLD key to read its TOTP secrets.
    // The documents database belongs to the database just restored — its wrapped
    // keys are in it — so it lands with it. The outgoing one is kept as
    // documents.sqlite.previous, beside the pre-restore copy of the main database.
    const stagedDocuments = `${documentsDatabasePath()}.restore`;
    if (fs.existsSync(stagedDocuments)) {
      try {
        const documentsPath = documentsDatabasePath();
        for (const ext of ["-wal", "-shm"]) fs.rmSync(`${documentsPath}${ext}`, { force: true });
        if (fs.existsSync(documentsPath)) fs.renameSync(documentsPath, `${documentsPath}.previous`);
        fs.renameSync(stagedDocuments, documentsPath);
        // Its write-ahead log, when the backup carried one: the two are one database.
        if (fs.existsSync(`${stagedDocuments}-wal`)) fs.renameSync(`${stagedDocuments}-wal`, `${documentsPath}-wal`);
      } catch (err) {
        try { fs.rmSync(stagedDocuments, { force: true }); fs.rmSync(`${stagedDocuments}-wal`, { force: true }); } catch { /* ignore */ }
        log.error({ err }, "Restored database, but could not put its documents database in place.");
      }
    }

    const stagedKey = `${mfaKeyFilePath()}.restore`;
    if (fs.existsSync(stagedKey)) {
      const keyPath = mfaKeyFilePath();
      try {
        if (fs.existsSync(keyPath)) {
          fs.copyFileSync(keyPath, `${keyPath}.previous`);
        }
        fs.renameSync(stagedKey, keyPath);
        fs.chmodSync(keyPath, 0o600);
      } catch (err) {
        // A key that won't move leaves TOTP users needing to re-enrol, which is
        // recoverable; a database that won't open is not. Keep the restored DB.
        try { fs.rmSync(stagedKey, { force: true }); } catch { /* ignore */ }
        log.error({ err }, "Restored database, but could not apply its MFA key.");
      }
    }
    return true;
  } catch (err) {
    // If the restore can't be applied, leave the current DB untouched and drop
    // the staging files so we don't loop on every boot.
    try { fs.rmSync(restoreFile, { force: true }); } catch { /* ignore */ }
    try { fs.rmSync(`${mfaKeyFilePath()}.restore`, { force: true }); } catch { /* ignore */ }
    log.error({ err }, "Pending restore failed; kept current database.");
    return false;
  }
})();

export const db = new Database(config.dbPath);
db.pragma("journal_mode = WAL");
db.pragma("synchronous = NORMAL");
db.pragma("foreign_keys = ON");

// SQLite's own LOWER() and LIKE fold ASCII and nothing else, so "Цитата" and
// "цитата" are different words to it — which makes a case-insensitive search
// useless in half the languages this app speaks. JS knows better, so lend it to
// SQL. Deterministic (same input, same output), so SQLite may cache and index it.
//
// The alphabet index solves the same problem the other way, with a stored
// alpha_key column, because it sorts every browse page; a search that runs on
// demand over one user's quotes is cheaper to fold on the fly than to duplicate
// on disk.
db.function("lower_unicode", { deterministic: true }, (value: unknown) =>
  typeof value === "string" ? value.toLowerCase() : value ?? null
);

// An upgrade gets a copy of the database as it was before this version's migrations
// touch it (db/pre-upgrade.ts; the backups plugin files it on the Backup page). Not
// after a restore: the database just put in place came FROM a backup, and the safety
// snapshot above already kept the one it replaced.
if (!restoredThisBoot) {
  stagePreUpgradeCopy(db, config.dbPath, config.version);
}

// Apply the canonical schema + ordered migrations, then seed navigation data.
migrate(db);
seed(db);
recordBootedVersion(db, config.version);

export function hasUsers() {
  const row = db.prepare("SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL").get() as { count: number };
  return row.count > 0;
}

/** A module's say over what the shared activity log records: return false to keep an
 *  entry out of it. The log is read by admins and by the dashboards' counts, so an
 *  entry about something only one member may see (a personal library's photos —
 *  gallery/personal/activity-gate.ts) is not written at all. No product knowledge
 *  here: the gate decides. */
export type ActivityGate = (input: ActivityInput) => boolean;
const activityGates: ActivityGate[] = [];

export function registerActivityGate(gate: ActivityGate): void {
  activityGates.push(gate);
}

export function logActivity(input: ActivityInput) {
  // A preview (core/preview.ts) is an admin looking, not the member doing: it
  // leaves nothing in the log under the member's name.
  if (isPreviewing()) return;
  if (activityGates.some((gate) => !gate(input))) return;
  db.prepare(`
    INSERT INTO activity_logs (id, event, actor_user_id, target_type, target_id, detail, ip_address, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    nanoid(16),
    input.event,
    input.actorUserId ?? null,
    input.targetType ?? null,
    input.targetId ?? null,
    input.detail,
    input.ipAddress ?? null,
    input.userAgent ?? null
  );
}

// Session-style dedup for high-frequency events (playback/reading progress ticks
// every ~10s, gallery views on every lightbox navigation) that would otherwise
// flood activity_logs with one row per tick. Skips the insert if the same
// actor+target already logged this event within the window.
export function logActivityOnce(input: ActivityInput, windowMinutes = 30) {
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  const recent = db
    .prepare(
      `SELECT id FROM activity_logs WHERE event = ? AND actor_user_id = ? AND target_id = ? AND created_at > ? LIMIT 1`
    )
    .get(input.event, input.actorUserId ?? null, input.targetId ?? null, since);
  if (recent) return;
  logActivity(input);
}

export function publicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
    theme: user.theme,
    protectedFromDelete: Boolean(user.protected_from_delete),
    isActive: Boolean(user.is_active),
    createdAt: user.created_at,
    deletedAt: user.deleted_at
  };
}

// The authenticated user's own view — adds self-only fields that must never leak
// through publicUser (which is reused for the admin user list and people pickers).
// Use only when returning the current user to themselves (session + profile).
export function selfUser(user: User) {
  return {
    ...publicUser(user),
    language: user.language,
    ereaderEmail: user.ereader_email ?? null,
    mfaEnabled: Boolean(user.mfa_enabled),
    mfaMethod: user.mfa_method
  };
}
