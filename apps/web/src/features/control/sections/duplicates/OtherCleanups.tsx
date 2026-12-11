import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Users } from "lucide-react";
import { Button } from "../../../../shared/Button";
import { ConfirmDialog } from "../../../../shared/ConfirmDialog";
import { formatWhen } from "./shared";
import type { OtherCleanup } from "./cleanup-types";

// An admin's view of the cleanups other people have running (docs/library-ownership-
// duplicates-plan.md, part 3). Each person has their own; an admin is told they exist
// and may cancel one, and may open it only when every library in it is one the admin
// could choose too (`readable`) — never one over a member's personal library.
export function OtherCleanups({ others, onOpen, onCancel }: {
  others: OtherCleanup[];
  onOpen: (id: string) => void;
  /** Resolves false when the cancel failed; the error is the page's to show. */
  onCancel: (id: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { t } = useTranslation(["common", "controlDash"]);
  const [pending, setPending] = useState<OtherCleanup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (others.length === 0) return null;

  return (
    <section className="dup-others" aria-labelledby="dup-others-title">
      <h2 id="dup-others-title"><Users size={17} aria-hidden="true" /> {t("controlDash:dupes.others.title")}</h2>
      <ul>
        {others.map((other) => (
          <li key={other.id}>
            <span className="dup-others-who">
              <strong>{other.inbox ? t("controlDash:dupes.others.inbox", { name: other.ownerName }) : other.ownerName}</strong>
              <span className="dup-note">
                {t(`controlDash:dupes.status.${other.status}`)} · {formatWhen(other.lastActivityAt)}
                {!other.readable && <> · {t("controlDash:dupes.others.private")}</>}
              </span>
            </span>
            {other.readable && (
              <Button variant="secondary" compact onClick={() => onOpen(other.id)}>{t("controlDash:dupes.others.open")}</Button>
            )}
            <Button variant="secondary" compact danger onClick={() => { setError(""); setPending(other); }}>
              {t("controlDash:dupes.others.cancel")}
            </Button>
          </li>
        ))}
      </ul>
      {pending && (
        <ConfirmDialog
          title={t("controlDash:dupes.others.cancelTitle", { name: pending.ownerName })}
          confirmLabel={t("controlDash:dupes.cancelConfirm")}
          busyLabel={t("controlDash:dupes.cancelling")}
          danger
          busy={busy}
          error={error}
          rich
          onConfirm={async () => {
            setBusy(true);
            const outcome = await onCancel(pending.id);
            setBusy(false);
            if (outcome.ok) setPending(null); else setError(outcome.error ?? t("controlDash:dupes.cancelFailed"));
          }}
          onCancel={() => setPending(null)}
        >
          <p>{t("controlDash:dupes.others.cancelBody")}</p>
          <p>{t("controlDash:dupes.cancelBody1")}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
