// Photos of sensitive papers in Gallery (docs/sensitive-info-plan.md, P2): what is
// kept about them and who is shown it. The finding itself comes from check.ts.
//
// Only the KIND is kept — "looks like a bank card" — never the number or words
// that were read. A finding is shown only to someone who opens the photo through
// its library: never to a person who sees it because someone in it was shared with
// them (people-access.ts), never to guests, and never counted on a page that holds
// photos the viewer could not open otherwise.
//
// It only suggests. Nothing is moved or hidden by itself; "Send to Documents"
// (document/from-gallery.ts) is offered, and "Not sensitive" quiets a photo until a
// newer check finds a kind on it that the older one did not.
import { db } from "../../../../db.js";
import { SENSITIVE_KINDS, type SensitiveConfidence, type SensitiveFinding, type SensitiveKind } from "../../shared/sensitive.js";

const SETTING_KEY = "gallery.sensitive";

/** Whether photos are checked at all. On until an administrator says otherwise
 *  (owner, 2026-12-12); it needs search by what a photo shows, too (check.ts). */
export function photoCheckOn(): boolean {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SETTING_KEY) as { value: string } | undefined;
  return row?.value !== "off";
}

export function setPhotoCheck(on: boolean, userId: string): void {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(SETTING_KEY, on ? "on" : "off", userId);
}

/** Keeps what one look at a photo found. A kind it had not found before brings a
 *  dismissed photo back; the same kinds again leave it quiet. */
export function recordPhotoFindings(itemId: string, findings: SensitiveFinding[], version: number, candidate: boolean): void {
  db.transaction(() => {
    const before = new Set((db.prepare("SELECT kind FROM gallery_sensitive WHERE item_id = ?").all(itemId) as { kind: string }[]).map((row) => row.kind));
    db.prepare("DELETE FROM gallery_sensitive WHERE item_id = ?").run(itemId);
    const insert = db.prepare("INSERT INTO gallery_sensitive (item_id, kind, confidence) VALUES (?, ?, ?)");
    for (const finding of findings) insert.run(itemId, finding.kind, finding.confidence);
    const newKind = findings.some((finding) => !before.has(finding.kind)) ? 1 : 0;
    db.prepare(`
      INSERT INTO gallery_sensitive_checked (item_id, version, candidate) VALUES (?, ?, ?)
      ON CONFLICT(item_id) DO UPDATE SET version = excluded.version, candidate = excluded.candidate,
        dismissed_at = CASE WHEN ? THEN NULL ELSE gallery_sensitive_checked.dismissed_at END,
        dismissed_by = CASE WHEN ? THEN NULL ELSE gallery_sensitive_checked.dismissed_by END
    `).run(itemId, version, candidate ? 1 : 0, newKind, newKind);
  })();
}

/** The SQL for a timeline row's findings, as "kind:confidence,…" (null for none);
 *  dismissed ones left out. For ASSET_COLUMNS. */
export const SENSITIVE_COLUMN_SQL = `(SELECT group_concat(gs.kind || ':' || gs.confidence, ',') FROM gallery_sensitive gs
    WHERE gs.item_id = library_items.id
      AND NOT EXISTS (SELECT 1 FROM gallery_sensitive_checked gsc WHERE gsc.item_id = gs.item_id AND gsc.dismissed_at IS NOT NULL))`;

/** That column, read: surest first, then in the kinds' order. */
export function parseSensitiveColumn(value: string | null): { kind: SensitiveKind; confidence: SensitiveConfidence }[] {
  if (!value) return [];
  const out: { kind: SensitiveKind; confidence: SensitiveConfidence }[] = [];
  for (const part of value.split(",")) {
    const [kind, confidence] = part.split(":");
    if ((SENSITIVE_KINDS as readonly string[]).includes(kind) && (confidence === "checked" || confidence === "likely")) {
      out.push({ kind: kind as SensitiveKind, confidence });
    }
  }
  return out.sort((a, b) => (a.confidence === b.confidence ? SENSITIVE_KINDS.indexOf(a.kind) - SENSITIVE_KINDS.indexOf(b.kind) : a.confidence === "checked" ? -1 : 1));
}

/** The timeline filter: photos that look sensitive, of these kinds (empty = any),
 *  in the libraries the viewer opens (`libIds`, never a photo seen only through a
 *  shared person). Nothing while the check is off. */
export function sensitiveFilterSql(kinds: string[], libIds: readonly string[]): { sql: string; params: unknown[] } {
  if (!photoCheckOn()) return { sql: "0", params: [] };
  const wanted = kinds.filter((kind): kind is SensitiveKind => (SENSITIVE_KINDS as readonly string[]).includes(kind));
  return {
    sql: `library_items.library_id IN (SELECT value FROM json_each(?)) AND EXISTS (
      SELECT 1 FROM gallery_sensitive gs
      WHERE gs.item_id = library_items.id
        AND NOT EXISTS (SELECT 1 FROM gallery_sensitive_checked gsc WHERE gsc.item_id = gs.item_id AND gsc.dismissed_at IS NOT NULL)
        ${wanted.length > 0 ? `AND gs.kind IN (${wanted.map(() => "?").join(", ")})` : ""})`,
    params: [JSON.stringify(libIds), ...wanted]
  };
}

/** How many photos of each kind the viewer's libraries hold; only kinds with any. */
export function sensitiveFacet(libIds: readonly string[]): { id: SensitiveKind; count: number }[] {
  if (libIds.length === 0 || !photoCheckOn()) return [];
  const rows = db.prepare(`
    SELECT gs.kind AS id, COUNT(*) AS count
    FROM gallery_sensitive gs
    JOIN library_items ON library_items.id = gs.item_id AND library_items.deleted_at IS NULL
    WHERE library_items.library_id IN (SELECT value FROM json_each(?))
      AND NOT EXISTS (SELECT 1 FROM gallery_sensitive_checked gsc WHERE gsc.item_id = gs.item_id AND gsc.dismissed_at IS NOT NULL)
    GROUP BY gs.kind
  `).all(JSON.stringify(libIds)) as { id: SensitiveKind; count: number }[];
  return SENSITIVE_KINDS.map((kind) => rows.find((row) => row.id === kind)).filter((row): row is { id: SensitiveKind; count: number } => row != null);
}

/** "Not sensitive". False when the photo had nothing to dismiss. */
export function dismissPhotoSensitive(itemId: string, userId: string): boolean {
  return db.prepare(`
    UPDATE gallery_sensitive_checked SET dismissed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), dismissed_by = ?
    WHERE item_id = ? AND dismissed_at IS NULL AND EXISTS (SELECT 1 FROM gallery_sensitive WHERE gallery_sensitive.item_id = ?)
  `).run(userId, itemId, itemId).changes === 1;
}
