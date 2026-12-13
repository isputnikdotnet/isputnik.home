// Papers kept twice, as a daily admin alert (docs/duplicate-documents-plan.md,
// DD3): counts only, never which papers. It opens afresh when NEW pairs have
// been found since the day before, is kept up to date while they wait, and
// clears once none are left. Each administrator reads only the groups whose
// every paper is in a library they may open, as with the sensitive-papers alert.
import { db } from "../../../../db.js";
import { clearAlert, raiseAlert, refreshOpenAlert, registerAlertView, type AdminAlert, type AlertValue } from "../../../../core/alerts.js";
import { accessibleLibraryIds } from "../../shared/library-access.js";
import { ignoringLibraryHiders, ignoringNetworkRule } from "../../shared/library-network.js";
import { documentsLocked } from "../sealed/library.js";
import { allPairs, catchUpOnDuplicates, groupsFor } from "./store.js";

const KEY = "outstanding";
/** Not before this local hour, like the sensitive-papers alert. */
export const DUPLICATES_ALERT_HOUR = 7;

/** One group, by the libraries its papers are in: what a viewer is matched on. */
interface GroupFacts { libraries: string[]; papers: number }

/** The daily look: raise (new pairs), refresh (same ones) or clear. Nothing while
 *  documents are locked: there is nothing to look at, and that is not "none". */
export function sweepDuplicateAlerts(): { groups: number; fresh: number } | null {
  if (documentsLocked()) return null;
  const libraries = (db.prepare("SELECT id FROM libraries WHERE type = 'document'").all() as { id: string }[]).map((row) => row.id);
  const { pairs, known } = allPairs(Date.now() + 120_000);
  const groups = groupsFor(libraries);
  const seen = new Set((db.prepare("SELECT item_id || '|' || other_id AS id FROM document_duplicate_seen").all() as { id: string }[]).map((row) => row.id));
  const fresh = pairs.filter((pair) => !seen.has(`${pair.a}|${pair.b}`)).length;
  db.transaction(() => {
    db.prepare("DELETE FROM document_duplicate_seen").run();
    const insert = db.prepare("INSERT OR IGNORE INTO document_duplicate_seen (item_id, other_id) VALUES (?, ?)");
    for (const pair of pairs) insert.run(pair.a, pair.b);
  })();
  if (groups.length === 0) {
    clearAlert("duplicatesFound", KEY);
    return { groups: 0, fresh: 0 };
  }
  const facts: GroupFacts[] = groups.map((group) => ({
    libraries: [...new Set(group.ids.map((id) => known.get(id)?.libraryId ?? ""))].sort(),
    papers: group.ids.length
  }));
  const params = { groups: facts as unknown as AlertValue };
  if (fresh > 0) raiseAlert("duplicatesFound", KEY, { level: "info", params });
  else refreshOpenAlert("duplicatesFound", KEY, params);
  return { groups: groups.length, fresh };
}

let lastDay: string | null = null;

/** From the health sweep: once a day, after DUPLICATES_ALERT_HOUR, local time.
 *  What waits to be hashed is hashed first. */
export function maybeSweepDuplicateAlerts(at = new Date()): boolean {
  const day = `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
  if (lastDay === day || at.getHours() < DUPLICATES_ALERT_HOUR || documentsLocked()) return false;
  lastDay = day;
  void catchUpOnDuplicates().then(() => { sweepDuplicateAlerts(); }).catch(() => undefined);
  return true;
}

/** How the alert reads to one admin: the groups they can see, counted. */
export function duplicateAlertView(alert: AdminAlert, viewer: { id: string; role: string }): AdminAlert | null {
  const facts = (alert.params.groups ?? []) as unknown as GroupFacts[];
  const mine = new Set(ignoringLibraryHiders(() => ignoringNetworkRule(() => [...accessibleLibraryIds(viewer.id, viewer.role, "document")])));
  const visible = facts.filter((group) => group.libraries.every((id) => mine.has(id)));
  if (visible.length === 0) return null;
  return { ...alert, params: { groups: visible.length, papers: visible.reduce((sum, group) => sum + group.papers, 0) } };
}

export function registerDuplicateAlertView(): void {
  registerAlertView("duplicatesFound", duplicateAlertView);
}

/** Tests: as after a restart. */
export function forgetDuplicateAlertDay(): void {
  lastDay = null;
}
