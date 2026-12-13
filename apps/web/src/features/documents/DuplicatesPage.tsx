import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Copy, FileText } from "lucide-react";
import { api } from "../../api";
import { DashboardShell } from "../../app/DashboardShell";
import { followRoute } from "../../router";
import { Button } from "../../shared/Button";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { LibraryPageHeader } from "../../shared/LibraryPageHeader";
import { MessageBox } from "../../shared/MessageBox";
import { SegmentedControl } from "../../shared/SegmentedControl";
import { formatDate } from "../../shared/dates";
import { formatBytes } from "../../shared/utils";
import { DOCUMENTS_HREF, documentHref, type DuplicateCarried, type DuplicateDocument, type DuplicateGroup, type DuplicatePreview } from "./types";
import "../../styles/documents.css";

// Documents › Possible duplicates (docs/duplicate-documents-plan.md): papers found
// as kept twice, side by side, what differs marked. "Keep this one" sends the
// other copies to the recycle bin, after carrying over what they had and this
// one has not; "Not duplicates" is remembered. Only papers this person can open
// are ever shown.
export function DuplicatesPage() {
  const { t } = useTranslation();
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [keeping, setKeeping] = useState<{ keep: DuplicateDocument; go: DuplicateDocument[]; preview: DuplicatePreview | null } | null>(null);
  const [choices, setChoices] = useState<{ date: "keep" | "other"; expiry: "keep" | "other" }>({ date: "keep", expiry: "keep" });
  const [allSame, setAllSame] = useState(false);
  const [dialogError, setDialogError] = useState("");

  const load = useCallback(() => {
    api<{ groups: DuplicateGroup[] }>("/api/library/documents/duplicates")
      .then((answer) => { setGroups(answer.groups); setError(""); })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t("documents.duplicates.loadFailed")));
  }, [t]);
  useEffect(load, [load]);

  const sameFiles = useMemo(() => (groups ?? []).filter((group) => group.level === "file"), [groups]);

  const startKeep = async (group: DuplicateGroup, keep: DuplicateDocument) => {
    const go = group.documents.filter((document) => document.id !== keep.id);
    setDialogError("");
    setChoices({ date: "keep", expiry: "keep" });
    setKeeping({ keep, go, preview: null });
    try {
      const preview = await api<DuplicatePreview>("/api/library/documents/duplicates/preview", { method: "POST", body: JSON.stringify({ keep: keep.id, go: go.map((document) => document.id) }) });
      setKeeping({ keep, go, preview });
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : t("documents.duplicates.keepFailed"));
    }
  };

  const keep = async () => {
    if (!keeping) return;
    setBusy(true);
    setDialogError("");
    try {
      await api("/api/library/documents/duplicates/keep", {
        method: "POST",
        body: JSON.stringify({ keep: keeping.keep.id, go: keeping.go.map((document) => document.id), date: choices.date, expiry: choices.expiry })
      });
      setNotice(t("documents.duplicates.kept", { name: keeping.keep.title, count: keeping.go.length }));
      setKeeping(null);
      load();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : t("documents.duplicates.keepFailed"));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async (group: DuplicateGroup) => {
    setError("");
    try {
      await api("/api/library/documents/duplicates/dismiss", { method: "POST", body: JSON.stringify({ ids: group.documents.map((document) => document.id) }) });
      setNotice(t("documents.duplicates.dismissed"));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.duplicates.dismissFailed"));
    }
  };

  const keepAllSame = async () => {
    setBusy(true);
    setDialogError("");
    try {
      const answer = await api<{ groups: number; binned: number; skipped: number }>("/api/library/documents/duplicates/keep-same-files", { method: "POST", body: "{}" });
      setNotice([
        t("documents.duplicates.allKept", { count: answer.groups }),
        answer.skipped > 0 ? t("documents.duplicates.allSkipped", { count: answer.skipped }) : ""
      ].filter(Boolean).join(" "));
      setAllSame(false);
      load();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : t("documents.duplicates.keepFailed"));
    } finally {
      setBusy(false);
    }
  };

  const conflicts = keeping?.preview?.others.reduce<{ date: [string, string] | null; expiry: [string, string] | null }>(
    (found, other) => ({ date: found.date ?? other.conflicts.date, expiry: found.expiry ?? other.conflicts.expiry }),
    { date: null, expiry: null }
  ) ?? { date: null, expiry: null };
  const blocked = keeping?.preview?.others.some((other) => other.protected) ?? false;

  return (
    <DashboardShell active="documents">
      <section className="audiobook-main-page documents-page">
        <a className="document-back" href={DOCUMENTS_HREF} onClick={(event) => followRoute(event, DOCUMENTS_HREF)}>
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{t("nav.documents")}</span>
        </a>
        <LibraryPageHeader title={t("documents.duplicates.title")} subtitle={t("documents.duplicates.subtitle")} />

        {error && <MessageBox tone="error" title={t("documents.duplicates.failedTitle")}>{error}</MessageBox>}
        {notice && <MessageBox tone="success" title={t("documents.duplicates.doneTitle")}>{notice}</MessageBox>}
        {sameFiles.length > 0 && (
          <MessageBox
            tone="info"
            title={t("documents.duplicates.sameFilesTitle", { count: sameFiles.length })}
            action={<Button variant="secondary" compact onClick={() => { setDialogError(""); setAllSame(true); }}>{t("documents.duplicates.keepAll")}</Button>}
          >
            {t("documents.duplicates.sameFilesBody")}
          </MessageBox>
        )}

        {groups?.length === 0 && (
          <div className="empty-state library-empty">
            <Copy size={48} aria-hidden="true" />
            <h2>{t("documents.duplicates.emptyTitle")}</h2>
            <p className="muted">{t("documents.duplicates.emptyBody")}</p>
          </div>
        )}

        {groups?.map((group) => (
          <DuplicateGroupCard key={group.documents.map((document) => document.id).join("|")} group={group} onKeep={(document) => void startKeep(group, document)} onDismiss={() => void dismiss(group)} />
        ))}

        {keeping && (
          <ConfirmDialog
            title={t("documents.duplicates.keepTitle", { name: keeping.keep.title })}
            confirmLabel={t("documents.duplicates.keepConfirm")}
            busyLabel={t("documents.duplicates.keeping")}
            danger
            rich
            busy={busy}
            confirmDisabled={!keeping.preview || blocked}
            error={dialogError}
            onConfirm={() => void keep()}
            onCancel={() => setKeeping(null)}
          >
            <p>{t("documents.duplicates.keepBody", { count: keeping.go.length, names: keeping.go.map((document) => `“${document.title}”`).join(", ") })}</p>
            {blocked && <MessageBox tone="warning" title={t("documents.duplicates.protectedTitle")}>{t("documents.duplicates.protectedBody")}</MessageBox>}
            {keeping.preview && !blocked && (
              <CarriedList carried={keeping.preview.others.map((other) => other.carried)} choices={choices} />
            )}
            {conflicts.date && (
              <SegmentedControl
                label={t("documents.duplicates.whichDate")}
                value={choices.date}
                onChange={(date) => setChoices({ ...choices, date })}
                options={[
                  { value: "keep", label: t("documents.duplicates.dateOf", { date: formatDate(conflicts.date[0], "medium", { utc: true }) }) },
                  { value: "other", label: t("documents.duplicates.dateOf", { date: formatDate(conflicts.date[1], "medium", { utc: true }) }) }
                ]}
              />
            )}
            {conflicts.expiry && (
              <SegmentedControl
                label={t("documents.duplicates.whichExpiry")}
                value={choices.expiry}
                onChange={(expiry) => setChoices({ ...choices, expiry })}
                options={[
                  { value: "keep", label: t("documents.duplicates.validUntil", { date: formatDate(conflicts.expiry[0], "medium", { utc: true }) }) },
                  { value: "other", label: t("documents.duplicates.validUntil", { date: formatDate(conflicts.expiry[1], "medium", { utc: true }) }) }
                ]}
              />
            )}
          </ConfirmDialog>
        )}

        {allSame && (
          <ConfirmDialog
            title={t("documents.duplicates.keepAllTitle", { count: sameFiles.length })}
            confirmLabel={t("documents.duplicates.keepAllConfirm")}
            busyLabel={t("documents.duplicates.keeping")}
            danger
            busy={busy}
            error={dialogError}
            onConfirm={() => void keepAllSame()}
            onCancel={() => setAllSame(false)}
          >
            {t("documents.duplicates.keepAllBody")}
          </ConfirmDialog>
        )}
      </section>
    </DashboardShell>
  );
}

/** What moves to the copy that stays, said before anything happens. */
function CarriedList({ carried, choices }: { carried: DuplicateCarried[]; choices: { date: "keep" | "other"; expiry: "keep" | "other" } }) {
  const { t } = useTranslation();
  const tags = [...new Set(carried.flatMap((entry) => entry.tags))];
  const any = (key: Exclude<keyof DuplicateCarried, "tags">) => carried.some((entry) => entry[key]);
  const lines = [
    tags.length > 0 ? t("documents.duplicates.carry.tags", { tags: tags.join(", ") }) : "",
    any("category") ? t("documents.duplicates.carry.category") : "",
    any("correspondent") ? t("documents.duplicates.carry.correspondent") : "",
    any("date") || choices.date === "other" ? t("documents.duplicates.carry.date") : "",
    any("expiry") || choices.expiry === "other" ? t("documents.duplicates.carry.expiry") : "",
    any("note") ? t("documents.duplicates.carry.note") : "",
    any("reminder") ? t("documents.duplicates.carry.reminder") : "",
    any("title") ? t("documents.duplicates.carry.title") : "",
    any("notSensitive") ? t("documents.duplicates.carry.notSensitive") : ""
  ].filter(Boolean);
  if (lines.length === 0) return <p className="muted">{t("documents.duplicates.carryNothing")}</p>;
  return (
    <>
      <p>{t("documents.duplicates.carryIntro")}</p>
      <ul className="document-duplicate-carried">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
    </>
  );
}

type Field = { key: string; label: string; value: (document: DuplicateDocument) => string };

/** One group: its papers side by side, a row per detail, what differs marked. */
function DuplicateGroupCard({ group, onKeep, onDismiss }: { group: DuplicateGroup; onKeep: (document: DuplicateDocument) => void; onDismiss: () => void }) {
  const { t } = useTranslation();
  const date = (value: string | null) => (value ? formatDate(value, "medium", { utc: true }) : "—");
  const fields: Field[] = [
    { key: "library", label: t("documents.duplicates.field.library"), value: (d) => d.libraryName + (d.encrypted ? ` · ${t("documents.duplicates.encrypted")}` : "") },
    { key: "size", label: t("documents.duplicates.field.size"), value: (d) => formatBytes(d.sizeBytes) },
    { key: "pages", label: t("documents.duplicates.field.pages"), value: (d) => (d.pageCount === null ? "—" : String(d.pageCount)) },
    { key: "added", label: t("documents.duplicates.field.added"), value: (d) => formatDate(d.addedAt, "medium") },
    { key: "date", label: t("documents.duplicates.field.date"), value: (d) => date(d.documentDate) },
    { key: "category", label: t("documents.duplicates.field.category"), value: (d) => d.category?.name ?? "—" },
    { key: "tags", label: t("documents.duplicates.field.tags"), value: (d) => (d.tags.length > 0 ? d.tags.join(", ") : "—") },
    { key: "correspondent", label: t("documents.duplicates.field.correspondent"), value: (d) => d.correspondent ?? "—" },
    { key: "note", label: t("documents.duplicates.field.note"), value: (d) => d.note || "—" },
    { key: "expires", label: t("documents.duplicates.field.expires"), value: (d) => date(d.expiresOn) },
    { key: "reminder", label: t("documents.duplicates.field.reminder"), value: (d) => (d.reminder ? t("documents.duplicates.reminderTo", { count: d.reminder.people }) : "—") },
    { key: "protected", label: t("documents.duplicates.field.protected"), value: (d) => (d.protected ? t("documents.duplicates.yes") : "—") }
  ];
  const others = (document: DuplicateDocument) => group.documents.filter((other) => other.id !== document.id);
  const mayKeep = (document: DuplicateDocument) => document.canEdit && others(document).every((other) => other.canDelete && !other.protected);
  return (
    <section className="document-duplicate-group" aria-label={t(`documents.duplicates.level.${group.level}`)}>
      <header className="document-duplicate-head">
        <span className={`document-duplicate-level is-${group.level}`}>{t(`documents.duplicates.level.${group.level}`)}</span>
        <span className="muted">{t(`documents.duplicates.levelHint.${group.level}`)}</span>
        <Button variant="secondary" compact onClick={onDismiss} disabled={!group.documents.every((document) => document.canEdit)}>
          {t("documents.duplicates.notDuplicates")}
        </Button>
      </header>
      <div className="document-duplicate-scroll">
        <table className="document-duplicate-table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">{t("documents.duplicates.field.detail")}</span></th>
              {group.documents.map((document) => (
                <th scope="col" key={document.id}>
                  <a className="document-duplicate-paper" href={documentHref(document.id)} onClick={(event) => followRoute(event, documentHref(document.id))}>
                    {document.coverUrl
                      ? <img src={document.coverUrl} alt="" loading="lazy" />
                      : <span className="document-duplicate-icon" aria-hidden="true"><FileText size={28} /></span>}
                    <strong title={document.title}>{document.title}</strong>
                  </a>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => {
              const values = group.documents.map(field.value);
              const differs = new Set(values).size > 1;
              return (
                <tr key={field.key} className={differs ? "is-different" : undefined}>
                  <th scope="row">{field.label}</th>
                  {values.map((value, index) => <td key={group.documents[index].id}>{value}</td>)}
                </tr>
              );
            })}
            <tr>
              <th scope="row"><span className="sr-only">{t("documents.duplicates.field.keep")}</span></th>
              {group.documents.map((document) => (
                <td key={document.id}>
                  <Button variant="secondary" compact disabled={!mayKeep(document)} onClick={() => onKeep(document)}>
                    {t("documents.duplicates.keepThis")}
                  </Button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
