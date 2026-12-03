import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderInput, LibraryBig, ListChecks } from "lucide-react";
import { api } from "../../../api";
import { controlHref, followRoute } from "../../../router";
import { Button } from "../../../shared/Button";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { SelectField } from "../../../shared/SelectField";

interface Target { id: string; name: string; encrypted?: boolean; canUpload?: boolean }

// A document library's manage page › Move all documents: every document of this
// library into another, as one background task (server: document/move-library.ts).
// The same warnings as moving a few (features/documents/MoveDocuments.tsx), and
// what stays: the recycle bin's documents. The task shows on Infrastructure › Tasks.
export function MoveLibraryDocuments({ libraryId, encrypted }: { libraryId: string; encrypted: boolean }) {
  const { t } = useTranslation(["control", "common"]);
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    api<{ libraries: Target[] }>("/api/library/document-libraries")
      .then((answer) => {
        if (!live) return;
        const list = answer.libraries.filter((library) => library.id !== libraryId && library.canUpload);
        setTargets(list);
        // An encrypted library first: that is what moving is mostly for.
        setTo((list.find((library) => library.encrypted) ?? list[0])?.id ?? "");
      })
      .catch((err: unknown) => { if (live) { setTargets([]); setError(err instanceof Error ? err.message : t("control:libraries.moveAll.failed")); } });
    return () => { live = false; };
  }, [open, libraryId, t]);

  const target = targets?.find((library) => library.id === to);
  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!target) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/library/document-libraries/${encodeURIComponent(libraryId)}/move-all`, { method: "POST", body: JSON.stringify({ libraryId: target.id }) });
      setOpen(false);
      setStarted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:libraries.moveAll.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Once started, the row points to where the task is followed. */}
      {started ? (
        <a className="secondary-button compact" href={controlHref("tasks")} title={t("control:libraries.moveAll.started")} onClick={(event) => followRoute(event, controlHref("tasks"))}>
          <ListChecks size={14} aria-hidden="true" />
          {t("control:libraries.moveAll.startedLink")}
        </a>
      ) : (
        <Button variant="secondary" compact onClick={() => { setError(""); setOpen(true); }}>
          <FolderInput size={14} aria-hidden="true" />
          {t("control:libraries.moveAll.action")}
        </Button>
      )}
      {open && (
        <Modal variant="card" title={t("control:libraries.moveAll.title")} busy={busy} onClose={() => setOpen(false)} onSubmit={(event) => void start(event)}>
          <div className="dialog-fields">
            {targets === null ? (
              <p className="muted">{t("control:libraries.moveAll.loading")}</p>
            ) : targets.length === 0 ? (
              <MessageBox tone="info" title={t("control:libraries.moveAll.title")}>{t("common:documents.move.noLibraries")}</MessageBox>
            ) : (
              <>
                <SelectField
                  label={t("common:documents.move.to")}
                  icon={<LibraryBig size={17} />}
                  value={to}
                  onChange={setTo}
                  disabled={busy}
                  options={targets.map((library) => ({ value: library.id, label: library.encrypted ? t("common:documents.move.encryptedOption", { name: library.name }) : library.name }))}
                />
                {target?.encrypted
                  ? <MessageBox tone="info" title={t("common:documents.move.toEncryptedTitle")}>{t("common:documents.move.toEncryptedBody")}</MessageBox>
                  : encrypted
                    ? <MessageBox tone="warning" title={t("common:documents.move.toPlainTitle")}>{t("common:documents.move.toPlainBody")}</MessageBox>
                    : <p className="muted">{t("common:documents.move.plainBody")}</p>}
                <p className="muted">{t("common:documents.move.keeps")} {t("control:libraries.moveAll.stays")}</p>
              </>
            )}
            {error && <MessageBox tone="error" title={t("common:documents.move.failedTitle")}>{error}</MessageBox>}
          </div>
          <div className="modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || !target}>
              <FolderInput size={15} aria-hidden="true" />
              <span>{busy ? t("control:libraries.moveAll.starting") : t("control:libraries.moveAll.confirm")}</span>
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
