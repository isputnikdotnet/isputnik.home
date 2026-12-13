// The daily summary (docs/admin-alerts-plan.md, A3): once a day, at the time set
// on System Settings › Alerts, each administrator gets one email listing the
// alerts open in their own list (core/alerts.ts listAlertsFor — so the sensitive
// findings name only their libraries). Nothing open, no email. Off until an
// administrator turns it on; critical alerts already go by email as they happen.
//
// The lines are English, like every email the server sends; the app shows the
// same alerts in each reader's language.
import { config } from "../../config.js";
import { db } from "../../db.js";
import { alertSettings, listAlertsFor, type AdminAlert, type AlertParams } from "../../core/alerts.js";
import { renderEmail, type EmailBlock } from "../../core/email-template.js";
import { isMailConfigured, sendMail } from "../../core/mail.js";

const LAST_SENT_KEY = "alerts.digest_last";
const LEVEL_ORDER = { critical: 0, warning: 1, info: 2 } as const;
const LEVEL_LABEL = { critical: "Critical", warning: "Warning", info: "Info" } as const;

const text = (value: unknown) => (typeof value === "string" ? value : value == null ? "" : String(value));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const appName = (id: unknown) => { const name = text(id); return name.charAt(0).toUpperCase() + name.slice(1); };
const gigabytes = (bytes: unknown) => `${(Number(bytes) / 1024 ** 3).toFixed(1)} GB`;

/** One line per alert, in plain English. */
export function digestLine(alert: AdminAlert): string {
  const p: AlertParams = alert.params;
  switch (alert.kind) {
    case "ipBlocked": return `Addresses were blocked for probing the server (${plural(Number(p.signIns ?? 0), "sign-in attempt", "sign-in attempts")})`;
    case "ipBlockedForGood": return `${text(p.ip)} was blocked for good on its bad reputation`;
    case "accountLocked": return `Sign-in to ${text(p.email)} was locked after repeated wrong passwords`;
    case "mfaFailures": return `${text(p.email)}: repeated wrong two-factor codes`;
    case "newAdmin": return `${text(p.email)} became an administrator`;
    case "mfaDisabled": return `Two-factor sign-in was turned off for ${text(p.email)}`;
    case "remoteDeviceLinked": return `A device "${text(p.device)}" was linked to ${text(p.email)} from outside the home network`;
    case "folderMissing": return `The folder of the library "${text(p.library)}" cannot be found`;
    case "folderSlow": return `The folder of the library "${text(p.library)}" answers slowly`;
    case "scanFailed": return `The last scan of "${text(p.library)}" failed`;
    case "backupFailed": return "The last backup failed";
    case "noBackup": return "No backup has been made yet";
    case "backupOld": return `The newest backup is ${plural(Number(p.days ?? 0), "day", "days")} old`;
    case "diskLow": return `${text(p.mount)} is nearly full: ${gigabytes(p.freeBytes)} free of ${gigabytes(p.totalBytes)}`;
    case "appDown": return `${appName(p.app)} is not answering`;
    case "appSecretRefused": return `${appName(p.app)} refuses this server's pairing secret: members can't open it`;
    case "jobFailing": return `The scheduled job "${text(p.label) || text(p.job)}" failed ${plural(Number(p.failed ?? 0), "time", "times")} in a row`;
    case "sensitiveFound": {
      const parts = [
        Number(p.documentCount ?? 0) > 0 ? plural(Number(p.documentCount), "paper", "papers") : "",
        Number(p.photoCount ?? 0) > 0 ? plural(Number(p.photoCount), "photo", "photos") : ""
      ].filter(Boolean);
      return `${parts.join(" and ")} look sensitive and are kept as plain files`;
    }
    case "documentsLocked":
      return p.reason === "byAdmin" ? `Documents were locked by ${text(p.by)}`
        : p.reason === "rememberedKeyMissing" ? "Documents are locked: the server could not unlock them with its remembered key"
        : "Documents are locked since the server restarted: nobody can open them until an administrator unlocks them";
    case "duplicatesFound":
      return `${plural(Number(p.papers ?? 0), "paper", "papers")} may be kept more than once (${plural(Number(p.groups ?? 0), "group", "groups")})`;
    case "newRelease": return `Version ${text(p.version)} is out (this server runs ${text(p.running)})`;
  }
}

function admins(): { id: string; role: string; email: string }[] {
  return db.prepare("SELECT id, role, email FROM users WHERE role = 'admin' AND is_active = 1 AND deleted_at IS NULL").all() as { id: string; role: string; email: string }[];
}

function localDay(at: Date): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}

/** Sends today's summaries now: one email per administrator with anything open. */
export async function sendAlertDigest(): Promise<number> {
  if (!isMailConfigured()) return 0;
  const link = `${config.appUrl.replace(/\/+$/, "")}/control/alerts`;
  let sent = 0;
  for (const admin of admins()) {
    const open = listAlertsFor({ id: admin.id, role: admin.role })
      .filter((alert) => alert.state === "open")
      .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || b.lastAt.localeCompare(a.lastAt));
    if (open.length === 0) continue;
    const blocks: EmailBlock[] = [
      { kind: "text", text: `${plural(open.length, "alert is", "alerts are")} open on your iSputnik server.` },
      { kind: "facts", rows: open.map((alert) => ({ label: LEVEL_LABEL[alert.level], value: digestLine(alert) })) },
      { kind: "button", label: "Open alerts", url: link },
      { kind: "note", text: "Sent once a day while alerts are open. Turn it off in Control panel › System Settings › Alerts." }
    ];
    const subject = plural(open.length, "open alert", "open alerts");
    const { html, text: plain } = renderEmail({ title: subject, blocks, footnote: "Daily alert summary from your iSputnik server." });
    try {
      await sendMail({ to: admin.email, subject: `[iSputnik] ${subject}`, text: plain, html });
      sent += 1;
    } catch {
      // Best-effort, like every alert email.
    }
  }
  return sent;
}

/** From the health sweep: the first sweep at or after the set time, once a day —
 *  remembered in the database, so a restart does not send it twice. */
export async function maybeSendAlertDigest(at = new Date()): Promise<boolean> {
  const settings = alertSettings();
  if (!settings.digest) return false;
  const [hour, minute] = settings.digestTime.split(":").map(Number);
  if (at.getHours() * 60 + at.getMinutes() < hour * 60 + minute) return false;
  const day = localDay(at);
  const last = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(LAST_SENT_KEY) as { value: string } | undefined;
  if (last?.value === day) return false;
  db.prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(LAST_SENT_KEY, day);
  await sendAlertDigest();
  return true;
}
