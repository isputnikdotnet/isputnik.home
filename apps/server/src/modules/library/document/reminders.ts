// Email reminders about expiring documents (docs/documents-plan.md, "Document
// lifecycle", L1; the owner's answer: email off unless turned on, and without
// titles).
//
// Run by the nightly Document lifecycle job. Each member who can open papers that
// expire within the reminder window, or already have, gets one email that COUNTS
// them and links to Documents — never a title, a file name or a correspondent: an
// email leaves the house, and the main database (where mail is queued and logged)
// holds nothing that says what a paper is. What was told is recorded in the
// documents database, per document, person, kind and date, so nobody hears the
// same thing twice and a new valid-until date is told afresh.
//
// Gated three ways: the admin's switch (Notifications, off by default), a
// configured mail relay, and documents being unlocked.
import { config } from "../../../config.js";
import { db } from "../../../db.js";
import { sendMail } from "../../../core/mail.js";
import { renderEmail } from "../../../core/email-template.js";
import { documentRemindersEnabled } from "../../../core/notifications.js";
import { accessibleLibraryIds, libraryCapabilities } from "../shared/library-access.js";
import { documentsLocked } from "./sealed/library.js";
import { soonUntil, today } from "./lifecycle.js";
import { autoDisposalOn, scheduledDisposals } from "./retention.js";
import type { UserRow } from "../../../db/rows.js";

const FOOTER = "— Automated reminder from your iSputnik server.";

type Kind = "soon" | "expired";
interface Due { itemId: string; kind: Kind; expiresOn: string }

/** The papers in these libraries this person has not been told about yet. */
function untold(userId: string, libraryIds: string[], now: Date): Due[] {
  if (libraryIds.length === 0) return [];
  const rows = db.prepare(`
    SELECT document_lifecycle.item_id AS itemId, document_lifecycle.expires_on AS expiresOn,
      CASE WHEN document_lifecycle.expires_on < ? THEN 'expired' ELSE 'soon' END AS kind
    FROM document_lifecycle
    JOIN library_items ON library_items.id = document_lifecycle.item_id AND library_items.deleted_at IS NULL
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    WHERE document_lifecycle.archived_at IS NULL AND document_lifecycle.expires_on IS NOT NULL
      AND document_lifecycle.expires_on <= ?
      AND library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
  `).all(today(now), soonUntil(now), ...libraryIds) as Due[];
  const told = db.prepare("SELECT 1 FROM document_reminders_sent WHERE item_id = ? AND user_id = ? AND kind = ? AND expires_on = ?");
  return rows.filter((row) => !told.get(row.itemId, userId, row.kind, row.expiresOn));
}

/** Send the reminders that are due. Returns how many emails were queued. */
export function sendExpiryReminders(now = new Date()): number {
  if (!documentRemindersEnabled() || documentsLocked()) return 0;
  const people = db.prepare(`
    SELECT id, role, email, display_name FROM users
    WHERE is_active = 1 AND deleted_at IS NULL AND email IS NOT NULL AND email <> ''
  `).all() as Pick<UserRow, "id" | "role" | "email" | "display_name">[];
  const mark = db.prepare(`
    INSERT OR IGNORE INTO document_reminders_sent (item_id, user_id, kind, expires_on, sent_at)
    VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  `);
  let emails = 0;
  for (const person of people) {
    const due = untold(person.id, [...accessibleLibraryIds(person.id, person.role, "document")], now);
    if (due.length === 0) continue;
    // Marked before sending: a relay that fails tonight must not turn into the
    // same email every night after. A reminder is best-effort, like every
    // notification the app sends.
    db.transaction(() => { for (const row of due) mark.run(row.itemId, person.id, row.kind, row.expiresOn); })();
    const expired = due.filter((row) => row.kind === "expired").length;
    const soon = due.length - expired;
    const lines = [
      soon > 0 ? `${soon} ${soon === 1 ? "document expires" : "documents expire"} within the next 60 days.` : null,
      expired > 0 ? `${expired} ${expired === 1 ? "document has" : "documents have"} expired.` : null
    ].filter((line): line is string => line !== null);
    const subject = "Documents need your attention";
    const { html, text } = renderEmail({
      title: subject,
      preheader: lines.join(" "),
      blocks: [
        { kind: "text", text: `Hello ${person.display_name},` },
        ...lines.map((line) => ({ kind: "text" as const, text: line })),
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
