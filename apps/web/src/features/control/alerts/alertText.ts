import { useTranslation } from "react-i18next";
import { controlHref, libraryManageHref, memberHref } from "../../../router";
import { formatBytes } from "../../../shared/utils";
import { appPageHref, backupHref, storageHref, tasksHref } from "../links";
import { useAppName } from "../sections/AppsSection";
import { signInsHref } from "../sections/dashboard/SignInsView";
import type { AdminAlert } from "./useAdminAlerts";

export interface AlertWords {
  title: string;
  detail?: string;
  /** The page where it is dealt with, and the button's verb. */
  href: string;
  action: string;
}

const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" ? value : 0);
const list = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);

/** What an alert says, in the reader's language, and where it leads. */
export function useAlertWords(): (alert: AdminAlert) => AlertWords {
  const { t } = useTranslation(["controlDash"]);
  const appName = useAppName();
  return (alert) => {
    const p = alert.params;
    const ips = list(p.ips).join(", ");
    const library = { library: str(p.library) };
    const action = {
      blocked: t("controlDash:dashboard.actionBlocked"),
      signIns: t("controlDash:dashboard.actionSignIns"),
      backups: t("controlDash:dashboard.actionBackups"),
      storage: t("controlDash:dashboard.actionStorage"),
      tasks: t("controlDash:dashboard.actionTasks"),
      connection: t("controlDash:dashboard.actionConnection"),
      library: t("controlDash:alerts.action.library"),
      member: t("controlDash:alerts.action.member"),
      users: t("controlDash:alerts.action.users")
    };
    switch (alert.kind) {
      case "ipBlocked":
        return {
          title: t("controlDash:alerts.kind.ipBlocked", { count: alert.count }),
          detail: num(p.signIns) > 0
            ? t("controlDash:alerts.detail.ipBlockedSignIns", { count: num(p.signIns), ips })
            : t("controlDash:alerts.detail.ipBlockedScanners", { ips }),
          href: controlHref("securityBlocked"),
          action: action.blocked
        };
      case "ipBlockedForGood":
        return { title: t("controlDash:alerts.kind.ipBlockedForGood", { ip: str(p.ip) }), detail: t("controlDash:alerts.detail.ipBlockedForGood", { score: num(p.score) }), href: controlHref("securityBlocked"), action: action.blocked };
      case "accountLocked":
        return {
          title: p.hasAccount === false ? t("controlDash:alerts.kind.accountLockedNoAccount", { email: str(p.email) }) : t("controlDash:alerts.kind.accountLocked", { email: str(p.email) }),
          detail: ips ? t("controlDash:alerts.detail.from", { ips }) : undefined,
          href: signInsHref({}),
          action: action.signIns
        };
      case "mfaFailures":
        return { title: t("controlDash:alerts.kind.mfaFailures", { email: str(p.email) }), detail: t("controlDash:alerts.detail.mfaFailures", { count: num(p.failures) }), href: str(p.userId) ? memberHref(str(p.userId)) : controlHref("users"), action: action.member };
      case "newAdmin":
        return { title: t("controlDash:alerts.kind.newAdmin", { email: str(p.email) }), href: controlHref("users"), action: action.users };
      case "mfaDisabled":
        return {
          title: p.admin ? t("controlDash:alerts.kind.mfaDisabledAdmin", { email: str(p.email) }) : t("controlDash:alerts.kind.mfaDisabled", { email: str(p.email) }),
          detail: p.byAdmin ? t("controlDash:alerts.detail.byAdmin") : t("controlDash:alerts.detail.byOwner"),
          href: controlHref("users"),
          action: action.users
        };
      case "remoteDeviceLinked":
        return { title: t("controlDash:alerts.kind.remoteDeviceLinked", { email: str(p.email) }), detail: t("controlDash:alerts.detail.device", { device: str(p.device) }), href: str(p.userId) ? memberHref(str(p.userId)) : controlHref("users"), action: action.member };
      case "folderMissing":
        return { title: t("controlDash:alerts.kind.folderMissing", library), detail: t("controlDash:alerts.detail.folderMissing"), href: libraryManageHref(str(p.libraryId)), action: action.library };
      case "folderSlow":
        return { title: t("controlDash:alerts.kind.folderSlow", library), detail: t("controlDash:alerts.detail.folderSlow"), href: libraryManageHref(str(p.libraryId)), action: action.library };
      case "scanFailed":
        return { title: t("controlDash:alerts.kind.scanFailed", library), href: tasksHref({ library: str(p.libraryId), status: "failed" }), action: action.tasks };
      case "backupFailed":
        return { title: t("controlDash:alerts.kind.backupFailed"), href: backupHref(), action: action.backups };
      case "noBackup":
        return { title: t("controlDash:alerts.kind.noBackup"), href: backupHref(), action: action.backups };
      case "backupOld":
        return { title: t("controlDash:alerts.kind.backupOld", { count: num(p.days) }), href: backupHref(), action: action.backups };
      case "diskLow":
        return { title: t("controlDash:alerts.kind.diskLow", { mount: str(p.mount) }), detail: t("controlDash:dashboard.detailDisk", { free: formatBytes(num(p.freeBytes)), total: formatBytes(num(p.totalBytes)) }), href: storageHref(), action: action.storage };
      case "appDown":
        return { title: t("controlDash:alerts.kind.appDown", { app: appName(str(p.app)) }), href: appPageHref("appsSetup", str(p.app)), action: action.connection };
      default:
        return { title: t("controlDash:alerts.kind.unknown"), href: controlHref("diagnostics"), action: t("controlDash:alerts.action.diagnostics") };
    }
  };
}
