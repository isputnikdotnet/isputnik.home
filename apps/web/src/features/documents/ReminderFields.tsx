// The email reminder set on a paper (docs/documents-plan.md, L1, "Email reminders —
// per paper"): under its valid-until date, for whoever may edit it. When, and for
// whom among the people and groups who can open it. Part of the paper's form: it
// changes the draft, and the form's Save sends it with the rest.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Users, X } from "lucide-react";
import { api } from "../../api";
import { controlHref, followRoute } from "../../router";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { SelectField } from "../../shared/SelectField";
import type { ReminderDelivery, ReminderRecipient } from "./types";

export const LEAD_DAYS = [7, 30, 90, 365] as const;
/** What a new reminder starts as: a month before, and on the day. */
export const DEFAULT_LEAD_DAYS = 30;

export interface ReminderDraft {
  reminderOn: boolean;
  leadDays: number;
  onDay: boolean;
  recipients: ReminderRecipient[];
}

interface Candidates {
  users: { id: string; name: string; hasEmail: boolean }[];
  groups: { id: string; name: string }[];
}

const keyOf = (recipient: { type: string; id: string }) => `${recipient.type}:${recipient.id}`;

export function ReminderFields({ documentId, value, delivery, disabled, onChange }: {
  documentId: string;
  value: ReminderDraft;
  delivery: ReminderDelivery | null;
  disabled: boolean;
  onChange: (next: Partial<ReminderDraft>) => void;
}) {
  const { t } = useTranslation();
  const [candidates, setCandidates] = useState<Candidates | null>(null);
  const [loadError, setLoadError] = useState("");

  // Asked for once the reminder is on: most papers never need the list.
  useEffect(() => {
    if (!value.reminderOn || candidates) return;
    let live = true;
    api<Candidates>(`/api/library/documents/${encodeURIComponent(documentId)}/reminder-people`)
      .then((answer) => { if (live) setCandidates(answer); })
      .catch((err) => { if (live) setLoadError(err instanceof Error ? err.message : t("documents.reminder.peopleFailed")); });
    return () => { live = false; };
  }, [value.reminderOn, candidates, documentId, t]);

  const chosen = new Set(value.recipients.map(keyOf));
  const options = candidates ? [
    ...candidates.groups.filter((group) => !chosen.has(`group:${group.id}`))
      .map((group) => ({ value: `group:${group.id}`, label: t("documents.reminder.groupOption", { name: group.name }) })),
    // Someone with no email address could never get it.
    ...candidates.users.filter((user) => user.hasEmail && !chosen.has(`user:${user.id}`))
      .map((user) => ({ value: `user:${user.id}`, label: user.name }))
  ] : [];

  const add = (picked: string) => {
    if (!picked || !candidates) return;
    const [type, id] = picked.split(":") as ["user" | "group", string];
    const name = type === "user"
      ? candidates.users.find((user) => user.id === id)?.name
      : candidates.groups.find((group) => group.id === id)?.name;
    if (!name) return;
    onChange({ recipients: [...value.recipients, { type, id, name }] });
  };

  const emailHref = controlHref("email");
  const notificationsHref = controlHref("notifications");

  return (
    <div className="document-reminder">
      <label className="field-checkbox document-panel-check">
        <input type="checkbox" checked={value.reminderOn} disabled={disabled} onChange={(event) => onChange({ reminderOn: event.target.checked })} />
        <span>{t("documents.reminder.toggle")}</span>
      </label>
      {value.reminderOn && (
        <>
          {delivery && delivery !== "ok" && (
            <MessageBox
              tone="warning"
              title={t(delivery === "noMail" ? "documents.reminder.noMailTitle" : "documents.reminder.offTitle")}
              action={(
                <a
                  href={delivery === "noMail" ? emailHref : notificationsHref}
                  className="secondary-button compact-button"
                  onClick={(event) => followRoute(event, delivery === "noMail" ? emailHref : notificationsHref)}
                >
                  {t(delivery === "noMail" ? "documents.reminder.noMailAction" : "documents.reminder.offAction")}
                </a>
              )}
            >
              {t(delivery === "noMail" ? "documents.reminder.noMailBody" : "documents.reminder.offBody")}
            </MessageBox>
          )}
          <SelectField
            label={t("documents.reminder.when")}
            value={String(value.leadDays)}
            disabled={disabled}
            options={LEAD_DAYS.map((days) => ({ value: String(days), label: t(`documents.reminder.lead.d${days}`) }))}
            onChange={(next) => onChange({ leadDays: Number(next) })}
          />
          <label className="field-checkbox document-panel-check">
            <input type="checkbox" checked={value.onDay} disabled={disabled} onChange={(event) => onChange({ onDay: event.target.checked })} />
            <span>{t("documents.reminder.onDay")}</span>
          </label>
          <div className="field">
            <span>{t("documents.reminder.who")}</span>
            {value.recipients.length > 0 ? (
              <ul className="document-reminder-people">
                {value.recipients.map((recipient) => (
                  <li key={keyOf(recipient)}>
                    {recipient.type === "group" && <Users size={14} aria-hidden="true" />}
                    <span>{recipient.name}</span>
                    <Button
                      variant="icon"
                      compact
                      disabled={disabled}
                      aria-label={t("documents.reminder.remove", { name: recipient.name })}
                      title={t("documents.reminder.remove", { name: recipient.name })}
                      onClick={() => onChange({ recipients: value.recipients.filter((other) => keyOf(other) !== keyOf(recipient)) })}
                    >
                      <X size={14} aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="document-reminder-empty">{t("documents.reminder.nobody")}</p>
            )}
          </div>
          {loadError && <MessageBox tone="error" title={t("documents.reminder.peopleFailed")}>{loadError}</MessageBox>}
          {options.length > 0 && (
            <SelectField
              label={t("documents.reminder.add")}
              value=""
              disabled={disabled}
              options={[{ value: "", label: t("documents.reminder.addPlaceholder") }, ...options]}
              onChange={add}
            />
          )}
          <p className="document-reminder-note">{t("documents.reminder.note")}</p>
        </>
      )}
    </div>
  );
}
