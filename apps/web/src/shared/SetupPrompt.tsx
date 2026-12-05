// A setting offered where it starts to matter (docs/application-setup-proposal.md,
// "Asked when it matters"): one line, one action, never in the way. "Not now" is the
// admin's answer and is kept with the Dashboard's Finish setting up dismissals
// (/api/setup/reminders) under the same key, so answering in either place answers
// both. The caller decides whether the setting is unset; this only asks.
//
// The action is a link to the page that sets it (`href`), or — when the answer is
// one switch — the change itself (`onAction`), done in place. The caller then sees
// the setting set and stops drawing the prompt.
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { api } from "../api";
import { followRoute } from "../router";
import { Button } from "./Button";
import { MessageBox } from "./MessageBox";

type Action =
  | { href: string; onAction?: undefined; busyLabel?: undefined; errorTitle?: undefined }
  | { href?: undefined; onAction: () => Promise<void>; busyLabel: string; errorTitle: string };

export function SetupPrompt({ reminderKey, title, actionLabel, children, ...action }: {
  /** The Finish setting up item this prompt answers for. */
  reminderKey: string;
  title: string;
  actionLabel: string;
  children: ReactNode;
} & Action) {
  const { t } = useTranslation();
  // Unknown until read: a prompt the admin already dismissed must not flash.
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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

  const run = async () => {
    if (!action.onAction) return;
    setBusy(true);
    setError("");
    try {
      await action.onAction();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.unableToSave"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && action.errorTitle && <MessageBox tone="error" title={action.errorTitle}>{error}</MessageBox>}
      <MessageBox
        tone="info"
        title={title}
        className="setup-prompt"
        action={(
          <span className="setup-prompt-actions">
            {action.href !== undefined ? (
              <a href={action.href} className="primary-button compact-button" onClick={(event) => followRoute(event, action.href)}>
                {actionLabel}
                <ChevronRight size={15} aria-hidden="true" />
              </a>
            ) : (
              <Button variant="primary" compact disabled={busy} onClick={() => void run()}>
                {busy ? action.busyLabel : actionLabel}
              </Button>
            )}
            <Button variant="secondary" compact disabled={busy} onClick={notNow}>{t("setupPrompt.notNow")}</Button>
          </span>
        )}
      >
        {children}
      </MessageBox>
    </>
  );
}
