import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, FileImage, FileText, FileWarning, FolderInput, Inbox, LibraryBig, Trash2 } from "lucide-react";
import { api } from "../../api";
import { DashboardShell } from "../../app/DashboardShell";
import { followRoute } from "../../router";
import { Button } from "../../shared/Button";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { Field } from "../../shared/Field";
import { LibraryPageHeader } from "../../shared/LibraryPageHeader";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import { SelectField } from "../../shared/SelectField";
import { formatDateTime } from "../../shared/dates";
import { formatBytes } from "../../shared/utils";
import { DOCUMENTS_HREF, canPreview, type DocumentCategory, type DocumentItem, type DocumentTray, type TrayItem } from "./types";
import "../../styles/documents.css";

// To file: the papers the scanner left in the household's folder, waiting for
// someone to say what each is and where it belongs (docs/documents-plan.md, D3).
// Open one to look at it; file it into a library, or discard it. Only the people
// an administrator named see this page; to anyone else there is no tray.
export function ToFilePage() {
  const { t } = useTranslation();
  const [tray, setTray] = useState<DocumentTray | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<TrayItem | null>(null);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      setTray(await api<DocumentTray>("/api/library/document-tray"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.tray.loadFailed"));
      setTray({ available: false, items: [], libraries: [], more: false });
    }
  }, [t]);
  useEffect(() => { void load(); }, [load]);

  const items = tray?.items ?? [];
  return (
    <DashboardShell active="documents">
      <section className="audiobook-main-page documents-page">
        <a className="document-back" href={DOCUMENTS_HREF} onClick={(event) => followRoute(event, DOCUMENTS_HREF)}>
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{t("nav.documents")}</span>
        </a>
        <LibraryPageHeader title={t("documents.tray.title")} subtitle={tray?.available ? t("documents.tray.count", { count: items.length }) : undefined} />

        {error && <MessageBox tone="error" title={t("documents.tray.loadFailedTitle")}>{error}</MessageBox>}
        {notice && <MessageBox tone="success" title={t("documents.tray.filedTitle")}>{notice}</MessageBox>}
        {tray?.more && <MessageBox tone="info" title={t("documents.tray.moreTitle")}>{t("documents.tray.moreBody")}</MessageBox>}

        {tray && !tray.available && !error && (
          <div className="empty-state library-empty">
            <Inbox size={48} aria-hidden="true" />
            <h2>{t("documents.tray.unavailableTitle")}</h2>
            <p className="muted">{t("documents.tray.unavailableBody")}</p>
          </div>
        )}
        {tray?.available && items.length === 0 && (
          <div className="empty-state library-empty">
            <Inbox size={48} aria-hidden="true" />
            <h2>{t("documents.tray.emptyTitle")}</h2>
            <p className="muted">{t("documents.tray.emptyBody")}</p>
          </div>
        )}
        {items.length > 0 && (
          <ul className="documents-grid">
            {items.map((item) => {
              const Icon = item.format === null ? FileWarning : item.image ? FileImage : FileText;
              return (
                <li key={item.id}>
                  <Button variant="tile" className="document-card" onClick={() => { setNotice(""); setOpen(item); }}>
                    <span className="document-card-sheet" aria-hidden="true">
                      <Icon size={34} />
                      <span className="document-card-format">{item.format ? t(`documents.format.${item.format}`, { defaultValue: item.format.toUpperCase() }) : "?"}</span>
                    </span>
                    <span className="document-card-text">
                      <strong title={item.fileName}>{item.fileName}</strong>
                      <small>{formatDateTime(item.arrivedAt)} · {formatBytes(item.sizeBytes)}</small>
                      <small>{item.format === null ? t("documents.tray.notWhatItSays") : item.folder || t("documents.tray.topFolder")}</small>
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {open && tray && (
        <TrayPaper
          item={open}
          libraries={tray.libraries}
          onClose={() => setOpen(null)}
          onDone={(message) => { setOpen(null); setNotice(message); void load(); }}
        />
      )}
    </DashboardShell>
  );
}

function TrayPaper({ item, libraries, onClose, onDone }: {
  item: TrayItem;
  libraries: { id: string; name: string }[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const [libraryId, setLibraryId] = useState(libraries[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [categories, setCategories] = useState<DocumentCategory[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ categories: DocumentCategory[] }>("/api/library/document-categories")
      .then((answer) => { if (live) setCategories(answer.categories); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  const [error, setError] = useState("");
  const [discarding, setDiscarding] = useState(false);
  const fileable = item.format !== null && libraries.length > 0;

  const file = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/api/library/document-tray/${item.id}/file-into`, {
        method: "POST",
        body: JSON.stringify({ libraryId, ...(title.trim() ? { title: title.trim() } : {}), ...(categoryId ? { categoryId } : {}) })
      });
      onDone(t("documents.tray.filed", { library: libraries.find((library) => library.id === libraryId)?.name ?? "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.tray.fileFailed"));
      setBusy(false);
    }
  };

  const discard = async () => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/library/document-tray/${item.id}`, { method: "DELETE" });
      onDone(t("documents.tray.discarded"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.tray.discardFailed"));
      setBusy(false);
      setDiscarding(false);
    }
  };

  return (
    <Modal variant="panel" title={item.fileName} className="document-view-modal" busy={busy} onClose={onClose} onSubmit={(event) => void file(event)}>
      <div className="document-view">
        <div className="document-view-page">
          {item.format === "pdf" ? (
            <iframe src={item.fileUrl} title={item.fileName} />
          ) : item.previewUrl || (item.format && canPreview(item.format as DocumentItem["format"])) ? (
            <img src={item.previewUrl ?? item.fileUrl} alt={item.fileName} />
          ) : (
            <div className="empty-state library-empty">
              <FileWarning size={48} aria-hidden="true" />
              <h2>{item.format === null ? t("documents.tray.notWhatItSays") : t("documents.noPreviewTitle")}</h2>
              <p className="muted">{item.format === null ? t("documents.tray.notWhatItSaysBody") : t("documents.tray.noPreviewBody")}</p>
            </div>
          )}
        </div>
        <aside className="document-view-details">
          {error && <MessageBox tone="error" title={t("documents.tray.fileFailedTitle")}>{error}</MessageBox>}
          {fileable ? (
            <>
              <SelectField
                label={t("documents.tray.fileInto")}
                icon={<LibraryBig size={17} />}
                value={libraryId}
                onChange={setLibraryId}
                disabled={busy}
                options={libraries.map((library) => ({ value: library.id, label: library.name }))}
              />
              {categories.length > 0 && (
                <SelectField
                  label={t("documents.field.category")}
                  value={categoryId}
                  onChange={setCategoryId}
                  disabled={busy}
                  options={[{ value: "", label: t("documents.noCategory") }, ...categories.map((category) => ({ value: category.id, label: category.name }))]}
                />
              )}
              <Field label={t("documents.tray.titleLabel")} value={title} onChange={setTitle} placeholder={item.fileName.replace(/\.[^.]+$/, "")} required={false} disabled={busy} />
            </>
          ) : item.format !== null && (
            <p className="document-view-note">{t("documents.tray.noLibraries")}</p>
          )}
          <div className="document-view-actions">
            {fileable && (
              <Button variant="primary" type="submit" disabled={busy}>
                <FolderInput size={15} aria-hidden="true" />
                <span>{busy && !discarding ? t("documents.tray.filing") : t("documents.tray.file")}</span>
              </Button>
            )}
            <Button variant="secondary" danger disabled={busy} onClick={() => setDiscarding(true)}>
              <Trash2 size={15} aria-hidden="true" />
              <span>{t("documents.tray.discard")}</span>
            </Button>
          </div>
          <p className="document-view-note">{t("documents.tray.note")}</p>
        </aside>
      </div>
      {discarding && (
        <ConfirmDialog
          title={t("documents.tray.discardTitle", { name: item.fileName })}
          confirmLabel={t("documents.tray.discardConfirm")}
          busyLabel={t("documents.tray.discarding")}
          danger
          busy={busy}
          onConfirm={() => void discard()}
          onCancel={() => setDiscarding(false)}
        >
          {t("documents.tray.discardBody")}
        </ConfirmDialog>
      )}
    </Modal>
  );
}
