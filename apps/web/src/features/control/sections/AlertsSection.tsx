import { useTranslation } from "react-i18next";
import { ChevronRight, Settings, ShieldAlert } from "lucide-react";
import { Button } from "../../../shared/Button";
import { controlHref, followRoute, navigate } from "../../../router";
import { MessageBox } from "../../../shared/MessageBox";
import { RefreshButton } from "../../../shared/RefreshButton";
import { ControlSectionHead } from "../ControlSectionHead";
import { AlertList } from "../alerts/AlertList";
import { useAdminAlerts, type AdminAlert } from "../alerts/useAdminAlerts";
import { DASH_ICONS, DashSectionHead } from "./dashboard/DashboardPanels";

// Dashboard › Alerts (docs/admin-alerts-plan.md, A1): everything that needed an
// administrator lately — attacks, locked accounts, a new admin, folders gone,
// backups failing, disks filling, containers down. Open ones first, worst first;
// what cleared itself or was dismissed stays greyed for a month.
export function AlertsSection() {
  const { t } = useTranslation(["controlDash"]);
  const { alerts, error, reload, dismiss } = useAdminAlerts();
  const open = (alerts ?? []).filter((alert) => alert.state === "open");
  const closed = (alerts ?? []).filter((alert) => alert.state !== "open");

  return (
    <>
      <ControlSectionHead section="alerts" icon={<ShieldAlert size={30} />} description={t("controlDash:alerts.description")}>
        <Button variant="secondary" onClick={() => navigate(controlHref("alertSettings"))}>
          <Settings size={16} aria-hidden="true" />
          {t("controlDash:alerts.settings.open")}
        </Button>
        <RefreshButton onRefresh={reload} />
      </ControlSectionHead>
      {error && <MessageBox tone="error" title={t("controlDash:alerts.loadFailed")}>{error}</MessageBox>}
      {alerts && (
        <div className="dash">
          <section className="dash-section" aria-labelledby="alerts-open">
            <DashSectionHead id="alerts-open" icon={DASH_ICONS.attention} title={t("controlDash:alerts.openTitle")} count={open.length} />
            {open.length > 0
              ? <AlertList alerts={open} onDismiss={(id) => dismiss([id])} />
              : <MessageBox tone="success" title={t("controlDash:alerts.noneTitle")}>{t("controlDash:alerts.noneBody")}</MessageBox>}
          </section>
          {closed.length > 0 && (
            <section className="dash-section" aria-labelledby="alerts-closed">
              <DashSectionHead id="alerts-closed" icon={DASH_ICONS.work} title={t("controlDash:alerts.closedTitle")} />
              <AlertList alerts={closed} />
            </section>
          )}
        </div>
      )}
    </>
  );
}

/** How many to show on the Dashboard before "All alerts". */
const CARD_ROWS = 3;

// The Dashboard's Alerts card: the worst few open alerts, opening the list.
export function AlertsCard({ alerts, onDismiss }: { alerts: AdminAlert[] | null; onDismiss: (id: string) => Promise<void> }) {
  const { t } = useTranslation(["controlDash"]);
  if (!alerts) return null;
  const open = alerts.filter((alert) => alert.state === "open");
  const href = controlHref("alerts");
  return (
    <section className="dash-section" aria-labelledby="dash-alerts">
      <DashSectionHead id="dash-alerts" icon={ShieldAlert} title={t("controlDash:alerts.cardTitle")} count={open.length} link={{ href, label: t("controlDash:alerts.allLink") }} />
      {open.length > 0 ? (
        <>
          <AlertList alerts={open.slice(0, CARD_ROWS)} onDismiss={onDismiss} />
          {open.length > CARD_ROWS && (
            <a className="dash-more-link" href={href} onClick={(event) => followRoute(event, href)}>
              {t("controlDash:alerts.more", { count: open.length - CARD_ROWS })}
              <ChevronRight size={15} aria-hidden="true" />
            </a>
          )}
        </>
      ) : (
        <p className="dash-quiet">{t("controlDash:alerts.noneShort")}</p>
      )}
    </section>
  );
}
