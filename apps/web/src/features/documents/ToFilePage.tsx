import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft, ExternalLink, FileImage, FileText, FileWarning, FolderInput, Inbox, Info,
  Trash2
} from "lucide-react";
import { api } from "../../api";
import { DashboardShell } from "../../app/DashboardShell";
import { followRoute, navigate } from "../../router";
import { Button } from "../../shared/Button";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { Field } from "../../shared/Field";
import { LibraryPageHeader } from "../../shared/LibraryPageHeader";
import { MessageBox } from "../../shared/MessageBox";
import { SelectField } from "../../shared/SelectField";
import { SuggestInput } from "../../shared/SuggestInput";
import { TagEditor } from "../../shared/tags/TagEditor";
import { useTagSuggestions } from "../../shared/tags/useTagSuggestions";
import { formatDateTime } from "../../shared/dates";
import { formatBytes } from "../../shared/utils";
import { usePdfFallback } from "../../shared/usePdfFallback";
import { PanelRow, PanelSection, usePanelChoices } from "./panel";
import { DOCUMENTS_HREF, TO_FILE_HREF, canPreview, documentHref, trayPaperHref, type DocumentItem, type DocumentTray, type TrayItem } from "./types";
import { TextFile } from "./TextFile";
import "../../styles/documents.css";

// To file: the papers the scanner left in the household's folder, waiting for
// someone to say what each is and where it belongs (docs/documents-plan.md, D3).
// The list, and each scan on a page of its own laid out as a document's is:
// the details to file it with on the left, the page on the right. Filing moves
// on to the next scan, so a pile is sorted without going back to the list. Only
// the people an administrator named see this; to anyone else there is no tray.

/** What the last filing or discard said, carried to the next page (this tab only). */
const NOTICE = "documents.tray.notice";
type Notice = { message: string; documentId?: string };
const keepNotice = (notice: Notice) => { try { sessionStorage.setItem(NOTICE, JSON.stringify(notice)); } catch { /* private mode */ } };
const takeNotice = (): Notice | null => {
  try {
    const raw = sessionStorage.getItem(NOTICE);
    sessionStorage.removeItem(NOTICE);
    return raw ? JSON.parse(raw) as Notice : null;
  } catch {
    return null;
  }
};

function useTray() {
  const { t } = useTranslation();
  const [tray, setTray] = useState<DocumentTray | null>(null);
  const [error, setError] = useState("");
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
  return { tray, error };
}

export function ToFilePage({ id }: { id?: string }) {
  // Keyed by the scan: moving on to the next one reads the tray again, so what
  // was just filed or discarded is gone from it.
  return id ? <TrayPaperPage key={id} id={id} /> : <TrayList />;
}

function NoticeBox({ notice }: { notice: Notice | null }) {
  const { t } = useTranslation();
  if (!notice) return null;
  return (
    <MessageBox
      tone="success"
      title={t("documents.tray.filedTitle")}
      action={notice.documentId ? (
        <a className="secondary-button compact" href={documentHref(notice.documentId)} onClick={(event) => followRoute(event, documentHref(notice.documentId!))}>
          {t("documents.tray.openFiled")}
        </a>
      ) : undefined}
    >
      {notice.message}
    </MessageBox>
  );
}

function TrayList() {
  const { t } = useTranslation();
  const { tray, error } = useTray();
  const [notice] = useState(takeNotice);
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
        <NoticeBox notice={notice} />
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
              const href = trayPaperHref(item.id);
              // A photo or scan a browser shows is its own picture; the rest
              // (PDF, TIFF) have none until they are filed and read.
              const picture = item.image && item.format && canPreview(item.format as DocumentItem["format"]) ? item.fileUrl : null;
              return (
                <li key={item.id}>
                  <a className="document-card" href={href} onClick={(event) => followRoute(event, href)}>
                    <span className={picture ? "document-card-sheet has-cover" : "document-card-sheet"} aria-hidden="true">
                      {picture ? <img src={picture} alt="" loading="lazy" /> : <Icon size={34} />}
                      <span className="document-card-format">{item.format ? t(`documents.format.${item.format}`, { defaultValue: item.format.toUpperCase() }) : "?"}</span>
                    </span>
                    <span className="document-card-text">
                      <strong title={item.fileName}>{item.fileName}</strong>
                      <small>{formatDateTime(item.arrivedAt)}</small>
                      <small>{formatBytes(item.sizeBytes)} · {item.format === null ? t("documents.tray.notWhatItSays") : item.folder || t("documents.tray.topFolder")}</small>
                      {(item.alreadyFiled ?? []).length > 0 && <small className="document-card-life is-filed">{t("documents.tray.alreadyFiledShort")}</small>}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}

function TrayPaperPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const { tray, error } = useTray();
  const pdfFallback = usePdfFallback();
  // A notice the last filing left for this page (filing moves on to the next scan).
  const [notice] = useState(takeNotice);
  const item = tray?.items.find((entry) => entry.id === id) ?? null;
  const others = (tray?.items ?? []).filter((entry) => entry.id !== id);

  // Done with this one: on to the next scan waiting, or back to the list.
  const moveOn = (next: Notice) => {
    keepNotice(next);
    const index = (tray?.items ?? []).findIndex((entry) => entry.id === id);
    const following = (tray?.items ?? []).slice(index + 1).concat((tray?.items ?? []).slice(0, Math.max(index, 0)))
      .find((entry) => entry.id !== id);
    navigate(following ? trayPaperHref(following.id) : TO_FILE_HREF);
  };

  return (
    <DashboardShell active="documents">
      <section className="audiobook-main-page documents-page document-page">
        <div className="document-page-head">
          <a className="document-back" href={TO_FILE_HREF} onClick={(event) => followRoute(event, TO_FILE_HREF)}>
            <ArrowLeft size={15} aria-hidden="true" />
            <span>{t("documents.tray.title")}</span>
          </a>
          <LibraryPageHeader
            title={item?.fileName ?? (tray ? t("documents.tray.gone") : t("documents.opening"))}
            subtitle={item ? [t("documents.tray.arrived", { date: formatDateTime(item.arrivedAt) }), others.length > 0 ? t("documents.tray.moreWaiting", { count: others.length }) : null].filter(Boolean).join(" · ") : undefined}
          />
        </div>
        {error && <MessageBox tone="error" title={t("documents.tray.loadFailedTitle")}>{error}</MessageBox>}
        <NoticeBox notice={notice} />
        {tray && !item && !error && (
          <MessageBox
            tone="info"
            title={t("documents.tray.gone")}
            action={(
              <a className="secondary-button compact" href={TO_FILE_HREF} onClick={(event) => followRoute(event, TO_FILE_HREF)}>
                {t("documents.tray.backToTray")}
              </a>
            )}
          >
            {t("documents.tray.goneBody")}
          </MessageBox>
        )}
        {tray && item && (
          <div className="document-view">
            <TrayPanel key={item.id} item={item} libraries={tray.libraries} onDone={moveOn} />
            <div className="document-view-page">
              {item.format === "pdf" && pdfFallback ? (
                // This browser cannot reliably embed PDFs, and a paper in the
                // tray has no picture yet: let the device open the file.
                <div className="document-view-phone">
                  <FileText size={48} aria-hidden="true" />
                  <div className="document-view-phone-actions">
                    <a className="primary-button compact-button" href={item.fileUrl} target="_blank" rel="noopener">
                      <ExternalLink size={15} aria-hidden="true" /> {t("documents.openFile", { format: "PDF" })}
                    </a>
                  </div>
                </div>
              ) : item.format === "pdf" ? (
                <iframe src={`${item.fileUrl}#view=FitH&navpanes=0&pagemode=none`} title={item.fileName} />
              ) : item.format === "text" ? (
                <TextFile url={item.fileUrl} />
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
          </div>
        )}
      </section>
    </DashboardShell>
  );
}

function TrayPanel({ item, libraries, onDone }: {
  item: TrayItem;
  libraries: { id: string; name: string }[];
  onDone: (notice: Notice) => void;
}) {
  const { t } = useTranslation();
  const fileable = item.format !== null && libraries.length > 0;
  const { categories, correspondents } = usePanelChoices(fileable);
  const tagSuggestions = useTagSuggestions("document");
  const [libraryId, setLibraryId] = useState(libraries[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [autoArchive, setAutoArchive] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [correspondent, setCorrespondent] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discarding, setDiscarding] = useState(false);

  const file = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!fileable || busy) return;
    setBusy(true);
    setError("");
    try {
      // Only what was given: the server leaves the rest as a new document has it.
      const answer = await api<{ id: string }>(`/api/library/document-tray/${item.id}/file-into`, {
        method: "POST",
        body: JSON.stringify({
          libraryId,
          ...(title.trim() ? { title: title.trim() } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(date ? { documentDate: date } : {}),
          ...(expiresOn ? { expiresOn, autoArchive } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(correspondent.trim() ? { correspondent: correspondent.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {})
        })
      });
      onDone({ message: t("documents.tray.filed", { library: libraries.find((library) => library.id === libraryId)?.name ?? "" }), documentId: answer.id });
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
      onDone({ message: t("documents.tray.discarded") });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.tray.discardFailed"));
      setBusy(false);
      setDiscarding(false);
    }
  };

  const kind = item.format ? t(`documents.format.${item.format}`, { defaultValue: item.format.toUpperCase() }) : "?";

  return (
    <form className="document-panel" onSubmit={(event) => void file(event)} aria-label={t("documents.tray.detailsTitle")}>
      <div className="document-actions" role="toolbar" aria-label={t("documents.tray.detailsTitle")}>
        {fileable && (
          <Button variant="bare" type="submit" className="document-action is-primary" disabled={busy}>
            <FolderInput size={19} aria-hidden="true" />
            <span>{busy && !discarding ? t("documents.tray.filing") : t("documents.tray.file")}</span>
          </Button>
        )}
        <Button variant="bare" className="document-action is-danger" disabled={busy} onClick={() => setDiscarding(true)}>
          <Trash2 size={19} aria-hidden="true" />
          <span>{t("documents.tray.discard")}</span>
        </Button>
      </div>

      <div className="document-panel-body">
        {error && <MessageBox tone="error" title={t("documents.tray.fileFailedTitle")}>{error}</MessageBox>}
        {item.format === null && <MessageBox tone="warning" title={t("documents.tray.notWhatItSays")}>{t("documents.tray.notWhatItSaysBody")}</MessageBox>}
        {(item.alreadyFiled ?? []).length > 0 && (
          <MessageBox tone="warning" title={t("documents.tray.alreadyFiledTitle")}>
            <ul className="document-duplicate-copies">
              {item.alreadyFiled!.map((copy) => (
                <li key={copy.id}>
                  <a href={documentHref(copy.id)} onClick={(event) => followRoute(event, documentHref(copy.id))}>{copy.title}</a>{" · "}{copy.libraryName}
                </li>
              ))}
            </ul>
            {t("documents.tray.alreadyFiledBody")}
          </MessageBox>
        )}
        {item.format !== null && libraries.length === 0 && <MessageBox tone="warning" title={t("documents.tray.fileFailedTitle")}>{t("documents.tray.noLibraries")}</MessageBox>}

        {fileable && (
          <section className="document-panel-details">
            <header className="document-panel-head">
              <FolderInput size={18} aria-hidden="true" />
              <h2>{t("documents.tray.detailsTitle")}</h2>
            </header>
            <PanelRow>
              <SelectField
                label={t("documents.tray.fileInto")}
                value={libraryId}
                onChange={setLibraryId}
                disabled={busy}
                options={libraries.map((library) => ({ value: library.id, label: library.name }))}
              />
            </PanelRow>
            <PanelRow>
              <Field label={t("documents.tray.titleLabel")} value={title} onChange={setTitle} placeholder={item.fileName.replace(/\.[^.]+$/, "")} required={false} disabled={busy} />
            </PanelRow>
            <PanelRow>
              <SelectField
                label={t("documents.field.category")}
                value={categoryId}
                onChange={setCategoryId}
                disabled={busy}
                options={[{ value: "", label: t("documents.noCategory") }, ...categories.map((category) => ({ value: category.id, label: category.name }))]}
              />
            </PanelRow>
            <PanelRow>
              <Field label={t("documents.field.dateOnPaper")} type="date" value={date} onChange={setDate} required={false} disabled={busy} />
            </PanelRow>
            <PanelRow>
              <Field label={t("documents.field.validUntil")} type="date" value={expiresOn} onChange={setExpiresOn} required={false} disabled={busy} />
              {expiresOn !== "" && (
                <label className="field-checkbox document-panel-check">
                  <input type="checkbox" checked={autoArchive} onChange={(event) => setAutoArchive(event.target.checked)} />
                  <span>{t("documents.lifecycle.autoArchive")}</span>
                </label>
              )}
            </PanelRow>
            <PanelRow>
              <div className="field">
                <span>{t("documents.field.tags")}</span>
                <TagEditor
                  tags={tags}
                  suggestions={tagSuggestions}
                  onAdd={(tag) => setTags((current) => [...current, tag])}
                  onRemove={(tag) => setTags((current) => current.filter((other) => other !== tag))}
                />
              </div>
            </PanelRow>
            <PanelRow>
              <div className="field">
                <span>{t("documents.field.correspondent")}</span>
                <SuggestInput
                  value={correspondent}
                  onChange={setCorrespondent}
                  suggestions={correspondents}
                  placeholder={t("documents.panel.correspondentPlaceholder")}
                  ariaLabel={t("documents.field.correspondent")}
                  maxLength={120}
                />
              </div>
            </PanelRow>
            <PanelRow>
              <label className="field">
                <span>{t("documents.field.note")}</span>
                <textarea value={note} rows={3} maxLength={4000} placeholder={t("documents.panel.notePlaceholder")} onChange={(event) => setNote(event.target.value)} />
              </label>
            </PanelRow>
          </section>
        )}

        <PanelSection icon={<Info size={18} />} title={t("documents.tray.infoTitle")} value={`${kind} · ${formatBytes(item.sizeBytes)}`}>
          <dl className="document-panel-facts">
            <dt>{t("documents.field.file")}</dt>
            <dd>{item.fileName}</dd>
            <dt>{t("documents.tray.folder")}</dt>
            <dd>{item.folder || t("documents.tray.topFolder")}</dd>
            <dt>{t("documents.field.kind")}</dt>
            <dd>{kind} · {formatBytes(item.sizeBytes)}</dd>
            <dt>{t("documents.field.added")}</dt>
            <dd>{formatDateTime(item.arrivedAt)}</dd>
          </dl>
        </PanelSection>
        <p className="document-view-note">{t("documents.tray.note")}</p>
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
    </form>
  );
}
