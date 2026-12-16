import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { Bell, BookOpen, ChevronRight, DownloadCloud, HardDrive, Image as ImageIcon, Library, Loader2, Play, SlidersHorizontal, Sparkles } from "lucide-react";
import { ActivityFeedCard } from "../features/social/ActivityCard";
import { InboxRow, type InboxCard } from "../features/social/InboxRow";
import { api } from "../api";
import { DashboardShell } from "../app/DashboardShell";
import { followRoute, FOR_YOU_PATH, galleryPersonHref, galleryRecentHref, navigate } from "../router";
import { MessageBox } from "../shared/MessageBox";
import { WhatsNewNote } from "../features/home/WhatsNewNote";
import { Modal } from "../shared/Modal";
import { SelectField } from "../shared/SelectField";
import { Button } from "../shared/Button";
import { authorLine, audioRecordToFeedItem, ebookRecordToFeedItem, fetchFeed, saveFeedItemOffline, type FeedItem } from "../features/library/feed";
import { batchDayLabel, fetchDailyQuote, fetchHomeFeed, fetchRecentlyAddedPhotos, localDate, storeQuoteCategory, storeQuotePrefs, storedQuotePrefs, tightMemoryGroups, toActivityItem, type ActivityCard, type AddedBatchCard, type ForYouRow, type HomeCard, type MemoryCard, type PhotosAddedCard, type QuoteCard, type QuotePrefs, type SeriesNextCard } from "../features/home/feed";
import { DeliveryRow, type DeliveryCard } from "../features/social/DeliveryRow";
import { SharedPersonRow, type SharedPersonCard } from "../features/social/SharedPersonRow";
import { FeedListItem, FeedListItemSkeleton } from "../features/library/FeedListItem";
import { DEFAULT_COVERS } from "../features/audiobooks/covers";
import { useIsMobile } from "../shared/useIsMobile";
import { useOnlineStatus } from "../pwa/useOnlineStatus";
import { getDownloadedEpubBlob, getEbookDownload, listDownloads, listEbookDownloads, type DownloadRecord, type EbookDownloadRecord } from "../offline/downloads";
import { isFoliateFormat } from "../shared/utils";
import type { AudiobookBookDetail, ReadingProgress } from "../features/audiobooks/types";
import type { GalleryAsset, GalleryMemories } from "../features/gallery/types";
import { useSession } from "../app/SessionContext";
import { useInboxSummary } from "../features/social/useInboxSummary";
import { usesTopLayout } from "../app/layoutChoice";
import { OrbitHome } from "../features/home/OrbitHome";
import { useGamesStoredOffline } from "../features/games/gamesOffline";
import { OfflineGamesLink } from "../features/games/OfflineGamesLink";
import { GameInviteNote } from "../features/games/GameInviteNote";
import { useSections } from "../app/sections";

// The ebook reader and the photo viewer open from Home's cards, but most visits
// open neither, and Home is the one page loaded with the app itself: imported
// here statically they were part of the script every page waits for. They load
// when Home has drawn and the browser is idle, or at once when a book or photo is
// opened first. Offline reading is unaffected: the Downloads page, the book page
// and the catalog import the reader statically, so its code is still precached.
const loadLightbox = () => import("../features/gallery/GalleryLightbox");
const loadReader = () => import("../features/audiobooks/reader/EbookReader");
const GalleryLightbox = lazy(() => loadLightbox().then((m) => ({ default: m.GalleryLightbox })));
const EbookReader = lazy(() => loadReader().then((m) => ({ default: m.EbookReader })));

// The resume hero — the single most-recent in-progress book, pinned above the
// feed on every screen size (it grew up on mobile; desktop adopted it in the
// feed revamp). Tapping the main area resumes; the side column carries the
// save-for-offline button (phones, where offline matters) and the play/read
// action.
function ResumeHero({ item, onRead, downloaded, onDownloaded, onDownload, onToast, mobile, moreCount }: {
  item: FeedItem;
  onRead: (item: FeedItem) => Promise<void>;
  downloaded: boolean;
  onDownloaded: (id: string) => void;
  onDownload: (info: { title: string; progress: number } | null) => void;
  onToast: (message: string) => void;
  mobile: boolean;
  moreCount: number;
}) {
  const { t } = useTranslation();
  const isEbook = item.kind === "ebook";
  const percent = Math.round((item.percentComplete ?? 0) * 100);
  const [opening, setOpening] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const resume = () => {
    if (isEbook) {
      setOpening(true);
      void onRead(item).finally(() => setOpening(false));
    } else if (mobile) {
      // Phones / the installed app: the player takes over the screen.
      navigate(`/player/${item.id}`);
    } else {
      // Desktop opens the player in its own small window, the same way the
      // catalog, bookmarks and collections do — the page you're on stays put.
      window.open(`/player/${item.id}`, "isputnik-player", "width=500,height=700,resizable=yes,scrollbars=yes");
    }
  };

  const saveOffline = async () => {
    if (downloading) return;
    setDownloading(true);
    onDownload({ title: item.title, progress: 0 });
    try {
      await saveFeedItemOffline(item, (fraction) => onDownload({ title: item.title, progress: fraction }));
      onDownloaded(item.id);
      onToast(t("home.savedOffline"));
    } catch {
      onToast(t("home.downloadFailed"));
    } finally {
      onDownload(null);
      setDownloading(false);
    }
  };

  return (
    <section className="home-resume" aria-label={t("home.resumeAria")}>
      <div className="home-resume-card">
        <Button variant="bare" className="home-resume-main" onClick={resume} disabled={opening} aria-label={t("home.resume", { title: item.title })}>
          <span className="home-resume-cover">
            <img src={item.coverUrl ?? DEFAULT_COVERS[item.kind]} alt="" />
          </span>
          <span className="home-resume-body">
            <span className="home-resume-eyebrow">{isEbook ? t("home.continueReading") : t("home.continueListening")}</span>
            <strong className="home-resume-title">{item.title}</strong>
            <small className="home-resume-author">{authorLine(item)}</small>
            {percent > 0 && (
              <span className="home-resume-progress">
                <span className="home-resume-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
                <span className="home-resume-pct">{percent}%</span>
              </span>
            )}
          </span>
        </Button>
        <div className="home-resume-side">
          {mobile && (downloaded ? (
            <Button
              variant="bare"
              className="home-resume-dl is-saved"
              onClick={() => navigate("/downloads")}
              title={t("home.savedOffline")}
              aria-label={t("home.availableOffline")}
            >
              <HardDrive size={16} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              variant="bare"
              className="home-resume-dl"
              onClick={saveOffline}
              disabled={downloading}
              title={downloading ? t("home.downloading") : t("home.saveForOffline")}
              aria-label={downloading ? t("home.downloading") : t("home.saveForOffline")}
            >
              {downloading
                ? <Loader2 size={16} className="home-feed-spin" aria-hidden="true" />
                : <DownloadCloud size={16} aria-hidden="true" />}
            </Button>
          ))}
          <Button
            variant="bare"
            className="home-resume-action"
            onClick={resume}
            disabled={opening}
            aria-label={isEbook ? t("home.readTitle", { title: item.title }) : t("home.playTitle", { title: item.title })}
            title={isEbook ? t("home.read") : t("home.play")}
          >
            {isEbook && opening
              ? <Loader2 size={22} className="home-feed-spin" />
              : isEbook
                ? <BookOpen size={22} />
                : <Play size={22} fill="currentColor" />}
          </Button>
        </div>
      </div>
      {moreCount > 0 && (
        <a className="home-resume-more" href="/continue" onClick={(event) => followRoute(event, "/continue")}>
          <span>{t("home.moreInProgress", { count: moreCount })}</span>
          <ChevronRight size={15} aria-hidden="true" />
        </a>
      )}
    </section>
  );
}

// Which set the home's photo viewer is paging: the day the memory card stands
// for, or the arrivals the "New photos" card counted (with the window it used,
// so a re-fetch after an edit asks for exactly the same set).
type PhotoSource = { kind: "memory" } | { kind: "added"; days: number };

// ── Feed cards ───────────────────────────────────────────────────────────────
// Every card renders on the shared .home-card chrome; each type brings its own
// body. The server owns the order — the client never re-sorts.

function MemoryFeedCard({ card, onOpen }: { card: MemoryCard; onOpen: (year: number, itemId: string) => void }) {
  const { t } = useTranslation();
  const title = card.precision === "near" ? t("home.aroundThisDay") : t("home.onThisDay");
  // The server picked the strip for variety — one photo per year, people
  // preferred. Each photo jumps straight to itself in the viewer.
  const photos = card.strip.map(({ item, year }) => ({ item, year }));
  const yearSpan = card.years.length === 1
    ? String(card.years[0])
    : `${card.years[card.years.length - 1]} – ${card.years[0]}`;
  return (
    <section className="home-card home-card-memory" aria-label={title}>
      <header className="home-card-head">
        <span className="home-card-who"><strong>{title}</strong> · {yearSpan}</span>
        <a className="home-card-link" href="/gallery/memories" onClick={(event) => followRoute(event, "/gallery/memories")}>
          <span>{t("common.viewAll")}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </a>
      </header>
      <div className={`home-memory-strip is-count-${Math.min(photos.length, 3)}`}>
        {photos.map(({ item, year }) => (
          <Button
            variant="tile"
            key={item.id}
            className="home-memory-photo"
            onClick={() => onOpen(year, item.id)}
            aria-label={t("home.photosFromYear", { year })}
          >
            {item.coverUrl
              ? <img src={item.coverUrl} alt="" loading="lazy" />
              : <span className="home-memory-fallback"><ImageIcon size={24} aria-hidden="true" /></span>}
            <em>{year}</em>
          </Button>
        ))}
      </div>
      <p className="home-card-sub">
        {t("home.memorySub", { count: card.totalCount })}
      </p>
    </section>
  );
}

// "New photos": everything the gallery took in over the past week, as one card
// with a strip — the server leaves it out entirely when nothing arrived, so the
// front page never carries an empty shortcut to the gallery.
function PhotosAddedFeedCard({ card, onOpen }: { card: PhotosAddedCard; onOpen: (itemId: string) => void }) {
  const { t } = useTranslation();
  const timelineHref = galleryRecentHref();
  return (
    <section className="home-card home-card-photos" aria-label={t("home.photosAdded")}>
      <header className="home-card-head">
        <span className="home-card-who">
          <strong>{t("home.photosAdded")}</strong> · {t("home.photosAddedWindow", { count: card.days })}
        </span>
        <a className="home-card-link" href={timelineHref} onClick={(event) => followRoute(event, timelineHref)}>
          <span>{t("common.viewAll")}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </a>
      </header>
      <div className={`home-memory-strip is-count-${Math.min(card.strip.length, 3)}`}>
        {card.strip.map((item) => (
          <Button
            variant="tile"
            key={item.id}
            className="home-memory-photo"
            onClick={() => onOpen(item.id)}
            aria-label={t("home.openPhoto", { title: item.title })}
          >
            {item.coverUrl
              ? <img src={item.coverUrl} alt="" loading="lazy" />
              : <span className="home-memory-fallback"><ImageIcon size={24} aria-hidden="true" /></span>}
          </Button>
        ))}
      </div>
      <p className="home-card-sub">{t("home.photosAddedSub", { count: card.count })}</p>
    </section>
  );
}

function BatchFeedCard({ card }: { card: AddedBatchCard }) {
  const { t } = useTranslation();
  const more = card.count - card.coverUrls.length;
  return (
    <a className="home-card home-card-batch" href="/recent" onClick={(event) => followRoute(event, "/recent")}>
      <header className="home-card-head">
        <span className="home-card-who">
          {t("home.batchJoined", { count: card.count, day: batchDayLabel(card.day) })}
        </span>
      </header>
      <div className="home-batch-fan">
        {card.coverUrls.map((url) => (
          <span key={url} className="home-batch-cover"><img src={url} alt="" loading="lazy" /></span>
        ))}
        {card.coverUrls.length === 0 && (
          <span className="home-batch-cover home-batch-cover-empty"><Library size={22} aria-hidden="true" /></span>
        )}
        <span className="home-batch-more">{more > 0 ? t("home.plusMore", { count: more }) : t("common.browse")} <ChevronRight size={15} aria-hidden="true" /></span>
      </div>
    </a>
  );
}

function SeriesNextFeedCard({ card }: { card: SeriesNextCard }) {
  const { t } = useTranslation();
  return (
    <a className="home-card home-card-suggest" href={card.item.href} onClick={(event) => followRoute(event, card.item.href)}>
      <span className="home-suggest-cover">
        {card.item.coverUrl
          ? <img src={card.item.coverUrl} alt="" loading="lazy" />
          : <span className="home-memory-fallback"><Sparkles size={22} aria-hidden="true" /></span>}
      </span>
      <span className="home-suggest-copy">
        <small className="home-suggest-why">
          <Trans i18nKey="home.youFinished" values={{ title: card.finishedTitle }} components={{ bold: <strong /> }} />
        </small>
        <strong className="home-suggest-title">{t("home.onShelf", { title: card.item.title })}</strong>
        <small className="home-suggest-series">{t("home.nextInSeries", { series: card.seriesName })}</small>
      </span>
    </a>
  );
}

// Quote of the day. The server already picked one honouring the stored category,
// so this only has to redraw when the viewer switches — one small request that
// swaps the quote, rather than reloading the whole front page.
function QuoteFeedCard({ card }: { card: QuoteCard }) {
  const { t } = useTranslation();
  const [quote, setQuote] = useState<QuoteCard>(card);
  const [busy, setBusy] = useState(false);
  const [tuning, setTuning] = useState(false);
  const active = quote.category ?? "";

  const reload = async (category: string, prefs?: QuotePrefs) => {
    setBusy(true);
    try {
      const { quote: next } = await fetchDailyQuote(category, prefs);
      if (next) setQuote(next);
    } catch {
      // Keep showing the quote already on screen.
    } finally {
      setBusy(false);
    }
  };

  const choose = (category: string) => {
    if (category === active) return;
    storeQuoteCategory(category);
    void reload(category);
  };

  // Changing what you like starts the card over on "All": the chip you were
  // standing on may not be among your categories any more.
  const savePrefs = (prefs: QuotePrefs) => {
    storeQuotePrefs(prefs);
    storeQuoteCategory("");
    setTuning(false);
    void reload("", prefs);
  };

  const byline = [quote.attribution, quote.source].filter(Boolean).join(" · ");

  return (
    <div className={`home-card home-card-quote${busy ? " is-busy" : ""}`}>
      <div className="home-quote-head">
        <small className="home-quote-eyebrow">
          {quote.yearsAgo === null
            ? t("home.quoteOfTheDay")
            : t("home.quoteYearsAgoToday", { count: quote.yearsAgo })}
        </small>
        {/* Only worth offering once there is something to choose between. */}
        {quote.allCategories.length > 0 && (
          <Button
            variant="icon"
            className="home-quote-tune"
            onClick={() => setTuning(true)}
            aria-label={t("home.quotePrefsTitle")}
            title={t("home.quotePrefsTitle")}
          >
            <SlidersHorizontal size={15} />
          </Button>
        )}
      </div>
      <blockquote className="home-quote-text">{quote.text}</blockquote>
      {byline && <p className="home-quote-byline" title={byline}>{byline}</p>}
      {quote.categories.length > 0 && (
        <div className="home-quote-categories" role="group" aria-label={t("home.quoteCategoryLabel")}>
          <Button
            variant="chip"
            className={`home-quote-category${active === "" ? " is-active" : ""}`}
            aria-pressed={active === ""}
            onClick={() => void choose("")}
          >
            {t("home.quoteAllCategories")}
          </Button>
          {quote.categories.map((category) => (
            <Button
              variant="chip"
              key={category}
              className={`home-quote-category${active === category ? " is-active" : ""}`}
              aria-pressed={active === category}
              onClick={() => void choose(category)}
            >
              {category}
            </Button>
          ))}
        </div>
      )}

      {tuning && (
        <QuotePrefsModal
          allCategories={quote.allCategories}
          onSave={savePrefs}
          onClose={() => setTuning(false)}
        />
      )}
    </div>
  );
}

// What this viewer wants from the daily card: which language, and which
// categories. Kept in the browser rather than the database — it is a per-viewer
// convenience like the chip choice, and losing it just means the card goes back
// to the whole library in whatever language the app is being read in.
function QuotePrefsModal({
  allCategories,
  onSave,
  onClose
}: {
  allCategories: string[];
  onSave: (prefs: QuotePrefs) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [prefs, setPrefs] = useState<QuotePrefs>(storedQuotePrefs);

  const toggle = (category: string) => {
    setPrefs((current) => ({
      ...current,
      categories: current.categories.includes(category)
        ? current.categories.filter((name) => name !== category)
        : [...current.categories, category]
    }));
  };

  return (
    <Modal
      variant="card"
      title={t("home.quotePrefsTitle")}
      onClose={onClose}
      onSubmit={(event) => { event.preventDefault(); onSave(prefs); }}
    >
      <div className="quote-prefs">
        <SelectField
          label={t("home.quotePrefsLanguage")}
          value={prefs.language}
          onChange={(value) => setPrefs((current) => ({ ...current, language: value }))}
          options={[
            // "" follows the app's own language, which is what most people want
            // and what the card did before this dialog existed.
            { value: "", label: t("home.quotePrefsLanguageAuto") },
            { value: "en", label: "English" },
            { value: "ru", label: "Русский" }
          ]}
        />

        {/* Not a .field: that class styles its inputs as full-width 46px text
            boxes, which turns a checkbox into a giant square and squeezes its
            label into a one-character column. */}
        <div className="quote-prefs-group">
          <span className="quote-prefs-label">{t("home.quotePrefsCategories")}</span>
          <p className="muted quote-prefs-hint">{t("home.quotePrefsCategoriesHint")}</p>
          <div className="quote-prefs-categories">
            {allCategories.map((category) => (
              <label className="quote-prefs-category" key={category} title={category}>
                <input
                  type="checkbox"
                  checked={prefs.categories.includes(category)}
                  onChange={() => toggle(category)}
                />
                <span>{category}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit">{t("home.quotePrefsSave")}</Button>
        </div>
      </div>
    </Modal>
  );
}

function FeedCardSkeleton() {
  return (
    <div className="home-card is-skeleton" aria-hidden="true">
      <div className="home-skeleton-line" style={{ width: "40%" }} />
      <div className="home-skeleton-line" style={{ width: "88%", height: 56, marginTop: 12 }} />
    </div>
  );
}

// Offline home rows (phones with no connection): downloaded books as a list.
function OfflineRow({ id, title, items, downloadedIds, onRead, onToast }: {
  id: string;
  title: string;
  items: FeedItem[] | null;
  downloadedIds: Set<string>;
  onRead?: (item: FeedItem) => Promise<void>;
  onToast?: (message: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="home-section" aria-labelledby={id}>
      <div className="home-section-title">
        <h2 id={id}>{title}</h2>
        <a href="/downloads" onClick={(event) => followRoute(event, "/downloads")}>
          <span>{t("common.viewAll")}</span>
          <ChevronRight size={18} aria-hidden="true" />
        </a>
      </div>
      <div className="home-feed-list">
        {items === null
          ? Array.from({ length: 5 }).map((_, index) => <FeedListItemSkeleton key={index} />)
          : items.map((item) => (
            <FeedListItem
              key={`${item.kind}-${item.id}`}
              item={item}
              progress={false}
              downloaded={downloadedIds.has(item.id)}
              onRead={onRead}
              onToast={onToast}
            />
          ))}
      </div>
    </section>
  );
}

/** Offline home: the games, when they are stored on this device. */
function OfflineGames() {
  const { t } = useTranslation();
  return (
    <section className="home-section" aria-labelledby="home-offline-games">
      <div className="home-section-title">
        <h2 id="home-offline-games">{t("nav.games")}</h2>
      </div>
      <OfflineGamesLink />
    </section>
  );
}

interface ViewerState {
  bookId: string;
  docId: string;
  format: string;
  url?: string;
  title: string;
  author: string;
  coverUrl: string | null;
  blob?: Blob | null;
  initialProgress: ReadingProgress | null;
}

export function HomePage() {
  const { user } = useSession();
  const { t } = useTranslation();

  // Fetch the photo viewer and the reader once Home has drawn and the browser is
  // idle, so the first open is instant without either holding up the page.
  useEffect(() => {
    const prefetch = () => {
      void loadLightbox();
      void loadReader();
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(prefetch, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(prefetch, 2000);
    return () => window.clearTimeout(timer);
  }, []);
  const [cards, setCards] = useState<HomeCard[] | null>(null);
  const [heroItem, setHeroItem] = useState<FeedItem | null>(null);
  const [inProgressTotal, setInProgressTotal] = useState(0);
  // The photo viewer opened from a gallery card: the FULL set that card stands
  // for — every photo of the day for "On this day", the whole week's arrivals
  // for "New photos" — plus the item currently shown. Either card carries only
  // a few covers, so opening the viewer re-fetches the complete set, and the
  // source remembers which one to re-fetch after an edit.
  const [photoLightbox, setPhotoLightbox] = useState<
    { items: GalleryAsset[]; index: number; source: PhotoSource } | null
  >(null);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [busySent, setBusySent] = useState<string | null>(null);
  // The first few things waiting on this person, and how many there are in all.
  const [waiting, setWaiting] = useState<ForYouRow[]>([]);
  const [waitingTotal, setWaitingTotal] = useState(0);

  // After a row is decided, ask the server for the strip again rather than
  // dropping the row locally: the next thing waiting moves up into its place,
  // and the "See all" count stays honest. The ranked feed underneath is left
  // as it is — reshuffling it under the reader is what the sticky rows avoid.
  const refreshWaiting = useCallback(async () => {
    try {
      const payload = await fetchHomeFeed();
      setWaiting(payload.waiting);
      setWaitingTotal(payload.waitingTotal);
    } catch {
      // The row already left the server's list; the next visit shows the rest.
    }
  }, []);
  const [error, setError] = useState("");
  const isMobile = useIsMobile();
  const online = useOnlineStatus();
  const unseen = useInboxSummary();
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set());
  const [downloads, setDownloads] = useState<DownloadRecord[] | null>(null);
  const [ebookDownloads, setEbookDownloads] = useState<EbookDownloadRecord[] | null>(null);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeDownload, setActiveDownload] = useState<{ title: string; progress: number } | null>(null);

  const showToast = useCallback((message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(null), 2500);
  }, []);

  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  const handleDownloaded = useCallback((id: string) => {
    setDownloadedIds((prev) => new Set([...prev, id]));
  }, []);

  // Open the "On this day" viewer on the clicked photo. The card carries a few
  // covers, so load the full set (all photos, every year) and flatten it the
  // same way the gallery does — newest year first, chronological within a
  // year — so Next flows across the whole day. We land on the exact photo that
  // was tapped (several strip photos can share a year, so the year alone isn't
  // enough), falling back to the first photo of that year, then to the
  // Memories page on failure.
  const openMemory = useCallback(async (year: number, itemId?: string) => {
    if (memoryLoading) return;
    setMemoryLoading(true);
    void loadLightbox();
    try {
      const full = await api<GalleryMemories>(`/api/library/gallery/memories?date=${localDate()}&perYear=200`);
      // Same tightness the card applied, so the viewer pages through exactly
      // the day the card advertises — not near-days it deliberately left out.
      const groups = full.precision === "month" ? [] : tightMemoryGroups(full.groups);
      const items = groups.flatMap((group) => group.items);
      if (items.length === 0) { navigate("/gallery/memories"); return; }
      let start = itemId ? items.findIndex((item) => item.id === itemId) : -1;
      if (start < 0) {
        start = 0;
        for (const group of groups) {
          if (group.year === year) break;
          start += group.items.length;
        }
      }
      setPhotoLightbox({ items, index: Math.min(start, items.length - 1), source: { kind: "memory" } });
    } catch {
      navigate("/gallery/memories");
    } finally {
      setMemoryLoading(false);
    }
  }, [memoryLoading]);

  // Open the "New photos" viewer on the clicked photo. Same shape as the memory
  // opener: the card carries four covers, the viewer pages the whole week the
  // card counted, and a failure just lands in the gallery sorted by arrival.
  const openRecentPhoto = useCallback(async (itemId: string, days: number) => {
    if (memoryLoading) return;
    setMemoryLoading(true);
    void loadLightbox();
    try {
      const items = await fetchRecentlyAddedPhotos(days);
      if (items.length === 0) { navigate(galleryRecentHref()); return; }
      const start = Math.max(0, items.findIndex((item) => item.id === itemId));
      setPhotoLightbox({ items, index: start, source: { kind: "added", days } });
    } catch {
      navigate(galleryRecentHref());
    } finally {
      setMemoryLoading(false);
    }
  }, [memoryLoading]);

  // After the viewer changes something (a rotate, an edit, a delete), re-fetch
  // the day and find the photo we were on again — or the one that took its
  // place when it was the one deleted. The same job refreshView does on the
  // gallery pages. An edit that moves the photo off this day (a corrected
  // date) keeps it on screen where it was until the viewer closes, so
  // reviewing a memory never snatches the photo away mid-edit.
  const refreshPhotoLightbox = useCallback(async (source: PhotoSource, deletedId?: string) => {
    try {
      let items: GalleryAsset[];
      if (source.kind === "added") {
        items = await fetchRecentlyAddedPhotos(source.days);
      } else {
        const full = await api<GalleryMemories>(`/api/library/gallery/memories?date=${localDate()}&perYear=200`);
        const groups = full.precision === "month" ? [] : tightMemoryGroups(full.groups);
        items = groups.flatMap((group) => group.items);
      }
      setPhotoLightbox((current) => {
        if (!current) return current;
        const currentItem = current.items[current.index];
        if (currentItem && currentItem.id !== deletedId && !items.some((item) => item.id === currentItem.id)) {
          items = [...items.slice(0, current.index), currentItem, ...items.slice(current.index)];
        }
        if (items.length === 0) return null;
        const currentId = currentItem?.id;
        const found = items.findIndex((item) => item.id === currentId);
        const index = found >= 0 ? found : Math.min(current.index, items.length - 1);
        return { items, index, source: current.source };
      });
    } catch {
      // Keep showing what we have; the next open refetches anyway.
    }
  }, []);

  // Open an ebook in the inline reader. Works offline: the epub document id comes
  // from the live detail when the server is reachable, else from the saved
  // download record, and the file loads from the offline blob when present.
  const handleRead = useCallback(async (item: FeedItem) => {
    void loadReader();
    const offlineRecord = await getEbookDownload(item.id).catch(() => null);
    let docId: string | null = offlineRecord?.documentId ?? null;
    let format: string = offlineRecord?.format ?? "epub";
    let networkUrl: string | null = null;
    try {
      const { book } = await api<{ book: AudiobookBookDetail }>(`/api/library/books/${item.id}`);
      const doc = book.documents.find((d) => isFoliateFormat(d.format)) ?? book.documents[0] ?? null;
      if (doc) { docId = doc.id; networkUrl = doc.url; format = doc.format; }
    } catch {
      // Server unreachable — fall back to the offline record's document id below.
    }
    if (!docId) { navigate(`/ebooks/books/${item.id}`); return; }

    const offlineBlob = await getDownloadedEpubBlob(item.id, docId).catch(() => null);
    if (!offlineBlob && !networkUrl) { showToast(t("home.notAvailableOffline")); return; }

    const progressData = await api<{ progress: ReadingProgress | null }>(
      `/api/library/books/${item.id}/reading-progress?documentId=${encodeURIComponent(docId)}`
    ).catch(() => ({ progress: null }));

    setViewer({
      bookId: item.id,
      docId,
      format,
      url: networkUrl ?? undefined,
      title: item.title,
      author: item.authors.join(", "),
      coverUrl: item.coverUrl,
      blob: offlineBlob,
      initialProgress: progressData.progress
    });
  }, [showToast, t]);

  // Local (IndexedDB) download records — both the id set used to flag rows as
  // saved, and the full records that drive the offline home when disconnected.
  useEffect(() => {
    if (!isMobile) return;
    let alive = true;
    Promise.allSettled([listDownloads(), listEbookDownloads()]).then(([audio, ebooks]) => {
      if (!alive) return;
      const audioList = audio.status === "fulfilled" ? audio.value : [];
      const ebookList = ebooks.status === "fulfilled" ? ebooks.value : [];
      setDownloads(audioList);
      setEbookDownloads(ebookList);
      setDownloadedIds(new Set([...audioList, ...ebookList].map((d) => d.bookId)));
    });
    return () => { alive = false; };
  }, [isMobile]);

  // Above the phone breakpoint with the top layout, OrbitHome draws Home and asks
  // for its own Continue row; the hero below is the other layouts'.
  const orbit = usesTopLayout() && !isMobile;

  // The feed lives on the server. Skip it while offline (the offline home
  // renders downloaded books instead) and refetch when the connection returns.
  useEffect(() => {
    if (!online) return;
    let alive = true;

    fetchHomeFeed()
      .then((payload) => {
        if (!alive) return;
        setCards(payload.cards);
        setWaiting(payload.waiting);
        setWaitingTotal(payload.waitingTotal);
      })
      .catch((reason) => {
        if (!alive) return;
        setCards([]);
        setError(reason instanceof Error ? reason.message : t("home.loadFailed"));
      });

    // The hero is the top of the Continue feed; the total feeds the "more in
    // progress" link under it. Orbit asks for the row itself, so not twice.
    if (!orbit) {
      fetchFeed("continue", 1)
        .then((payload) => {
          if (!alive) return;
          setHeroItem(payload.items[0] ?? null);
          setInProgressTotal(payload.total);
        })
        .catch(() => undefined);
    }

    return () => { alive = false; };
  }, [online, orbit, t]);

  // Deciding a sticky card right on the front page: Like writes to Likes (the
  // same list as everywhere else), Not now sets it aside. Either way the card
  // leaves the feed; a failure leaves it standing with a toast.
  const actOnSent = useCallback(async (card: InboxCard, action: "save" | "dismiss") => {
    setBusySent(card.id);
    try {
      await api(`/api/social/recommendations/${card.id}/${action}`, { method: "POST" });
      setWaiting((prev) => prev.filter((row) => row.id !== card.id));
      setWaitingTotal((prev) => Math.max(0, prev - 1));
      await refreshWaiting();
      if (action === "save") showToast(t("home.addedToLikes"));
    } catch {
      showToast(action === "save" ? t("home.likeFailed") : t("home.dismissFailed"));
    } finally {
      setBusySent(null);
    }
  }, [showToast, t, refreshWaiting]);

  // "Not now" on a delivery row: off the list until more photos arrive in it.
  const dismissDelivery = useCallback(async (card: DeliveryCard) => {
    setBusySent(card.id);
    try {
      await api("/api/for-you/deliveries/dismiss", { method: "POST", body: JSON.stringify({ libraryId: card.libraryId, folder: card.folder }) });
      setWaiting((prev) => prev.filter((row) => row.id !== card.id));
      setWaitingTotal((prev) => Math.max(0, prev - 1));
      await refreshWaiting();
    } catch {
      showToast(t("home.dismissFailed"));
    } finally {
      setBusySent(null);
    }
  }, [showToast, t, refreshWaiting]);

  // "See photos" / "Not now" on new photos of a shared person: either way what
  // arrived is no longer new; See photos then opens them, even if clearing failed.
  const clearPerson = useCallback(async (card: SharedPersonCard, open: boolean) => {
    setBusySent(card.id);
    try {
      await api("/api/for-you/people/clear", { method: "POST", body: JSON.stringify({ personId: card.personId }) });
      if (!open) {
        setWaiting((prev) => prev.filter((row) => row.id !== card.id));
        setWaitingTotal((prev) => Math.max(0, prev - 1));
        await refreshWaiting();
      }
    } catch {
      if (!open) showToast(t("home.dismissFailed"));
    } finally {
      setBusySent(null);
      if (open) navigate(galleryPersonHref(card.personId));
    }
  }, [showToast, t, refreshWaiting]);

  // When offline on a phone, the home becomes a browser for downloaded books
  // (the server feed is unreachable).
  const offlineMode = isMobile && !online;
  const sections = useSections();
  const gamesStored = useGamesStoredOffline();
  const offlineGames = sections.games && gamesStored;

  const rankedCards = cards ?? [];

  const offlineLoaded = downloads !== null && ebookDownloads !== null;
  const offlineAudioItems = downloads ? downloads.map(audioRecordToFeedItem) : null;
  const offlineEbookItems = ebookDownloads ? ebookDownloads.map(ebookRecordToFeedItem) : null;
  const offlineBooks = (offlineAudioItems?.length ?? 0) + (offlineEbookItems?.length ?? 0);
  const offlineEmpty = offlineLoaded && offlineBooks === 0 && !offlineGames;

  const renderCard = (card: HomeCard) => {
    switch (card.type) {
      case "memory":
        return <MemoryFeedCard key="memory" card={card} onOpen={(year, itemId) => void openMemory(year, itemId)} />;
      case "photos_added":
        return <PhotosAddedFeedCard key="photos" card={card} onOpen={(itemId) => void openRecentPhoto(itemId, card.days)} />;
      case "added_batch":
        return <BatchFeedCard key={`batch-${card.day}`} card={card} />;
      case "series_next":
        return <SeriesNextFeedCard key={`series-${card.item.id}`} card={card} />;
      case "quote":
        return <QuoteFeedCard key="quote" card={card} />;
      default:
        return <ActivityFeedCard key={card.id} item={toActivityItem(card as ActivityCard)} />;
    }
  };

  // What is waiting on you outranks everything time-ranked: the first few rows of
  // For you, decided right here, and a link to the rest (docs/for-you-plan.md).
  const waitingList = waiting.length > 0 && (
    <ul className="inbox-list home-feed-sent">
      {waiting.map((row) => row.kind === "delivery"
        ? <DeliveryRow key={row.id} card={row} busy={busySent === row.id} onDismiss={dismissDelivery} />
        : row.kind === "person"
          ? <SharedPersonRow key={row.id} card={row} busy={busySent === row.id} onClear={clearPerson} />
          : <InboxRow key={row.id} card={row} busy={busySent === row.id} onAct={actOnSent} />)}
      {waitingTotal > waiting.length && (
        <li className="home-feed-seeall">
          <a href={FOR_YOU_PATH} onClick={(event) => followRoute(event, FOR_YOU_PATH)}>
            {t("home.seeAllWaiting", { count: waitingTotal })} <ChevronRight size={15} aria-hidden="true" />
          </a>
        </li>
      )}
    </ul>
  );

  return (
    <>
    <DashboardShell active="home">
      {orbit ? (
        <OrbitHome
          displayName={user.displayName}
          cards={cards}
          waiting={waitingList}
          notice={
            <>
              {error && <MessageBox tone="error" title={t("home.loadTitle")}>{error}</MessageBox>}
              <GameInviteNote />
              <WhatsNewNote />
            </>
          }
          renderCard={renderCard}
          onRead={handleRead}
          onOpenMemory={(year, itemId) => void openMemory(year, itemId)}
          onOpenRecentPhoto={(itemId, days) => void openRecentPhoto(itemId, days)}
        />
      ) : (
      <section className="home-page" aria-label="Home">
        {isMobile ? (
          // Phones: a greeting beside a small mark, and on the right whichever
          // of two things matters now — "Offline" when the connection is gone
          // (the page has become a downloads browser), otherwise a For you
          // button that says when something is waiting. "Online" is the normal
          // state and not worth the space.
          <header className="home-header home-header-mobile">
            <div className="home-brand">
              <img
                className="home-brand-mark"
                src="/Assets/brand/isputnik-app-icon.svg"
                alt=""
                width={30}
                height={30}
              />
              <span className="home-brand-copy">
                <strong>{t("home.greeting", { name: user.displayName.split(" ")[0] || user.displayName })}</strong>
                <small>iSputnik</small>
              </span>
            </div>
            {online ? (
              <a
                className="home-header-foryou"
                href={FOR_YOU_PATH}
                onClick={(event) => followRoute(event, FOR_YOU_PATH)}
                aria-label={t("nav.forYou")}
                title={t("nav.forYou")}
              >
                <Bell size={19} aria-hidden="true" />
                {unseen > 0 && <span className="home-header-foryou-count">{unseen}</span>}
              </a>
            ) : (
              <span className="home-net is-offline" role="status" aria-live="polite">
                <span className="home-net-dot" aria-hidden="true" />
                {t("common.offline")}
              </span>
            )}
          </header>
        ) : (
          <header className="home-header">
            <div className="home-heading">
              <h1>{t("home.welcome", { name: user.displayName })}</h1>
              <p>{t("home.subtitle")}</p>
            </div>
          </header>
        )}

        {error && !offlineMode && <MessageBox tone="error" title={t("home.loadTitle")}>{error}</MessageBox>}
        {!offlineMode && <GameInviteNote />}
        {!offlineMode && <WhatsNewNote />}

        {offlineMode ? (
          <div className="home-content">
            {!offlineLoaded ? (
              <OfflineRow id="home-offline-title" title={t("home.downloadedTitle")} items={null} downloadedIds={downloadedIds} />
            ) : offlineEmpty ? (
              <div className="empty-state home-offline-empty">
                <DownloadCloud size={52} aria-hidden="true" />
                <h2>{t("home.nothingSaved")}</h2>
                <p className="muted">{t("home.offlineEmptyBody")}</p>
              </div>
            ) : (
              <>
                {offlineGames && <OfflineGames />}
                {offlineAudioItems && offlineAudioItems.length > 0 && (
                  <OfflineRow
                    id="home-offline-audio"
                    title={t("nav.audiobooks")}
                    items={offlineAudioItems}
                    downloadedIds={downloadedIds}
                    onToast={showToast}
                  />
                )}
                {offlineEbookItems && offlineEbookItems.length > 0 && (
                  <OfflineRow
                    id="home-offline-ebooks"
                    title={t("nav.ebooks")}
                    items={offlineEbookItems}
                    downloadedIds={downloadedIds}
                    onRead={handleRead}
                    onToast={showToast}
                  />
                )}
              </>
            )}
          </div>
        ) : (
          <div className="home-content">
            {heroItem && (
              <ResumeHero
                item={heroItem}
                onRead={handleRead}
                downloaded={downloadedIds.has(heroItem.id)}
                onDownloaded={handleDownloaded}
                onDownload={setActiveDownload}
                onToast={showToast}
                mobile={isMobile}
                moreCount={Math.max(0, inProgressTotal - 1)}
              />
            )}

            <div className="home-feed">
              {waitingList}

              {cards === null ? (
                <>
                  <FeedCardSkeleton />
                  <FeedCardSkeleton />
                  <FeedCardSkeleton />
                </>
              ) : (
                <>
                  {rankedCards.map(renderCard)}
                  {rankedCards.length === 0 && waiting.length === 0 ? (
                    <p className="home-row-empty">
                      {t("home.quietDay")}
                    </p>
                  ) : (
                    <div className="home-feed-end">
                      <strong>{t("home.caughtUp")}</strong>
                      <span>{t("home.tomorrow")}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </section>
      )}
    </DashboardShell>

    {toast && createPortal(
      <div className="home-toast" role="status" aria-live="polite">{toast}</div>,
      document.body
    )}

    {activeDownload && createPortal(
      <div className="home-dl-banner" role="status" aria-live="polite">
        <Loader2 size={16} className="home-feed-spin" aria-hidden="true" />
        <div className="home-dl-banner-body">
          <span className="home-dl-banner-label">{t("home.downloadingTitle", { title: activeDownload.title })}</span>
          <span className="home-dl-banner-track">
            <span style={{ width: `${Math.round(activeDownload.progress * 100)}%` }} />
          </span>
        </div>
        <span className="home-dl-banner-pct">{Math.round(activeDownload.progress * 100)}%</span>
      </div>,
      document.body
    )}

    {photoLightbox && photoLightbox.items[photoLightbox.index] && (
      <Suspense fallback={null}>
      <GalleryLightbox
        assets={photoLightbox.items}
        index={photoLightbox.index}
        onClose={() => setPhotoLightbox(null)}
        onIndexChange={(next) => setPhotoLightbox((current) => (current ? { ...current, index: next } : current))}
        onChanged={(change) => {
          if (change.kind !== "like") void refreshPhotoLightbox(photoLightbox.source, change.kind === "deleted" ? change.id : undefined);
        }}
      />
      </Suspense>
    )}

    {viewer && createPortal(
      <Suspense fallback={null}>
      <EbookReader
        bookId={viewer.bookId}
        documentId={viewer.docId}
        format={viewer.format}
        url={viewer.url}
        blob={viewer.blob}
        storageKey={`isputnik:epub-progress:${user.id}:${viewer.bookId}:${viewer.docId}`}
        initialProgress={viewer.initialProgress}
        title={viewer.title}
        author={viewer.author}
        coverUrl={viewer.coverUrl}
        downloadUrl={viewer.url}
        onExit={() => setViewer(null)}
      />
      </Suspense>,
      document.body
    )}
    </>
  );
}
