// The setup guide's first and last steps (docs/application-setup-proposal.md, phase 1).
//
// First: which applications this household will use. The answer is the Sections
// switches and nothing else: no list of its own, no progress record. Continue turns
// the chosen sections on and the rest off; Explore first changes nothing. Coming back
// later, the choice is read off the sections again.
//
// Each chosen application that keeps files gets one folder row
// (docs/application-setup-proposal.md, "The first run"): the folders the server can
// see are offered first, the likeliest already picked. Continue approves the folder
// as a storage container when none covers it, makes the library with its type's
// defaults, and its first scan starts — Manage keeps every option for later.
//
// Last: where to start. Each application in use, with its status from
// applicationState(), recomputed whenever the step is drawn; opening one leaves the
// guide for that application's Overview.
import { Check, FolderOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SECTION_KEYS, type SectionKey, type Sections } from "../app/sections";
import { controlHref } from "../router";
import { Button } from "../shared/Button";
import { GroupedList, NavRow } from "../shared/GroupedList";
import { MessageBox } from "../shared/MessageBox";
import { api } from "../api";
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

/** The pages of the applications that keep their files in libraries. */
const APP_PAGES: Partial<Record<AppKey, string>> = { gallery: "/gallery", ebooks: "/ebooks", audiobooks: "/audiobooks", documents: "/documents" };

/** Where Done takes you: the application's own page once it has a library to show,
 *  else its Overview, which says what it still needs. */
export function appStartHref(app: AppKey, data: ApplicationsData | null): string {
  const page = APP_PAGES[app];
  return page && data && applicationState(app, data).libraries?.length ? page : appSetupHref(app);
}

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

/** The applications whose first run asks for a folder, and the library each makes. */
export const FOLDER_APPS = { documents: "document", gallery: "gallery", ebooks: "ebook", audiobooks: "audiobook" } as const;
export type FolderApp = keyof typeof FOLDER_APPS;
export type SuggestedFolders = Record<(typeof FOLDER_APPS)[FolderApp], string[]>;
export const isFolderApp = (app: AppKey): app is FolderApp => app in FOLDER_APPS;

/** What a row holds: a folder, or null for "Add later". Unanswered (undefined) is
 *  the first suggestion, so the likely answer needs no click. */
export type FolderChoices = Partial<Record<FolderApp, string | null>>;
export function folderFor(app: FolderApp, choices: FolderChoices, suggestions: SuggestedFolders | null): string | null {
  const choice = choices[app];
  return choice === undefined ? suggestions?.[FOLDER_APPS[app]][0] ?? null : choice;
}

/** Whether an approved container already holds a folder. The server decides for
 *  real (realpath); this only spares a second container for the same place. */
export function coveredBy(folder: string, roots: { path: string }[]): boolean {
  const norm = (value: string) => {
    const slashed = value.replace(/\\/g, "/").replace(/\/+$/, "");
    return /^[a-z]:/i.test(slashed) ? slashed.toLowerCase() : slashed;
  };
  const target = norm(folder);
  return roots.some((root) => {
    const base = norm(root.path);
    return target === base || target.startsWith(`${base}/`);
  });
}

/** One row's whole job: a container for the folder if none covers it, then the
 *  library, whose create route starts the first scan. */
export async function addFolderLibrary(app: FolderApp, folder: string, name: string): Promise<void> {
  const { roots } = await api<{ roots: { path: string }[] }>("/api/storage/roots");
  if (!coveredBy(folder, roots)) {
    const base = folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || name;
    await api("/api/storage/roots", { method: "POST", body: JSON.stringify({ name: base, path: folder }) });
  }
  await api(`/api/library/${FOLDER_APPS[app]}-libraries`, { method: "POST", body: JSON.stringify({ name, sourcePath: folder }) });
}

export function FolderRows({ apps, choices, suggestions, errors, disabled, onChoose, onBrowse }: {
  apps: FolderApp[];
  choices: FolderChoices;
  suggestions: SuggestedFolders | null;
  errors: Partial<Record<FolderApp, string>>;
  disabled: boolean;
  onChoose: (app: FolderApp, folder: string | null) => void;
  onBrowse: (app: FolderApp) => void;
}) {
  const { t } = useTranslation(["common", "control"]);
  if (apps.length === 0) return null;
  return (
    <section className="welcome-folders" aria-label={t("welcome.foldersHeading")}>
      <h3>{t("welcome.foldersHeading")}</h3>
      <p className="welcome-note">{t("welcome.foldersNote")}</p>
      {apps.map((app) => {
        const Icon = definition(app).icon;
        const folder = folderFor(app, choices, suggestions);
        const offered = suggestions?.[FOLDER_APPS[app]] ?? [];
        // A folder picked with Browse is offered beside the suggestions, chosen.
        const options = folder && !offered.includes(folder) ? [...offered, folder] : offered;
        return (
          <div className="welcome-folder" key={app} role="group" aria-label={appLabel(app)}>
            <div className="welcome-folder-head">
              <span className="welcome-app-icon" aria-hidden="true"><Icon size={18} /></span>
              <strong>{appLabel(app)}</strong>
            </div>
            <div className="welcome-folder-choices">
              {options.map((option) => (
                <Button key={option} variant="chip" className={`welcome-folder-chip${option === folder ? " is-on" : ""}`} aria-pressed={option === folder} disabled={disabled} onClick={() => onChoose(app, option)}>
                  {option}
                </Button>
              ))}
              <Button variant="chip" className="welcome-folder-chip" disabled={disabled} onClick={() => onBrowse(app)}>
                <FolderOpen size={14} aria-hidden="true" />
                <span>{t("welcome.folderBrowse")}</span>
              </Button>
              <Button variant="chip" className={`welcome-folder-chip${folder === null ? " is-on" : ""}`} aria-pressed={folder === null} disabled={disabled} onClick={() => onChoose(app, null)}>
                {t("welcome.folderLater")}
              </Button>
            </div>
            {errors[app] && <MessageBox tone="error" title={t("welcome.folderFailed")}>{errors[app]}</MessageBox>}
          </div>
        );
      })}
    </section>
  );
}

/** A chosen application that runs in a container of its own, not connected yet:
 *  one line saying so, never a stop. The Done screen opens its setup. */
export function ContainerNotes({ apps, data }: { apps: AppKey[]; data: ApplicationsData | null }) {
  const { t } = useTranslation(["common", "control"]);
  const waiting = data ? apps.filter((app) => applicationState(app, data).gap === "connection") : [];
  if (waiting.length === 0) return null;
  return (
    <>
      {waiting.map((app) => (
        <p className="welcome-note" key={app}>
          {t("welcome.containerNeeded", { app: appLabel(app) })}
        </p>
      ))}
    </>
  );
}
