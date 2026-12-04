// The first run the first administrator sees after signing in
// (docs/application-setup-proposal.md): three screens and out.
//
//   1. What do you use, and where are its files? — the applications, and for each
//      that keeps files one folder row; Continue makes those libraries.
//   2. Backups — on, nightly, keeping the last 7, unless the admin says otherwise.
//   3. Done — what is scanning, and the way into the first application.
//
// Nothing else is asked on the way in: every other setting waits on its own page and
// is offered there when it starts to matter. Each write goes through the endpoint the
// Control panel uses, so the guide is never a second source of truth.
//
// Skipping is a real answer — it marks the guide done and stops it asking on every
// sign-in — and Settings → About links back here for whenever the answer changes.
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, DatabaseBackup, Flag, LayoutGrid } from "lucide-react";
import { versionLabel } from "../shared/appVersion";
import { api, type PublicUser } from "../api";
import { rememberSections, useSections, type Sections } from "../app/sections";
import { applicationsChanged, applicationState, useApplicationsData } from "../features/control/applications";
import { appLabel, type AppKey } from "../features/control/nav";
import {
  addFolderLibrary, appInUse, appOn, appStartHref, CHOOSABLE_APPS, ChooseApplicationsStep, chosenApps, ContainerNotes,
  folderFor, FolderRows, isFolderApp, sectionsFor, StartStep, type FolderApp, type FolderChoices, type SuggestedFolders
} from "./WelcomeApplications";
import { Button } from "../shared/Button";
import { GroupedList, InputRow, ToggleRow } from "../shared/GroupedList";
import { MessageBox } from "../shared/MessageBox";
import { ServerFolderPicker } from "../features/control/sections/storage/ServerFolderPicker";
// The setup guide's stylesheet: it loads with this page, not on every route (docs/css-map.md).
import "../styles/welcome.css";

/** What the Backups screen edits: the full-backup scheduled job (on/off, daily at a
 *  clock time) and the keep-count from `/api/backups`. */
interface BackupSettings {
  enabled: boolean;
  time: string;
  dayOfWeek: number;
  dayOfMonth: number;
  retention: number;
}

interface BackupJobView {
  key: string;
  enabled: boolean;
  time: string;
  dayOfWeek: number;
  dayOfMonth: number;
}

const BACKUP_JOB = "backup_full";
/** The first run's answer when the admin changes nothing (owner, 2026-12-04). */
const FIRST_RUN_KEEP = 7;

interface BackupRetention {
  full: number;
  minimal: number;
  database: number;
}

function backupStep(jobs: BackupJobView[] | null, settings: { retention: BackupRetention } | null): BackupSettings | null {
  const job = jobs?.find((entry) => entry.key === BACKUP_JOB);
  if (!job || !settings) return null;
  return { enabled: job.enabled, time: job.time, dayOfWeek: job.dayOfWeek, dayOfMonth: job.dayOfMonth, retention: settings.retention.full };
}

const sameBackup = (a: BackupSettings | null, b: BackupSettings | null) =>
  a === b || Boolean(a && b && a.enabled === b.enabled && a.time === b.time && a.retention === b.retention);

type StepKey = "apps" | "backup" | "start";
const STEP_ORDER: StepKey[] = ["apps", "backup", "start"];
const STEP_ICONS: Record<StepKey, typeof Flag> = { apps: LayoutGrid, backup: DatabaseBackup, start: Flag };

/** Two section sets say the same thing. */
const sameSections = (a: Sections, b: Sections) => (Object.keys(a) as (keyof Sections)[]).every((key) => a[key] === b[key]);

export function WelcomePage({ user, onDone }: {
  user: PublicUser;
  /** Leaving is the App's business, not this page's: it holds the session, and the
   *  session is what decides whether the guide opens. Navigating on our own sent us
   *  to a Home that still believed the guide was pending and bounced us straight
   *  back — a loop that looked exactly like a button doing nothing. */
  /** Where to go: an application's page from the last step, else Home. */
  onDone: (target?: string) => void;
}) {
  const { t, i18n } = useTranslation(["common", "controlAdmin", "control"]);
  const STEPS = STEP_ORDER.map((key) => ({
    key,
    title: t(`welcome.steps.${key}.title`),
    note: t(`welcome.steps.${key}.note`),
    icon: STEP_ICONS[key]
  }));

  const [step, setStep] = useState<StepKey>("apps");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Applications: what is chosen is what the sections say (chosenApps), so the
  // ticks below are only the answer being given, until Continue saves it.
  const sections = useSections();
  const chosen = chosenApps(sections);
  const [picks, setPicks] = useState<AppKey[]>(() => chosen ?? []);
  const { data: appsData, loading: appsLoading } = useApplicationsData();
  /** What the last step lists: the chosen applications, or every one that is on. */
  const listed = chosen ?? CHOOSABLE_APPS.filter((app) => appOn(app, sections));

  // Folders: one row per chosen application that keeps files and has no library yet.
  const [suggestions, setSuggestions] = useState<SuggestedFolders | null>(null);
  const [choices, setChoices] = useState<FolderChoices>({});
  const [folderErrors, setFolderErrors] = useState<Partial<Record<FolderApp, string>>>({});
  const [browseFor, setBrowseFor] = useState<FolderApp | null>(null);
  /** The libraries this run made, by name: what Done says is scanning. */
  const [added, setAdded] = useState<string[]>([]);
  const folderApps = picks.filter((app): app is FolderApp => isFolderApp(app) && !appInUse(app, appsData));

  // Backups: what the server has, and what the screen shows until Continue saves it.
  const [backupSaved, setBackupSaved] = useState<BackupSettings | null>(null);
  const [backup, setBackup] = useState<BackupSettings | null>(null);
  const [backupPath, setBackupPath] = useState("");
  const [sameDisk, setSameDisk] = useState(false);
  const [changingBackup, setChangingBackup] = useState(false);
  // The time and keep-count as typed, taken when their field is left.
  const [backupTime, setBackupTime] = useState("");
  const [backupKeep, setBackupKeep] = useState("");
  useEffect(() => {
    if (!backup) return;
    setBackupTime(backup.time);
    setBackupKeep(String(backup.retention));
  }, [backup]);

  useEffect(() => {
    Promise.all([
      api<{ suggestions: SuggestedFolders }>("/api/storage/suggested-folders").catch(() => null),
      api<{ settings: { retention: BackupRetention }; backupPath: string }>("/api/backups").catch(() => null),
      api<{ jobs: BackupJobView[] }>("/api/scheduled-jobs").catch(() => null),
      api<{ pending: boolean }>("/api/setup/onboarding").catch(() => null),
      api<{ backups: { sameDiskAsDatabase: boolean } }>("/api/storage/system-data").catch(() => null)
    ]).then(([folders, backups, jobs, onboarding, system]) => {
      setSuggestions(folders?.suggestions ?? null);
      if (backups) {
        const saved = backupStep(jobs?.jobs ?? null, backups.settings);
        setBackupSaved(saved);
        // The first time through, backups start on: nightly, keeping the last 7. An
        // admin who comes back from Settings › About sees what is set instead.
        setBackup(saved && onboarding?.pending && !saved.enabled ? { ...saved, enabled: true, retention: FIRST_RUN_KEEP } : saved);
        setBackupPath(backups.backupPath);
      }
      setSameDisk(Boolean(system?.backups.sameDiskAsDatabase));
    });
  }, []);

  const run = async (what: () => Promise<void>, whenFailed: string) => {
    setBusy(true);
    setError("");
    try {
      await what();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : whenFailed);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Finish and Skip are the same write: the guide has been offered.
   *
   *  Leaving happens either way. "Let me out" is the ask, and a server that cannot
   *  record it must not turn the guide into a room with no door — the honest
   *  consequence of a failed write is simply that the guide offers itself once more
   *  on the next sign-in, which is what the unset flag already means. */
  const leave = async (target?: string) => {
    setBusy(true);
    setError("");
    try {
      await api("/api/setup/onboarding/complete", { method: "POST", body: "{}" });
    } catch {
      /* the flag stays unset; the guide will ask again */
    } finally {
      setBusy(false);
      onDone(target);
    }
  };

  /** Continue: the chosen sections on, the rest off (except one already in use),
   *  then a library for each folder row that has a folder. A row that fails says why
   *  and keeps the guide here; the rows that worked are libraries already, and drop
   *  out of the list once the applications are read again. */
  const saveChoice = () => run(async () => {
    const next = sectionsFor(picks, appsData, sections);
    if (!sameSections(next, sections)) {
      const payload = await api<{ config: { sections: Sections } }>("/api/config", {
        method: "PATCH",
        body: JSON.stringify({ sections: next })
      });
      rememberSections(payload.config.sections);
    }
    const failed: Partial<Record<FolderApp, string>> = {};
    const made: string[] = [];
    for (const app of folderApps) {
      const folder = folderFor(app, choices, suggestions);
      if (!folder) continue;
      const name = t(`welcome.libraryName.${app}`);
      try {
        await addFolderLibrary(app, folder, name);
        made.push(name);
      } catch (err) {
        failed[app] = err instanceof Error ? err.message : t("welcome.folderFailed");
      }
    }
    setFolderErrors(failed);
    setAdded((current) => [...current, ...made]);
    applicationsChanged();
    if (Object.keys(failed).length === 0) setStep("backup");
  }, t("welcome.appsSaveFailed"));

  const saveBackup = () => run(async () => {
    if (backup && !sameBackup(backup, backupSaved)) {
      await api(`/api/scheduled-jobs/${BACKUP_JOB}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: backup.enabled, frequency: "daily", time: backup.time, dayOfWeek: backup.dayOfWeek, dayOfMonth: backup.dayOfMonth })
      });
      if (backup.retention !== backupSaved?.retention) {
        await api("/api/backups/settings", { method: "PATCH", body: JSON.stringify({ retention: { full: backup.retention } }) });
      }
      setBackupSaved(backup);
    }
    setStep("start");
  }, t("welcome.backupSaveFailed"));

  const togglePick = (app: AppKey) =>
    setPicks((current) => current.includes(app) ? current.filter((entry) => entry !== app) : [...current, app]);

  /** The last step's way out: the first chosen application with a library to show —
   *  the photos just added, on screen — else the first chosen, to set it up. After
   *  Explore first, Home as before. */
  const hasLibrary = (app: AppKey) => Boolean(appsData && applicationState(app, appsData).libraries?.length);
  const firstToOpen = chosen ? chosen.find(hasLibrary) ?? chosen[0] : undefined;
  const index = STEPS.findIndex((entry) => entry.key === step);
  const addedNames = new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(added);

  return (
    <div className="welcome-page">
      <header className="welcome-head">
        <p className="eyebrow">{t("welcome.greeting", { name: user.displayName })}</p>
        <h1>
          <span>{t("welcome.heading")}</span>
          <span className="welcome-version">isputnik.home {versionLabel(t)}</span>
        </h1>
        <p>{t("welcome.intro")}</p>
      </header>

      <div className="welcome-shell">
        <aside className="welcome-rail" aria-label={t("welcome.railLabel")}>
          {STEPS.map((entry, position) => {
            const Icon = entry.icon;
            const done = position < index;
            return (
              <Button
                variant="bare"
                className={["welcome-step", entry.key === step ? "is-active" : "", done ? "is-done" : ""].filter(Boolean).join(" ")}
                aria-current={entry.key === step ? "step" : undefined}
                key={entry.key}
                disabled={busy}
                onClick={() => setStep(entry.key)}
              >
                <span className="welcome-step-dot" aria-hidden="true">
                  {done ? <Check size={14} /> : <Icon size={16} />}
                </span>
                <span className="welcome-step-copy">
                  <strong>{entry.title}</strong>
                  <span>{entry.note}</span>
                </span>
              </Button>
            );
          })}
        </aside>

        <section className="welcome-body">
          {error && <MessageBox tone="error" title={t("welcome.genericError")}>{error}</MessageBox>}

          {step === "apps" && (
            <>
              <ChooseApplicationsStep picks={picks} onToggle={togglePick} data={appsData} />
              <FolderRows
                apps={folderApps}
                choices={choices}
                suggestions={suggestions}
                errors={folderErrors}
                disabled={busy}
                onChoose={(app, folder) => setChoices((current) => ({ ...current, [app]: folder }))}
                onBrowse={setBrowseFor}
              />
              <ContainerNotes apps={picks} data={appsData} />
            </>
          )}

          {step === "backup" && (
            <>
              <h2>{t("welcome.backupHeading")}</h2>
              <p>{t("welcome.backupIntro")}</p>
              <GroupedList>
                <ToggleRow
                  label={t("welcome.backupToggle")}
                  checked={Boolean(backup?.enabled)}
                  disabled={busy || !backup}
                  onChange={(on) => backup && setBackup({ ...backup, enabled: on })}
                />
                {/* Change opens the two questions that only exist while it is on. */}
                {backup?.enabled && changingBackup && (
                  <>
                    <InputRow
                      label={t("welcome.backupTime")}
                      type="time"
                      value={backupTime}
                      disabled={busy}
                      onChange={setBackupTime}
                      onCommit={() => { if (backupTime) setBackup({ ...backup, time: backupTime }); else setBackupTime(backup.time); }}
                    />
                    <InputRow
                      label={t("welcome.backupKeepLast")}
                      type="number"
                      min={1}
                      max={100}
                      value={backupKeep}
                      disabled={busy}
                      onChange={setBackupKeep}
                      onCommit={() => {
                        const wanted = Number(backupKeep);
                        if (Number.isInteger(wanted) && wanted >= 1 && wanted <= 100) setBackup({ ...backup, retention: wanted });
                        else setBackupKeep(String(backup.retention));
                      }}
                    />
                  </>
                )}
              </GroupedList>
              {backup?.enabled ? (
                <p className="welcome-note">
                  <Trans i18nKey="welcome.backupSummary" count={backup.retention} values={{ time: backup.time, path: backupPath }} components={{ code: <code /> }} />{" "}
                  {!changingBackup && (
                    <Button variant="text" compact onClick={() => setChangingBackup(true)}>{t("welcome.change")}</Button>
                  )}
                </p>
              ) : backup && (
                <p className="welcome-note">{t("welcome.backupOffNote")}</p>
              )}
              {backup?.enabled && sameDisk && (
                <MessageBox tone="warning" title={t("welcome.backupSameDiskTitle")}>{t("controlAdmin:systemData.sameDisk")}</MessageBox>
              )}
            </>
          )}

          {step === "start" && (
            <>
              {added.length > 0 && (
                <MessageBox tone="success" title={t("welcome.doneScanningTitle")}>
                  {t("welcome.doneScanning", { names: addedNames, count: added.length })}
                </MessageBox>
              )}
              <StartStep apps={listed} data={appsData} loading={appsLoading} onOpen={(app) => void leave(appStartHref(app, appsData))} />
            </>
          )}
        </section>
      </div>

      {browseFor && (
        <ServerFolderPicker
          start={folderFor(browseFor, choices, suggestions) ?? ""}
          title={t("welcome.folderPickerTitle", { app: appLabel(browseFor) })}
          intro={t("welcome.folderPickerIntro")}
          onPick={(folder) => {
            setChoices((current) => ({ ...current, [browseFor]: folder }));
            setBrowseFor(null);
          }}
          onClose={() => setBrowseFor(null)}
        />
      )}

      <div className="welcome-actions">
        {index > 0 && (
          <Button variant="secondary" disabled={busy} onClick={() => setStep(STEPS[index - 1].key)}>
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{t("welcome.back")}</span>
          </Button>
        )}
        <Button variant="text" disabled={busy} onClick={() => void leave()}>{t("welcome.skip")}</Button>
        <span className="welcome-actions-spacer" aria-hidden="true" />
        {step === "apps" ? (
          // As visible as Continue: looking around first is a real answer.
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setStep("backup")}>{t("welcome.appsExplore")}</Button>
            <Button variant="primary" disabled={busy || picks.length === 0} onClick={() => void saveChoice()}>
              <span>{busy ? t("welcome.appsSaving") : t("welcome.appsContinue")}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </>
        ) : step === "backup" ? (
          <Button variant="primary" disabled={busy} onClick={() => void saveBackup()}>
            <span>{busy ? t("welcome.saving") : t("welcome.next")}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        ) : firstToOpen ? (
          <Button variant="primary" disabled={busy} onClick={() => void leave(appStartHref(firstToOpen, appsData))}>
            <span>{t(hasLibrary(firstToOpen) ? "welcome.startGo" : "welcome.startOpen", { app: appLabel(firstToOpen) })}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        ) : (
          <Button variant="primary" disabled={busy} onClick={() => void leave()}>
            <Check size={16} aria-hidden="true" />
            <span>{t("welcome.finish")}</span>
          </Button>
        )}
      </div>
    </div>
  );
}
