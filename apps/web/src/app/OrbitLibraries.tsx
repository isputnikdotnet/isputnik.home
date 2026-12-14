import { useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, ChevronDown, ChevronRight, Clapperboard, FileText, Gamepad2, Headphones, Image } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "../api";
import audiobooksArt from "../assets/library/audiobooks.webp";
import documentsArt from "../assets/library/documents.webp";
import ebooksArt from "../assets/library/ebooks.webp";
import gamesArt from "../assets/library/games.webp";
import photosArt from "../assets/library/photos.webp";
import videoArt from "../assets/library/video.webp";
import { gamesWaiting, useGamesSummary } from "../features/games/useGamesSummary";
import { VIDEO_API } from "../features/video/types";
import { listStoredCopies } from "../offline/document-store";
import { controlHref, followRoute } from "../router";
import { Button } from "../shared/Button";
import { SessionContext } from "./SessionContext";
import { useSections } from "./sections";
import { useGamesAvailable } from "./useGamesAvailable";
import { useGamesStoredOffline } from "../features/games/gamesOffline";
import { useVideoAvailable } from "./useVideoAvailable";

type LibraryKey = "audiobooks" | "ebooks" | "photos" | "video" | "documents" | "games";

interface LibraryCard {
  key: LibraryKey;
  label: string;
  /** "221 titles", or what the card offers when there is nothing to count. */
  sub: string | null;
  href: string;
  art: string;
  icon: LucideIcon;
  /** A separate app on this origin: a plain link, never a route of this SPA. */
  external: boolean;
  badge: number;
}

// documents is null when this person has no document library to open from here
// — or has one and Documents is locked, which documentsLocked then says.
type Counts = Partial<Record<LibraryKey, number | null>> & { documentsLocked?: boolean; documentsDue?: number };

/** Ask again next time: Documents was just locked or unlocked, so its card changes. */
export function forgetLibraryCounts(): void {
  ownCounts = null;
}

// How much is in each library, for this person. Asked once per page load: home
// answers for what it keeps, and the engine for video once video is known to be here.
let ownCounts: Promise<Counts> | null = null;
let videoCount: Promise<number | undefined> | null = null;

function loadOwnCounts(): Promise<Counts> {
  ownCounts ??= api<Counts>("/api/home/libraries").catch((): Counts => ({}));
  return ownCounts;
}

/** Documents kept on this device: how many, and until when the last one stays
 *  (null: one of them stays until removed). Read from the device itself, so it
 *  is there away from home too, where the library is not. */
interface KeptOnDevice { count: number; until: string | null }

async function loadKept(): Promise<KeptOnDevice> {
  const copies = await listStoredCopies().catch(() => []);
  const until = copies.some((copy) => copy.keepUntil === null) ? null : copies.reduce<string | null>((last, copy) => (last === null || copy.keepUntil! > last ? copy.keepUntil : last), null);
  return { count: copies.length, until };
}

function loadVideoCount(): Promise<number | undefined> {
  const titles = (kind: "movies" | "shows") => api<{ total: number }>(`${VIDEO_API}/${kind}?pageSize=1`).then((page) => page.total).catch(() => undefined);
  videoCount ??= Promise.all([titles("movies"), titles("shows")])
    .then(([movies, shows]) => (movies === undefined && shows === undefined ? undefined : (movies ?? 0) + (shows ?? 0)));
  return videoCount;
}

/** Whether Documents has a library to open from here (or one that is locked):
 *  the same answer the Media cards use, for the phone's Media sheet. */
export function useDocumentsReachable(): boolean {
  const sections = useSections();
  const [known, setKnown] = useState<Counts>({});
  const [kept, setKept] = useState(0);
  useEffect(() => {
    let live = true;
    void loadOwnCounts().then((own) => { if (live) setKnown(own); });
    void loadKept().then((found) => { if (live) setKept(found.count); });
    return () => { live = false; };
  }, []);
  return sections.documents && (known.documents != null || known.documentsLocked === true || kept > 0);
}

// The digital libraries this person has, with their pictures and counts. Sections
// switched off, and apps not set up here, are simply not among them.
function useLibraryCards(): LibraryCard[] {
  const { t, i18n } = useTranslation();
  const sections = useSections();
  const videoAvailable = useVideoAvailable();
  const gamesAvailable = useGamesAvailable();
  // Away from home the server cannot say the games are there, but a device that
  // has them stored plays on: the card stays and says so, as Documents does.
  const gamesStored = useGamesStoredOffline();
  const waiting = gamesWaiting(useGamesSummary());
  const [known, setKnown] = useState<Counts>({});
  const [kept, setKept] = useState<KeptOnDevice>({ count: 0, until: null });
  const videoOn = videoAvailable && sections.video;

  useEffect(() => {
    let live = true;
    void loadOwnCounts().then((own) => { if (live) setKnown((current) => ({ ...current, ...own })); });
    void loadKept().then((found) => { if (live) setKept(found); });
    if (videoOn) void loadVideoCount().then((video) => { if (live) setKnown((current) => ({ ...current, video })); });
    return () => { live = false; };
  }, [videoOn]);

  const titles = (count: number | null | undefined) => (count == null ? null : t("orbit.titlesCount", { count }));
  const cards: (LibraryCard | false)[] = [
    sections.audiobooks && { key: "audiobooks", label: t("nav.audiobooks"), sub: titles(known.audiobooks), href: "/audiobooks", art: audiobooksArt, icon: Headphones, external: false, badge: 0 },
    sections.ebooks && { key: "ebooks", label: t("nav.ebooks"), sub: titles(known.ebooks), href: "/ebooks", art: ebooksArt, icon: BookOpen, external: false, badge: 0 },
    sections.gallery && { key: "photos", label: t("nav.photos"), sub: known.photos == null ? null : t("orbit.photosCount", { count: known.photos }), href: "/gallery", art: photosArt, icon: Image, external: false, badge: 0 },
    videoOn && { key: "video", label: t("nav.video"), sub: titles(known.video), href: "/videos", art: videoArt, icon: Clapperboard, external: false, badge: 0 },
    // Only where the server says there is a document library to open from here.
    // Locked, the card stays for whoever has one, and says so: the page it opens
    // explains, where a missing card would only look like missing papers.
    // Away from home the library is absent, but what is kept on this device is
    // there: the card stays and opens it (offline documents, O3).
    sections.documents && (known.documents != null || known.documentsLocked === true || kept.count > 0) && {
      key: "documents", label: t("nav.documents"),
      sub: [
        known.documents != null ? t("orbit.documentsCount", { count: known.documents }) : known.documentsLocked === true ? t("orbit.documentsLocked") : null,
        kept.count > 0 ? keptLine(kept) : null
      ].filter(Boolean).join(" · "),
      // Papers that expire soon or have expired (lifecycle L1), counted by the server.
      href: known.documents == null && known.documentsLocked !== true ? KEPT_DOCUMENTS_HREF : "/documents",
      art: documentsArt, icon: FileText, external: false, badge: known.documentsDue ?? 0
    },
    (gamesAvailable || gamesStored) && sections.games && { key: "games", label: t("nav.games"), sub: gamesStored ? t("orbit.gamesOffline") : t("orbit.gamesSub"), href: "/games/", art: gamesArt, icon: Gamepad2, external: true, badge: waiting }
  ];
  return cards.filter((card): card is LibraryCard => Boolean(card));

  function keptLine(found: KeptOnDevice): string {
    if (found.until === null) return t("orbit.documentsKept", { count: found.count });
    const [year, month, day] = found.until.split("-").map(Number);
    return t("orbit.documentsKeptUntil", { count: found.count, date: new Date(year, month - 1, day).toLocaleDateString(i18n.language, { day: "numeric", month: "long" }) });
  }
}

/** Where kept documents are listed (features/documents/KeptDocuments.tsx KEPT_HREF). */
const KEPT_DOCUMENTS_HREF = "/documents/on-this-device";

/** What Media says when it has nothing to open. Since Documents counts as a section
 *  on its own (owner, 2026-12-03), a household that keeps only papers has nothing
 *  here until its first document library exists, and a member may have none shared
 *  yet. An administrator is pointed at the applications; a member at who can help. */
export function MediaEmpty({ onPick }: { onPick?: () => void }) {
  const { t } = useTranslation();
  // Read softly: the cards are also drawn in tests with nobody signed in.
  const admin = useContext(SessionContext)?.isAdminSession ?? false;
  const href = controlHref("applications");
  return (
    <div className="orbit-media-empty">
      <p>{t("orbit.mediaEmpty")}</p>
      {admin
        ? <a href={href} onClick={(event) => { onPick?.(); followRoute(event, href); }}>{t("orbit.mediaEmptyAdmin")}</a>
        : <p className="orbit-media-empty-note">{t("orbit.mediaEmptyMember")}</p>}
    </div>
  );
}

export function LibraryCards({ onPick }: { onPick?: () => void }) {
  const cards = useLibraryCards();
  if (cards.length === 0) return <MediaEmpty onPick={onPick} />;
  return (
    <div className="orbit-library-cards">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <a
            key={card.key}
            className="orbit-library-card"
            href={card.href}
            onClick={(event) => {
              onPick?.();
              if (!card.external) followRoute(event, card.href);
            }}
          >
            <img src={card.art} alt="" />
            <span className="orbit-library-copy">
              <Icon size={24} aria-hidden="true" />
              <span className="orbit-library-text">
                <strong>{card.label}</strong>
                {card.sub && <small>{card.sub}</small>}
              </span>
              {card.badge > 0 && <span className="home-nav-badge">{card.badge}</span>}
              <ChevronRight className="orbit-library-chevron" size={18} aria-hidden="true" />
            </span>
          </a>
        );
      })}
    </div>
  );
}

// The Media menu's list: one plain link per library, its icon, name and count.
// The big picture cards stay on Home; a menu is for getting somewhere quickly.
function LibraryLinks({ current, onPick }: { current: LibraryKey | null; onPick: () => void }) {
  const cards = useLibraryCards();
  if (cards.length === 0) return <MediaEmpty onPick={onPick} />;
  return (
    <nav className="orbit-media-links">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <a
            key={card.key}
            className={`orbit-media-link${card.key === current ? " is-active" : ""}`}
            href={card.href}
            aria-current={card.key === current ? "page" : undefined}
            onClick={(event) => {
              onPick();
              if (!card.external) followRoute(event, card.href);
            }}
          >
            <Icon size={18} aria-hidden="true" />
            <span className="orbit-media-link-label">{card.label}</span>
            {card.badge > 0 && <span className="home-nav-badge">{card.badge}</span>}
            {card.sub && <small>{card.sub}</small>}
          </a>
        );
      })}
    </nav>
  );
}

// The bar's Media button: it reads as the library you are in, and opens a short
// list of the libraries. The list asks for its counts only once somebody opens it.
export function OrbitMediaMenu({ current }: { current: { key: LibraryKey; label: string } | null }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const waiting = gamesWaiting(useGamesSummary());

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="orbit-media" ref={wrap}>
      <Button
        variant="bare"
        className={`orbit-nav-link orbit-media-button${current ? " is-active" : ""}${open ? " is-open" : ""}`}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <span>{current ? current.label : t("nav.media")}</span>
        {waiting > 0 && <span className="home-nav-badge" title={t("nav.gamesWaiting", { count: waiting })}>{waiting}</span>}
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      {open && (
        <div className="orbit-media-panel">
          <LibraryLinks current={current?.key ?? null} onPick={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
