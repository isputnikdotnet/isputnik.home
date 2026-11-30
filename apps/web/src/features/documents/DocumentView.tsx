import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Download, FileText, FolderInput, Pencil, TextSearch, Trash2 } from "lucide-react";
import { api } from "../../api";
import { DashboardShell } from "../../app/DashboardShell";
import { LibraryPageHeader } from "../../shared/LibraryPageHeader";
import { followRoute, navigate } from "../../router";
import { Button } from "../../shared/Button";
import { Field } from "../../shared/Field";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import { formatDate } from "../../shared/dates";
import { formatBytes } from "../../shared/utils";
import { SelectField } from "../../shared/SelectField";
import { TagEditor } from "../../shared/tags/TagEditor";
import { useTagSuggestions } from "../../shared/tags/useTagSuggestions";
import { DeleteDocuments } from "./DeleteDocuments";
import { MoveDocuments, type MoveOutcome } from "./MoveDocuments";
import { moveSummary } from "./moveSummary";
import { DOCUMENTS_HREF, canPreview, type DocumentCategory, type DocumentDetail, type DocumentLibrary, type DocumentText } from "./types";
import "../../styles/documents.css";

// One paper, open over the list: the page on the left, what is known about it on
// the right. The file comes straight from the server each time (it is never
// cached), in a frame for a PDF and as a picture for a scan; a kind a browser
// cannot show is offered as a download instead.
export function DocumentPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  // Moving it to another library: the libraries are asked for when the dialog opens.
  const [moveTo, setMoveTo] = useState<DocumentLibrary[] | null>(null);
  const [moved, setMoved] = useState<MoveOutcome | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reload, setReload] = useState(0);
  // What the document says, fetched only when someone asks to see it.
  const [showText, setShowText] = useState(false);
  const [text, setText] = useState<DocumentText | null>(null);

  useEffect(() => {
    if (!showText) return undefined;
    let live = true;
    api<DocumentText>(`/api/library/documents/${encodeURIComponent(id)}/text`)
      .then((answer) => { if (live) setText(answer); })
      .catch(() => { if (live) setText({ state: "failed", pages: [] }); });
    return () => { live = false; };
  }, [showText, id]);

  useEffect(() => {
    let live = true;
    setDoc(null);
    setError("");
    setShowText(false);
    setText(null);
    api<{ document: DocumentDetail }>(`/api/library/documents/${encodeURIComponent(id)}`)
      .then((answer) => { if (live) setDoc(answer.document); })
      .catch((err: unknown) => { if (live) setError(err instanceof Error ? err.message : t("documents.loadFailed")); });
    return () => { live = false; };
  }, [id, t, reload]);

  useEffect(() => { setMoved(null); }, [id]);
  const openMove = () => {
    api<{ libraries: DocumentLibrary[] }>("/api/library/document-libraries")
      .then((answer) => setMoveTo(answer.libraries))
      .catch(() => setMoveTo([]));
  };

  const close = () => navigate(DOCUMENTS_HREF);
  const formatLabel = doc ? t(`documents.format.${doc.format}`, { defaultValue: doc.format.toUpperCase() }) : "";

  return (
    <DashboardShell active="documents">
      <section className="audiobook-main-page documents-page document-page">
      <div className="document-page-head">
        <a className="document-back" href={DOCUMENTS_HREF} onClick={(event) => followRoute(event, DOCUMENTS_HREF)}>
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{t("nav.documents")}</span>
        </a>
        <LibraryPageHeader title={doc?.title ?? (error ? t("documents.openFailedTitle") : t("documents.opening"))} subtitle={doc?.libraryName} />
      </div>
      {error && <MessageBox tone="error" title={t("documents.openFailedTitle")}>{error}</MessageBox>}
      {doc && deleting && (
        <DeleteDocuments
          ids={[doc.id]}
          name={doc.title}
          onClose={() => setDeleting(false)}
          // Gone: back to the list, which is asked to read itself again.
          onDeleted={() => { setDeleting(false); close(); }}
        />
      )}
      {doc && moveTo && (
        <MoveDocuments
          ids={[doc.id]}
          libraries={moveTo}
          fromLibraryId={doc.libraryId}
          fromEncrypted={doc.encrypted === true}
          onClose={() => setMoveTo(null)}
          onMoved={(outcome) => { setMoveTo(null); setMoved(outcome); setReload((n) => n + 1); }}
        />
      )}
      {doc && (
        <div className="document-view">
          <div className="document-view-page">
            {showText ? (
              <div className="document-view-text">
                {!text && <p className="muted">{t("documents.text.loading")}</p>}
                {text && text.state !== "read" && (
                  <p className="muted">{t(text.state === "failed" ? "documents.text.failed" : "documents.text.waiting")}</p>
                )}
                {text?.state === "read" && text.pages.every((page) => page.text.trim() === "") && (
                  <p className="muted">{t("documents.text.empty")}</p>
                )}
                {text?.state === "read" && text.pages.filter((page) => page.text.trim() !== "").map((page) => (
                  <section key={page.page}>
                    {text.pages.length > 1 && <h3>{t("documents.pageNumber", { page: page.page })}</h3>}
                    <pre>{page.text}</pre>
                  </section>
                ))}
              </div>
            ) : doc.format === "pdf" ? (
              <iframe src={doc.fileUrl} title={doc.title} />
            ) : canPreview(doc.format) || doc.previewUrl ? (
              <img src={doc.previewUrl ?? doc.fileUrl} alt={doc.title} />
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
              <dt>{t("documents.field.category")}</dt>
              <dd>{doc.category?.name ?? t("documents.notSetNeutral")}</dd>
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
              <dd>{formatLabel} · {formatBytes(doc.sizeBytes)}{doc.pageCount ? ` · ${t("documents.pages", { count: doc.pageCount })}` : ""}</dd>
              <dt>{t("documents.field.added")}</dt>
              <dd>{formatDate(doc.addedAt, "long")}</dd>
              {doc.encrypted && (
                <>
                  <dt>{t("documents.field.kept")}</dt>
                  <dd>{t("documents.keptEncrypted")}</dd>
                </>
              )}
            </dl>
            {doc.tags.length > 0 && (
              <div className="document-view-tags">
                <TagEditor tags={doc.tags} suggestions={[]} tagHref={(tag) => `/tags/${encodeURIComponent(tag)}`} />
              </div>
            )}
            <div className="document-view-actions">
              {doc.canEdit && (
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil size={15} aria-hidden="true" />
                  <span>{t("documents.editDetails")}</span>
                </Button>
              )}
              {doc.canMove && (
                <Button variant="secondary" onClick={openMove}>
                  <FolderInput size={15} aria-hidden="true" />
                  <span>{t("documents.move.button")}</span>
                </Button>
              )}
              <Button variant="secondary" aria-pressed={showText} onClick={() => setShowText((on) => !on)}>
                <TextSearch size={15} aria-hidden="true" />
                <span>{showText ? t("documents.text.showPage") : t("documents.text.show")}</span>
              </Button>
              {doc.canDownload && (
                <a className="secondary-button" href={`${doc.fileUrl}?download=1`} download>
                  <Download size={15} aria-hidden="true" />
                  <span>{t("documents.download")}</span>
                </a>
              )}
            </div>
            {doc.canDelete && (
              <div className="document-view-actions">
                <Button variant="text" danger onClick={() => setDeleting(true)}>
                  <Trash2 size={15} aria-hidden="true" />
                  <span>{t("documents.delete.button")}</span>
                </Button>
              </div>
            )}
            {moved && (
              <MessageBox tone={moved.failed + moved.forbidden > 0 ? "warning" : "success"} title={t("documents.move.doneTitle")}>{moveSummary(t, moved)}</MessageBox>
            )}
            <p className="document-view-note">{t("documents.homeOnlyNote")}</p>
          </aside>
        </div>
      )}
      {doc && editing && (
        <EditDetails
          doc={doc}
          onClose={() => setEditing(false)}
          onSaved={(next) => { setDoc(next); setEditing(false); }}
        />
      )}
      </section>
    </DashboardShell>
  );
}

function EditDetails({ doc, onClose, onSaved }: { doc: DocumentDetail; onClose: () => void; onSaved: (doc: DocumentDetail) => void }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(doc.title);
  const [date, setDate] = useState(doc.documentDate ?? "");
  const [categoryId, setCategoryId] = useState(doc.category?.id ?? "");
  const [tags, setTags] = useState<string[]>(doc.tags);
  const [categories, setCategories] = useState<DocumentCategory[]>(doc.category ? [doc.category] : []);
  const suggestions = useTagSuggestions("document");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api<{ categories: DocumentCategory[] }>("/api/library/document-categories")
      .then((answer) => { if (live) setCategories(answer.categories); })
      // The one it is in stays offered; the rest come when the list can be read.
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const answer = await api<{ document: DocumentDetail }>(`/api/library/documents/${encodeURIComponent(doc.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ title: title.trim(), documentDate: date || null, categoryId: categoryId || null, tags })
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
      <SelectField
        label={t("documents.field.category")}
        value={categoryId}
        onChange={setCategoryId}
        disabled={busy}
        options={[{ value: "", label: t("documents.noCategory") }, ...categories.map((category) => ({ value: category.id, label: category.name }))]}
      />
      <Field label={t("documents.field.dateOnPaper")} type="date" value={date} onChange={setDate} required={false} />
      <div className="field">
        <span>{t("documents.field.tags")}</span>
        <TagEditor
          tags={tags}
          suggestions={suggestions}
          alwaysOpen
          onAdd={(tag) => setTags((current) => [...current, tag])}
          onRemove={(tag) => setTags((current) => current.filter((other) => other !== tag))}
        />
      </div>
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
