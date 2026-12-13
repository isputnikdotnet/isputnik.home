// Sensitive papers in Documents (docs/sensitive-info-plan.md, P1): which kind of
// sensitive paper a document looks like, from what it says and what it is called.
// The detector is library/shared/sensitive.ts; this file runs it over documents
// and keeps what it found in the documents database (document_sensitive), the
// kind and how sure, never the number that matched.
//
// It only suggests. A document in a Standard library that looks like a passport
// is offered a move to an encrypted library; nothing is moved, hidden or locked
// by itself. "Not sensitive" quiets a document for good, until a newer detector
// finds a kind on it that the older one did not.
//
// On unless an administrator turns it off (owner, 2026-12-12): it reads nothing
// that is not already read, and sends nothing anywhere.
import { db } from "../../../db.js";
import { SENSITIVE_DETECTOR_VERSION, SENSITIVE_KINDS, detectSensitive, paperKind, sortFindings, type SensitiveConfidence, type SensitiveFinding, type SensitiveKind, type SensitivePaper } from "../shared/sensitive.js";
import { paperPhrases } from "../shared/sensitive-phrases.js";
import { documentPagesText } from "./text/search.js";

const SETTING_KEY = "documents.sensitive";

/** Whether documents are checked at all. On until an administrator says otherwise. */
export function sensitiveCheckOn(): boolean {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SETTING_KEY) as { value: string } | undefined;
  return row?.value !== "off";
}

export function setSensitiveCheck(on: boolean, userId: string): void {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(SETTING_KEY, on ? "on" : "off", userId);
}

/** Look at one document again: its title, file name and text. Returns what it
 *  found, whether shown or dismissed; [] when the check is off. */
export function checkDocumentSensitive(itemId: string): SensitiveFinding[] {
  if (!sensitiveCheckOn()) return [];
  const facts = db.prepare("SELECT title, relative_path FROM document_items WHERE item_id = ?").get(itemId) as { title: string | null; relative_path: string } | undefined;
  if (!facts) return [];
  const text = [facts.title ?? "", facts.relative_path.split("/").pop() ?? "", ...documentPagesText(itemId).map((page) => page.text)].join("\n");
  const findings = detectSensitive(text, paperPhrases());
  db.transaction(() => {
    const before = new Set((db.prepare("SELECT kind FROM document_sensitive WHERE item_id = ?").all(itemId) as { kind: string }[]).map((row) => row.kind));
    db.prepare("DELETE FROM document_sensitive WHERE item_id = ?").run(itemId);
    db.prepare("DELETE FROM document_sensitive_paper WHERE item_id = ?").run(itemId);
    const paper = findings.find((finding) => finding.paper)?.paper;
    if (paper) db.prepare("INSERT INTO document_sensitive_paper (item_id, paper) VALUES (?, ?)").run(itemId, paper);
    const insert = db.prepare("INSERT INTO document_sensitive (item_id, kind, confidence) VALUES (?, ?, ?)");
    for (const finding of findings) insert.run(itemId, finding.kind, finding.confidence);
    // A kind it had not found before brings a dismissed document back.
    const newKind = findings.some((finding) => !before.has(finding.kind));
    db.prepare(`
      INSERT INTO document_sensitive_checked (item_id, version) VALUES (?, ?)
      ON CONFLICT(item_id) DO UPDATE SET version = excluded.version,
        dismissed_at = CASE WHEN ? THEN NULL ELSE document_sensitive_checked.dismissed_at END,
        dismissed_by = CASE WHEN ? THEN NULL ELSE document_sensitive_checked.dismissed_by END
    `).run(itemId, SENSITIVE_DETECTOR_VERSION, newKind ? 1 : 0, newKind ? 1 : 0);
  })();
  return findings;
}

/** Documents whose text has been read and that this version of the detector
 *  has not looked at yet. */
function documentsToCheck(): string[] {
  return (db.prepare(`
    SELECT library_items.id FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
    LEFT JOIN document_sensitive_checked ON document_sensitive_checked.item_id = library_items.id
    WHERE library_items.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM document_pages WHERE document_pages.item_id = library_items.id)
      AND (document_sensitive_checked.item_id IS NULL OR document_sensitive_checked.version < ?)
  `).all(SENSITIVE_DETECTOR_VERSION) as { id: string }[]).map((row) => row.id);
}

/** The weekly check: every document not yet looked at by this version. */
export function checkPendingDocuments(): { checked: number; flagged: number } {
  let flagged = 0;
  const ids = documentsToCheck();
  for (const id of ids) if (checkDocumentSensitive(id).length > 0) flagged += 1;
  return { checked: ids.length, flagged };
}

export interface SensitiveView {
  /** Surest first; the paper, when its title named it, on its kind's entry. */
  kinds: { kind: SensitiveKind; confidence: SensitiveConfidence; paper?: SensitivePaper }[];
}

/** What is shown for each of these documents: its findings unless dismissed,
 *  and nothing while the check is off. */
export function sensitiveByIds(itemIds: string[]): Map<string, SensitiveView> {
  const out = new Map<string, SensitiveView>();
  if (itemIds.length === 0 || !sensitiveCheckOn()) return out;
  for (let start = 0; start < itemIds.length; start += 500) {
    const batch = itemIds.slice(start, start + 500);
    const rows = db.prepare(`
      SELECT document_sensitive.item_id AS id, document_sensitive.kind AS kind, document_sensitive.confidence AS confidence,
        (SELECT paper FROM document_sensitive_paper p WHERE p.item_id = document_sensitive.item_id) AS paper
      FROM document_sensitive
      LEFT JOIN document_sensitive_checked ON document_sensitive_checked.item_id = document_sensitive.item_id
      WHERE document_sensitive.item_id IN (${batch.map(() => "?").join(", ")}) AND document_sensitive_checked.dismissed_at IS NULL
    `).all(...batch) as { id: string; kind: SensitiveKind; confidence: SensitiveConfidence; paper: SensitivePaper | null }[];
    for (const row of rows) {
      const view = out.get(row.id) ?? { kinds: [] };
      const paper = row.paper && paperKind(row.paper) === row.kind ? row.paper : undefined;
      view.kinds.push(paper ? { kind: row.kind, confidence: row.confidence, paper } : { kind: row.kind, confidence: row.confidence });
      out.set(row.id, view);
    }
  }
  for (const view of out.values()) sortFindings(view.kinds);
  return out;
}

/** "Not sensitive": nothing shown for this document again, until a newer
 *  detector finds a new kind on it. False when it had nothing to dismiss. */
export function dismissSensitive(itemId: string, userId: string): boolean {
  return db.prepare(`
    UPDATE document_sensitive_checked SET dismissed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), dismissed_by = ?
    WHERE item_id = ? AND dismissed_at IS NULL AND EXISTS (SELECT 1 FROM document_sensitive WHERE document_sensitive.item_id = ?)
  `).run(userId, itemId, itemId).changes === 1;
}

/** The SQL condition (on library_items) for "flagged, not dismissed": used by
 *  the catalog's filter and facet. `kinds` empty = any kind. */
export function sensitiveCondition(kinds: string[] = []): { sql: string; params: string[] } {
  const wanted = kinds.filter((kind): kind is SensitiveKind => (SENSITIVE_KINDS as readonly string[]).includes(kind));
  return {
    sql: `EXISTS (SELECT 1 FROM document_sensitive
      LEFT JOIN document_sensitive_checked ON document_sensitive_checked.item_id = document_sensitive.item_id
      WHERE document_sensitive.item_id = library_items.id AND document_sensitive_checked.dismissed_at IS NULL
      ${wanted.length > 0 ? `AND document_sensitive.kind IN (${wanted.map(() => "?").join(", ")})` : ""})`,
    params: wanted
  };
}
