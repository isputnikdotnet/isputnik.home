import { useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Archive, ArchiveRestore, ArrowLeft, CalendarClock, CalendarDays, Download, ExternalLink, FileText, FolderInput, FolderOpen, History, Info,
  Lock, NotebookPen, Pencil, Save, ScanText, ShieldCheck, Tag, Trash2, UserRound, Hourglass
} from "lucide-react";
import { api } from "../../api";
import { DocumentCategoryIcon } from "../audiobooks/categoryIcons";
import { DashboardShell } from "../../app/DashboardShell";
import { LibraryPageHeader } from "../../shared/LibraryPageHeader";
import { followRoute, navigate } from "../../router";
import { Button } from "../../shared/Button";
import { ToggleSwitch } from "../../shared/ToggleSwitch";
import { Field } from "../../shared/Field";
import { MessageBox } from "../../shared/MessageBox";
import { formatDate } from "../../shared/dates";
import { formatBytes } from "../../shared/utils";
import { SelectField } from "../../shared/SelectField";
import { SuggestInput } from "../../shared/SuggestInput";
import { useIsMobile } from "../../shared/useIsMobile";
import { TagEditor } from "../../shared/tags/TagEditor";
import { useTagSuggestions } from "../../shared/tags/useTagSuggestions";
import { SessionContext } from "../../app/SessionContext";
import { DEFAULT_LEAD_DAYS, ReminderFields, type ReminderDraft } from "./ReminderFields";
import { DeleteDocuments } from "./DeleteDocuments";
import { DocumentHistoryDialog } from "./DocumentHistory";
import { MoveDocuments, type MoveOutcome } from "./MoveDocuments";
import { moveSummary } from "./moveSummary";
import { FromTheText, PanelRow, PanelSection, usePanelChoices } from "./panel";
import { FROMS, PERIODS, periodKey, periodLabel, periodValue, type PeriodKey, type RetentionFrom, type RetentionMode } from "./retention";
import {
  DOCUMENTS_HREF, canPreview, type DocumentDetail, type DocumentLibrary, type DocumentSuggestions, type DocumentText, type FilingField
} from "./types";
import "../../styles/documents.css";

// One paper on a page of its own: what is known about it on the left, edited in
// place and saved with one Save, and the page itself on the right. The file comes
// straight from the server each time (it is never cached), in a frame for a PDF
// and as a picture for a scan; a kind a browser cannot show is offered as a
// download instead.
export function DocumentPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState("");
  // Moving it to another library: the libraries are asked for when the dialog opens.
  const [moveTo, setMoveTo] = useState<DocumentLibrary[] | null>(null);
  const [moved, setMoved] = useState<MoveOutcome | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [history, setHistory] = useState(false);
  const [reload, setReload] = useState(0);
  // What the document says, fetched only when someone asks to see it.
  const [showText, setShowText] = useState(false);
  const phone = useIsMobile();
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
      {doc && history && <DocumentHistoryDialog doc={doc} onClose={() => setHistory(false)} />}
      {moved && (
        <MessageBox tone={moved.failed + moved.forbidden > 0 ? "warning" : "success"} title={t("documents.move.doneTitle")}>{moveSummary(t, moved)}</MessageBox>
      )}
      {doc && (
        <div className="document-view">
          <DocumentPanel
            // A fresh form for each document, so one's edits never land on another.
            key={doc.id}
            doc={doc}
            formatLabel={formatLabel}
            showText={showText}
            onToggleText={() => setShowText((on) => !on)}
            onChanged={(next) => { setDoc(next); if (showText) setText(null); }}
            onMove={openMove}
            onDelete={() => setDeleting(true)}
            onHistory={() => setHistory(true)}
          />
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
            ) : doc.format === "pdf" && phone ? (
              // A phone's browser has no PDF viewer of its own (Android's draws a
              // blank frame): the first page, and the file handed to the phone.
              <div className="document-view-phone">
                {doc.coverUrl ? <img src={doc.coverUrl} alt={doc.title} /> : <FileText size={48} aria-hidden="true" />}
                <div className="document-view-phone-actions">
                  <a className="primary-button compact-button" href={doc.fileUrl} target="_blank" rel="noopener">
                    <ExternalLink size={15} aria-hidden="true" /> {t("documents.openFile", { format: formatLabel })}
                  </a>
                  <Button variant="secondary" compact onClick={() => setShowText(true)}>
                    <ScanText size={15} aria-hidden="true" /> {t("documents.text.show")}
                  </Button>
                </div>
              </div>
            ) : doc.format === "pdf" ? (
              // Fit to the frame's width, without the thumbnail rail a narrow frame
              // cannot spare (the PDF open parameters; ignored where unknown).
              <iframe src={`${doc.fileUrl}#view=FitH&navpanes=0&pagemode=none`} title={doc.title} />
            ) : canPreview(doc.format) || doc.previewUrl ? (
              <img src={doc.previewUrl ?? doc.fileUrl} alt={doc.title} />
            ) : doc.coverUrl ? (
              // A file no browser shows (TIFF): the first page as read.
              <figure className="document-view-cover">
                <img src={doc.coverUrl} alt={doc.title} />
                <figcaption className="muted">{t("documents.firstPageOnly", { format: formatLabel })}</figcaption>
              </figure>
            ) : (
              <div className="empty-state library-empty">
                <FileText size={48} aria-hidden="true" />
                <h2>{t("documents.noPreviewTitle")}</h2>
                <p className="muted">{t("documents.noPreviewBody", { format: formatLabel })}</p>
              </div>
            )}
          </div>
        </div>
      )}
      </section>
    </DashboardShell>
  );
}

interface Draft extends ReminderDraft {
  title: string;
  categoryId: string;
  date: string;
  expiresOn: string;
  autoArchive: boolean;
  tags: string[];
  correspondent: string;
  note: string;
  retention: RetentionMode;
  retentionFrom: RetentionFrom;
  period: PeriodKey | "";
  disposeOn: string;
}

const draftOf = (doc: DocumentDetail): Draft => ({
  title: doc.title,
  categoryId: doc.category?.id ?? "",
  date: doc.documentDate ?? "",
  expiresOn: doc.expiresOn ?? "",
  autoArchive: doc.autoArchive,
  tags: doc.tags,
  correspondent: doc.correspondent ?? "",
  note: doc.note,
  retention: doc.retention?.mode ?? "keep",
  // The document's own rule, when it has one; otherwise a sensible start.
  retentionFrom: doc.retention?.source === "document" && doc.retention.rule ? doc.retention.rule.from : "paper",
  period: doc.retention?.source === "document" && doc.retention.rule ? periodKey(doc.retention.rule.months, doc.retention.rule.days) : "m84",
  disposeOn: doc.retention?.source === "document" && doc.retention.rule?.disposeOn ? doc.retention.rule.disposeOn : "",
  reminderOn: Boolean(doc.reminder),
  leadDays: doc.reminder?.leadDays ?? DEFAULT_LEAD_DAYS,
  onDay: doc.reminder?.onDay ?? true,
  recipients: doc.reminder?.recipients ?? []
});

/** The reminder part of a draft as the server takes it: null for none. A reminder
 *  needs a date and someone to tell. */
function reminderOf(draft: Draft): Record<string, unknown> | null {
  if (draft.expiresOn === "" || !draft.reminderOn || draft.recipients.length === 0) return null;
  return { leadDays: draft.leadDays, onDay: draft.onDay, recipients: draft.recipients.map(({ type, id }) => ({ type, id })) };
}

/** The rule part of a draft as the server takes it; empty while it is incomplete. */
function retentionChanges(draft: Draft): Record<string, unknown> {
  if (draft.retention !== "delete") return { retention: draft.retention };
  const { months, days } = periodValue(draft.period);
  return draft.retentionFrom === "date"
    ? { retention: "delete", retentionFrom: "date", disposeOn: draft.disposeOn || null }
    : { retention: "delete", retentionFrom: draft.retentionFrom, retentionMonths: months, retentionDays: days };
}

/** What changed between what was saved and the form, as the server takes it. */
function changesOf(saved: Draft, draft: Draft): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  if (draft.title.trim() !== saved.title) changes.title = draft.title.trim();
  if (draft.categoryId !== saved.categoryId) changes.categoryId = draft.categoryId || null;
  if (draft.date !== saved.date) changes.documentDate = draft.date || null;
  if (draft.expiresOn !== saved.expiresOn) changes.expiresOn = draft.expiresOn || null;
  // Without a date there is nothing to archive on; the server turns it off too.
  const autoArchive = draft.expiresOn !== "" && draft.autoArchive;
  if (autoArchive !== saved.autoArchive) changes.autoArchive = autoArchive;
  // Clearing the date clears the reminder on the server by itself.
  const reminder = reminderOf(draft);
  if (draft.expiresOn !== "" && JSON.stringify(reminder) !== JSON.stringify(reminderOf(saved))) changes.reminder = reminder;
  if (draft.tags.join("\n") !== saved.tags.join("\n")) changes.tags = draft.tags;
  if (draft.correspondent.trim() !== saved.correspondent) changes.correspondent = draft.correspondent.trim() || null;
  if (draft.note.trim() !== saved.note) changes.note = draft.note.trim() || null;
  const rule = retentionChanges(draft);
  if (JSON.stringify(rule) !== JSON.stringify(retentionChanges(saved))) Object.assign(changes, rule);
  return changes;
}

function DocumentPanel({ doc, formatLabel, showText, onToggleText, onChanged, onMove, onDelete, onHistory }: {
  doc: DocumentDetail;
  formatLabel: string;
  showText: boolean;
  onToggleText: () => void;
  onChanged: (doc: DocumentDetail) => void;
  onMove: () => void;
  onDelete: () => void;
  onHistory: () => void;
}) {
  const { t } = useTranslation();
  // Keyed by value: a change that is not a detail (the text being queued) must
  // not reset a form someone is in the middle of.
  const savedKey = JSON.stringify(draftOf(doc));
  const saved = useMemo(() => JSON.parse(savedKey) as Draft, [savedKey]);
  const [draft, setDraft] = useState<Draft>(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [justSaved, setJustSaved] = useState(false);
  const [reading, setReading] = useState<"idle" | "busy" | "queued">("idle");
  const [readError, setReadError] = useState("");
  // The category it is in stays offered until the list comes.
  const { categories, correspondents } = usePanelChoices(doc.canEdit, doc.category ? [doc.category] : []);
  const tagSuggestions = useTagSuggestions("document");
  // What the paper itself says for its date, correspondent and category (D5):
  // asked again whenever what is saved, or the text, changes.
  const [offers, setOffers] = useState<DocumentSuggestions | null>(null);
  useEffect(() => {
    if (!doc.canEdit) return;
    let active = true;
    api<DocumentSuggestions>(`/api/library/documents/${encodeURIComponent(doc.id)}/suggestions`)
      .then((answer) => { if (active) setOffers(answer); })
      .catch(() => { if (active) setOffers(null); });
    return () => { active = false; };
  }, [doc.id, doc.canEdit, doc.textState, savedKey]);
  // Filled in by the app and not changed since: worth a second look.
  const autoShown = (field: FilingField, key: keyof Draft) => (doc.autoFilled ?? []).includes(field) && draft[key] === saved[key];
  const offeredCategory = offers?.categoryId && offers.categoryId !== draft.categoryId
    ? categories.find((category) => category.id === offers.categoryId) : undefined;

  // Whatever the server says now is what the form starts from again.
  useEffect(() => { setDraft(saved); }, [saved]);

  const me = useContext(SessionContext)?.user ?? null;
  const changes = changesOf(saved, draft);
  const dirty = Object.keys(changes).length > 0;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setJustSaved(false);
  };

  const save = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!dirty || busy || draft.title.trim() === "") return;
    setBusy(true);
    setError("");
    try {
      const answer = await api<{ document: DocumentDetail }>(`/api/library/documents/${encodeURIComponent(doc.id)}`, {
        method: "PATCH",
        body: JSON.stringify(changes)
      });
      onChanged(answer.document);
      setJustSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.unableToSave"));
    } finally {
      setBusy(false);
    }
  };

  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const archived = doc.archivedAt !== null;
  const [protecting, setProtecting] = useState(false);
  const [protectError, setProtectError] = useState("");
  const toggleProtected = async (on: boolean) => {
    setProtecting(true);
    setProtectError("");
    try {
      const answer = await api<{ document: DocumentDetail }>(`/api/library/documents/${encodeURIComponent(doc.id)}/protect`, {
        method: "POST",
        body: JSON.stringify({ protected: on })
      });
      onChanged({ ...doc, protected: answer.document.protected });
    } catch (err) {
      setProtectError(err instanceof Error ? err.message : t("errors.unableToSave"));
    } finally {
      setProtecting(false);
    }
  };

  const toggleArchive = async () => {
    setArchiving(true);
    setArchiveError("");
    try {
      const answer = await api<{ document: DocumentDetail }>(`/api/library/documents/${encodeURIComponent(doc.id)}/archive`, {
        method: "POST",
        body: JSON.stringify({ archived: !archived })
      });
      // Only the archive state: an edit in progress stays (the form is keyed by value).
      onChanged({ ...doc, archivedAt: answer.document.archivedAt, archivedBy: answer.document.archivedBy, archivedAutomatically: answer.document.archivedAutomatically });
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : t(archived ? "documents.lifecycle.restoreFailed" : "documents.lifecycle.archiveFailed"));
    } finally {
      setArchiving(false);
    }
  };

  const readAgain = async () => {
    setReading("busy");
    setReadError("");
    try {
      const answer = await api<{ document: DocumentDetail }>(`/api/library/documents/${encodeURIComponent(doc.id)}/read-text`, { method: "POST" });
      // Only what the server knows about reading: an edit in progress stays.
      onChanged({ ...doc, textState: answer.document.textState });
      setReading("queued");
    } catch (err) {
      setReadError(err instanceof Error ? err.message : t("documents.panel.readAgainFailed"));
      setReading("idle");
    }
  };

  // What the rule in force comes to, in words. While the rule is being changed,
  // the date is the server's to work out: say so rather than guess.
  const ruleChanged = JSON.stringify(retentionChanges(draft)) !== JSON.stringify(retentionChanges(saved));
  const plan = doc.retention;
  const retentionSentence = ruleChanged ? t("documents.retention.saveToSee")
    : doc.protected ? t("documents.retention.protectedPlan")
    : !plan || plan.source === "none"
      ? (plan?.mode === "category" ? t("documents.retention.categoryNone") : t("documents.retention.never"))
    : plan.missing ? t(`documents.retention.missing.${plan.missing}` as "documents.retention.missing.expiry")
    : plan.disposeDate ? t(plan.source === "category" ? "documents.retention.binOnCategory" : "documents.retention.binOn", { date: formatDate(plan.disposeDate, "long", { utc: true }) })
    : t("documents.retention.never");

  const fileSummary = `${formatLabel} · ${formatBytes(doc.sizeBytes)}${doc.pageCount ? ` · ${t("documents.pages", { count: doc.pageCount })}` : ""}`;
  const notSet = <span className="muted">{t("documents.notSet")}</span>;

  return (
    <form className="document-panel" onSubmit={(event) => void save(event)} aria-label={t("documents.panel.title")}>
      <div className="document-actions" role="toolbar" aria-label={t("documents.panel.title")}>
        {doc.canEdit && (
          <Button variant="bare" type="submit" className="document-action is-primary" disabled={!dirty || busy || draft.title.trim() === ""}>
            <Save size={19} aria-hidden="true" />
            <span>{busy ? t("documents.saving") : t("documents.save")}</span>
          </Button>
        )}
        {doc.canDownload && (
          <a className="document-action" href={`${doc.fileUrl}?download=1`} download>
            <Download size={19} aria-hidden="true" />
            <span>{t("documents.download")}</span>
          </a>
        )}
        {doc.canMove && (
          <Button variant="bare" className="document-action" onClick={onMove}>
            <FolderInput size={19} aria-hidden="true" />
            <span>{t("documents.panel.moveShort")}</span>
          </Button>
        )}
        {doc.canEdit && (
          <Button variant="bare" className="document-action" disabled={reading === "busy"} onClick={() => void readAgain()}>
            <ScanText size={19} aria-hidden="true" />
            <span>{reading === "busy" ? t("documents.panel.readingAgain") : t("documents.panel.readAgain")}</span>
          </Button>
        )}
        {doc.canEdit && (
          <Button variant="bare" className="document-action" disabled={archiving} onClick={() => void toggleArchive()}>
            {archived ? <ArchiveRestore size={19} aria-hidden="true" /> : <Archive size={19} aria-hidden="true" />}
            <span>
              {archiving
                ? t(archived ? "documents.lifecycle.restoring" : "documents.lifecycle.archiving")
                : t(archived ? "documents.lifecycle.restore" : "documents.lifecycle.archive")}
            </span>
          </Button>
        )}
        {doc.canSeeHistory && (
          <Button variant="bare" className="document-action" onClick={onHistory}>
            <History size={19} aria-hidden="true" />
            <span>{t("documents.panel.history")}</span>
          </Button>
        )}
        {doc.canDelete && (
          <Button
            variant="bare"
            className="document-action is-danger"
            onClick={onDelete}
            // Protected: nothing deletes it until the protection is taken off.
            disabled={doc.protected === true}
            title={doc.protected ? t("documents.lifecycle.protectedHint") : undefined}
          >
            <Trash2 size={19} aria-hidden="true" />
            <span>{t("documents.delete.button")}</span>
          </Button>
        )}
      </div>

      <div className="document-panel-body">
        {reading === "queued" && <MessageBox tone="success" title={t("documents.panel.readAgain")}>{t("documents.panel.readAgainQueued")}</MessageBox>}
        {readError && <MessageBox tone="error" title={t("documents.panel.readAgainFailed")}>{readError}</MessageBox>}
        {archiveError && <MessageBox tone="error" title={t(archived ? "documents.lifecycle.restoreFailed" : "documents.lifecycle.archiveFailed")}>{archiveError}</MessageBox>}
        {archived && (
          <MessageBox tone="info" title={t("documents.lifecycle.archivedTitle")}>
            {doc.archivedAutomatically
              ? t("documents.lifecycle.archivedAuto", { date: formatDate(doc.archivedAt!, "long") })
              : doc.archivedBy
                ? t("documents.lifecycle.archivedBy", { date: formatDate(doc.archivedAt!, "long"), name: doc.archivedBy })
                : t("documents.lifecycle.archivedSomeone", { date: formatDate(doc.archivedAt!, "long") })}
            {" "}
            {t("documents.lifecycle.archivedBody")}
          </MessageBox>
        )}
        <section className="document-panel-details">
          <header className="document-panel-head">
            <FileText size={18} aria-hidden="true" />
            <h2>{t("documents.panel.title")}</h2>
            {doc.canEdit && (dirty || justSaved) && (
              <span className={`document-panel-state${dirty ? " is-dirty" : ""}`} role="status">
                {dirty ? t("documents.panel.unsaved") : t("documents.panel.saved")}
              </span>
            )}
          </header>
          {error && <MessageBox tone="error" title={t("errors.unableToSave")}>{error}</MessageBox>}

          {doc.canEdit ? (
            <>
              <PanelRow icon={<Pencil size={17} />}>
                <Field label={t("documents.field.title")} value={draft.title} onChange={(value) => set("title", value)} />
              </PanelRow>
              <PanelRow icon={<FolderOpen size={17} />}>
                <SelectField
                  label={t("documents.field.category")}
                  value={draft.categoryId}
                  onChange={(value) => set("categoryId", value)}
                  disabled={busy}
                  options={[{ value: "", label: t("documents.noCategory") }, ...categories.map((category) => ({ value: category.id, label: category.name }))]}
                />
                <FromTheText
                  field={t("documents.field.category")}
                  auto={autoShown("category", "categoryId")}
                  offers={offeredCategory ? [{
                    value: offeredCategory.id,
                    name: offeredCategory.name,
                    label: <span className="document-category-name"><DocumentCategoryIcon icon={offeredCategory.icon} size={14} />{offeredCategory.name}</span>
                  }] : []}
                  onPick={(value) => set("categoryId", value)}
                />
              </PanelRow>
              <PanelRow icon={<CalendarDays size={17} />}>
                <Field label={t("documents.field.dateOnPaper")} type="date" value={draft.date} onChange={(value) => set("date", value)} required={false} />
                <FromTheText
                  field={t("documents.field.dateOnPaper")}
                  auto={autoShown("date", "date")}
                  offers={(offers?.dates ?? []).filter((date) => date !== draft.date).map((date) => {
                    const name = formatDate(date, "medium", { utc: true });
                    return { value: date, name, label: name };
                  })}
                  onPick={(value) => set("date", value)}
                />
              </PanelRow>
              <PanelRow icon={<CalendarClock size={17} />}>
                <Field
                  label={t("documents.field.validUntil")}
                  type="date"
                  value={draft.expiresOn}
                  onChange={(value) => {
                    set("expiresOn", value);
                    // A first date starts a reminder for the person giving it, a
                    // month before and on the day: most dates are set to be reminded.
                    if (value !== "" && saved.expiresOn === "" && !saved.reminderOn && draft.recipients.length === 0 && me && doc.reminderDelivery === "ok") {
                      setDraft((current) => ({ ...current, reminderOn: true, recipients: [{ type: "user", id: me.id, name: me.displayName }] }));
                    }
                  }}
                  required={false}
                />
                {draft.expiresOn !== "" && (
                  <label className="field-checkbox document-panel-check">
                    <input type="checkbox" checked={draft.autoArchive} onChange={(event) => set("autoArchive", event.target.checked)} />
                    <span>{t("documents.lifecycle.autoArchive")}</span>
                  </label>
                )}
                {draft.expiresOn !== "" && doc.reminderDelivery !== undefined && doc.reminderDelivery !== null && (
                  <ReminderFields
                    documentId={doc.id}
                    value={draft}
                    delivery={doc.reminderDelivery}
                    disabled={busy}
                    onChange={(next) => { setDraft((current) => ({ ...current, ...next })); setJustSaved(false); }}
                  />
                )}
              </PanelRow>
              <PanelRow icon={<Tag size={17} />}>
                <div className="field">
                  <span>{t("documents.field.tags")}</span>
                  <TagEditor
                    tags={draft.tags}
                    suggestions={tagSuggestions}
                    onAdd={(tag) => set("tags", [...draft.tags, tag])}
                    onRemove={(tag) => set("tags", draft.tags.filter((other) => other !== tag))}
                  />
                </div>
                <FromTheText
                  field={t("documents.field.tags")}
                  auto={false}
                  offers={(offers?.tags ?? [])
                    .filter((name) => !draft.tags.some((tag) => tag.toLowerCase() === name.toLowerCase()))
                    .map((name) => ({ value: name, name, label: name }))}
                  onPick={(value) => set("tags", [...draft.tags, value])}
                />
              </PanelRow>
              <PanelRow icon={<UserRound size={17} />}>
                <div className="field">
                  <span>{t("documents.field.correspondent")}</span>
                  <SuggestInput
                    value={draft.correspondent}
                    onChange={(value) => set("correspondent", value)}
                    suggestions={correspondents}
                    placeholder={t("documents.panel.correspondentPlaceholder")}
                    ariaLabel={t("documents.field.correspondent")}
                    maxLength={120}
                  />
                </div>
                <FromTheText
                  field={t("documents.field.correspondent")}
                  auto={autoShown("correspondent", "correspondent")}
                  offers={(offers?.correspondents ?? []).filter((name) => name !== draft.correspondent.trim()).map((name) => ({ value: name, name, label: name }))}
                  onPick={(value) => set("correspondent", value)}
                />
              </PanelRow>
              <PanelRow icon={<NotebookPen size={17} />}>
                <label className="field">
                  <span>{t("documents.field.note")}</span>
                  <textarea
                    value={draft.note}
                    rows={3}
                    maxLength={4000}
                    placeholder={t("documents.panel.notePlaceholder")}
                    onChange={(event) => set("note", event.target.value)}
                  />
                </label>
              </PanelRow>
            </>
          ) : (
            // Someone who may only read sees the same details, as text.
            <dl className="document-panel-facts">
              <dt>{t("documents.field.category")}</dt>
              <dd>{doc.category ? <span className="document-category-name"><DocumentCategoryIcon icon={doc.category.icon} size={15} />{doc.category.name}</span> : notSet}</dd>
              <dt>{t("documents.field.date")}</dt>
              <dd>{doc.documentDate ? formatDate(doc.documentDate, "long", { utc: true }) : notSet}</dd>
              {doc.expiresOn && (
                <>
                  <dt>{t("documents.field.validUntil")}</dt>
                  <dd>{formatDate(doc.expiresOn, "long", { utc: true })}</dd>
                </>
              )}
              <dt>{t("documents.field.correspondent")}</dt>
              <dd>{doc.correspondent ?? notSet}</dd>
              <dt>{t("documents.field.tags")}</dt>
              <dd>{doc.tags.length > 0 ? <TagEditor tags={doc.tags} suggestions={[]} tagHref={(tag) => `/tags/${encodeURIComponent(tag)}`} /> : notSet}</dd>
              {doc.note && (
                <>
                  <dt>{t("documents.field.note")}</dt>
                  <dd className="document-panel-note">{doc.note}</dd>
                </>
              )}
            </dl>
          )}
        </section>

        <PanelSection
          icon={<ShieldCheck size={18} />}
          title={t("documents.panel.security")}
          value={doc.encrypted
            ? <><Lock size={14} aria-hidden="true" />{t("documents.panel.encrypted")}</>
            : t("documents.panel.standard")}
        >
          <p>{doc.encrypted ? t("documents.panel.encryptedBody") : t("documents.panel.standardBody")}</p>
          <p>{t("documents.panel.whoOpens", { library: doc.libraryName })}</p>
          <p className="muted">{t("documents.homeOnlyNote")}</p>
        </PanelSection>

        <PanelSection
          icon={<Hourglass size={18} />}
          title={t("documents.lifecycle.sectionTitle")}
          value={doc.protected ? <><ShieldCheck size={14} aria-hidden="true" />{t("documents.lifecycle.protectedShort")}</>
            : doc.retention?.disposeDate ? t("documents.retention.binOnShort", { date: formatDate(doc.retention.disposeDate, "medium", { utc: true }) })
            // A rule that cannot be worked out yet is not "kept forever".
            : doc.retention?.missing ? t("documents.retention.notScheduledShort")
            : t("documents.lifecycle.keptForever")}
        >
          {doc.canProtect && (
            <>
              <SelectField
                label={t("documents.retention.mode")}
                value={draft.retention}
                onChange={(value) => set("retention", value)}
                disabled={busy}
                options={(["keep", "category", "delete"] as const).map((mode) => ({ value: mode, label: t(`documents.retention.modes.${mode}`) }))}
              />
              {draft.retention === "delete" && (
                <>
                  <SelectField
                    label={t("documents.retention.from")}
                    value={draft.retentionFrom}
                    onChange={(value) => set("retentionFrom", value)}
                    disabled={busy}
                    options={FROMS.map((from) => ({ value: from, label: t(`documents.retention.froms.${from}`) }))}
                  />
                  {draft.retentionFrom === "date" ? (
                    <Field label={t("documents.retention.disposeOn")} type="date" value={draft.disposeOn} onChange={(value) => set("disposeOn", value)} required={false} disabled={busy} />
                  ) : (
                    <SelectField
                      label={t("documents.retention.after")}
                      value={draft.period}
                      onChange={(value) => set("period", value)}
                      disabled={busy}
                      options={PERIODS.map((key) => ({ value: key, label: periodLabel(t, key) }))}
                    />
                  )}
                </>
              )}
            </>
          )}
          <p className="document-panel-plan">{retentionSentence}</p>
          {protectError && <MessageBox tone="error" title={t("errors.unableToSave")}>{protectError}</MessageBox>}
          {doc.canProtect ? (
            <ToggleSwitch
              checked={doc.protected === true}
              disabled={protecting}
              label={t("documents.lifecycle.protect")}
              ariaLabel={t("documents.lifecycle.protect")}
              onChange={(on) => void toggleProtected(on)}
            />
          ) : (
            <p>{doc.protected ? t("documents.lifecycle.protectedShort") : t("documents.lifecycle.notProtected")}</p>
          )}
          <p className="muted">{t("documents.lifecycle.protectBody")}</p>
        </PanelSection>

        <PanelSection icon={<Info size={18} />} title={t("documents.panel.fileInfo")} value={fileSummary}>
          <dl className="document-panel-facts">
            <dt>{t("documents.field.file")}</dt>
            <dd>{doc.fileName}</dd>
            {doc.folder && (
              <>
                <dt>{t("documents.field.folder")}</dt>
                <dd>{doc.folder}</dd>
              </>
            )}
            <dt>{t("documents.field.library")}</dt>
            <dd>{doc.libraryName}</dd>
            <dt>{t("documents.field.kind")}</dt>
            <dd>{fileSummary}</dd>
            <dt>{t("documents.field.added")}</dt>
            <dd>{formatDate(doc.addedAt, "long")}</dd>
            <dt>{t("documents.field.source")}</dt>
            <dd>{t(`documents.panel.source.${doc.source}`)}</dd>
          </dl>
        </PanelSection>

        <PanelSection icon={<ScanText size={18} />} title={t("documents.panel.text")} value={t(`documents.panel.textState.${doc.textState}`)}>
          {doc.textState !== "read" && (
            <p className="muted">{doc.textState === "failed" ? t("documents.text.failed") : t("documents.text.waiting")}</p>
          )}
          <div className="document-panel-buttons">
            <Button variant="secondary" compact aria-pressed={showText} onClick={onToggleText}>
              {showText ? t("documents.text.showPage") : t("documents.text.show")}
            </Button>
          </div>
        </PanelSection>
      </div>
    </form>
  );
}
