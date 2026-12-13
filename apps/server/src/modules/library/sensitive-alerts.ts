// Papers and photos that look sensitive, as an admin alert (docs/admin-alerts-plan.md,
// A2): once a day, how many documents in plain (not encrypted) libraries and how
// many photos look like a passport, a bank card and so on — counts by kind and
// library, never which ones. The alert opens afresh when NEW ones have been found
// since the day before, is kept up to date while they wait, and clears once none
// are left (moved to an encrypted library, marked "Not sensitive", deleted).
//
// One alert for every administrator, but each reads only the libraries they may
// open: an admin who cannot open a library is not told about it.
import { db } from "../../db.js";
import { clearAlert, raiseAlert, refreshOpenAlert, registerAlertView, type AdminAlert, type AlertParams, type AlertValue } from "../../core/alerts.js";
import { sensitiveCheckOn } from "./document/sensitive.js";
import { NOT_ARCHIVED } from "./document/lifecycle.js";
import { photoCheckOn } from "./gallery/sensitive/store.js";
import { accessibleLibraryIds } from "./shared/library-access.js";
import { ignoringLibraryHiders, ignoringNetworkRule } from "./shared/library-network.js";

const KEY = "outstanding";
/** Not before this local hour: after the nightly photo check (06:30) has run. */
export const SENSITIVE_ALERT_HOUR = 7;

type Source = "document" | "photo";
interface Flagged { source: Source; id: string; libraryId: string; kinds: string[] }

/** Per library: how many documents and photos (each once), the same by kind (a
 *  paper of two kinds in both), and how many of them are new. */
type ByLibrary = Record<string, { documentCount: number; photoCount: number; documents: Record<string, number>; photos: Record<string, number>; fresh: number }>;

/** Every flagged, not dismissed document in a library that is not encrypted
 *  (and not archived), and every flagged photo — what the Documents notice and
 *  Gallery's filter show. Nothing from a check that is turned off. */
function flaggedNow(): Flagged[] {
  const out: Flagged[] = [];
  if (sensitiveCheckOn()) {
    const rows = db.prepare(`
      SELECT library_items.id AS id, library_items.library_id AS libraryId, group_concat(document_sensitive.kind) AS kinds
      FROM document_sensitive
      JOIN library_items ON library_items.id = document_sensitive.item_id AND library_items.deleted_at IS NULL
      JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
      LEFT JOIN document_sensitive_checked ON document_sensitive_checked.item_id = library_items.id
      LEFT JOIN document_library_keys ON document_library_keys.library_id = library_items.library_id
      WHERE document_sensitive_checked.dismissed_at IS NULL AND document_library_keys.library_id IS NULL AND ${NOT_ARCHIVED}
      GROUP BY library_items.id
    `).all() as { id: string; libraryId: string; kinds: string }[];
    for (const row of rows) out.push({ source: "document", id: row.id, libraryId: row.libraryId, kinds: row.kinds.split(",") });
  }
  if (photoCheckOn()) {
    const rows = db.prepare(`
      SELECT library_items.id AS id, library_items.library_id AS libraryId, group_concat(gs.kind) AS kinds
      FROM gallery_sensitive gs
      JOIN library_items ON library_items.id = gs.item_id AND library_items.deleted_at IS NULL
      WHERE NOT EXISTS (SELECT 1 FROM gallery_sensitive_checked gsc WHERE gsc.item_id = gs.item_id AND gsc.dismissed_at IS NOT NULL)
      GROUP BY library_items.id
    `).all() as { id: string; libraryId: string; kinds: string }[];
    for (const row of rows) out.push({ source: "photo", id: row.id, libraryId: row.libraryId, kinds: row.kinds.split(",") });
  }
  return out;
}

/** The daily look: raise (new ones), refresh (same ones, figures moved) or clear. */
export function sweepSensitiveAlerts(): { flagged: number; fresh: number } {
  const flagged = flaggedNow();
  const seen = new Set((db.prepare("SELECT source || ':' || item_id AS id FROM sensitive_alert_seen").all() as { id: string }[]).map((row) => row.id));
  const byLibrary: ByLibrary = {};
  let fresh = 0;
  for (const item of flagged) {
    const library = (byLibrary[item.libraryId] ??= { documentCount: 0, photoCount: 0, documents: {}, photos: {}, fresh: 0 });
    if (item.source === "document") library.documentCount += 1;
    else library.photoCount += 1;
    const counts = item.source === "document" ? library.documents : library.photos;
    for (const kind of item.kinds) counts[kind] = (counts[kind] ?? 0) + 1;
    if (!seen.has(`${item.source}:${item.id}`)) {
      library.fresh += 1;
      fresh += 1;
    }
  }

  db.transaction(() => {
    // What is flagged now is what has been seen; what is no longer flagged leaves.
    db.prepare("DELETE FROM sensitive_alert_seen").run();
    const insert = db.prepare("INSERT INTO sensitive_alert_seen (source, item_id) VALUES (?, ?)");
    for (const item of flagged) insert.run(item.source, item.id);
  })();

  if (flagged.length === 0) {
    clearAlert("sensitiveFound", KEY);
    return { flagged: 0, fresh: 0 };
  }
  const params: AlertParams = { libraries: byLibrary as unknown as AlertValue };
  if (fresh > 0) raiseAlert("sensitiveFound", KEY, { level: "info", params });
  else refreshOpenAlert("sensitiveFound", KEY, params);
  return { flagged: flagged.length, fresh };
}

let lastDay: string | null = null;

/** From the health sweep: once a day, after SENSITIVE_ALERT_HOUR, local time. */
export function maybeSweepSensitiveAlerts(at = new Date()): boolean {
  const day = `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
  if (lastDay === day || at.getHours() < SENSITIVE_ALERT_HOUR) return false;
  lastDay = day;
  sweepSensitiveAlerts();
  return true;
}

/** Totals by kind, of documents and of photos, over these libraries. */
function totalsOf(byLibrary: ByLibrary, libraryIds: string[]) {
  const documents: Record<string, number> = {};
  const photos: Record<string, number> = {};
  let fresh = 0;
  let documentCount = 0;
  let photoCount = 0;
  for (const id of libraryIds) {
    const library = byLibrary[id];
    if (!library) continue;
    for (const [kind, n] of Object.entries(library.documents)) documents[kind] = (documents[kind] ?? 0) + n;
    for (const [kind, n] of Object.entries(library.photos)) photos[kind] = (photos[kind] ?? 0) + n;
    fresh += library.fresh;
    documentCount += library.documentCount;
    photoCount += library.photoCount;
  }
  return { documents, photos, fresh, documentCount, photoCount };
}

/** How the alert reads to one admin: only the libraries they may open, summed;
 *  nothing when none of them is theirs. */
export function sensitiveAlertView(alert: AdminAlert, viewer: { id: string; role: string }): AdminAlert | null {
  const byLibrary = (alert.params.libraries ?? {}) as unknown as ByLibrary;
  const mine = ignoringLibraryHiders(() => ignoringNetworkRule(() => [
    ...accessibleLibraryIds(viewer.id, viewer.role, "document"),
    ...accessibleLibraryIds(viewer.id, viewer.role, "gallery")
  ]));
  const totals = totalsOf(byLibrary, mine);
  if (totals.documentCount + totals.photoCount === 0) return null;
  return {
    ...alert,
    params: { documentCount: totals.documentCount, photoCount: totals.photoCount, documents: totals.documents, photos: totals.photos, fresh: totals.fresh }
  };
}

export function registerSensitiveAlertView(): void {
  registerAlertView("sensitiveFound", sensitiveAlertView);
}
