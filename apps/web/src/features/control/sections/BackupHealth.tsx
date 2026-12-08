import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { HardDrive, ShieldAlert, Smartphone, Users } from "lucide-react";
import { api } from "../../../api";
import { controlHref, followRoute, memberHref } from "../../../router";
import { Field } from "../../../shared/Field";
import { GroupedList, NavRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Pager } from "../../../shared/Pager";
import { RefreshButton } from "../../../shared/RefreshButton";
import { SelectMenu } from "../../../shared/SelectMenu";
import { StatTiles } from "../../../shared/StatTiles";
import { formatDateTime } from "../../../shared/dates";
import { relativeTime } from "../../../shared/relativeTime";
import { formatBytes } from "../../../shared/utils";
import { ControlBackBar } from "../ControlBackBar";
import { backupHealthHref, withQuery } from "../links";
import "../../../styles/backup-health.css";

type State = "disabled" | "no_library" | "unavailable" | "off" | "no_phones" | "attention" | "waiting" | "ok";
type Problem = "not_listed" | "proxy" | "quota" | "disk_full" | "library_unavailable";
export interface BackupHealthView {
  enabled: boolean;
  updatedAt: string;
  members: {
    id: string; name: string; state: State;
    library: { usedBytes: number; limitBytes: number | null; nearLimit: boolean } | null;
    lastContact: string | null; lastSuccessful: string | null;
    phones: { id: string; label: string | null; lastContact: string | null; lastSuccessful: string | null;
      network: string | null; stale: boolean;
      problem: { code: Problem; detail: string | null; at: string; current: boolean } | null }[];
  }[];
}
const needsAttention = (state: State) => ["attention", "off", "unavailable"].includes(state);

export function BackupHealth({ userId }: { userId?: string }) {
  const { t } = useTranslation(["controlAdmin", "control"]);
  const [view, setView] = useState<BackupHealthView | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [wantedPage, setPage] = useState(1);
  const request = useRef(0);
  // A response that arrives after the page left (or its filters changed) is dropped.
  const forgetPending = useCallback(() => { ++request.current; }, []);
  const load = useCallback(async () => {
    const seq = ++request.current;
    try {
      const next = await api<BackupHealthView>("/api/photo-sync/health");
      if (seq === request.current) { setView(next); setError(""); }
    } catch (err) {
      if (seq === request.current) setError(err instanceof Error ? err.message : t("controlAdmin:backupHealth.loadFailed"));
      throw err;
    }
  }, [t]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void load().catch(() => {}); };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { forgetPending(); window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load, forgetPending]);
  const members = view?.members ?? [];
  const selected = userId ? members.find((member) => member.id === userId) : undefined;
  const shown = members.filter((member) => member.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()) && (filter === "all" || needsAttention(member.state)));
  const totalPages = Math.max(1, Math.ceil(shown.length / 10));
  const page = Math.min(wantedPage, totalPages);
  const when = (at: string | null) => at ? <time dateTime={at} title={formatDateTime(at)}>{relativeTime(at)}</time> : t("controlAdmin:backupHealth.noneRecorded");
  const storage = (library: BackupHealthView["members"][number]["library"]) => !library ? "—" : library.limitBytes == null ? formatBytes(library.usedBytes)
    : t("controlAdmin:backupHealth.usedOf", { used: formatBytes(library.usedBytes), limit: formatBytes(library.limitBytes) });
  const status = (state: State) => <span className={needsAttention(state) ? "backup-health-warning" : undefined}>{t(`controlAdmin:backupHealth.states.${state}`)}</span>;

  return <div className="device-sync device-sync-overview backup-health">
    <ControlBackBar section="phoneSync" list={{ href: userId ? backupHealthHref() : controlHref("phoneSync"), label: t(userId ? "controlAdmin:backupHealth.title" : "control:nav.tabs.phoneSync") }} />
    <div className="backup-health-head"><div className="device-sync-title"><h1>{selected ? t("controlAdmin:backupHealth.userTitle", { name: selected.name }) : t("controlAdmin:backupHealth.title")}</h1></div><RefreshButton onRefresh={load} /></div>
    <p className="access-muted">{t("controlAdmin:backupHealth.intro")}</p>
    {view && <p className="access-muted">{t("controlAdmin:backupHealth.updated", { time: formatDateTime(view.updatedAt) })}</p>}
    {error && <MessageBox tone="error" title={t("controlAdmin:backupHealth.loadFailed")}>{error}</MessageBox>}
    {!view && !error && <p role="status">{t("controlAdmin:access.loading")}</p>}
    {view && userId && !selected && <MessageBox tone="info" title={t("controlAdmin:backupHealth.notFound")}>{t("controlAdmin:backupHealth.notFoundBody")}</MessageBox>}
    {view && !view.enabled && <MessageBox tone="warning" title={t("controlAdmin:backupHealth.offTitle")}>{t("controlAdmin:backupHealth.offBody")}</MessageBox>}
    {view && !userId && <>
      <StatTiles label={t("controlAdmin:backupHealth.summary")} tiles={[
        { icon: <Users size={18} />, label: t("controlAdmin:backupHealth.users"), value: members.length },
        { icon: <ShieldAlert size={18} />, label: t("controlAdmin:backupHealth.attention"), value: members.filter((m) => needsAttention(m.state)).length, tone: members.some((m) => needsAttention(m.state)) ? "warn" : undefined },
        { icon: <Smartphone size={18} />, label: t("controlAdmin:backupHealth.phones"), value: members.reduce((sum, m) => sum + m.phones.length, 0) },
        { icon: <HardDrive size={18} />, label: t("controlAdmin:backupHealth.storage"), value: formatBytes(members.reduce((sum, m) => sum + (m.library?.usedBytes ?? 0), 0)) }
      ]} />
      <div className="backup-health-tools">
        <Field label={t("controlAdmin:backupHealth.search")} value={query} required={false} onChange={(value) => { setQuery(value); setPage(1); }} />
        <SelectMenu label={t("controlAdmin:backupHealth.filter")} value={filter} onChange={(value) => { setFilter(value); setPage(1); }} options={[
          { value: "all", label: t("controlAdmin:backupHealth.all") }, { value: "attention", label: t("controlAdmin:backupHealth.attention") }
        ]} />
      </div>
      <table className="datagrid datagrid-phone-stack" aria-label={t("controlAdmin:backupHealth.users")}>
        <thead><tr>{(["user", "state", "phones", "lastSuccess", "lastContact", "storage"] as const).map((key) => <th key={key}>{t(`controlAdmin:backupHealth.${key}`)}</th>)}</tr></thead>
        <tbody>{shown.slice((page - 1) * 10, page * 10).map((member) => <tr key={member.id}>
          <td><a href={backupHealthHref(member.id)} onClick={(event) => followRoute(event, backupHealthHref(member.id))}>{member.name}</a></td>
          <td>{status(member.state)}</td>
          <td data-label={t("controlAdmin:backupHealth.phones")}>{member.phones.length}</td>
          <td data-label={t("controlAdmin:backupHealth.lastSuccess")}>{when(member.lastSuccessful)}</td>
          <td data-label={t("controlAdmin:backupHealth.lastContact")}>{when(member.lastContact)}</td>
          <td data-label={t("controlAdmin:backupHealth.storage")}>{storage(member.library)}</td>
        </tr>)}</tbody>
      </table>
      {shown.length === 0 && <p className="access-muted">{t("controlAdmin:backupHealth.empty")}</p>}
      <Pager page={page} totalPages={totalPages} onChange={setPage} label={t("controlAdmin:backupHealth.pages")} />
    </>}
    {selected && <>
      <StatTiles layout="stacked" label={t("controlAdmin:backupHealth.summary")} tiles={[
        { label: t("controlAdmin:backupHealth.state"), value: status(selected.state) },
        { label: t("controlAdmin:backupHealth.lastSuccess"), value: when(selected.lastSuccessful) },
        { label: t("controlAdmin:backupHealth.lastContact"), value: when(selected.lastContact) },
        { label: t("controlAdmin:backupHealth.storage"), value: storage(selected.library), tone: selected.library?.nearLimit ? "warn" : undefined }
      ]} />
      <GroupedList><NavRow label={t("controlAdmin:backupHealth.manageUser")} href={memberHref(selected.id)} /></GroupedList>
      <h2>{t("controlAdmin:backupHealth.phones")}</h2>
      {selected.phones.length === 0 ? <p className="access-muted">{t("controlAdmin:backupHealth.noPhones")}</p> :
        <table className="datagrid datagrid-phone-stack" aria-label={t("controlAdmin:backupHealth.phones")}>
          <thead><tr>{(["phone", "lastSuccess", "lastContact", "network", "state"] as const).map((key) => <th key={key}>{t(`controlAdmin:backupHealth.${key}`)}</th>)}</tr></thead>
          <tbody>{selected.phones.map((phone) => <tr key={phone.id}>
            <td><a href={withQuery(controlHref("phoneSync"), { show: `phone:${phone.id}` })} onClick={(event) => followRoute(event, withQuery(controlHref("phoneSync"), { show: `phone:${phone.id}` }))}>{phone.label ?? t("controlAdmin:member.phones.unnamed")}</a></td>
            <td data-label={t("controlAdmin:backupHealth.lastSuccess")}>{when(phone.lastSuccessful)}</td>
            <td data-label={t("controlAdmin:backupHealth.lastContact")}>{when(phone.lastContact)}</td>
            <td data-label={t("controlAdmin:backupHealth.network")}>{phone.network ?? "—"}</td>
            <td>{phone.problem?.current
              ? <span className="backup-health-warning">{t(`controlAdmin:member.phones.problem.${phone.problem.code}`, { detail: phone.problem.detail ?? "" })}</span>
              : phone.stale ? status("attention") : status(phone.lastSuccessful ? "ok" : "waiting")}
              {phone.stale && <small className="backup-health-warning">{t("controlAdmin:backupHealth.stale")}</small>}
              {phone.problem && !phone.problem.current && <small>{t("controlAdmin:member.phones.problemEarlier", { problem: t(`controlAdmin:member.phones.problem.${phone.problem.code}`, { detail: phone.problem.detail ?? "" }), date: formatDateTime(phone.problem.at) })}</small>}
            </td>
          </tr>)}</tbody>
        </table>}
    </>}
    {view && <p className="access-muted">{t("controlAdmin:backupHealth.historyNote")}</p>}
  </div>;
}
