import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderInput, LibraryBig } from "lucide-react";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import { SelectField } from "../../shared/SelectField";
import { sendInBatches } from "../../shared/bulk";
import type { DocumentLibrary } from "./types";

export interface MoveOutcome {
  moved: number;
  forbidden: number;
  failed: number;
  /** Why the first one that failed did, in the server's words. */
  problem?: string;
  libraryName: string;
}

// Move documents to another library (docs/documents-plan.md, E2): into an
// encrypted one to protect papers that already exist, or any other way round.
// The dialog says what happens to the file in each direction before it is done:
// a plain original is deleted once its encrypted copy has been checked, and a
// document moved out of an encrypted library is stored as a plain file again.
export function MoveDocuments({ ids, libraries, fromLibraryId, fromEncrypted, onClose, onMoved }: {
  ids: string[];
  /** The libraries this person may add documents to. */
  libraries: DocumentLibrary[];
  /** When every chosen document is in one library: that library, left out of the choice. */
  fromLibraryId?: string;
  /** Whether any chosen document is kept encrypted now. */
  fromEncrypted: boolean;
  onClose: () => void;
  onMoved: (outcome: MoveOutcome) => void;
}) {
  const { t } = useTranslation();
  const targets = libraries.filter((library) => library.canUpload && library.id !== fromLibraryId);
  // An encrypted library first: that is what moving is mostly for.
  const [libraryId, setLibraryId] = useState((targets.find((library) => library.encrypted) ?? targets[0])?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const target = targets.find((library) => library.id === libraryId);

  const move = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!target) return;
    setBusy(true);
    setError("");
    try {
      let problem: string | undefined;
      const counts = await sendInBatches(ids, async (batch) => {
        const answer = await api<{ moved: number; forbidden: number; failed: number; problem?: string }>("/api/library/documents/move", {
          method: "POST", body: JSON.stringify({ ids: batch, libraryId: target.id })
        });
        problem ??= answer.problem;
        return { moved: answer.moved, forbidden: answer.forbidden, failed: answer.failed };
      });
      onMoved({ ...counts, ...(problem ? { problem } : {}), libraryName: target.name });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.move.failed"));
      setBusy(false);
    }
  };

  return (
    <Modal variant="card" title={t("documents.move.title", { count: ids.length })} busy={busy} onClose={onClose} onSubmit={(event) => void move(event)}>
      {targets.length === 0 ? (
        <p className="muted">{t("documents.move.noLibraries")}</p>
      ) : (
        <>
          <SelectField
            label={t("documents.move.to")}
            icon={<LibraryBig size={17} />}
            value={libraryId}
            onChange={setLibraryId}
            disabled={busy}
            options={targets.map((library) => ({ value: library.id, label: library.encrypted ? t("documents.move.encryptedOption", { name: library.name }) : library.name }))}
          />
          {target?.encrypted
            ? <MessageBox tone="info" title={t("documents.move.toEncryptedTitle")}>{t("documents.move.toEncryptedBody")}</MessageBox>
            : fromEncrypted
              ? <MessageBox tone="warning" title={t("documents.move.toPlainTitle")}>{t("documents.move.toPlainBody")}</MessageBox>
              : <p className="muted">{t("documents.move.plainBody")}</p>}
          <p className="muted">{t("documents.move.keeps")}</p>
        </>
      )}
      {error && <MessageBox tone="error" title={t("documents.move.failedTitle")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy || !target}>
          <FolderInput size={15} aria-hidden="true" />
          <span>{busy ? t("documents.move.moving") : t("documents.move.confirm", { count: ids.length })}</span>
        </Button>
      </div>
    </Modal>
  );
}
