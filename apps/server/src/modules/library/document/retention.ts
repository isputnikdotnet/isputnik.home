// Retention rules (docs/documents-plan.md, "Document lifecycle", L3).
//
// Keep forever is the default and stays the default: a document is ever deleted
// by a rule only when someone chose "Delete automatically" for it, or chose
// "Follow its category" for a category that has a rule, AND an administrator
// switched automatic deletion on for the install. Even then a rule only puts the
// document in the recycle bin (bin.ts); the bin's own window, or a person, does
// the rest. A protected document is never touched.
//
// The disposal date is never stored: it is worked out each time from the rule and
// the date it counts from, so a change to either shows at once. Months and years
// add to the calendar date and clamp to the month's last day (31 January + 1
// month = 28 or 29 February).
import { db, logActivity } from "../../../db.js";
import { BinError, binDocument } from "./bin.js";
import { documentsLocked } from "./sealed/library.js";
import { today } from "./lifecycle.js";

export type RetentionMode = "keep" | "category" | "delete";
export type RetentionFrom = "expiry" | "archive" | "paper" | "added" | "date";

export interface RetentionRule {
  from: RetentionFrom;
  months: number;
  days: number;
  /** For from = "date": the day itself. */
  disposeOn: string | null;
}

/** The periods offered, in months or days. */
export const RETENTION_PERIODS = [
  { days: 30, months: 0 }, { days: 90, months: 0 }, { days: 0, months: 6 },
  { days: 0, months: 12 }, { days: 0, months: 36 }, { days: 0, months: 60 }, { days: 0, months: 84 }, { days: 0, months: 120 }
] as const;

const AUTO_KEY = "documents.auto_disposal";

export function autoDisposalOn(): boolean {
  return (db.prepare("SELECT value FROM app_settings WHERE key = ?").get(AUTO_KEY) as { value: string } | undefined)?.value === "on";
}

export function setAutoDisposal(on: boolean, userId: string): void {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(AUTO_KEY, on ? "on" : "off", userId);
}

// ── Dates ───────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD plus months (clamped to the month's last day) and then days. */
export function addPeriod(start: string, months: number, days: number): string {
  const [y, m, d] = start.split("-").map(Number);
  const totalMonths = y * 12 + (m - 1) + months;
  const year = Math.floor(totalMonths / 12);
  const month = totalMonths % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const date = new Date(Date.UTC(year, month, Math.min(d, last)));
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** An ISO time as the server's local date (its TZ), the way the paper's dates are kept. */
function localDate(iso: string): string {
  return today(new Date(iso));
}

// ── The rule a document follows ───────────────────────────────────────────────

interface Facts {
  id: string;
  retention: RetentionMode;
  retention_from: RetentionFrom | null;
  retention_months: number | null;
  retention_days: number | null;
  dispose_on: string | null;
  protected: number;
  expires_on: string | null;
  archived_at: string | null;
  document_date: string | null;
  discovered_at: string;
  category_from: RetentionFrom | null;
  category_months: number | null;
  category_days: number | null;
}

const FACTS = `
  SELECT library_items.id AS id,
    COALESCE(document_lifecycle.retention, 'keep') AS retention,
    document_lifecycle.retention_from, document_lifecycle.retention_months, document_lifecycle.retention_days,
    document_lifecycle.dispose_on, COALESCE(document_lifecycle.protected, 0) AS protected,
    document_lifecycle.expires_on, document_lifecycle.archived_at,
    document_items.document_date, library_items.discovered_at,
    document_category_retention.retention_from AS category_from,
    document_category_retention.retention_months AS category_months,
    document_category_retention.retention_days AS category_days
  FROM library_items
  JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
  LEFT JOIN document_lifecycle ON document_lifecycle.item_id = library_items.id
  LEFT JOIN document_item_category ON document_item_category.item_id = library_items.id
  LEFT JOIN document_category_retention ON document_category_retention.category_id = document_item_category.category_id
  WHERE library_items.deleted_at IS NULL
`;

export interface RetentionPlan {
  /** What the document is set to. */
  mode: RetentionMode;
  /** Where the rule in force comes from; "none" = kept forever. */
  source: "document" | "category" | "none";
  rule: RetentionRule | null;
  /** When it goes to the bin; null when it never does, or the date it counts from is missing. */
  disposeDate: string | null;
  /** Set when a rule applies but cannot be worked out: that date is missing. */
  missing: RetentionFrom | null;
  protected: boolean;
}

function planOf(facts: Facts): RetentionPlan {
  const own: RetentionRule | null = facts.retention === "delete" && facts.retention_from
    ? { from: facts.retention_from, months: facts.retention_months ?? 0, days: facts.retention_days ?? 0, disposeOn: facts.dispose_on }
    : null;
  const category: RetentionRule | null = facts.retention === "category" && facts.category_from
    ? { from: facts.category_from, months: facts.category_months ?? 0, days: facts.category_days ?? 0, disposeOn: null }
    : null;
  const rule = own ?? category;
  const source = own ? "document" : category ? "category" : "none";
  const base = { mode: facts.retention, source, rule, protected: facts.protected === 1 } as const;
  if (!rule) return { ...base, disposeDate: null, missing: null };
  const start = rule.from === "date" ? rule.disposeOn
    : rule.from === "expiry" ? facts.expires_on
    : rule.from === "archive" ? (facts.archived_at ? localDate(facts.archived_at) : null)
    : rule.from === "paper" ? facts.document_date
    : localDate(facts.discovered_at);
  if (!start) return { ...base, disposeDate: null, missing: rule.from };
  return { ...base, disposeDate: rule.from === "date" ? start : addPeriod(start, rule.months, rule.days), missing: null };
}

/** One document's plan. Null when there is no such document. */
export function retentionPlan(itemId: string): RetentionPlan | null {
  const facts = db.prepare(`${FACTS} AND library_items.id = ?`).get(itemId) as Facts | undefined;
  return facts ? planOf(facts) : null;
}

/** Documents in these libraries that a rule sends to the bin on or before `until`, with the date. */
export function scheduledDisposals(libraryIds: string[], until: string): Map<string, string> {
  const out = new Map<string, string>();
  if (libraryIds.length === 0) return out;
  const rows = db.prepare(`${FACTS} AND library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
    AND (document_lifecycle.retention = 'delete' OR (document_lifecycle.retention = 'category' AND document_category_retention.category_id IS NOT NULL))
  `).all(...libraryIds) as Facts[];
  for (const row of rows) {
    const plan = planOf(row);
    if (plan.disposeDate && !plan.protected && plan.disposeDate <= until) out.set(row.id, plan.disposeDate);
  }
  return out;
}

// ── Setting a rule ───────────────────────────────────────────────────────────

export class RetentionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetentionError";
  }
}

/** Set what a document is kept by. A "delete" rule needs a date to count from
 *  and either a period or (from "date") the day itself. */
export function setDocumentRetention(itemId: string, mode: RetentionMode, rule: RetentionRule | null): void {
  db.prepare("INSERT OR IGNORE INTO document_lifecycle (item_id) VALUES (?)").run(itemId);
  if (mode !== "delete") {
    db.prepare("UPDATE document_lifecycle SET retention = ?, retention_from = NULL, retention_months = NULL, retention_days = NULL, dispose_on = NULL WHERE item_id = ?").run(mode, itemId);
    return;
  }
  if (!rule) throw new RetentionError("Say when it is to be deleted.");
  if (rule.from === "date") {
    if (!rule.disposeOn) throw new RetentionError("Choose the date it is to be deleted.");
  } else if (rule.months + rule.days <= 0) {
    throw new RetentionError("Choose how long it is kept.");
  }
  db.prepare("UPDATE document_lifecycle SET retention = 'delete', retention_from = ?, retention_months = ?, retention_days = ?, dispose_on = ? WHERE item_id = ?")
    .run(rule.from, rule.from === "date" ? null : rule.months, rule.from === "date" ? null : rule.days, rule.from === "date" ? rule.disposeOn : null, itemId);
}

// ── Category rules ───────────────────────────────────────────────────────────

export type CategoryRule = { from: Exclude<RetentionFrom, "date">; months: number; days: number };

export function categoryRetention(): Map<string, CategoryRule> {
  const rows = db.prepare("SELECT category_id, retention_from, retention_months, retention_days FROM document_category_retention").all() as
    { category_id: string; retention_from: CategoryRule["from"]; retention_months: number; retention_days: number }[];
  return new Map(rows.map((row) => [row.category_id, { from: row.retention_from, months: row.retention_months, days: row.retention_days }]));
}

export function setCategoryRetention(categoryId: string, rule: CategoryRule | null): void {
  if (rule === null) {
    db.prepare("DELETE FROM document_category_retention WHERE category_id = ?").run(categoryId);
    return;
  }
  if (rule.months + rule.days <= 0) throw new RetentionError("Choose how long documents of this kind are kept.");
  db.prepare(`
    INSERT INTO document_category_retention (category_id, retention_from, retention_months, retention_days) VALUES (?, ?, ?, ?)
    ON CONFLICT(category_id) DO UPDATE SET retention_from = excluded.retention_from, retention_months = excluded.retention_months,
      retention_days = excluded.retention_days, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  `).run(categoryId, rule.from, rule.months, rule.days);
}

/** What a category rule WOULD do, before it is saved: how many documents set to
 *  follow this category it would schedule, and the earliest date. Across the
 *  whole server (the categories page is an administrator's), counts only. */
export function previewCategoryRule(categoryId: string, rule: CategoryRule): { documents: number; earliest: string | null; dueNow: number } {
  const rows = db.prepare(`${FACTS} AND document_item_category.category_id = ? AND document_lifecycle.retention = 'category'`).all(categoryId) as Facts[];
  let documents = 0;
  let earliest: string | null = null;
  let dueNow = 0;
  const now = today();
  for (const row of rows) {
    const plan = planOf({ ...row, category_from: rule.from, category_months: rule.months, category_days: rule.days });
    if (!plan.disposeDate || plan.protected) continue;
    documents += 1;
    if (earliest === null || plan.disposeDate < earliest) earliest = plan.disposeDate;
    if (plan.disposeDate <= now) dueNow += 1;
  }
  return { documents, earliest, dueNow };
}

// ── The nightly run ──────────────────────────────────────────────────────────

/** Put in the bin what a rule says is due. Only with automatic deletion on and
 *  documents unlocked; each one is checked again just before, and a protected,
 *  archived-to-be or already binned document is left. Safe to run twice. */
export function runRetention(now = new Date()): { binned: number; skipped: "off" | "locked" | null } {
  if (!autoDisposalOn()) return { binned: 0, skipped: "off" };
  if (documentsLocked()) return { binned: 0, skipped: "locked" };
  const libraries = (db.prepare("SELECT id FROM libraries WHERE type = 'document'").all() as { id: string }[]).map((row) => row.id);
  const due = scheduledDisposals(libraries, today(now));
  let binned = 0;
  for (const itemId of due.keys()) {
    const plan = retentionPlan(itemId);
    if (!plan || plan.protected || !plan.disposeDate || plan.disposeDate > today(now)) continue;
    try {
      binDocument(itemId, null, "retention", now);
    } catch (err) {
      if (err instanceof BinError) continue;
      throw err;
    }
    binned += 1;
    // What happened, never what it was.
    logActivity({ event: "library.document.binned", targetType: "document", targetId: itemId, detail: "Moved a document to the recycle bin by its retention rule." });
  }
  return { binned, skipped: null };
}
