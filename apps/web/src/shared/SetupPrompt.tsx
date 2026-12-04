// A setting offered where it starts to matter (docs/application-setup-proposal.md,
// "Asked when it matters"): one line, one action, never in the way. "Not now" is the
// admin's answer and is kept with the Dashboard's Finish setting up dismissals
// (/api/setup/reminders) under the same key, so answering in either place answers
// both. The caller decides whether the setting is unset; this only asks.
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { api } from "../api";
import { followRoute } from "../router";
import { Button } from "./Button";
import { MessageBox } from "./MessageBox";

export function SetupPrompt({ reminderKey, title, actionLabel, href, children }: {
  /** The Finish setting up item this prompt answers for. */
  reminderKey: string;
  title: string;
  actionLabel: string;
  href: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  // Unknown until read: a prompt the admin already dismissed must not flash.
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    api<{ dismissed: string[] }>("/api/setup/reminders")
      .then((payload) => { if (live) setDismissed(payload.dismissed.includes(reminderKey)); })
      .catch(() => { if (live) setDismissed(true); });
    return () => { live = false; };
  }, [reminderKey]);

  if (dismissed !== false) return null;

  const notNow = () => {
    setDismissed(true);
    void api("/api/setup/reminders/dismiss", { method: "POST", body: JSON.stringify({ key: reminderKey }) }).catch(() => {
      /* hidden for now; asked again next time, which is the honest answer */
    });
  };

  return (
    <MessageBox
      tone="info"
      title={title}
      className="setup-prompt"
      action={(
        <span className="setup-prompt-actions">
          <a href={href} className="primary-button compact-button" onClick={(event) => followRoute(event, href)}>
            {actionLabel}
            <ChevronRight size={15} aria-hidden="true" />
          </a>
          <Button variant="secondary" compact onClick={notNow}>{t("setupPrompt.notNow")}</Button>
        </span>
      )}
    >
      {children}
    </MessageBox>
  );
}
