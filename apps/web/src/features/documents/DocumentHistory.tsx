import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, ArchiveRestore, Download, Eye, FilePlus2, FolderInput, History, Pencil, ScanText } from "lucide-react";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import { formatDateTime } from "../../shared/dates";
import type { DocumentDetail, DocumentHistory } from "./types";

const ICONS: Record<string, typeof Eye> = {
  viewed: Eye,
  downloaded: Download,
  edited: Pencil,
  moved: FolderInput,
  read_again: ScanText,
  archived: Archive,
  unarchived: ArchiveRestore
};
const KNOWN = new Set(Object.keys(ICONS));

// What has happened to one document, newest first: who opened or downloaded it
// (and whether from outside the home network), edited, moved or had it read
// again — and, last, how it came into the library. Administrators only; the
// server keeps the record (activity_logs) and never says what the paper is.
export function DocumentHistoryDialog({ doc, onClose }: { doc: DocumentDetail; onClose: () => void }) {
  const { t } = useTranslation();
  const [history, setHistory] = useState<DocumentHistory | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api<DocumentHistory>(`/api/library/documents/${encodeURIComponent(doc.id)}/history`)
      .then((answer) => { if (live) setHistory(answer); })
      .catch((err: unknown) => { if (live) setError(err instanceof Error ? err.message : t("documents.history.loadFailed")); });
    return () => { live = false; };
  }, [doc.id, t]);

  return (
    <Modal variant="panel" title={t("documents.history.title")} subtitle={doc.title} icon={<History size={20} />} onClose={onClose} className="document-history-modal">
      {/* One block: a panel dialog lays its children out in a grid of its own. */}
      <div className="document-history-body">
      {error && <MessageBox tone="error" title={t("documents.history.loadFailed")}>{error}</MessageBox>}
      {!history && !error && <p className="muted">{t("documents.history.loading")}</p>}
      {history && (
        <ol className="document-history">
          {history.events.map((event, index) => {
            const Icon = ICONS[event.event] ?? Pencil;
            return (
              <li key={`${event.at}-${index}`}>
                <span className="document-history-icon" aria-hidden="true"><Icon size={15} /></span>
                <span className="document-history-what">
                  <strong>{t(`documents.history.event.${KNOWN.has(event.event) ? event.event : "other"}` as "documents.history.event.other")}</strong>
                  <span className="muted">
                    {event.automatic ? t("documents.history.automatic") : event.who ?? t("documents.history.someone")}
                    {event.outside && <> · <em>{t("documents.history.outside")}</em></>}
                  </span>
                </span>
                <time dateTime={event.at}>{formatDateTime(event.at, "medium")}</time>
              </li>
            );
          })}
          {/* How it came in closes the list: it is where the record starts. */}
          {!history.more && (
            <li>
              <span className="document-history-icon" aria-hidden="true"><FilePlus2 size={15} /></span>
              <span className="document-history-what">
                <strong>{t(`documents.panel.source.${history.source}`)}</strong>
              </span>
              <time dateTime={history.addedAt}>{formatDateTime(history.addedAt, "medium")}</time>
            </li>
          )}
        </ol>
      )}
      {history?.events.length === 0 && <p className="muted">{t("documents.history.empty")}</p>}
      {history?.more && <p className="muted">{t("documents.history.more", { count: history.events.length })}</p>}
      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
      </div>
      </div>
    </Modal>
  );
}
