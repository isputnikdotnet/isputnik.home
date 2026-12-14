import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, DownloadCloud, HardDrive, Play, ShieldCheck, Trash2 } from "lucide-react";
import { DashboardShell } from "../../app/DashboardShell";
import { UserAreaNav } from "./UserAreaNav";
import { navigate } from "../../router";
import { useIsMobile } from "../../shared/useIsMobile";
import { formatBytes } from "../../shared/utils";
import { FeedListItem } from "./FeedListItem";
import { audioRecordToFeedItem, ebookRecordToFeedItem } from "./feed";
import { EbookReader } from "../audiobooks/reader/EbookReader";
import type { ReadingProgress } from "../audiobooks/types";
import { useSession } from "../../app/SessionContext";
import {
  deleteDownload,
  deleteEbookDownload,
  estimateStorage,
  getDownloadedEpubBlob,
  listDownloads,
  listEbookDownloads,
  requestPersistentStorage,
  type DownloadRecord,
  type EbookDownloadRecord,
  type StorageEstimate
} from "../../offline/downloads";
import { Button } from "../../shared/Button";
import { useVideoDownloads } from "../../offline/useVideoDownloads";
import { videoDownloads } from "../../offline/video";
import { VideoDownloadsList } from "../video/VideoDownloadsList";
import { KeptDocumentsList } from "../documents/KeptDocuments";
import { useGamesStoredOffline } from "../games/gamesOffline";
import { OfflineGamesLink } from "../games/OfflineGamesLink";
import { useSections } from "../../app/sections";
import { listStoredCopies } from "../../offline/document-store";

interface ViewerState {
  bookId: string;
  docId: string;
  format: string;
  blob: Blob;
  title: string;
  author: string;
  coverUrl: string | null;
  initialProgress: ReadingProgress | null;
}

export function DownloadsPage() {
  const { user } = useSession();
  const { t } = useTranslation(["common", "user"]);
  const isMobile = useIsMobile();
  const [downloads, setDownloads] = useState<DownloadRecord[] | null>(null);
  const [ebookDownloads, setEbookDownloads] = useState<EbookDownloadRecord[] | null>(null);
  const [storage, setStorage] = useState<StorageEstimate | null>(null);
  const [removing, setRemoving] = useState<string[]>([]);
  const [removingEbook, setRemovingEbook] = useState<string[]>([]);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  // Documents kept on this device: counted here, and kept current by their list.
  const [kept, setKept] = useState({ count: 0, bytes: 0 });
  const onKeptCount = useCallback((count: number, bytes: number) => setKept({ count, bytes }), []);
  // Films and episodes (offline/video.ts): they change as they download, so they
  // are followed rather than read once.
  const videoMap = useVideoDownloads();
  const [videoLoaded, setVideoLoaded] = useState(false);
  const videos = [...videoMap.values()].sort((a, b) => a.queuedAt - b.queuedAt);
  const videoBytes = videos.reduce((sum, video) => sum + video.downloadedBytes, 0);
  // The games store themselves whole (their own worker), so they are listed but
  // not counted among the items, nor removed from here.
  const sections = useSections();
  const gamesStored = useGamesStoredOffline();
  const showGames = sections.games && gamesStored;

  const refresh = useCallback(async () => {
    const [list, ebookList, est, copies] = await Promise.all([listDownloads(), listEbookDownloads(), estimateStorage(), listStoredCopies()]);
    setKept({ count: copies.length, bytes: copies.reduce((sum, copy) => sum + copy.bytes, 0) });
    setDownloads(list);
    setEbookDownloads(ebookList);
    setStorage(est);
  }, []);

  useEffect(() => {
    void requestPersistentStorage();
    void refresh();
    void videoDownloads.load().finally(() => setVideoLoaded(true));
  }, [refresh]);

  // The storage line follows a film as it comes down.
  useEffect(() => {
    void estimateStorage().then(setStorage, () => undefined);
  }, [videoBytes]);

  const remove = async (bookId: string) => {
    setRemoving((current) => [...current, bookId]);
    try {
      await deleteDownload(bookId);
      await refresh();
    } finally {
      setRemoving((current) => current.filter((id) => id !== bookId));
    }
  };

  const removeEbook = async (bookId: string) => {
    setRemovingEbook((current) => [...current, bookId]);
    try {
      await deleteEbookDownload(bookId);
      await refresh();
    } finally {
      setRemovingEbook((current) => current.filter((id) => id !== bookId));
    }
  };

  // Open a downloaded ebook in the inline reader, straight from its offline
  // blob (this page is the offline surface). Falls back to the detail page only
  // if the file isn't actually present.
  const openReader = useCallback(async (record: EbookDownloadRecord) => {
    const blob = await getDownloadedEpubBlob(record.bookId, record.documentId).catch(() => null);
    if (!blob) { navigate(`/ebooks/books/${record.bookId}`); return; }
    setViewer({
      bookId: record.bookId,
      docId: record.documentId,
      format: record.format ?? "epub",
      blob,
      title: record.title,
      author: record.authors.length > 0 ? record.authors.join(", ") : t("user:feed.unknownAuthor"),
      coverUrl: record.coverUrl,
      initialProgress: null
    });
  }, [t]);

  const totalDownloadedBytes =
    (downloads ?? []).reduce((sum, d) => sum + d.totalBytes, 0) +
    (ebookDownloads ?? []).reduce((sum, d) => sum + d.totalBytes, 0) +
    videoBytes + kept.bytes;
  const bookCount = (downloads?.length ?? 0) + (ebookDownloads?.length ?? 0);
  const totalCount = bookCount + videos.length + kept.count;
  const hasAny = totalCount > 0 || showGames;
  // "3 books" while that is all there is; "5 items" once films sit beside them.
  const countLabel = videos.length + kept.count > 0 ? t("user:downloads.items", { count: totalCount }) : t("user:count.books", { count: totalCount });
  const statsLabel = totalCount > 0 ? `${countLabel} · ${formatBytes(totalDownloadedBytes)}` : null;
  const allLoaded = downloads !== null && ebookDownloads !== null && videoLoaded;
  const documentsSection = <KeptDocumentsList heading={t("common:nav.documents")} onCount={onKeptCount} />;
  const gamesSection = showGames && (
    <>
      <h2 className="downloads-section-title">{t("common:nav.games")}</h2>
      <OfflineGamesLink />
    </>
  );
  const videoSection = videos.length > 0 && (
    <>
      <h2 className="downloads-section-title">{t("common:video.download.section")}</h2>
      <VideoDownloadsList records={videos} />
    </>
  );
  const usagePercent = storage && storage.quota > 0 ? Math.min(100, Math.round((storage.usage / storage.quota) * 100)) : null;

  return (
    <>
    <DashboardShell active="user" sideNav={<UserAreaNav active="downloads" />}>
      <section className="work-area audiobook-area downloads-page">
        <div className="section-head audiobook-head">
          <div>
            <h1>{t("common:nav.downloads")}</h1>
            {isMobile && statsLabel && <p className="downloads-subtitle">{statsLabel}</p>}
          </div>
          {!isMobile && statsLabel && <span>{statsLabel}</span>}
        </div>

        {storage && (
          <section className="downloads-storage" aria-label={t("user:downloads.deviceStorage")}>
            <div className="downloads-storage-head">
              <span className="downloads-storage-label">
                <HardDrive size={16} aria-hidden="true" />
                {storage.quota > 0
                  ? t("user:downloads.usedOf", { used: formatBytes(storage.usage), quota: formatBytes(storage.quota) })
                  : t("user:downloads.used", { used: formatBytes(storage.usage) })}
              </span>
              {storage.persisted && (
                <span className="downloads-storage-persisted" title={t("user:downloads.protectedHint")}>
                  <ShieldCheck size={15} aria-hidden="true" /> {t("user:downloads.protected")}
                </span>
              )}
            </div>
            {usagePercent != null && (
              <span className="downloads-storage-track">
                <span style={{ width: `${usagePercent}%` }} />
              </span>
            )}
          </section>
        )}

        {allLoaded && !hasAny ? (
          <div className="empty-state library-empty">
            <DownloadCloud size={58} aria-hidden="true" />
            <h2>{t("user:downloads.emptyHeading")}</h2>
            <p className="muted">{t("user:downloads.empty")}</p>
          </div>
        ) : isMobile ? (
          <div>
            {documentsSection}
            {gamesSection}
            {videoSection}
            {downloads === null && <p className="management-empty">{t("user:downloads.loading")}</p>}
            {downloads && downloads.length > 0 && (
              <>
                <h2 className="downloads-section-title">{t("common:nav.audiobooks")}</h2>
                <div className="home-feed-list">
                  {downloads.map((book) => (
                    <FeedListItem
                      key={book.bookId}
                      item={audioRecordToFeedItem(book)}
                      hideDownload
                      onDelete={() => void remove(book.bookId)}
                      deleting={removing.includes(book.bookId)}
                    />
                  ))}
                </div>
              </>
            )}
            {ebookDownloads && ebookDownloads.length > 0 && (
              <>
                <h2 className="downloads-section-title">{t("common:nav.ebooks")}</h2>
                <div className="home-feed-list">
                  {ebookDownloads.map((book) => (
                    <FeedListItem
                      key={book.bookId}
                      item={ebookRecordToFeedItem(book)}
                      hideDownload
                      onRead={() => openReader(book)}
                      onDelete={() => void removeEbook(book.bookId)}
                      deleting={removingEbook.includes(book.bookId)}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <div>
          {documentsSection}
          {gamesSection}
          {videoSection}
          {downloads && downloads.length > 0 && <h2 className="downloads-section-title">{t("common:nav.audiobooks")}</h2>}
          <div className="audiobook-grid">
            {(downloads ?? []).map((book) => {
              const isRemoving = removing.includes(book.bookId);
              return (
                <article className="saved-audiobook-card" key={book.bookId}>
                  <Button variant="tile" className="audiobook-card" onClick={() => navigate(`/audiobooks/books/${book.bookId}`)}>
                    <div className="audiobook-cover" aria-hidden="true">
                      {book.coverUrl ? (
                        <img src={book.coverUrl} alt="" />
                      ) : (
                        <>
                          <BookOpen size={13} />
                          <strong>{book.title.slice(0, 2).toUpperCase()}</strong>
                        </>
                      )}
                    </div>
                    <div className="audiobook-card-body">
                      <strong>{book.title}</strong>
                      <span>{book.authors.length > 0 ? book.authors.join(", ") : t("user:feed.unknownAuthor")}</span>
                      <small>
                        {t("user:downloads.chapters", { count: book.files.length })} · {formatBytes(book.totalBytes)}
                        {book.state === "downloading" && ` · ${t("user:downloads.stateDownloading")}`}
                        {book.state === "failed" && ` · ${t("user:downloads.stateIncomplete")}`}
                      </small>
                    </div>
                  </Button>
                  <div className="downloads-card-actions">
                    <Button
                      variant="icon"
                      onClick={() => window.open(`/player/${book.bookId}`, "isputnik-player", "width=500,height=700,resizable=yes,scrollbars=yes")}
                      aria-label={t("common:home.playTitle", { title: book.title })}
                      title={t("common:home.play")}
                    >
                      <Play size={16} />
                    </Button>
                    <Button
                      variant="icon" danger
                      onClick={() => remove(book.bookId)}
                      disabled={isRemoving}
                      aria-label={t("user:downloads.removeFromDownloadsAria", { title: book.title })}
                      title={t("user:downloads.removeDownload")}
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                </article>
              );
            })}
            {downloads === null && <p className="management-empty">{t("user:downloads.loading")}</p>}
          </div>

          {ebookDownloads && ebookDownloads.length > 0 && (
            <>
              <h2 className="downloads-section-title">{t("common:nav.ebooks")}</h2>
              <div className="audiobook-grid">
                {(ebookDownloads ?? []).map((book) => {
                  const isRemoving = removingEbook.includes(book.bookId);
                  return (
                    <article className="saved-audiobook-card" key={book.bookId}>
                      <Button variant="tile" className="audiobook-card" onClick={() => navigate(`/ebooks/books/${book.bookId}`)}>
                        <div className="audiobook-cover" aria-hidden="true">
                          {book.coverUrl ? (
                            <img src={book.coverUrl} alt="" />
                          ) : (
                            <>
                              <BookOpen size={13} />
                              <strong>{book.title.slice(0, 2).toUpperCase()}</strong>
                            </>
                          )}
                        </div>
                        <div className="audiobook-card-body">
                          <strong>{book.title}</strong>
                          <span>{book.authors.length > 0 ? book.authors.join(", ") : t("user:feed.unknownAuthor")}</span>
                          <small>
                            EPUB · {formatBytes(book.totalBytes)}
                            {book.state === "downloading" && ` · ${t("user:downloads.stateDownloading")}`}
                            {book.state === "failed" && ` · ${t("user:downloads.stateIncomplete")}`}
                          </small>
                        </div>
                      </Button>
                      <div className="downloads-card-actions">
                        <Button
                          variant="icon"
                          onClick={() => void openReader(book)}
                          aria-label={t("common:home.readTitle", { title: book.title })}
                          title={t("common:home.read")}
                        >
                          <BookOpen size={16} />
                        </Button>
                        <Button
                          variant="icon" danger
                          onClick={() => removeEbook(book.bookId)}
                          disabled={isRemoving}
                          aria-label={t("user:downloads.removeFromDownloadsAria", { title: book.title })}
                          title={t("user:downloads.removeDownload")}
                        >
                          <Trash2 size={16} />
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
          </div>
        )}
      </section>
    </DashboardShell>

    {viewer && createPortal(
      <EbookReader
        bookId={viewer.bookId}
        documentId={viewer.docId}
        format={viewer.format}
        blob={viewer.blob}
        storageKey={`isputnik:epub-progress:${user.id}:${viewer.bookId}:${viewer.docId}`}
        initialProgress={viewer.initialProgress}
        title={viewer.title}
        author={viewer.author}
        coverUrl={viewer.coverUrl}
        onExit={() => setViewer(null)}
      />,
      document.body
    )}
    </>
  );
}
