import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { FolderOpen } from "lucide-react";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import { SelectField } from "../../shared/SelectField";
import { sendInBatches } from "../../shared/bulk";
import { DocumentCategoryIcon } from "../audiobooks/categoryIcons";

// A type, not an interface: sendInBatches sums any record of numbers.
export type CategoryOutcome = {
  changed: number;
  forbidden: number;
  failed: number;
};

/** What a bulk category change did, in a sentence or three. */
export function categorySummary(t: TFunction, outcome: CategoryOutcome): string {
  return [
    outcome.changed > 0 ? t("documents.bulkCategory.done", { count: outcome.changed }) : t("documents.bulkCategory.none"),
    outcome.forbidden > 0 ? t("documents.bulkTags.forbidden", { count: outcome.forbidden }) : "",
    outcome.failed > 0 ? t("documents.bulkTags.someFailed", { count: outcome.failed }) : ""
  ].filter(Boolean).join(" ");
}

const NONE = "none";

// One category for several documents at once, or none: each document's own
// category is replaced. Nothing is sent before Apply, and nothing is assumed —
// the field starts empty, so a stray Apply cannot clear a selection's categories.
export function CategorizeDocuments({ ids, onClose, onDone }: {
  ids: string[];
  onClose: () => void;
  onDone: (outcome: CategoryOutcome) => void;
}) {
  const { t } = useTranslation();
  const [categories, setCategories] = useState<{ id: string; name: string; icon?: string | null }[]>([]);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api<{ categories: { id: string; name: string; icon?: string | null }[] }>("/api/library/document-categories")
      .then((answer) => { if (live) setCategories(answer.categories); })
      .catch((err) => { if (live) setError(err instanceof Error ? err.message : t("documents.bulkCategory.failed")); });
    return () => { live = false; };
  }, [t]);

  const apply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!choice) return;
    setBusy(true);
    setError("");
    try {
      onDone(await sendInBatches(ids, (batch) => api<CategoryOutcome>("/api/library/documents/category", {
        method: "POST", body: JSON.stringify({ ids: batch, categoryId: choice === NONE ? null : choice })
      })));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.bulkCategory.failed"));
      setBusy(false);
    }
  };

  const chosen = categories.find((category) => category.id === choice);
  return (
    <Modal variant="card" title={t("documents.bulkCategory.title", { count: ids.length })} busy={busy} onClose={onClose} onSubmit={(event) => void apply(event)}>
      <SelectField
        label={t("documents.field.category")}
        icon={chosen ? <DocumentCategoryIcon icon={chosen.icon} size={16} /> : <FolderOpen size={16} aria-hidden="true" />}
        value={choice}
        onChange={setChoice}
        disabled={busy}
        hint={t("documents.bulkCategory.hint")}
        options={[
          { value: "", label: t("documents.bulkCategory.choose"), disabled: true },
          ...categories.map((category) => ({ value: category.id, label: category.name })),
          { value: NONE, label: t("documents.noCategory") }
        ]}
      />
      {error && <MessageBox tone="error" title={t("documents.bulkCategory.failedTitle")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy || !choice}>
          {busy ? t("documents.bulkTags.applying") : t("documents.bulkTags.apply")}
        </Button>
      </div>
    </Modal>
  );
}
