import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, FileText, RotateCcw, Trash2 } from "lucide-react";
import { api } from "../../api";
import { DashboardShell } from "../../app/DashboardShell";
import { followRoute } from "../../router";
import { Button } from "../../shared/Button";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { LibraryPageHeader } from "../../shared/LibraryPageHeader";
import { MessageBox } from "../../shared/MessageBox";
import { formatDate } from "../../shared/dates";
import { DOCUMENTS_HREF, type BinEntry } from "./types";
import "../../styles/documents.css";

// Documents › Recycle bin (docs/documents-plan.md, L2): what was deleted from the
// document libraries this person may delete in, each until its time here runs
// out. Restore puts a document back where it was; Delete now deletes it for good,
// file and all, after asking. Titles are shown only to the people who could have
// opened the documents anyway.
export function DocumentsBinPage() {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<BinEntry[] | null>(null);
  const [days, setDays] = useState(30);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [purging, setPurging] = useState<BinEntry | null>(null);

  const load = useCallback(() => {
    api<{ documents: BinEntry[]; days: number }>("/api/library/documents/bin")
      .then((answer) => { setEntries(answer.documents); setDays(answer.days); setError(""); })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t("documents.bin.loadFailed")));
  }, [t]);
  useEffect(load, [load]);

  const act = async (entry: BinEntry, what: "restore" | "purge") => {
    setBusy(entry.id);
    setError("");
    try {
      const answer = await api<{ failed: number; problem?: string }>(`/api/library/documents/bin/${what}`, { method: "POST", body: JSON.stringify({ ids: [entry.id] }) });
      if (answer.failed > 0) throw new Error(answer.problem ?? t(what === "restore" ? "documents.bin.restoreFailed" : "documents.bin.purgeFailed"));
      setNotice(t(what === "restore" ? "documents.bin.restored" : "documents.bin.purged", { name: entry.title }));
      setPurging(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.bin.restoreFailed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <DashboardShell active="documents">
      <section className="audiobook-main-page documents-page">
        <a className="document-back" href={DOCUMENTS_HREF} onClick={(event) => followRoute(event, DOCUMENTS_HREF)}>
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{t("nav.documents")}</span>
        </a>
        <LibraryPageHeader title={t("documents.bin.title")} subtitle={t("documents.bin.subtitle", { count: days })} />

        {error && <MessageBox tone="error" title={t("documents.bin.failedTitle")}>{error}</MessageBox>}
        {notice && <MessageBox tone="success" title={t("documents.bin.doneTitle")}>{notice}</MessageBox>}

        {entries?.length === 0 && (
          <div className="empty-state library-empty">
            <Trash2 size={48} aria-hidden="true" />
            <h2>{t("documents.bin.emptyTitle")}</h2>
            <p className="muted">{t("documents.bin.emptyBody", { count: days })}</p>
          </div>
        )}

        {entries && entries.length > 0 && (
          <ul className="document-bin">
            {entries.map((entry) => (
              <li key={entry.id}>
                <span className="document-bin-icon" aria-hidden="true"><FileText size={20} /></span>
                <span className="document-bin-what">
                  <strong title={entry.title}>{entry.title}</strong>
                  <small className="muted">
                    {entry.libraryName}
                    {" · "}
                    {entry.reason === "retention"
                      ? t("documents.bin.byRule", { date: formatDate(entry.binnedAt, "medium") })
                      : entry.binnedBy
                        ? t("documents.bin.byPerson", { date: formatDate(entry.binnedAt, "medium"), name: entry.binnedBy })
                        : t("documents.bin.deletedOn", { date: formatDate(entry.binnedAt, "medium") })}
                  </small>
                  <small className="muted">{t("documents.bin.goesOn", { date: formatDate(entry.purgeAfter, "medium") })}</small>
                </span>
                <span className="document-bin-actions">
                  <Button variant="secondary" compact disabled={busy !== null} onClick={() => void act(entry, "restore")}>
                    <RotateCcw size={15} aria-hidden="true" />
                    <span>{busy === entry.id && !purging ? t("documents.bin.restoring") : t("documents.bin.restore")}</span>
                  </Button>
                  <Button variant="text" danger compact disabled={busy !== null} onClick={() => setPurging(entry)}>
                    {t("documents.bin.purge")}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {purging && (
        <ConfirmDialog
          title={t("documents.bin.purgeTitle", { name: purging.title })}
          confirmLabel={t("documents.bin.purgeConfirm")}
          busyLabel={t("documents.bin.purging")}
          danger
          busy={busy !== null}
          onConfirm={() => void act(purging, "purge")}
          onCancel={() => setPurging(null)}
        >
          {t("documents.bin.purgeBody")}
        </ConfirmDialog>
      )}
    </DashboardShell>
  );
}
