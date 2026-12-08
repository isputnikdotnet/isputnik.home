import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, CheckCheck, Clock3, FolderOpen, HardDrive, Smartphone, Upload } from "lucide-react";
import { api } from "../../api";
import { galleryLibraryHref, navigate, profileHref } from "../../router";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { PageBack } from "../../shared/useQueryPage";
import { Pager } from "../../shared/Pager";
import { RefreshButton } from "../../shared/RefreshButton";
import { SegmentedControl } from "../../shared/SegmentedControl";
import { SelectMenu } from "../../shared/SelectMenu";
import { StackedBarChart } from "../../shared/StackedBarChart";
import { StatTiles } from "../../shared/StatTiles";
import { formatDate, formatDateTime, formatNumber } from "../../shared/dates";
import { relativeTime } from "../../shared/relativeTime";
import { formatBytes } from "../../shared/utils";
import type { BackupActivityView, BackupOutcome } from "./backup-activity-types";
import "../../styles/backup-activity.css";

export function BackupActivity({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const [phone, setPhone] = useState("all");
  const [days, setDays] = useState("30");
  const [unit, setUnit] = useState<"files" | "bytes">("files");
  const [result, setResult] = useState<BackupOutcome | "all">("all");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<BackupActivityView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const request = useRef(0);
  // A response that arrives after the page left (or its filters changed) is dropped.
  const forgetPending = useCallback(() => { ++request.current; }, []);
  const scrollToRecent = useRef(false);
  const load = useCallback(async () => {
    const sequence = ++request.current;
    const query = new URLSearchParams({ days, page: String(page) });
    if (phone !== "all") query.set("phone", phone);
    if (result !== "all") query.set("result", result);
    try {
      const next = await api<BackupActivityView>(`/api/profile/backup-activity?${query}`);
      if (sequence !== request.current) return;
      setView(next);
      setError("");
    } catch (err) {
      if (sequence === request.current) {
        setError(err instanceof Error ? err.message : t("profile.backupActivity.loadFailed"));
        setView(null);
        scrollToRecent.current = false;
      }
      throw err;
    } finally {
      if (sequence === request.current) setBusy(false);
    }
  }, [days, page, phone, result, t]);
  useEffect(() => {
    setBusy(true);
    const refresh = () => { if (!document.hidden) void load().catch(() => {}); };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { forgetPending(); window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load, forgetPending]);
  useEffect(() => {
    if (!busy && view && scrollToRecent.current) {
      scrollToRecent.current = false;
      document.getElementById("backup-recent")?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [busy, view]);
  const selectPhone = (value: string) => { setPhone(value); setPage(1); };
  const selectDays = (value: string) => { setDays(value); setPage(1); };
  const selectResult = (value: BackupOutcome | "all") => { setResult(value); setPage(1); };
  const phoneName = (id: string) => view?.phones.find((p) => p.id === id)?.label ?? t("profile.backupActivity.phone");
  const files = (count: number) => t("profile.phones.files", { count });
  const limit = view?.library.limitBytes ?? null;
  const used = view?.library.usedBytes ?? 0;
  const percent = limit && limit > 0 ? Math.min(100, Math.floor(used / limit * 100)) : null;
  const day = view?.day;
  const outcomeOptions = (["all", "stored", "present", "failed", "suppressed"] as const)
    .map((value) => ({ value, label: t(`profile.backupActivity.outcomes.${value}`) }));

  return <section className="backup-activity" aria-labelledby="backup-activity-title">
    <PageBack label={t("profile.myLibrary.heading")} href={profileHref("library")} onBack={onBack} />
    <div className="backup-activity-head">
      <div><h2 id="backup-activity-title">{t("profile.backupActivity.title")}</h2>
        {view && <p>{t("profile.backupActivity.library", { name: view.library.name })}</p>}</div>
      <div className="backup-activity-actions">
        <RefreshButton onRefresh={load} />
        {view && <Button variant="secondary" onClick={() => navigate(galleryLibraryHref(view.library.id))}><FolderOpen size={16} />{t("profile.myLibrary.open")}</Button>}
      </div>
    </div>
    <div className="backup-activity-filters">
      <SelectMenu label={t("profile.backupActivity.phoneFilter")} value={phone} onChange={selectPhone} triggerIcon={<Smartphone size={16} />}
        options={[{ value: "all", label: t("profile.backupActivity.allPhones") }, ...(view?.phones ?? []).map((p) => ({ value: p.id, label: p.revoked ? t("profile.backupActivity.revokedPhone", { name: p.label ?? t("profile.backupActivity.phone") }) : p.label ?? t("profile.backupActivity.phone") }))]} />
      <SelectMenu label={t("profile.backupActivity.period")} value={days} onChange={selectDays} triggerIcon={<CalendarDays size={16} />}
        options={[7, 30, 90].map((n) => ({ value: String(n), label: t("profile.backupActivity.days", { count: n }) }))} />
      {view && <span className="backup-activity-updated">{t("profile.backupActivity.updated", { time: formatDateTime(view.updatedAt) })}</span>}
    </div>
    {error && <MessageBox tone="error" title={t("profile.backupActivity.loadFailed")}>{error}</MessageBox>}
    {busy && <p role="status" className="backup-activity-muted">{t("profile.backupActivity.loading")}</p>}
    {view && !busy && <>
      <StatTiles layout="stacked" label={t("profile.backupActivity.summary")} tiles={[
        { label: t("profile.backupActivity.lastSuccess"), value: view.lastSuccessful ? relativeTime(view.lastSuccessful) : t("profile.backupActivity.noUploads"), icon: <Upload size={19} />, iconTone: "blue",
          sub: t("profile.backupActivity.contact", { time: view.lastContact ? relativeTime(view.lastContact) : t("profile.backupActivity.never") }) },
        { label: t("profile.backupActivity.storedDay"), value: files(day!.stored.files), icon: <FolderOpen size={19} />, iconTone: "blue", sub: t("profile.backupActivity.added", { size: formatBytes(day!.stored.bytes) }) },
        { label: t("profile.backupActivity.presentDay"), value: files(day!.present.files), icon: <CheckCheck size={19} />, iconTone: "ok", sub: t("profile.backupActivity.verified") },
        { label: t("profile.backupActivity.storage"), value: limit != null ? t("profile.backupActivity.usedOf", { used: formatBytes(used), limit: formatBytes(limit) }) : formatBytes(used), icon: <HardDrive size={19} />, iconTone: "gold", tone: limit != null && used >= limit * .9 ? "warn" : undefined,
          sub: <>{percent != null && <meter className="backup-storage-meter" min={0} max={100} value={percent} aria-label={t("profile.backupActivity.storage")} />}{t("profile.backupActivity.includesExisting")}</> }
      ]} />
      {view.problems.length > 0 && <MessageBox tone="warning" title={t("profile.backupActivity.attention")}>
        <ul>{view.problems.map((problem) => <li key={problem.phoneId}><strong>{problem.label ?? t("profile.backupActivity.phone")}</strong>{" · "}
          {problem.code === "stale" ? t("profile.backupActivity.stale") : t(`profile.backupActivity.problems.${problem.code}`)}</li>)}</ul>
        <Button variant="secondary" compact onClick={onBack}>{t("profile.backupActivity.managePhones")}</Button>
      </MessageBox>}
      {day!.failed > 0 && <MessageBox tone="warning" title={t("profile.backupActivity.failedDay", { count: day!.failed })}>
        <p>{t("profile.backupActivity.retryNote")}</p>
        <Button variant="secondary" compact onClick={() => {
          if (result === "failed" && page === 1) document.getElementById("backup-recent")?.scrollIntoView({ block: "start", behavior: "smooth" });
          else { scrollToRecent.current = true; selectResult("failed"); }
        }}>{t("profile.backupActivity.viewFailures")}</Button>
      </MessageBox>}
      <section className="backup-card" aria-labelledby="backup-daily-title">
        <div className="backup-card-head"><h3 id="backup-daily-title">{t("profile.backupActivity.daily")}</h3>
          <SegmentedControl label={t("profile.backupActivity.chartUnit")} value={unit} onChange={setUnit} options={[
            { value: "files", label: t("profile.backupActivity.files") }, { value: "bytes", label: t("profile.backupActivity.data") }
          ]} />
        </div>
        <StackedBarChart label={t("profile.backupActivity.daily")} dateLabel={t("profile.backupActivity.date")} tableLabel={t("profile.backupActivity.dailyValues")}
          markerLabel={t("profile.backupActivity.failureMarkers")} formatValue={unit === "files" ? (n) => formatNumber(n, { maximumFractionDigits: 0 }) : formatBytes}
          series={[{ label: t("profile.backupActivity.outcomes.stored"), tone: "blue" }, { label: t("profile.backupActivity.outcomes.present"), tone: "success" }]}
          rows={view.daily.map((row) => ({ key: row.day, label: formatDate(row.day, "dayMonth", { utc: true }),
            values: [row.stored[unit], row.present[unit]], marker: row.failed ? t("profile.backupActivity.failedAttempts", { count: row.failed }) : undefined }))} />
        <p className="backup-activity-muted">{t("profile.backupActivity.chartNote")}</p>
        <p className="backup-activity-muted">{t("profile.backupActivity.utcNote")}</p>
      </section>
      <section className="backup-card" id="backup-recent" aria-labelledby="backup-recent-title">
        <div className="backup-card-head"><h3 id="backup-recent-title"><Clock3 size={18} />{t("profile.backupActivity.recent")}</h3>
          <SelectMenu label={t("profile.backupActivity.resultFilter")} value={result} onChange={selectResult} options={outcomeOptions} />
        </div>
        {view.recent.length === 0 ? <p className="backup-activity-empty">{t("profile.backupActivity.empty")}</p> : <table className="datagrid backup-activity-table">
          <thead><tr><th>{t("profile.backupActivity.time")}</th><th>{t("profile.backupActivity.phone")}</th><th>{t("profile.backupActivity.resultFilter")}</th><th>{t("profile.backupActivity.size")}</th></tr></thead>
          <tbody>{view.recent.map((event) => <tr key={event.id}>
            <td data-label={t("profile.backupActivity.time")}><time dateTime={event.at} title={formatDateTime(event.at)}>{relativeTime(event.at)}</time></td>
            <td data-label={t("profile.backupActivity.phone")}>{phoneName(event.phoneId)}</td>
            <td data-label={t("profile.backupActivity.resultFilter")}><span className={`backup-result is-${event.outcome}`}>{t(`profile.backupActivity.outcomes.${event.outcome}`)}</span>
              {event.problem && <small>{t(`profile.backupActivity.problems.${event.problem}`)}</small>}</td>
            <td data-label={t("profile.backupActivity.size")}>{event.outcome === "failed" || event.outcome === "suppressed" ? "—" : formatBytes(event.bytes)}</td>
          </tr>)}</tbody>
        </table>}
        <Pager page={view.page} totalPages={view.totalPages} onChange={setPage} label={t("profile.backupActivity.activityPages")} />
        {view.recent.some((event) => event.outcome === "suppressed") && <p className="backup-activity-muted">{t("profile.backupActivity.suppressedNote")}</p>}
      </section>
      <div><p className="backup-activity-muted">{view.startedAt ? t("profile.backupActivity.historySince", { date: formatDate(view.startedAt), days: view.retentionDays }) : t("profile.backupActivity.historyNew")}</p>
        <p className="backup-activity-muted">{t("profile.backupActivity.coverageNote")}</p></div>
    </>}
  </section>;
}
