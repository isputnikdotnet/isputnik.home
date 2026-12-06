// Email reminders about expiring documents (docs/documents-plan.md, L1, "Email
// reminders — per paper"; the owner, 2026-12-05). A reminder is set ON THE PAPER,
// by whoever edits its valid-until date: how long before, whether again on the
// day, and for whom — people and groups among those who can open its library.
// The 2026-12-02 broadcast to everyone who could open a library is gone.
//
// Run by the nightly Document lifecycle job. An email names the library and the
// date, never a title, a file name or a correspondent: an email leaves the house,
// and the main database (where mail is queued and logged) holds nothing that says
// what a paper is. What was told is recorded in the documents database, per paper,
// person, kind and date, so nobody hears the same thing twice and a new
// valid-until date is told afresh.
//
// Gated three ways: the server's switch (Notifications, on unless an admin turned
// it off), a configured mail relay, and documents being unlocked.
import { config } from "../../../config.js";
import { db } from "../../../db.js";
import { isMailConfigured, sendMail } from "../../../core/mail.js";
import { renderEmail } from "../../../core/email-template.js";
import { documentRemindersEnabled, getNotificationSettings } from "../../../core/notifications.js";
import { canUserAccessLibrary, accessibleLibraryIds, libraryCapabilities } from "../shared/library-access.js";
import { documentsLocked } from "./sealed/library.js";
import { today } from "./lifecycle.js";
import { autoDisposalOn, scheduledDisposals } from "./retention.js";
import type { UserRow } from "../../../db/rows.js";

const FOOTER = "— Automated reminder from your iSputnik server.";

/** How long before its date a reminder may go: a week, a month, three months, a year. */
export const REMINDER_LEAD_DAYS = [7, 30, 90, 365] as const;
/** A reminder for more people than this is a mailing list, not a reminder. */
export const MAX_REMINDER_RECIPIENTS = 20;

export interface ReminderRecipient { type: "user" | "group"; id: string }
export interface DocumentReminder { leadDays: number; onDay: boolean; recipients: ReminderRecipient[] }

/** Whether a reminder set now would go out, and if not, why: the form says so
 *  instead of taking one that never would. */
export function reminderDelivery(): "ok" | "noMail" | "off" {
  if (!isMailConfigured()) return "noMail";
  return getNotificationSettings().documentReminders ? "ok" : "off";
}

/** The reminder set on a paper, or null. */
export function documentReminder(itemId: string): DocumentReminder | null {
  const row = db.prepare("SELECT lead_days, on_day, recipients FROM document_reminders WHERE item_id = ?").get(itemId) as
    { lead_days: number; on_day: number; recipients: string } | undefined;
  if (!row) return null;
  return { leadDays: row.lead_days, onDay: row.on_day === 1, recipients: parseRecipients(row.recipients) };
}

function parseRecipients(text: string): ReminderRecipient[] {
  try {
    const list = JSON.parse(text) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter((entry): entry is ReminderRecipient =>
      typeof entry === "object" && entry !== null && (entry.type === "user" || entry.type === "group") && typeof entry.id === "string");
  } catch {
    return [];
  }
}

/** Set a paper's reminder, or take it away (null). Recipients are checked by the
 *  caller against reminderCandidates. */
export function setDocumentReminder(itemId: string, reminder: DocumentReminder | null, by: string): void {
  if (!reminder || reminder.recipients.length === 0) {
    db.prepare("DELETE FROM document_reminders WHERE item_id = ?").run(itemId);
    return;
  }
  db.prepare(`
    INSERT INTO document_reminders (item_id, lead_days, on_day, recipients, set_by, set_at)
    VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(item_id) DO UPDATE SET lead_days = excluded.lead_days, on_day = excluded.on_day,
      recipients = excluded.recipients, set_by = excluded.set_by, set_at = excluded.set_at
  `).run(itemId, reminder.leadDays, reminder.onDay ? 1 : 0, JSON.stringify(reminder.recipients), by);
}

interface Person { id: string; name: string; hasEmail: boolean }
interface Group { id: string; name: string }

/** Who a reminder for a paper in this library may be for: the active members who
 *  can open it, and the groups with at least one of them. */
export function reminderCandidates(libraryId: string): { users: Person[]; groups: Group[] } {
  const users = (db.prepare(`
    SELECT id, role, display_name, email FROM users WHERE is_active = 1 AND deleted_at IS NULL ORDER BY display_name COLLATE NOCASE
  `).all() as Pick<UserRow, "id" | "role" | "display_name" | "email">[])
    .filter((user) => canUserAccessLibrary({ id: libraryId }, user.id, user.role));
  const ids = new Set(users.map((user) => user.id));
  const members = db.prepare("SELECT group_id, user_id FROM group_members").all() as { group_id: string; user_id: string }[];
  const withSomeone = new Set(members.filter((row) => ids.has(row.user_id)).map((row) => row.group_id));
  const groups = (db.prepare("SELECT id, name FROM user_groups ORDER BY name COLLATE NOCASE").all() as Group[])
    .filter((group) => withSomeone.has(group.id));
  return {
    users: users.map((user) => ({ id: user.id, name: user.display_name, hasEmail: Boolean(user.email) })),
    groups
  };
}

/** A reminder's recipients with their names, dropping any that no longer exist. */
export function namedRecipients(recipients: ReminderRecipient[]): (ReminderRecipient & { name: string })[] {
  const userName = db.prepare("SELECT display_name AS name FROM users WHERE id = ? AND deleted_at IS NULL");
  const groupName = db.prepare("SELECT name FROM user_groups WHERE id = ?");
  return recipients.flatMap((recipient) => {
    const row = (recipient.type === "user" ? userName : groupName).get(recipient.id) as { name: string } | undefined;
    return row ? [{ ...recipient, name: row.name }] : [];
  });
}

type Kind = "soon" | "expired";
interface Due { itemId: string; kind: Kind; expiresOn: string; libraryName: string }

const pad = (n: number) => String(n).padStart(2, "0");
/** The day lead days before a YYYY-MM-DD date, in the same form. */
function daysBefore(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const at = new Date(year, month - 1, day - days);
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}
const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Send the reminders that are due. Returns how many emails were queued. */
export function sendExpiryReminders(now = new Date()): number {
  if (!documentRemindersEnabled() || documentsLocked()) return 0;
  const on = today(now);
  const reminders = db.prepare(`
    SELECT document_reminders.item_id AS itemId, document_reminders.lead_days AS leadDays,
      document_reminders.on_day AS onDay, document_reminders.recipients AS recipients,
      document_lifecycle.expires_on AS expiresOn, library_items.library_id AS libraryId, libraries.name AS libraryName
    FROM document_reminders
    JOIN document_lifecycle ON document_lifecycle.item_id = document_reminders.item_id
    JOIN library_items ON library_items.id = document_reminders.item_id AND library_items.deleted_at IS NULL
    JOIN libraries ON libraries.id = library_items.library_id
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    WHERE document_lifecycle.archived_at IS NULL AND document_lifecycle.expires_on IS NOT NULL
  `).all() as { itemId: string; leadDays: number; onDay: number; recipients: string; expiresOn: string; libraryId: string; libraryName: string }[];

  const people = new Map((db.prepare(`
    SELECT id, role, email, display_name FROM users
    WHERE is_active = 1 AND deleted_at IS NULL AND email IS NOT NULL AND email <> ''
  `).all() as Pick<UserRow, "id" | "role" | "email" | "display_name">[]).map((person) => [person.id, person]));
  const membersOf = db.prepare("SELECT user_id FROM group_members WHERE group_id = ?");
  const told = db.prepare("SELECT 1 FROM document_reminders_sent WHERE item_id = ? AND user_id = ? AND kind = ? AND expires_on = ?");

  // What each person is to hear tonight.
  const dueFor = new Map<string, Due[]>();
  for (const reminder of reminders) {
    const kind: Kind | null = reminder.expiresOn <= on
      ? (reminder.onDay === 1 ? "expired" : null)
      : (daysBefore(reminder.expiresOn, reminder.leadDays) <= on ? "soon" : null);
    if (!kind) continue;
    const userIds = new Set<string>();
    for (const recipient of parseRecipients(reminder.recipients)) {
      if (recipient.type === "user") userIds.add(recipient.id);
      else for (const row of membersOf.all(recipient.id) as { user_id: string }[]) userIds.add(row.user_id);
    }
    for (const userId of userIds) {
      const person = people.get(userId);
      // Only someone who can still open the paper hears about it.
      if (!person || !canUserAccessLibrary({ id: reminder.libraryId }, person.id, person.role)) continue;
      if (told.get(reminder.itemId, person.id, kind, reminder.expiresOn)) continue;
      const list = dueFor.get(person.id) ?? [];
      list.push({ itemId: reminder.itemId, kind, expiresOn: reminder.expiresOn, libraryName: reminder.libraryName });
      dueFor.set(person.id, list);
    }
  }

  const mark = db.prepare(`
    INSERT OR IGNORE INTO document_reminders_sent (item_id, user_id, kind, expires_on, sent_at)
    VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  `);
  let emails = 0;
  for (const [userId, due] of dueFor) {
    const person = people.get(userId)!;
    // Marked before sending: a relay that fails tonight must not turn into the
    // same email every night after. A reminder is best-effort, like every
    // notification the app sends.
    db.transaction(() => { for (const row of due) mark.run(row.itemId, person.id, row.kind, row.expiresOn); })();
    const lines = [...due]
      .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))
      .map((row) => row.expiresOn > on
        ? `A document in “${row.libraryName}” expires on ${longDate(row.expiresOn)}.`
        : row.expiresOn === on
          ? `A document in “${row.libraryName}” expires today.`
          : `A document in “${row.libraryName}” expired on ${longDate(row.expiresOn)}.`);
    const subject = due.length === 1 ? "A document reminder" : "Documents need your attention";
    const { html, text } = renderEmail({
      title: subject,
      preheader: lines.join(" "),
      blocks: [
        { kind: "text", text: `Hello ${person.display_name},` },
        ...lines.map((line) => ({ kind: "text" as const, text: line })),
        { kind: "button", label: "Open Documents", url: `${config.appUrl.replace(/\/+$/, "")}/documents` },
        { kind: "note", text: "This email does not say which document: sign in on your home network to see it. You get it because someone set a reminder for you on the paper; they, or anyone who may edit it, can change that." }
      ],
      footnote: FOOTER
    });
    emails += 1;
    void sendMail({ to: person.email as string, subject, text, html }).catch(() => { /* best-effort */ });
  }
  return emails;
}

/** How far ahead a retention rule's deletion is told. */
export const DISPOSAL_NOTICE_DAYS = 14;

/** Send notice of documents a retention rule will move to the recycle bin within
 *  DISPOSAL_NOTICE_DAYS, to the members who could keep them (those who may delete
 *  in their library: a retention rule, Keep forever included, needs that right). Counts and the first date only, like the expiry reminders;
 *  told once per document, person and date. Only while automatic deletion is on:
 *  otherwise nothing is deleted to warn about. Returns how many emails. */
export function sendDisposalNotices(now = new Date()): number {
  if (!documentRemindersEnabled() || !autoDisposalOn() || documentsLocked()) return 0;
  const from = today(now);
  const until = today(new Date(now.getFullYear(), now.getMonth(), now.getDate() + DISPOSAL_NOTICE_DAYS));
  const people = db.prepare(`
    SELECT id, role, email, display_name FROM users
    WHERE is_active = 1 AND deleted_at IS NULL AND email IS NOT NULL AND email <> ''
  `).all() as Pick<UserRow, "id" | "role" | "email" | "display_name">[];
  const told = db.prepare("SELECT 1 FROM document_disposal_notices WHERE item_id = ? AND user_id = ? AND dispose_on = ?");
  const mark = db.prepare(`
    INSERT OR IGNORE INTO document_disposal_notices (item_id, user_id, dispose_on, sent_at)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  `);
  let emails = 0;
  for (const person of people) {
    const keepers = [...accessibleLibraryIds(person.id, person.role, "document")]
      .filter((id) => libraryCapabilities({ id }, person.id, person.role).canDelete);
    // Today's have already gone to the bin (runRetention runs first).
    const due = [...scheduledDisposals(keepers, until)]
      .filter(([itemId, date]) => date > from && !told.get(itemId, person.id, date));
    if (due.length === 0) continue;
    // Marked before sending, as the expiry reminders are.
    db.transaction(() => { for (const [itemId, date] of due) mark.run(itemId, person.id, date); })();
    const first = due.map(([, date]) => date).sort()[0];
    const when = new Date(`${first}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    const line = `${due.length} ${due.length === 1 ? "document is" : "documents are"} due to go to the recycle bin by ${due.length === 1 ? "its" : "their"} retention ${due.length === 1 ? "rule" : "rules"}, the first on ${when}.`;
    const subject = "Documents will be deleted soon";
    const { html, text } = renderEmail({
      title: subject,
      preheader: line,
      blocks: [
        { kind: "text", text: `Hello ${person.display_name},` },
        { kind: "text", text: line },
        { kind: "text", text: "To keep one, open it and set its retention to Keep forever, or protect it from deletion. In Documents, the filter Scheduled for deletion lists them." },
        { kind: "button", label: "Open Documents", url: `${config.appUrl.replace(/\/+$/, "")}/documents` },
        { kind: "note", text: "This email does not say which documents: sign in on your home network to see them. Your administrator can turn these reminders off under Notifications." }
      ],
      footnote: FOOTER
    });
    emails += 1;
    void sendMail({ to: person.email as string, subject, text, html }).catch(() => { /* best-effort */ });
  }
  return emails;
}
