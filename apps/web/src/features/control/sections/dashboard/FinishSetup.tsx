// "Finish setting up" — one card at the top of the Dashboard
// (docs/application-setup-proposal.md). The first run asks only what cannot be
// defaulted; this card holds what is left, read from real settings every time it is
// drawn: an application chosen but not set up, backups off, email unset once there
// are members to email, Documents not reading (an HTTP engine nobody trusted) or
// unencrypted. At most five, each one line and one
// button to the page that sets it. The only thing stored is which ones the admin
// dismissed (/api/setup/reminders) — their answer, not progress. The card is gone
// when nothing is left.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, ListTodo, X } from "lucide-react";
import { api } from "../../../../api";
import { useSections, type Sections } from "../../../../app/sections";
import { ocrConnectionHref, readingPaused } from "../../../documents/ReadingPrompt";
import { appSetupHref, chosenApps } from "../../../../pages/WelcomeApplications";
import { controlHref, followRoute } from "../../../../router";
import { Button } from "../../../../shared/Button";
import { applicationState, useApplicationsData, type ApplicationsData } from "../../applications";
import { backupHref } from "../../links";
import { appLabel, type AppKey } from "../../nav";
import { DashSectionHead } from "./DashboardPanels";

export const MAX_REMINDERS = 5;

/** What the card reads. Unknown (null) means the call failed: say nothing about it
 *  rather than guess. */
export interface ReminderFacts {
  sections: Sections;
  apps: ApplicationsData | null;
  backupsOn: boolean | null;
  mailConfigured: boolean | null;
  members: number | null;
  documentsEncryption: "off" | "locked" | "unlocked" | null;
  /** Reading paused because the engine is on HTTP and nobody trusted it. */
  documentsReadingPaused: boolean | null;
  dismissed: string[];
}

export interface Reminder {
  key: string;
  app?: AppKey;
  kind: "app" | "backups" | "email" | "documentsReading" | "documentsEncryption";
  detail: "libraries" | "connection" | null;
  href: string;
}

/** The items, most important first: the applications chosen and not ready, then
 *  Documents not reading, backups, email and encryption. After Explore first nothing was chosen, so no
 *  application is listed — every one of them would be. */
export function setupReminders(facts: ReminderFacts): Reminder[] {
  const items: Reminder[] = [];
  const chosen = chosenApps(facts.sections) ?? [];
  if (facts.apps) {
    for (const app of chosen) {
      const state = applicationState(app, facts.apps);
      if (state.status !== "needsSetup") continue;
      items.push({ key: `app:${app}`, app, kind: "app", detail: state.gap === "connection" ? "connection" : "libraries", href: appSetupHref(app) });
    }
  }
  const documentsInUse = Boolean(facts.sections.documents && facts.apps && applicationState("documents", facts.apps).libraries?.length);
  if (documentsInUse && facts.documentsReadingPaused) {
    items.push({ key: "documentsReading", kind: "documentsReading", detail: null, href: ocrConnectionHref() });
  }
  if (facts.backupsOn === false) items.push({ key: "backups", kind: "backups", detail: null, href: backupHref() });
  if (facts.mailConfigured === false && (facts.members ?? 0) > 1) {
    items.push({ key: "email", kind: "email", detail: null, href: controlHref("email") });
  }
  if (documentsInUse && facts.documentsEncryption === "off") {
    items.push({ key: "documentsEncryption", kind: "documentsEncryption", detail: null, href: `${controlHref("documentSettings")}#document-encryption` });
  }
  const dismissed = new Set(facts.dismissed);
  return items.filter((item) => !dismissed.has(item.key)).slice(0, MAX_REMINDERS);
}

interface JobView { key: string; enabled: boolean }

function useReminderFacts(): { facts: ReminderFacts | null; dismiss: (key: string) => Promise<void> } {
  const sections = useSections();
  const { data: apps } = useApplicationsData();
  const [rest, setRest] = useState<Omit<ReminderFacts, "sections" | "apps"> | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([
      api<{ jobs: JobView[] }>("/api/scheduled-jobs").catch(() => null),
      api<{ configured: boolean }>("/api/config/mail").catch(() => null),
      api<{ users: unknown[] }>("/api/users").catch(() => null),
      api<{ state: "off" | "locked" | "unlocked" }>("/api/library/manage/document-encryption").catch(() => null),
      api<{ transport: "http" | "https" | "unconfigured" | "invalid"; allowHttp: boolean }>("/api/library/manage/document-ocr-connection").catch(() => null),
      api<{ dismissed: string[] }>("/api/setup/reminders").catch(() => null)
    ]).then(([jobs, mail, users, encryption, connection, reminders]) => {
      if (!live) return;
      // Unread, nothing is listed: a card that flashes items the admin dismissed
      // is worse than one that waits.
      if (!reminders) return;
      const backups = jobs?.jobs.filter((job) => job.key === "backup_full" || job.key === "backup_minimal") ?? [];
      setRest({
        backupsOn: jobs ? backups.some((job) => job.enabled) : null,
        mailConfigured: mail ? mail.configured : null,
        members: users ? users.users.length : null,
        documentsEncryption: encryption?.state ?? null,
        documentsReadingPaused: connection ? readingPaused(connection) : null,
        dismissed: reminders.dismissed
      });
    });
    return () => { live = false; };
  }, []);

  const dismiss = async (key: string) => {
    setRest((current) => current && { ...current, dismissed: [...current.dismissed, key] });
    await api("/api/setup/reminders/dismiss", { method: "POST", body: JSON.stringify({ key }) }).catch(() => {
      /* hidden for now; it comes back on the next visit, which is the honest answer */
    });
  };

  return { facts: rest ? { ...rest, sections, apps } : null, dismiss };
}

export function FinishSetup() {
  const { t } = useTranslation(["common", "controlDash"]);
  const { facts, dismiss } = useReminderFacts();
  const items = facts ? setupReminders(facts) : [];
  if (items.length === 0) return null;

  const text = (item: Reminder) => item.kind === "app"
    ? t("controlDash:finishSetup.app", { app: appLabel(item.app!) })
    : t(`controlDash:finishSetup.${item.kind}`);
  const detail = (item: Reminder) => item.kind === "app"
    ? t(`controlDash:finishSetup.appDetail.${item.detail ?? "libraries"}`)
    : t(`controlDash:finishSetup.${item.kind}Detail`);

  return (
    <section className="dash-section" aria-labelledby="dash-finish-setup">
      <DashSectionHead id="dash-finish-setup" icon={ListTodo} title={t("controlDash:finishSetup.title")} count={items.length} />
      <ul className="dash-panel dash-attention">
        {items.map((item) => (
          <li key={item.key}>
            <span className="dash-issue-text">
              <strong>{text(item)}</strong>
              <small>{detail(item)}</small>
            </span>
            <span className="dash-issue-actions">
              <Button
                variant="icon"
                compact
                aria-label={t("controlDash:finishSetup.dismiss", { item: text(item) })}
                title={t("controlDash:finishSetup.dismissTitle")}
                onClick={() => void dismiss(item.key)}
              >
                <X size={15} aria-hidden="true" />
              </Button>
              <a href={item.href} className="primary-button compact-button" onClick={(event) => followRoute(event, item.href)}>
                {t("controlDash:finishSetup.action")}
                <ChevronRight size={15} aria-hidden="true" />
              </a>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
