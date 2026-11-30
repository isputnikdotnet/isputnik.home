import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { sendInBatches } from "../../shared/bulk";

export interface DeleteOutcome {
  deleted: number;
  forbidden: number;
  failed: number;
  /** Why the first one that failed did, in the server's words. */
  problem?: string;
}

// Delete documents for good, files included. There is no recycle bin for
// documents (a second place for papers to lie around), so the dialog says
// plainly that this cannot be undone, and what it does not do: scrub the disk.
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
        return { deleted: answer.deleted, forbidden: answer.forbidden, failed: answer.failed };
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
export function deleteSummary(t: (key: string, options?: Record<string, unknown>) => string, outcome: DeleteOutcome): string {
  return [
    outcome.deleted > 0 ? t("documents.delete.done", { count: outcome.deleted }) : t("documents.delete.none"),
    outcome.forbidden > 0 ? t("documents.delete.forbidden", { count: outcome.forbidden }) : "",
    outcome.failed > 0 ? t("documents.delete.someFailed", { count: outcome.failed }) : "",
    outcome.problem ?? ""
  ].filter(Boolean).join(" ");
}
