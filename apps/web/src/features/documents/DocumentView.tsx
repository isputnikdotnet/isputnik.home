import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, FileText, Pencil } from "lucide-react";
import { api } from "../../api";
import { navigate } from "../../router";
import { Button } from "../../shared/Button";
import { Field } from "../../shared/Field";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import { formatDate } from "../../shared/dates";
import { formatBytes } from "../../shared/utils";
import { canPreview, type DocumentDetail } from "./types";

// One paper, open over the list: the page on the left, what is known about it on
// the right. The file comes straight from the server each time (it is never
// cached), in a frame for a PDF and as a picture for a scan; a kind a browser
// cannot show is offered as a download instead.
export function DocumentView({ id, closeHref, onChanged }: { id: string; closeHref: string; onChanged: () => void }) {
  const { t } = useTranslation();
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let live = true;
    setDoc(null);
    setError("");
    api<{ document: DocumentDetail }>(`/api/library/documents/${encodeURIComponent(id)}`)
      .then((answer) => { if (live) setDoc(answer.document); })
      .catch((err: unknown) => { if (live) setError(err instanceof Error ? err.message : t("documents.loadFailed")); });
    return () => { live = false; };
  }, [id, t]);

  const close = () => navigate(closeHref);
  const formatLabel = doc ? t(`documents.format.${doc.format}`, { defaultValue: doc.format.toUpperCase() }) : "";

  return (
    <Modal variant="panel" title={doc?.title ?? t("documents.opening")} className="document-view-modal" onClose={close}>
      {error && <MessageBox tone="error" title={t("documents.openFailedTitle")}>{error}</MessageBox>}
      {doc && (
        <div className="document-view">
          <div className="document-view-page">
            {doc.format === "pdf" ? (
              <iframe src={doc.fileUrl} title={doc.title} />
            ) : canPreview(doc.format) ? (
              <img src={doc.fileUrl} alt={doc.title} />
            ) : (
              <div className="empty-state library-empty">
                <FileText size={48} aria-hidden="true" />
                <h2>{t("documents.noPreviewTitle")}</h2>
                <p className="muted">{t("documents.noPreviewBody", { format: formatLabel })}</p>
              </div>
            )}
          </div>
          <aside className="document-view-details">
            <dl>
              <dt>{t("documents.field.date")}</dt>
              <dd>{doc.documentDate ? formatDate(doc.documentDate, "long", { utc: true }) : t("documents.notSet")}</dd>
              <dt>{t("documents.field.library")}</dt>
              <dd>{doc.libraryName}</dd>
              {doc.folder && (
                <>
                  <dt>{t("documents.field.folder")}</dt>
                  <dd>{doc.folder}</dd>
                </>
              )}
              <dt>{t("documents.field.file")}</dt>
              <dd>{doc.fileName}</dd>
              <dt>{t("documents.field.kind")}</dt>
              <dd>{formatLabel} · {formatBytes(doc.sizeBytes)}</dd>
              <dt>{t("documents.field.added")}</dt>
              <dd>{formatDate(doc.addedAt, "long")}</dd>
            </dl>
            <div className="document-view-actions">
              {doc.canEdit && (
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil size={15} aria-hidden="true" />
                  <span>{t("documents.editDetails")}</span>
                </Button>
              )}
              {doc.canDownload && (
                <a className="secondary-button" href={`${doc.fileUrl}?download=1`} download>
                  <Download size={15} aria-hidden="true" />
                  <span>{t("documents.download")}</span>
                </a>
              )}
            </div>
            <p className="document-view-note">{t("documents.homeOnlyNote")}</p>
          </aside>
        </div>
      )}
      {doc && editing && (
        <EditDetails
          doc={doc}
          onClose={() => setEditing(false)}
          onSaved={(next) => { setDoc(next); setEditing(false); onChanged(); }}
        />
      )}
    </Modal>
  );
}

function EditDetails({ doc, onClose, onSaved }: { doc: DocumentDetail; onClose: () => void; onSaved: (doc: DocumentDetail) => void }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(doc.title);
  const [date, setDate] = useState(doc.documentDate ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const answer = await api<{ document: DocumentDetail }>(`/api/library/documents/${encodeURIComponent(doc.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ title: title.trim(), documentDate: date || null })
      });
      onSaved(answer.document);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.unableToSave"));
      setBusy(false);
    }
  };

  return (
    <Modal variant="card" title={t("documents.editDetails")} busy={busy} onClose={onClose} onSubmit={(event) => void save(event)}>
      <Field label={t("documents.field.title")} value={title} onChange={setTitle} />
      <Field label={t("documents.field.dateOnPaper")} type="date" value={date} onChange={setDate} required={false} />
      {error && <MessageBox tone="error" title={t("errors.unableToSave")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy || title.trim() === ""}>
          {busy ? t("documents.saving") : t("documents.save")}
        </Button>
      </div>
    </Modal>
  );
}
