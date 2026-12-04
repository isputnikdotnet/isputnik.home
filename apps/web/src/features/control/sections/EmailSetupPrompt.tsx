// Email is asked for where it first matters (docs/application-setup-proposal.md): where
// members are added or invited. Without it nobody can reset a forgotten password or get
// a sign-in code, and an invite has to be passed on by hand.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../api";
import { controlHref } from "../../../router";
import { SetupPrompt } from "../../../shared/SetupPrompt";

export function EmailSetupPrompt() {
  const { t } = useTranslation(["control"]);
  const [configured, setConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    api<{ configured: boolean }>("/api/config/mail")
      .then((payload) => { if (live) setConfigured(payload.configured); })
      .catch(() => { /* unknown: say nothing */ });
    return () => { live = false; };
  }, []);

  if (configured !== false) return null;
  return (
    <SetupPrompt reminderKey="email" title={t("control:setupPrompts.emailTitle")} actionLabel={t("control:setupPrompts.emailAction")} href={controlHref("email")}>
      {t("control:setupPrompts.emailBody")}
    </SetupPrompt>
  );
}
