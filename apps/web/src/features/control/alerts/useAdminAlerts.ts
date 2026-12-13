import { useCallback, useEffect, useState } from "react";
import { api } from "../../../api";

// Admin alerts (docs/admin-alerts-plan.md, A1): the server's one list of what
// needs an administrator. The server keeps a kind and its parameters; the words
// are ours (alertText.tsx), so each admin reads them in their own language.

export type AlertLevel = "critical" | "warning" | "info";
export type AlertState = "open" | "cleared" | "dismissed";
export type AlertKind =
  | "ipBlocked" | "ipBlockedForGood" | "accountLocked" | "mfaFailures" | "newAdmin" | "mfaDisabled" | "remoteDeviceLinked"
  | "folderMissing" | "folderSlow" | "scanFailed" | "backupFailed" | "noBackup" | "backupOld" | "diskLow" | "appDown"
  | "jobFailing" | "sensitiveFound" | "appSecretRefused" | "newRelease" | "documentsLocked" | "duplicatesFound";

export interface AdminAlert {
  id: string;
  kind: AlertKind;
  key: string;
  level: AlertLevel;
  params: Record<string, string | number | boolean | null | string[] | Record<string, number> | undefined>;
  firstAt: string;
  lastAt: string;
  count: number;
  state: AlertState;
  closedAt: string | null;
  closedByName: string | null;
}

export type AlertCounts = Record<AlertLevel, number>;

const CHANGED = "isputnik:admin-alerts";
/** How often an open page asks again: alerts are raised in the background. */
const POLL_MS = 2 * 60_000;

/** Tells every badge to ask again (after a dismiss). */
export function refreshAlertCount(): void {
  window.dispatchEvent(new Event(CHANGED));
}

/** What the badge shows: open alerts that are critical or warnings. Info waits
 *  for the list (and the daily summary, A3) — it never lights the badge. */
export function badgeCount(counts: AlertCounts | null): number {
  return counts ? counts.critical + counts.warning : 0;
}

/** Open alerts by level, for an admin; null for anyone else or until known. */
export function useAlertCount(enabled: boolean): AlertCounts | null {
  const [counts, setCounts] = useState<AlertCounts | null>(null);
  useEffect(() => {
    if (!enabled) {
      setCounts(null);
      return;
    }
    let cancelled = false;
    const load = () => {
      api<{ open: AlertCounts }>("/api/admin/alerts/count")
        .then((payload) => { if (!cancelled) setCounts(payload.open); })
        // A badge that cannot ask just doesn't light up.
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener("focus", load);
    window.addEventListener(CHANGED, load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
      window.removeEventListener(CHANGED, load);
    };
  }, [enabled]);
  return counts;
}

/** The whole list, with Dismiss. */
export function useAdminAlerts() {
  const [alerts, setAlerts] = useState<AdminAlert[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const payload = await api<{ alerts: AdminAlert[]; open: AlertCounts }>("/api/admin/alerts");
    setAlerts(payload.alerts);
    setError(null);
  }, []);

  useEffect(() => {
    load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    window.addEventListener(CHANGED, reloadQuietly);
    function reloadQuietly() { load().catch(() => undefined); }
    return () => window.removeEventListener(CHANGED, reloadQuietly);
  }, [load]);

  const dismiss = useCallback(async (ids: string[]) => {
    await api("/api/admin/alerts/dismiss", { method: "POST", body: JSON.stringify({ ids }) });
    refreshAlertCount();
  }, []);

  return { alerts, error, reload: load, dismiss };
}
