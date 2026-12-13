import { useTranslation } from "react-i18next";
import { badgeCount, type AlertCounts } from "./useAdminAlerts";

// The count of open alerts on the Control panel's link (docs/admin-alerts-plan.md):
// red while any is critical. Info alerts never light it.
export function AlertBadge({ counts, className = "admin-alert-badge" }: { counts: AlertCounts | null; className?: string }) {
  const { t } = useTranslation(["controlDash"]);
  const count = badgeCount(counts);
  if (count === 0) return null;
  return (
    <span className={`${className}${counts && counts.critical > 0 ? " is-critical" : ""}`} title={t("controlDash:alerts.badge", { count })} aria-label={t("controlDash:alerts.badge", { count })}>
      {count > 99 ? "99+" : count}
    </span>
  );
}
