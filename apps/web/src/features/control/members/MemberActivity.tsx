import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Clock, History } from "lucide-react";
import { api } from "../../../api";
import { Button } from "../../../shared/Button";
import { GroupedList, InfoRow, NavRow } from "../../../shared/GroupedList";
import { Modal } from "../../../shared/Modal";
import { MessageBox } from "../../../shared/MessageBox";
import { formatManagedDate } from "../../../shared/utils";
import { logsHref } from "../links";
import type { LogEvent } from "../types";

export function MemberActivity({ userId, name }: { userId: string; name: string }) {
  const { t, i18n } = useTranslation(["common", "controlAdmin"]);
  const [events, setEvents] = useState<LogEvent[] | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<LogEvent | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    let live = true;
    setEvents(null); setError(""); setSelected(null);
    api<{ logs: LogEvent[] }>(`/api/logs?about=${encodeURIComponent(userId)}&pageSize=25`)
      .then(payload => { if (live) setEvents(payload.logs); })
      .catch(err => { if (live) setError(err instanceof Error ? err.message : t("controlAdmin:member.design.activityLoadFailed")); });
    return () => { live = false; };
  }, [userId, attempt, t]);
  const days = new Map<string, LogEvent[]>();
  for (const event of events ?? []) {
    const day = new Date(event.createdAt).toLocaleDateString(i18n.language, { year: "numeric", month: "long", day: "numeric" });
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return <div className="grouped-page">
    <p className="access-muted">{t("controlAdmin:member.design.activityHint", { name })}</p>
    {error && <MessageBox tone="error" title={t("controlAdmin:member.design.activityLoadFailed")}>{error}<Button variant="secondary" compact onClick={retry}>{t("controlAdmin:member.design.retry")}</Button></MessageBox>}
    {!events && !error && <p className="access-muted">{t("controlAdmin:access.loading")}</p>}
    {events?.length === 0 && <p className="access-muted">{t("controlAdmin:member.activityNone")}</p>}
    {[...days].map(([day, rows]) => <GroupedList key={day} title={day}>{rows.map(event => <NavRow key={event.id} summary icon={<Clock size={18}/>} label={event.detail} sub={event.actorName ?? t("controlAdmin:member.design.system")} value={new Date(event.createdAt).toLocaleTimeString(i18n.language, { hour: "numeric", minute: "2-digit" })} onClick={() => setSelected(event)}/>)}</GroupedList>)}
    <GroupedList><NavRow icon={<History size={18}/>} label={t("controlAdmin:member.design.fullLog")} sub={t("controlAdmin:member.design.fullLogHint")} href={logsHref({ user: userId })}/></GroupedList>
    {selected && <Modal title={t("controlAdmin:member.design.activityDetails")} className="ax-modal" onClose={() => setSelected(null)}>
      <p>{selected.detail}</p><GroupedList>
        <InfoRow label={t("controlAdmin:member.design.when")} value={formatManagedDate(selected.createdAt)}/>
        <InfoRow label={t("controlAdmin:member.design.who")} value={selected.actorName ?? t("controlAdmin:member.design.system")}/>
        <InfoRow label={t("controlAdmin:member.design.event")} value={selected.event}/>
        {selected.ipAddress && <InfoRow label={t("controlAdmin:member.design.where")} value={selected.ipAddress}/>}
      </GroupedList><div className="modal-actions"><Button variant="secondary" onClick={() => setSelected(null)}>{t("common:common.close")}</Button></div>
    </Modal>}
  </div>;
}
