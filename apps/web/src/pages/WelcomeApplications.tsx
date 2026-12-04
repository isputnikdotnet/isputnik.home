// The setup guide's first and last steps (docs/application-setup-proposal.md, phase 1).
//
// First: which applications this household will use. The answer is the Sections
// switches and nothing else: no list of its own, no progress record. Continue turns
// the chosen sections on and the rest off; Explore first changes nothing. Coming back
// later, the choice is read off the sections again.
//
// Last: where to start. Each application in use, with its status from
// applicationState(), recomputed whenever the step is drawn; opening one leaves the
// guide for that application's Overview.
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SECTION_KEYS, type SectionKey, type Sections } from "../app/sections";
import { controlHref } from "../router";
import { Button } from "../shared/Button";
import { GroupedList, NavRow } from "../shared/GroupedList";
import { APP_PARTS, applicationState, containerRunning, type ApplicationsData } from "../features/control/applications";
import { APPLICATIONS, appDescription, appLabel, type AppKey } from "../features/control/nav";
import { ApplicationStatusPill } from "../features/control/sections/AppSetupSection";

/** What the chooser offers, in the order it offers them. */
export const CHOOSABLE_APPS: AppKey[] = ["documents", "gallery", "ebooks", "audiobooks", "videos", "stories", "familyTree", "games"];

const sectionOf = (app: AppKey): SectionKey => APP_PARTS[app].section as SectionKey;
/** Whether an application's section is on. */
export const appOn = (app: AppKey, sections: Sections): boolean => sections[sectionOf(app)];
const definition = (app: AppKey) => APPLICATIONS.find((entry) => entry.key === app)!;

/** The applications the household chose, read off the sections; null while every
 *  section is on, which is both a fresh install and Explore first. */
export function chosenApps(sections: Sections): AppKey[] | null {
  if (SECTION_KEYS.every((key) => sections[key])) return null;
  return CHOOSABLE_APPS.filter((app) => appOn(app, sections));
}

/** Already holding something: libraries, or a container it talks to. The chooser
 *  will not switch such an application off; its own page can, and says what that
 *  means. */
export function appInUse(app: AppKey, data: ApplicationsData | null): boolean {
  if (!data) return false;
  const state = applicationState(app, data);
  return Boolean(state.libraries?.length) || (APP_PARTS[app].container !== null && containerRunning(state.container));
}

/** The sections a choice comes to: what was picked, plus whatever is in use. */
export function sectionsFor(picks: AppKey[], data: ApplicationsData | null, current: Sections): Sections {
  const next = { ...current };
  for (const app of CHOOSABLE_APPS) next[sectionOf(app)] = picks.includes(app) || appInUse(app, data);
  return next;
}

/** Where opening an application from the guide goes: its workspace's Overview. */
export const appSetupHref = (app: AppKey): string => controlHref(definition(app).tabs[0].section);

export function ChooseApplicationsStep({ picks, onToggle, data }: {
  picks: AppKey[];
  onToggle: (app: AppKey) => void;
  data: ApplicationsData | null;
}) {
  const { t } = useTranslation(["common", "control"]);
  const anyInUse = CHOOSABLE_APPS.some((app) => appInUse(app, data));
  return (
    <>
      <h2>{t("welcome.appsHeading")}</h2>
      <p>{t("welcome.appsIntro")}</p>
      <div className="welcome-apps" role="group" aria-label={t("welcome.appsHeading")}>
        {CHOOSABLE_APPS.map((app) => {
          const Icon = definition(app).icon;
          const inUse = appInUse(app, data);
          const on = inUse || picks.includes(app);
          return (
            <Button
              key={app}
              variant="tile"
              className={`welcome-app${on ? " is-on" : ""}`}
              aria-pressed={on}
              disabled={inUse}
              onClick={() => onToggle(app)}
            >
              <span className="welcome-app-icon" aria-hidden="true"><Icon size={20} /></span>
              <span className="welcome-app-mark" aria-hidden="true">{on && <Check size={16} />}</span>
              <strong>{appLabel(app)}</strong>
              <span className="welcome-app-sub">{inUse ? t("welcome.appsInUse") : appDescription(app)}</span>
            </Button>
          );
        })}
      </div>
      <p className="welcome-note">{t("welcome.appsNote")}</p>
      {anyInUse && <p className="welcome-note">{t("welcome.appsInUseNote")}</p>}
    </>
  );
}

export function StartStep({ apps, data, loading, onOpen }: {
  apps: AppKey[];
  data: ApplicationsData | null;
  loading: boolean;
  onOpen: (app: AppKey) => void;
}) {
  const { t } = useTranslation(["common", "control"]);
  return (
    <>
      <h2>{t("welcome.startHeading")}</h2>
      <p>{t("welcome.startIntro")}</p>
      <GroupedList>
        {apps.map((app) => {
          const Icon = definition(app).icon;
          const state = data ? applicationState(app, data) : null;
          return (
            <NavRow
              key={app}
              summary
              icon={<Icon size={20} />}
              label={appLabel(app)}
              sub={appDescription(app)}
              value={loading ? t("control:ui.loading") : <ApplicationStatusPill status={state?.status ?? null} gap={state?.gap} container={state?.container} />}
              onClick={() => onOpen(app)}
            />
          );
        })}
      </GroupedList>
    </>
  );
}
