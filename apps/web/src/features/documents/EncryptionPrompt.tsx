// Documents encryption is asked the first time Documents opens, not in the first run
// (owner, 2026-12-04; docs/application-setup-proposal.md): an administrator with
// encryption off is offered it here, once, beside the papers it would protect.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { controlHref } from "../../router";
import { SetupPrompt } from "../../shared/SetupPrompt";

export function EncryptionPrompt() {
  const { t } = useTranslation();
  const [state, setState] = useState<"off" | "locked" | "unlocked" | null>(null);

  useEffect(() => {
    let live = true;
    api<{ state: "off" | "locked" | "unlocked" }>("/api/library/manage/document-encryption")
      .then((payload) => { if (live) setState(payload.state); })
      .catch(() => { /* unknown: say nothing */ });
    return () => { live = false; };
  }, []);

  if (state !== "off") return null;
  return (
    <SetupPrompt
      reminderKey="documentsEncryption"
      title={t("documents.encryptPrompt.title")}
      actionLabel={t("documents.encryptPrompt.action")}
      href={`${controlHref("documentSettings")}#document-encryption`}
    >
      {t("documents.encryptPrompt.body")}
    </SetupPrompt>
  );
}
