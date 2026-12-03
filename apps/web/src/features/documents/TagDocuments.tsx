import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Tags } from "lucide-react";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import { sendInBatches } from "../../shared/bulk";
import { BulkTagEditor, NO_TAG_CHANGE, hasTagChange, type BulkTagChange } from "../../shared/tags/BulkTagEditor";
import { useTagSuggestions } from "../../shared/tags/useTagSuggestions";

// A type, not an interface: sendInBatches sums any record of numbers.
export type TagOutcome = {
  changed: number;
  forbidden: number;
  failed: number;
};

/** What a bulk tag change did, in a sentence or three. */
export function tagSummary(t: TFunction, outcome: TagOutcome): string {
  return [
    outcome.changed > 0 ? t("documents.bulkTags.done", { count: outcome.changed }) : t("documents.bulkTags.none"),
    outcome.forbidden > 0 ? t("documents.bulkTags.forbidden", { count: outcome.forbidden }) : "",
    outcome.failed > 0 ? t("documents.bulkTags.someFailed", { count: outcome.failed }) : ""
  ].filter(Boolean).join(" ");
}

// Tags for several documents at once: the books' and photos' bulk tag editor over
// the documents' own tags (kept in the documents database, so counted by their own
// endpoint). × takes a tag off every chosen document, a tag picked goes on every
// one; nothing else about their tags changes, and nothing is sent before Apply.
export function TagDocuments({ ids, onClose, onDone }: {
  ids: string[];
  onClose: () => void;
  onDone: (outcome: TagOutcome) => void;
}) {
  const { t } = useTranslation();
  const suggestions = useTagSuggestions("document");
  const [change, setChange] = useState<BulkTagChange>(NO_TAG_CHANGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const apply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!hasTagChange(change)) return;
    setBusy(true);
    setError("");
    try {
      onDone(await sendInBatches(ids, (batch) => api<TagOutcome>("/api/library/documents/tags", {
        method: "POST", body: JSON.stringify({ ids: batch, add: change.add, remove: change.remove })
      })));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.bulkTags.failed"));
      setBusy(false);
    }
  };

  return (
    <Modal variant="card" title={t("documents.bulkTags.title", { count: ids.length })} busy={busy} onClose={onClose} onSubmit={(event) => void apply(event)}>
      <BulkTagEditor itemIds={ids} suggestions={suggestions} value={change} onChange={setChange} busy={busy} currentPath="/api/library/documents/tags/current" />
      {error && <MessageBox tone="error" title={t("documents.bulkTags.failedTitle")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy || !hasTagChange(change)}>
          <Tags size={15} aria-hidden="true" />
          <span>{busy ? t("documents.bulkTags.applying") : t("documents.bulkTags.apply")}</span>
        </Button>
      </div>
    </Modal>
  );
}
