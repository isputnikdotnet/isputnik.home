// The setup guide the first administrator sees after signing in.
//
// It configures nothing new. Every step writes through the same endpoint its Control
// panel page uses, so anything set here can be changed there afterwards and nothing
// here is a second source of truth. What the guide adds is ORDER: storage first,
// because no library can exist without it; then email, because half the security
// features are letters nobody receives until it works; then the theme.
//
// Skipping is a real answer — it marks the guide done and stops it asking on every
// sign-in — and Settings → About links back here for whenever the answer changes.
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  ArrowLeft, ArrowRight, Check, CircleSlash, DatabaseBackup, Flag, Folder, FolderCog, HardDrive, LayoutGrid, Lock, Mail,
  Map as MapIcon, Palette, ShieldCheck, Trash2
} from "lucide-react";
import { versionLabel } from "../shared/appVersion";
import { api, type PublicUser } from "../api";
import { rememberSections, useSections, type Sections } from "../app/sections";
import { applicationsChanged, applicationState, useApplicationsData } from "../features/control/applications";
import { appLabel, type AppKey } from "../features/control/nav";
import {
  appOn, appSetupHref, CHOOSABLE_APPS, ChooseApplicationsStep, chosenApps, sectionsFor, StartStep
} from "./WelcomeApplications";
import { Button } from "../shared/Button";
import { ActionRow, GroupedList, InfoRow, InputRow, NavRow, ToggleRow } from "../shared/GroupedList";
import { MessageBox } from "../shared/MessageBox";
import { ThemePicker, type Theme } from "../shared/ThemePicker";
import { FolderPickerModal } from "../features/control/libraries/FolderPickerModal";
import { MapFeatures } from "../features/control/sections/maps/MapFeatures";
import { SystemDataPanel } from "../features/control/sections/storage/SystemDataPanel";
import { AppStoragePanel } from "../features/control/sections/storage/AppStoragePanel";
import type { LibrarySettings, StorageRoot } from "../features/control/types";
// The setup guide's stylesheet: it loads with this page, not on every route (docs/css-map.md).
import "../styles/welcome.css";

/** As `/api/config/mail` returns it. The stored password is never echoed back — only
 *  whether there is one — so the field below starts empty and is sent only when it has
 *  been typed into. */
interface MailSettings {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromAddress: string;
  fromName: string;
  hasPassword: boolean;
}

interface SecurityPolicy {
  lockoutThreshold: number;
  lockoutMinutes: number;
  ipFailThreshold: number;
  ipFailWindowMinutes: number;
  ipAutoblockMinutes: number;
  alertNewIpSignIn: boolean;
}

/** What this step edits: the full-backup scheduled job (on/off, daily at a clock
 *  time) and the keep-count from `/api/backups`. Since 3.89.0 the schedule is one of
 *  the Scheduled jobs, so the two are read and written separately. */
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

/** What /api/backups holds: a keep-count for each kind of backup (since 4.3.0). The
 *  guide's nightly backup is the full one, so that is the count it shows and sets. */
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

type StepKey = "apps" | "storage" | "bin" | "appStorage" | "backup" | "maps" | "email" | "alerts" | "theme" | "start";

// Two of these depend on the step before them, and say so rather than being hidden: the
// Recycle Bin needs a container to live in, and an alert needs a way to reach you. A
// step you cannot use yet still explains what it is for, and where to come back to.
//
// Backups sit third, beside the bin: both are about getting something back after it has
// gone, and both are worth answering before there is anything to lose. It depends on
// nothing — the archive is written inside the app's own data folder, not into a
// container you have to approve first.
//
// The App storage step sits after the bin (docs/system-data-plan.md, decision 19):
// recommended, not required, and one confirmed click with "In system data" already
// chosen. It is the Storage page's own block.
//
// Maps come after backups, last of the "what does this server keep" questions
// (docs/map-approach-proposal.md, "Optional, and off by default"). Never locked:
// maps work with nothing kept, and Map data has a place of its own without App
// storage. The step is the Maps page's own cards, not a second copy of them.
//
// The applications come first and the way into them last
// (docs/application-setup-proposal.md): what the household will use decides which
// later steps it needs, and the guide ends on the first of them, not on the Dashboard.
const STEP_ORDER: StepKey[] = ["apps", "storage", "bin", "appStorage", "backup", "maps", "email", "alerts", "theme", "start"];

/** The applications that use maps. A choice without any of them does not need the
 *  Maps step; it stays reachable, saying so instead of asking. */
const MAP_APPS: AppKey[] = ["gallery", "stories", "familyTree"];

/** Two section sets say the same thing. */
const sameSections = (a: Sections, b: Sections) => (Object.keys(a) as (keyof Sections)[]).every((key) => a[key] === b[key]);

const STEP_ICONS: Record<StepKey, typeof HardDrive> = {
  apps: LayoutGrid,
  start: Flag,
  storage: HardDrive,
  bin: Trash2,
  appStorage: FolderCog,
  backup: DatabaseBackup,
  maps: MapIcon,
  email: Mail,
  alerts: ShieldCheck,
  theme: Palette
};

export function WelcomePage({ user, onDone }: {
  user: PublicUser;
  /** Leaving is the App's business, not this page's: it holds the session, and the
   *  session is what decides whether the guide opens. Navigating on our own sent us
   *  to a Home that still believed the guide was pending and bounced us straight
   *  back — a loop that looked exactly like a button doing nothing. */
  /** Where to go: an application's Overview from the last step, else Home. */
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
  const [showMaps, setShowMaps] = useState(false);
  /** What the last step lists: the chosen applications, or every one that is on. */
  const listed = chosen ?? CHOOSABLE_APPS.filter((app) => appOn(app, sections));

  // Storage
  const [settings, setSettings] = useState<LibrarySettings | null>(null);
  const [roots, setRoots] = useState<StorageRoot[]>([]);
  const [rootName, setRootName] = useState("Media");
  const [rootPath, setRootPath] = useState("");
  const [storageSaved, setStorageSaved] = useState("");

  // Recycle Bin
  const [binPath, setBinPath] = useState<string | null>(null);
  const [binEditable, setBinEditable] = useState(true);
  const [binPickerOpen, setBinPickerOpen] = useState(false);
  const [binSaved, setBinSaved] = useState(false);

  // Backups
  const [backup, setBackup] = useState<BackupSettings | null>(null);
  const [backupPath, setBackupPath] = useState("");
  const [backupSaved, setBackupSaved] = useState("");
  // The time and keep-count as typed, saved when their field is left.
  const [backupTime, setBackupTime] = useState("");
  const [backupKeep, setBackupKeep] = useState("");
  useEffect(() => {
    if (!backup) return;
    setBackupTime(backup.time);
    setBackupKeep(String(backup.retention));
  }, [backup]);

  // Email
  const [mail, setMail] = useState<MailSettings | null>(null);
  const [password, setPassword] = useState("");
  const [mailSaved, setMailSaved] = useState(false);
  const [testSent, setTestSent] = useState(false);
  const [policy, setPolicy] = useState<SecurityPolicy | null>(null);
  const [alertsSaved, setAlertsSaved] = useState(false);

  // Appearance
  const [theme, setTheme] = useState<Theme>("orbit");

  useEffect(() => {
    // One read per step, once, in parallel: this page is only ever opened by an admin,
    // and every step needs to open on what is already configured rather than on blanks.
    Promise.all([
      api<{ settings: LibrarySettings }>("/api/library/settings").catch(() => null),
      api<{ roots: StorageRoot[] }>("/api/storage/roots").catch(() => null),
      api<{ mail: MailSettings }>("/api/config/mail").catch(() => null),
      api<{ config: { defaultTheme: Theme } }>("/api/config").catch(() => null),
      api<{ policy: SecurityPolicy }>("/api/security").catch(() => null),
      api<{ path: string | null; editable: boolean }>("/api/storage/trash-root").catch(() => null),
      api<{ settings: { retention: BackupRetention }; backupPath: string }>("/api/backups").catch(() => null),
      api<{ jobs: BackupJobView[] }>("/api/scheduled-jobs").catch(() => null)
    ]).then(([librarySettings, rootList, mailPayload, config, security, bin, backups, jobs]) => {
      if (librarySettings) setSettings(librarySettings.settings);
      if (rootList) setRoots(rootList.roots);
      if (mailPayload) setMail(mailPayload.mail);
      if (config) setTheme(config.config.defaultTheme);
      if (security) setPolicy(security.policy);
      if (bin) {
        setBinPath(bin.path);
        setBinEditable(bin.editable);
      }
      if (backups) {
        setBackup(backupStep(jobs?.jobs ?? null, backups.settings));
        setBackupPath(backups.backupPath);
      }
    });
  }, []);

  /** Re-read what the storage step decides for the others: whether a library can be
   *  made (thumbnails), the bin, the backups path. */
  const reloadStorage = async () => {
    const [librarySettings, bin, backups] = await Promise.all([
      api<{ settings: LibrarySettings }>("/api/library/settings").catch(() => null),
      api<{ path: string | null; editable: boolean }>("/api/storage/trash-root").catch(() => null),
      api<{ settings: { retention: BackupRetention }; backupPath: string }>("/api/backups").catch(() => null)
    ]);
    if (librarySettings) setSettings(librarySettings.settings);
    if (bin) {
      setBinPath(bin.path);
      setBinEditable(bin.editable);
    }
    if (backups) setBackupPath(backups.backupPath);
  };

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

  const addContainer = () => run(async () => {
    await api("/api/storage/roots", {
      method: "POST",
      body: JSON.stringify({ name: rootName, path: rootPath })
    });
    const payload = await api<{ roots: StorageRoot[] }>("/api/storage/roots");
    setRoots(payload.roots);
    setRootPath("");
    setStorageSaved(t("welcome.containerAdded"));
  }, t("welcome.containerAddFailed"));

  const saveBin = (next: string | null) => run(async () => {
    const payload = await api<{ path: string | null }>("/api/storage/trash-root", {
      method: "PUT",
      body: JSON.stringify({ path: next })
    });
    setBinPath(payload.path);
    setBinSaved(true);
  }, t("welcome.binSaveFailed"));

  /** "Once a day" is the full-backup job set to daily: the job endpoint takes the
   *  whole schedule, so the anchor days it does not use here are carried along as
   *  they are. The keep-count is the Backup page's own setting. */
  const saveBackup = (patch: Partial<BackupSettings>) => run(async () => {
    if (!backup) return;
    const next = { ...backup, ...patch };
    await api(`/api/scheduled-jobs/${BACKUP_JOB}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled: next.enabled, frequency: "daily", time: next.time, dayOfWeek: next.dayOfWeek, dayOfMonth: next.dayOfMonth })
    });
    if (next.retention !== backup.retention) {
      await api("/api/backups/settings", { method: "PATCH", body: JSON.stringify({ retention: { full: next.retention } }) });
    }
    setBackup(next);
    setBackupSaved(next.enabled
      ? t("welcome.backupSavedDaily", { time: next.time, count: next.retention })
      : t("welcome.backupSavedOff"));
  }, t("welcome.backupSaveFailed"));

  const saveMail = () => run(async () => {
    if (!mail) return;
    // `hasPassword` is a read-only flag the server sends; the password itself is only
    // ever sent when it has been typed into, since blank means "keep the stored one".
    const { hasPassword, ...settings } = mail;
    const payload = await api<{ mail: MailSettings }>("/api/config/mail", {
      method: "PUT",
      body: JSON.stringify(password ? { ...settings, password } : settings)
    });
    setMail(payload.mail);
    setPassword("");
    setMailSaved(true);
    setTestSent(false);
  }, t("welcome.mailSaveFailed"));

  const sendTest = () => run(async () => {
    await api("/api/config/mail/test", { method: "POST", body: "{}" });
    setTestSent(true);
  }, t("welcome.testSendFailed"));

  const setSignInAlerts = (on: boolean) => run(async () => {
    if (!policy) return;
    // The endpoint takes the whole policy, so the thresholds ride along unchanged —
    // this screen deliberately shows none of them.
    const payload = await api<{ policy: SecurityPolicy }>("/api/security/policy", {
      method: "PATCH",
      body: JSON.stringify({ ...policy, alertNewIpSignIn: on })
    });
    setPolicy(payload.policy);
    setAlertsSaved(true);
  }, t("welcome.alertsSaveFailed"));

  const saveTheme = (next: Theme) => {
    setTheme(next);
    void run(async () => {
      await api("/api/config", { method: "PATCH", body: JSON.stringify({ defaultTheme: next }) });
    }, t("welcome.themeSaveFailed"));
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

  /** Continue: the chosen sections on, the rest off — except an application already
   *  in use, which stays on. Saved only when it changes something. */
  const saveChoice = () => run(async () => {
    const next = sectionsFor(picks, appsData, sections);
    if (!sameSections(next, sections)) {
      const payload = await api<{ config: { sections: Sections } }>("/api/config", {
        method: "PATCH",
        body: JSON.stringify({ sections: next })
      });
      rememberSections(payload.config.sections);
      applicationsChanged();
    }
    setStep("storage");
  }, t("welcome.appsSaveFailed"));

  const togglePick = (app: AppKey) =>
    setPicks((current) => current.includes(app) ? current.filter((entry) => entry !== app) : [...current, app]);

  // A step only the applications left out would use. Today that is Maps.
  const mapsNeeded = chosen === null || chosen.some((app) => MAP_APPS.includes(app));
  const notNeeded = (key: StepKey) => key === "maps" && !mapsNeeded;
  const chosenNames = new Intl.ListFormat(i18n.language, { type: "conjunction" }).format((chosen ?? []).map(appLabel));

  /** The last step's way out: the first chosen application that still needs setup,
   *  else the first chosen. After Explore first, Home as before. */
  const firstToSetUp = chosen
    ? chosen.find((app) => appsData && applicationState(app, appsData).status === "needsSetup") ?? chosen[0]
    : undefined;

  // What a later step needs from an earlier one. Not a guess: a Recycle Bin folder must
  // sit inside a configured container, and an alert with no mail server is a promise the
  // app cannot keep.
  const storageReady = Boolean(settings?.thumbnailPathReady) && roots.length > 0;
  const mailReady = Boolean(mail?.host && mail.fromAddress);
  const lockedReason = (key: StepKey): string | null => {
    if (key === "bin" && !storageReady) return t("welcome.lockedBinBody");
    if (key === "alerts" && !mailReady) return t("welcome.lockedAlertsBody");
    return null;
  };
  const index = STEPS.findIndex((entry) => entry.key === step);

  return (
    <div className="welcome-page">
      <header className="welcome-head">
        <p className="eyebrow">{t("welcome.greeting", { name: user.displayName })}</p>
        <h1>
          <span>{t("welcome.heading")}</span>
          <span className="welcome-version">isputnik.home {versionLabel(t)}</span>
        </h1>
        <p>
          {t("welcome.intro")}
        </p>
      </header>

      <div className="welcome-shell">
        <aside className="welcome-rail" aria-label={t("welcome.railLabel")}>
          {STEPS.map((entry, position) => {
            const Icon = entry.icon;
            const done = position < index;
            const locked = lockedReason(entry.key);
            const skipped = notNeeded(entry.key);
            // A locked step is still reachable: it explains what it will be for, which is
            // more use than a step that refuses to open and says nothing. So is one the
            // chosen applications do not need.
            return (
              <Button
                variant="bare"
                className={[
                  "welcome-step",
                  entry.key === step ? "is-active" : "",
                  done && !locked && !skipped ? "is-done" : "",
                  locked ? "is-locked" : "",
                  skipped ? "is-skipped" : ""
                ].filter(Boolean).join(" ")}
                aria-current={entry.key === step ? "step" : undefined}
                key={entry.key}
                onClick={() => setStep(entry.key)}
              >
                <span className="welcome-step-dot" aria-hidden="true">
                  {locked ? <Lock size={14} /> : skipped ? <CircleSlash size={14} /> : done ? <Check size={14} /> : <Icon size={16} />}
                </span>
                <span className="welcome-step-copy">
                  <strong>{entry.title}</strong>
                  <span>{locked ? t("welcome.lockedNote") : skipped ? t("welcome.notNeededNote") : entry.note}</span>
                </span>
              </Button>
            );
          })}
        </aside>

        <section className="welcome-body">
          {error && <MessageBox tone="error" title={t("welcome.genericError")}>{error}</MessageBox>}

          {step === "apps" && <ChooseApplicationsStep picks={picks} onToggle={togglePick} data={appsData} />}

          {step === "start" && (
            <StartStep apps={listed} data={appsData} loading={appsLoading} onOpen={(app) => void leave(appSetupHref(app))} />
          )}

          {step === "storage" && (
            <>
              <h2>{t("welcome.storageHeading")}</h2>
              <p>
                {t("welcome.storageIntro")}
              </p>
              <p className="welcome-note">
                <Trans i18nKey="welcome.storagePathNote" components={{ strong: <strong />, code: <code /> }} />
              </p>

              <h3>{t("welcome.containersHeading")}</h3>
              <p className="welcome-note">
                {t("welcome.containersNote")}
              </p>
              <GroupedList>
                {roots.map((root) => (
                  <InfoRow key={root.id} icon={<HardDrive size={17} />} iconTone="ok" label={root.name} sub={root.path} />
                ))}
                <InputRow label={t("welcome.containerName")} value={rootName} onChange={setRootName} wide />
                <InputRow label={t("welcome.containerPath")} value={rootPath} onChange={setRootPath} wide />
                <ActionRow label={t("welcome.add")} disabled={busy || !rootPath.trim() || !rootName.trim()} onClick={() => void addContainer()} />
              </GroupedList>

              {/* System data is the one answer this step cannot be left without: no
                  library can be added until thumbnails have somewhere to go. The
                  panel is the Storage page's own, so it says so where the choice is made. */}
              <SystemDataPanel onChanged={() => { void reloadStorage(); }} />

              {storageSaved && <MessageBox tone="success" title={t("welcome.savedTitle")}>{storageSaved}</MessageBox>}
            </>
          )}

          {step === "bin" && (
            <>
              <h2>{t("welcome.binHeading")}</h2>
              <p>
                <Trans i18nKey="welcome.binIntro" components={{ code: <code /> }} />
              </p>
              <p className="welcome-note">
                <Trans i18nKey="welcome.binNote" components={{ code: <code /> }} />
              </p>

              {lockedReason("bin") ? (
                <MessageBox tone="info" title={t("welcome.storageFirstTitle")}>{lockedReason("bin")}</MessageBox>
              ) : (
                <>
                  <GroupedList note={binEditable ? t("welcome.binPathNote") : t("welcome.binBrowseLocked")}>
                    <NavRow
                      icon={<Folder size={17} />}
                      label={t("welcome.binFieldLabel")}
                      sub={binPath || t("welcome.binDefault")}
                      value={t("welcome.binBrowse")}
                      disabled={busy || !binEditable}
                      onClick={() => { setError(""); setBinPickerOpen(true); }}
                    />
                    {binPath && (
                      <ActionRow tone="danger" label={t("welcome.binClear")} disabled={busy || !binEditable} onClick={() => void saveBin(null)} />
                    )}
                  </GroupedList>
                  {binSaved && <MessageBox tone="success" title={t("welcome.savedTitle")}>{t("welcome.binSaved")}</MessageBox>}
                </>
              )}
            </>
          )}

          {step === "appStorage" && (
            <>
              <h2>{t("welcome.appStorageStepHeading")}</h2>
              <p>{t("welcome.appStorageStepIntro")}</p>
              <p className="welcome-note">{t("welcome.appStorageStepNote")}</p>
              <AppStoragePanel />
            </>
          )}

          {step === "backup" && (
            <>
              <h2>{t("welcome.backupHeading")}</h2>
              <p>
                {t("welcome.backupIntro")}
              </p>
              <p className="welcome-note">
                {t("welcome.backupNote")}
              </p>

              <GroupedList>
                <ToggleRow
                  label={t("welcome.backupToggle")}
                  checked={Boolean(backup?.enabled)}
                  disabled={busy || !backup}
                  onChange={(on) => void saveBackup({ enabled: on })}
                />
                {/* Only once it is on. A time and a keep-count are answers to "when" and
                    "how many", and neither question exists while the answer to "at all?"
                    is no. Each saves when its field is left. */}
                {backup?.enabled && (
                  <>
                    <InputRow
                      label={t("welcome.backupTime")}
                      type="time"
                      value={backupTime}
                      disabled={busy}
                      onChange={setBackupTime}
                      onCommit={() => { if (backupTime && backupTime !== backup.time) void saveBackup({ time: backupTime }); else setBackupTime(backup.time); }}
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
                        if (Number.isInteger(wanted) && wanted >= 1 && wanted <= 100) { if (wanted !== backup.retention) void saveBackup({ retention: wanted }); }
                        else setBackupKeep(String(backup.retention));
                      }}
                    />
                  </>
                )}
              </GroupedList>

              {backupPath && (
                <p className="welcome-note">
                  <Trans i18nKey="welcome.backupPathNote" values={{ path: backupPath }} components={{ code: <code /> }} />
                </p>
              )}

              {backupSaved && (
                <MessageBox tone="success" title={t("welcome.savedTitle")}>
                  {backupSaved} {t("welcome.backupSavedMore")}
                </MessageBox>
              )}
            </>
          )}

          {step === "maps" && (
            <>
              <h2>{t("welcome.mapsHeading")}</h2>
              {notNeeded("maps") && !showMaps ? (
                <>
                  <MessageBox tone="info" title={t("welcome.notNeededTitle", { apps: chosenNames })}>
                    {t("welcome.mapsNotNeededBody")}
                  </MessageBox>
                  <div>
                    <Button variant="secondary" compact onClick={() => setShowMaps(true)}>{t("welcome.mapsShowAnyway")}</Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="welcome-note">{t("welcome.mapsNote")}</p>
                  <MapFeatures />
                </>
              )}
            </>
          )}

          {step === "alerts" && (
            <>
              <h2>{t("welcome.alertsHeading")}</h2>
              <p>
                {t("welcome.alertsIntro")}
              </p>

              {lockedReason("alerts") ? (
                <MessageBox tone="info" title={t("welcome.emailFirstTitle")}>{lockedReason("alerts")}</MessageBox>
              ) : (
                <>
                  <GroupedList>
                    <ToggleRow
                      label={t("welcome.alertsToggle")}
                      checked={Boolean(policy?.alertNewIpSignIn)}
                      disabled={busy || !policy}
                      onChange={(on) => void setSignInAlerts(on)}
                    />
                  </GroupedList>
                  {!testSent && (
                    <p className="welcome-note">
                      {t("welcome.alertsTestNote")}
                    </p>
                  )}
                  {alertsSaved && (
                    <MessageBox tone="success" title={t("welcome.savedTitle")}>
                      {t("welcome.alertsSavedBody")}
                    </MessageBox>
                  )}
                </>
              )}
            </>
          )}

          {step === "email" && mail && (
            <>
              <h2>{t("welcome.emailHeading")}</h2>
              <p>
                {t("welcome.emailIntro")}
              </p>

              <GroupedList title={t("controlAdmin:mail.groupServer")}>
                <InputRow label={t("welcome.smtpHost")} value={mail.host} onChange={(host) => setMail({ ...mail, host })} placeholder="smtp.example.com" wide />
                <InputRow label={t("welcome.port")} type="number" value={String(mail.port)} onChange={(port) => setMail({ ...mail, port: Number(port) || 0 })} />
                <ToggleRow label={t("welcome.useTls")} checked={mail.secure} onChange={(secure) => setMail({ ...mail, secure })} />
              </GroupedList>
              <GroupedList title={t("controlAdmin:mail.groupAccount")}>
                <InputRow label={t("welcome.username")} value={mail.username} onChange={(username) => setMail({ ...mail, username })} wide />
                <InputRow
                  label={t("common.password")}
                  type="password"
                  value={password}
                  onChange={setPassword}
                  placeholder={mail.hasPassword ? t("welcome.passwordStored") : ""}
                  autoComplete="new-password"
                  wide
                />
              </GroupedList>
              <GroupedList title={t("controlAdmin:mail.groupSender")}>
                <InputRow label={t("welcome.fromAddress")} type="email" value={mail.fromAddress} onChange={(fromAddress) => setMail({ ...mail, fromAddress })} wide />
                <InputRow label={t("welcome.fromName")} value={mail.fromName} onChange={(fromName) => setMail({ ...mail, fromName })} wide />
              </GroupedList>
              <GroupedList>
                <ActionRow label={busy ? t("profile.account.saving") : t("welcome.save")} disabled={busy} onClick={() => void saveMail()} />
                <ActionRow label={t("welcome.sendTestTo", { email: user.email })} disabled={busy || !mailReady} onClick={() => void sendTest()} />
              </GroupedList>
              {mailSaved && !testSent && <MessageBox tone="info" title={t("welcome.savedTitle")}>{t("welcome.sendTestHint")}</MessageBox>}

              {testSent && (
                <MessageBox tone="success" title={t("welcome.testSentTitle")}>
                  {t("welcome.testSentBody", { email: user.email })}
                </MessageBox>
              )}
            </>
          )}

          {step === "theme" && (
            <>
              <h2>{t("welcome.steps.theme.title")}</h2>
              <p>
                {t("welcome.themeIntro")}
              </p>
              <ThemePicker value={theme} onChange={saveTheme} disabled={busy} />
            </>
          )}
        </section>
      </div>

      {binPickerOpen && (
        <FolderPickerModal
          title={t("welcome.binPickerTitle")}
          intro={t("welcome.binPickerIntro")}
          storageRoots={roots}
          confirmLabel={t("welcome.binPickerConfirm")}
          onPick={({ absolutePath }) => {
            setBinPickerOpen(false);
            void saveBin(absolutePath);
          }}
          onClose={() => setBinPickerOpen(false)}
          onError={setError}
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
            <Button variant="secondary" disabled={busy} onClick={() => setStep("storage")}>{t("welcome.appsExplore")}</Button>
            <Button variant="primary" disabled={busy || picks.length === 0} onClick={() => void saveChoice()}>
              <span>{busy ? t("welcome.appsSaving") : t("welcome.appsContinue")}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </>
        ) : step === "start" && firstToSetUp ? (
          <Button variant="primary" disabled={busy} onClick={() => void leave(appSetupHref(firstToSetUp))}>
            <span>{t("welcome.startOpen", { app: appLabel(firstToSetUp) })}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        ) : index < STEPS.length - 1 ? (
          <Button variant="primary" disabled={busy} onClick={() => setStep(STEPS[index + 1].key)}>
            <span>{t("welcome.next")}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        ) : (
          <Button variant="primary" disabled={busy} onClick={() => void leave()}>
            <ShieldCheck size={16} aria-hidden="true" />
            <span>{storageReady ? t("welcome.finish") : t("welcome.finishAnyway")}</span>
          </Button>
        )}
      </div>
    </div>
  );
}
