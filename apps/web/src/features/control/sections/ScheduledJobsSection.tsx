import { useState, useEffect, useCallback, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";
import { CalendarClock, CheckCircle2, Clock, XCircle } from "lucide-react";
import { api } from "../../../api";
import { controlHref, followRoute } from "../../../router";
import { ActionRow, GroupedList, InfoRow, NavToggleRow, ToggleRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { RefreshButton } from "../../../shared/RefreshButton";
import { queryPageHref, useQueryPage } from "../../../shared/useQueryPage";
import { ControlSectionHead } from "../ControlSectionHead";
import { JobScheduleRows, useScheduleSummary, type JobFrequency, type JobScheduleFields } from "../JobScheduleControls";
import { formatManagedDate } from "../../../shared/utils";
import { SelectMenu } from "../../../shared/SelectMenu";
import { APP_JOB_CATEGORY, applicationParam } from "../applications";
import { initialParam } from "../links";
import { appLabel, type AppKey } from "../nav";

type Category = "audiobooks" | "ebooks" | "gallery" | "documents" | "videos" | "system";

interface ScheduledJob {
  key: string;
  label: string;
  description: string;
  category: Category;
  enabled: boolean;
  frequency: JobFrequency;
  time: string; // local clock time the job runs at, e.g. "01:00"
  dayOfWeek: number; // 0=Sunday..6=Saturday, used when frequency is weekly
  dayOfMonth: number; // 1..28, used when frequency is monthly
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: "success" | "error" | null;
  lastMessage: string | null;
}

// What a manual run is doing right now. `taskIds` is empty for jobs that finish
// inside the request (emptying the bin); the rest queue work that outlives it.
interface RunState {
  jobKey: string;
  label: string;
  message: string;
  taskIds: string[];
  phase: "working" | "done" | "failed";
}

const CATEGORIES: Category[] = ["system", "gallery", "videos", "ebooks", "audiobooks", "documents"];
const CATEGORY_LABEL_KEYS: Record<Category, "catAudiobooks" | "catEbooks" | "catGallery" | "catDocuments" | "catVideos" | "catSystem"> = {
  audiobooks: "catAudiobooks",
  ebooks: "catEbooks",
  gallery: "catGallery",
  documents: "catDocuments",
  videos: "catVideos",
  system: "catSystem"
};

const POLL_MS = 2000;

// Infrastructure › Scheduled jobs, laid out like a phone's Settings (control panel
// v2): the jobs as rows grouped by what they look after, each saying when it runs;
// a job opens its own page (?show=<job key>) with its switch, schedule, last and
// next run, and Run now. Every change writes straight through.
export function ScheduledJobsSection() {
  const { t } = useTranslation(["common", "controlAdmin", "control"]);
  const [jobs, setJobs] = useState<ScheduledJob[] | null>(null);
  const [error, setError] = useState("");
  const [run, setRun] = useState<RunState | null>(null);
  const [saving, setSaving] = useState(false);
  const [show, go] = useQueryPage();
  const scheduleSummary = useScheduleSummary();
  // One application's jobs, from its workspace's Overview (scheduledJobsHref), kept
  // in the address as it changes so Back and a pasted link land on the same list.
  const [application, setApplication] = useState<AppKey | "">(() => applicationParam(initialParam("application"), APP_JOB_CATEGORY));
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (application) query.set("application", application);
    else query.delete("application");
    const next = `${window.location.pathname}${query.size ? `?${query}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [application, show]);
  const applicationOptions = [
    { value: "", label: t("controlAdmin:scheduledJobs.applicationAll") },
    ...(Object.keys(APP_JOB_CATEGORY) as AppKey[]).map((key) => ({ value: key, label: appLabel(key) }))
  ];
  const shownCategories = application ? CATEGORIES.filter((category) => category === APP_JOB_CATEGORY[application]) : CATEGORIES;

  const load = useCallback(async () => {
    const payload = await api<{ jobs: ScheduledJob[] }>("/api/scheduled-jobs");
    setJobs(payload.jobs);
  }, []);

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : t("controlAdmin:scheduledJobs.loadFailed")));
  }, [load, t]);

  // Follow the tasks a manual run queued until every one of them has left the
  // queue — that, not the POST returning, is when the work is actually finished.
  // Refreshed after the commit, not while rendering: the only reader is a poll tick
  // two seconds later, and this effect is written above the one that schedules it.
  const runRef = useRef<RunState | null>(null);
  useEffect(() => { runRef.current = run; });
  useEffect(() => {
    if (!run || run.phase !== "working" || run.taskIds.length === 0) return;
    const timer = window.setInterval(() => {
      api<{ tasks: { id: string; status: string }[] }>(`/api/jobs/status?ids=${run.taskIds.join(",")}`)
        .then((payload) => {
          const active = payload.tasks.filter((task) => task.status === "pending" || task.status === "running");
          if (active.length > 0) return;
          const failed = payload.tasks.filter((task) => task.status === "failed").length;
          const current = runRef.current;
          if (!current || current.jobKey !== run.jobKey) return;
          setRun({
            ...current,
            phase: failed > 0 ? "failed" : "done",
            message: failed > 0
              ? t("controlAdmin:scheduledJobs.tasksFailed", { failed, count: run.taskIds.length })
              : t("controlAdmin:scheduledJobs.tasksFinished", { count: run.taskIds.length })
          });
          void load().catch(() => undefined);
        })
        .catch(() => { /* keep polling — a blip shouldn't strand the notice */ });
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [run, load, t]);

  const startRun = async (job: ScheduledJob) => {
    setError("");
    setRun({ jobKey: job.key, label: job.label, message: t("controlAdmin:scheduledJobs.starting"), taskIds: [], phase: "working" });
    try {
      const result = await api<{ taskIds: string[]; job: ScheduledJob }>(
        `/api/scheduled-jobs/${job.key}/run`,
        { method: "POST", body: "{}" }
      );
      await load();
      setRun({
        jobKey: job.key,
        label: job.label,
        // The job's own summary is the useful sentence — "Queued a scan for 3
        // libraries", "Purged 12 photos" — so lead with it.
        message: result.job?.lastMessage ?? t("controlAdmin:scheduledJobs.finished"),
        taskIds: result.taskIds ?? [],
        // No queued tasks means the work happened inside the request: already done.
        phase: (result.taskIds ?? []).length === 0 ? "done" : "working"
      });
    } catch (err) {
      setRun(null);
      setError(err instanceof Error ? err.message : t("controlAdmin:scheduledJobs.runFailed"));
      await load().catch(() => undefined);
    }
  };

  // Every control writes straight through; the server's answer is then reloaded,
  // which is what recomputes "next run".
  const save = async (job: ScheduledJob, patch: Partial<JobScheduleFields> & { enabled?: boolean }) => {
    setSaving(true);
    setError("");
    try {
      await api(`/api/scheduled-jobs/${job.key}`, {
        method: "PATCH",
        body: JSON.stringify({
          enabled: job.enabled,
          frequency: job.frequency,
          time: job.time,
          dayOfWeek: job.dayOfWeek,
          dayOfMonth: job.dayOfMonth,
          ...patch
        })
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:scheduledJobs.saveFailed"));
      await load().catch(() => undefined);
    } finally {
      setSaving(false);
    }
  };

  const busyKey = run?.phase === "working" ? run.jobKey : null;

  const head = (
    <ControlSectionHead section="scheduledJobs" icon={<CalendarClock size={30} />}>
      <RefreshButton
        onRefresh={async () => {
          setError("");
          try {
            await load();
          } catch (err) {
            setError(err instanceof Error ? err.message : t("controlAdmin:scheduledJobs.refreshFailed"));
            throw err;
          }
        }}
      />
    </ControlSectionHead>
  );

  const notices = (
    <>
      {error && <MessageBox tone="error" title={t("controlAdmin:scheduledJobs.errorTitle")}>{error}</MessageBox>}
      {run && (
        <MessageBox
          tone={run.phase === "working" ? "info" : run.phase === "failed" ? "warning" : "success"}
          title={
            run.phase === "working"
              ? t("controlAdmin:scheduledJobs.runningTitle", { label: run.label })
              : run.phase === "failed"
                ? t("controlAdmin:scheduledJobs.finishedWithErrorsTitle", { label: run.label })
                : t("controlAdmin:scheduledJobs.finishedTitle", { label: run.label })
          }
        >
          {run.message}
          {run.taskIds.length > 0 && (
            <>
              {" "}
              <a href={controlHref("tasks")} onClick={(event) => followRoute(event, controlHref("tasks"))}>
                {run.phase === "working" ? t("controlAdmin:scheduledJobs.watchProgress") : t("controlAdmin:scheduledJobs.seeOnTasks")}
              </a>
              .
            </>
          )}
        </MessageBox>
      )}
    </>
  );

  if (!jobs) {
    return <>{head}{notices}{!error && <p className="muted">{t("controlAdmin:ui.loading")}</p>}</>;
  }

  // ── One job ────────────────────────────────────────────────────────────────
  if (show) {
    const job = jobs.find((candidate) => candidate.key === show);
    // A job's page keeps the section's identity, names the job, and has one Back.
    const jobHead = (
      <ControlSectionHead
        section="scheduledJobs"
        icon={<CalendarClock size={30} />}
        title={job?.label}
        back={{ href: queryPageHref(null), label: t("control:ui.back") }}
      />
    );
    if (!job) return <>{jobHead}<div className="grouped-page"><p className="muted">{t("controlAdmin:scheduledJobs.gone")}</p></div></>;
    const running = busyKey === job.key;
    return (
      <>
        {jobHead}
        <div className="grouped-page">
          {notices}
          <GroupedList note={job.description}>
            <ToggleRow
              label={t("controlAdmin:scheduledJobs.onRow")}
              checked={job.enabled}
              disabled={saving || running}
              onChange={(next) => void save(job, { enabled: next })}
            />
          </GroupedList>
          {job.enabled && (
            <GroupedList title={t("controlAdmin:scheduledJobs.groupSchedule")}>
              <JobScheduleRows schedule={job} disabled={saving || running} onChange={(patch) => void save(job, patch)} />
            </GroupedList>
          )}
          <JobRunRows job={job} />
          {/* One at a time: these jobs queue heavy work and several skip themselves
              when another is already running, which would look like a dead button. */}
          <GroupedList>
            <ActionRow
              label={running ? t("controlAdmin:scheduledJobs.running") : t("controlAdmin:scheduledJobs.runNow")}
              disabled={saving || busyKey !== null}
              onClick={() => void startRun(job)}
            />
          </GroupedList>
        </div>
      </>
    );
  }

  // ── The list ───────────────────────────────────────────────────────────────
  return (
    <>
      {head}
      <div className="grouped-page">
        <p className="grouped-list-note">
          <Trans i18nKey="scheduledJobs.intro" ns="controlAdmin" components={{ bold: <strong /> }} />
        </p>
        <div className="task-filter-row">
          <SelectMenu
            value={application}
            options={applicationOptions}
            label={t("controlAdmin:scheduledJobs.application")}
            onChange={(value) => setApplication(applicationParam(value, APP_JOB_CATEGORY))}
          />
        </div>
        {notices}
        {shownCategories.map((category) => {
          const inCategory = jobs.filter((job) => job.category === category);
          if (inCategory.length === 0) return null;
          return (
            <GroupedList key={category} title={t(`controlAdmin:scheduledJobs.${CATEGORY_LABEL_KEYS[category]}`)}>
              {inCategory.map((job) => (
                // The switch is on the row itself: turning a job on or off needs no
                // trip into its page; the rest of the row opens it.
                <NavToggleRow
                  key={job.key}
                  icon={job.lastStatus === "error" ? <XCircle size={17} /> : busyKey === job.key ? <Clock size={17} /> : <CalendarClock size={17} />}
                  iconTone={job.lastStatus === "error" ? "danger" : job.enabled ? undefined : "muted"}
                  label={job.label}
                  sub={scheduleSummary({ ...job, enabled: true })}
                  value={busyKey === job.key
                    ? t("controlAdmin:scheduledJobs.running")
                    : job.lastStatus === "error"
                      ? t("controlAdmin:scheduledJobs.lastFailed")
                      : undefined}
                  valueTone={job.lastStatus === "error" ? "danger" : undefined}
                  onClick={() => go(job.key)}
                  checked={job.enabled}
                  disabled={saving || busyKey === job.key}
                  onToggle={(next) => void save(job, { enabled: next })}
                  toggleLabel={job.enabled
                    ? t("controlAdmin:scheduledJobs.ariaToggleOn", { label: job.label })
                    : t("controlAdmin:scheduledJobs.ariaToggleOff", { label: job.label })}
                />
              ))}
            </GroupedList>
          );
        })}
        {jobs.length === 0 && <p className="muted">{t("controlAdmin:scheduledJobs.empty")}</p>}
      </div>
    </>
  );
}

/** Last run (how it went) and next run, as two rows — shared with Backup's job pages. */
export function JobRunRows({ job }: { job: { enabled: boolean; nextRunAt: string | null; lastRunAt?: string | null; lastStatus?: "success" | "error" | null; lastMessage?: string | null } }) {
  const { t } = useTranslation(["controlAdmin"]);
  return (
    <GroupedList>
      {job.lastRunAt !== undefined && (
        <InfoRow
          icon={job.lastStatus === "error" ? <XCircle size={17} /> : <CheckCircle2 size={17} />}
          iconTone={job.lastRunAt ? (job.lastStatus === "error" ? "danger" : "ok") : "muted"}
          label={t("controlAdmin:scheduledJobs.lastRun")}
          sub={job.lastMessage ?? undefined}
          value={job.lastRunAt ? formatManagedDate(job.lastRunAt) : t("controlAdmin:scheduledJobs.neverRun")}
        />
      )}
      <InfoRow
        icon={<CalendarClock size={17} />}
        iconTone="muted"
        label={t("controlAdmin:scheduledJobs.nextRun")}
        value={job.enabled && job.nextRunAt ? formatManagedDate(job.nextRunAt) : t("controlAdmin:scheduledJobs.notScheduled")}
      />
    </GroupedList>
  );
}
