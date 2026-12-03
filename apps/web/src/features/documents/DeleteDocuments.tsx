import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { api } from "../../api";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { sendInBatches } from "../../shared/bulk";

export interface DeleteOutcome {
  /** Moved to the recycle bin. */
  binned: number;
  forbidden: number;
  /** Left alone: protected from deletion. */
  protected: number;
  failed: number;
  /** How many days the bin keeps them. */
  days?: number;
  /** Why the first one that failed did, in the server's words. */
  problem?: string;
}

// Delete documents: they go to the recycle bin (docs/documents-plan.md, L2) and
// can be restored from Documents › Recycle bin until their time there runs out;
// only then, or with Delete now there, are they deleted for good.
export function DeleteDocuments({ ids, name, onClose, onDeleted }: {
  ids: string[];
  /** The document's title, when exactly one is being deleted. */
  name?: string;
  onClose: () => void;
  onDeleted: (outcome: DeleteOutcome) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      let problem: string | undefined;
      const counts = await sendInBatches(ids, async (batch) => {
        const answer = await api<DeleteOutcome>("/api/library/documents/delete", { method: "POST", body: JSON.stringify({ ids: batch }) });
        problem ??= answer.problem;
        return { binned: answer.binned, forbidden: answer.forbidden, protected: answer.protected, failed: answer.failed };
      });
      onDeleted({ ...counts, ...(problem ? { problem } : {}) });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.delete.failed"));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={name !== undefined && ids.length === 1 ? t("documents.delete.titleNamed", { name }) : t("documents.delete.title", { count: ids.length })}
      confirmLabel={t("documents.delete.confirm", { count: ids.length })}
      busyLabel={t("documents.delete.deleting")}
      danger
      busy={busy}
      error={error}
      onConfirm={() => void remove()}
      onCancel={onClose}
    >
      {t("documents.delete.body", { count: ids.length })}
    </ConfirmDialog>
  );
}

/** What a delete did, in a sentence or three. */
export function deleteSummary(t: TFunction, outcome: DeleteOutcome): string {
  return [
    outcome.binned > 0 ? t("documents.delete.done", { count: outcome.binned }) : t("documents.delete.none"),
    outcome.forbidden > 0 ? t("documents.delete.forbidden", { count: outcome.forbidden }) : "",
    outcome.protected > 0 ? t("documents.delete.protected", { count: outcome.protected }) : "",
    outcome.failed > 0 ? t("documents.delete.someFailed", { count: outcome.failed }) : "",
    outcome.problem ?? ""
  ].filter(Boolean).join(" ");
}
