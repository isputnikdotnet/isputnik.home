import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { followRoute } from "../../../router";
import { Button } from "../../../shared/Button";
import { relativeTime } from "../../../shared/relativeTime";
import { useAlertWords } from "./alertText";
import type { AdminAlert, AlertLevel } from "./useAdminAlerts";

const TONE: Record<AlertLevel, string> = { critical: "danger", warning: "warning", info: "muted" };

// The rows of admin alerts (docs/admin-alerts-plan.md): the level, what
// happened with when and how often, the page that deals with it, and Dismiss.
// A cleared or dismissed alert stays a while, greyed, with no buttons.
export function AlertList({ alerts, onDismiss }: { alerts: AdminAlert[]; onDismiss?: (id: string) => Promise<void> }) {
  const { t } = useTranslation(["controlDash"]);
  const words = useAlertWords();
  const [busy, setBusy] = useState<string | null>(null);

  const dismiss = async (id: string) => {
    if (!onDismiss) return;
    setBusy(id);
    try {
      await onDismiss(id);
    } finally {
      setBusy(null);
    }
  };

  return (
    <ul className="dash-panel dash-attention admin-alerts">
      {alerts.map((alert) => {
        const said = words(alert);
        const open = alert.state === "open";
        const when = alert.count > 1
          ? t("controlDash:alerts.meta.repeated", { count: alert.count, first: relativeTime(alert.firstAt), last: relativeTime(alert.lastAt) })
          : t("controlDash:alerts.meta.once", { when: relativeTime(alert.lastAt) });
        const closed = alert.state === "cleared"
          ? t("controlDash:alerts.meta.cleared", { when: relativeTime(alert.closedAt ?? alert.lastAt) })
          : alert.state === "dismissed"
            ? (alert.closedByName
              ? t("controlDash:alerts.meta.dismissedBy", { name: alert.closedByName, when: relativeTime(alert.closedAt ?? alert.lastAt) })
              : t("controlDash:alerts.meta.dismissed", { when: relativeTime(alert.closedAt ?? alert.lastAt) }))
            : null;
        return (
          <li key={alert.id} className={open ? undefined : "is-closed"}>
            <span className={`dash-severity tone-${open ? TONE[alert.level] : "muted"}`}>
              {t(`controlDash:alerts.level.${alert.level}`)}
            </span>
            <span className="dash-issue-text">
              <strong>{said.title}</strong>
              {said.detail && <small>{said.detail}</small>}
              <small>{closed ? `${when} · ${closed}` : when}</small>
            </span>
            {open && (
              <span className="dash-issue-actions">
                {onDismiss && (
                  <Button variant="secondary" compact disabled={busy !== null} onClick={() => void dismiss(alert.id)}>
                    {busy === alert.id ? t("controlDash:alerts.dismissing") : t("controlDash:alerts.dismiss")}
                  </Button>
                )}
                <a
                  href={said.href}
                  className="primary-button compact-button"
                  // An address outside the app (a release page) opens in a tab of its own.
                  {...(/^https?:\/\//.test(said.href)
                    ? { target: "_blank", rel: "noreferrer" }
                    : { onClick: (event: React.MouseEvent<HTMLAnchorElement>) => followRoute(event, said.href) })}
                >
                  {said.action}
                  <ChevronRight size={15} aria-hidden="true" />
                </a>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
