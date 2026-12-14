import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, CheckCheck, CheckSquare, FileImage, FileText, FolderClosed, FolderInput, FolderOpen, Inbox, Lock, LockKeyhole, LockOpen, ShieldAlert, Smartphone, Tag, Tags, Trash2, Upload, X } from "lucide-react";
import { api } from "../../api";
import { DashboardShell } from "../../app/DashboardShell";
import { SessionContext } from "../../app/SessionContext";
import { controlHref, followRoute } from "../../router";
import { Button } from "../../shared/Button";
import { FacetFilterButton, FacetFilterChips, type FacetDef } from "../../shared/FacetFilter";
import { LibraryPageHeader } from "../../shared/LibraryPageHeader";
import { LibraryPageToolbar } from "../../shared/LibraryPageToolbar";
import { MessageBox } from "../../shared/MessageBox";
import { EncryptionPrompt } from "./EncryptionPrompt";
import { ReadingPrompt } from "./ReadingPrompt";
import { SortMenu } from "../../shared/SortMenu";
import { formatDate } from "../../shared/dates";
import { useDebouncedValue } from "../../shared/useDebouncedValue";
import { DocumentUpload } from "./DocumentUpload";
import { DeleteDocuments, deleteSummary, type DeleteOutcome } from "./DeleteDocuments";
import { MoveDocuments, type MoveOutcome } from "./MoveDocuments";
import { TagDocuments, tagSummary, type TagOutcome } from "./TagDocuments";
import { CategorizeDocuments, categorySummary, type CategoryOutcome } from "./CategorizeDocuments";
import { moveSummary } from "./moveSummary";
import { BIN_HREF, DUPLICATES_HREF, SENSITIVE_KINDS, TO_FILE_HREF, documentHref, type DocumentCatalog, type DocumentFilters, type DocumentItem, type DocumentLibrary, type DocumentSort, type DocumentTray } from "./types";
import { useSensitiveLabel } from "./sensitiveLabel";
import { DocumentCategoryIcon } from "../audiobooks/categoryIcons";
import { KEPT_HREF, KeepManyDialog, KeptSummaryLine, type KeepTarget, type KeptSummary } from "./KeptDocuments";
import { listStoredCopies } from "../../offline/document-store";
import "../../styles/documents.css";

const PAGE = 60;
const EMPTY: DocumentFilters = { status: [], sensitive: [], duplicates: [], categories: [], tags: [], correspondents: [], libraries: [], years: [], formats: [] };
const UNLOCK_HREF = `${controlHref("documentSettings")}#document-encryption`;
const LIST_STATE = "documents.list";
/** Set once the experimental notice has been acknowledged in this browser. */
const EXPERIMENTAL_SEEN = "documents.experimentalSeen";

function experimentalSeen(): boolean {
  try { return localStorage.getItem(EXPERIMENTAL_SEEN) === "1"; } catch { return false; }
}
const SORTS: DocumentSort[] = ["recent", "date", "title", "size", "expires"];

/** How the list was last being looked at in this tab, or the defaults. */
/** The options something is in, plus any already chosen, in the facet's order. */
function inUseOrChosen(options: { id: string; count: number }[] | undefined, chosen: string[]): string[] {
  const ids = (options ?? []).filter((option) => option.count > 0 || chosen.includes(option.id)).map((option) => option.id);
  return [...ids, ...chosen.filter((id) => !ids.includes(id))];
}

function readListState(): { search: string; sort: DocumentSort; filters: DocumentFilters } {
  // ?sensitive: opened from Documents › Overview on the papers that look sensitive.
  if (new URLSearchParams(window.location.search).has("sensitive")) {
    window.history.replaceState(window.history.state, "", window.location.pathname);
    return { search: "", sort: "recent", filters: { ...EMPTY, sensitive: ["any"] } };
  }
  try {
    const kept = JSON.parse(sessionStorage.getItem(LIST_STATE) ?? "null") as { search?: unknown; sort?: unknown; filters?: Record<string, unknown> } | null;
    if (!kept) throw new Error("nothing kept");
    const list = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);
    return {
      search: typeof kept.search === "string" ? kept.search : "",
      sort: SORTS.includes(kept.sort as DocumentSort) ? kept.sort as DocumentSort : "recent",
      filters: {
        status: list(kept.filters?.status), sensitive: list(kept.filters?.sensitive), duplicates: list(kept.filters?.duplicates), categories: list(kept.filters?.categories), tags: list(kept.filters?.tags), correspondents: list(kept.filters?.correspondents),
        libraries: list(kept.filters?.libraries),
        years: list(kept.filters?.years), formats: list(kept.filters?.formats)
      }
    };
  } catch {
    return { search: "", sort: "recent", filters: EMPTY };
  }
}

// Documents (docs/documents-plan.md): the family's papers. One list across every
// document library this person may open, newest first; a paper opens over it.
//
// The page asks the server for everything and decides nothing about access: a
// library that does not answer from here (the home-network rule) is simply not in
// what comes back.
export function DocumentsPage() {
  const { t } = useTranslation();
  // Copies kept on this device: a way to them from here, and the way in when
  // away from home, where no document library answers.
  const [keptCount, setKeptCount] = useState(0);
  const [keeping, setKeeping] = useState<KeepTarget | null>(null);
  const [keptSummary, setKeptSummary] = useState<KeptSummary | null>(null);
  useEffect(() => { void listStoredCopies().then((copies) => setKeptCount(copies.length)); }, [keptSummary]);
  // A document opens on a page of its own, so the list remembers how it was
  // being looked at (this tab only) for when the reader comes back.
  const [kept] = useState(readListState);
  const [seenExperimental, setSeenExperimental] = useState(experimentalSeen);
  const [search, setSearch] = useState(kept.search);
  const query = useDebouncedValue(search.trim(), 250);
  const [sort, setSort] = useState<DocumentSort>(kept.sort);
  const [filters, setFilters] = useState<DocumentFilters>(kept.filters);
  useEffect(() => {
    try { sessionStorage.setItem(LIST_STATE, JSON.stringify({ search, sort, filters })); } catch { /* private mode: nothing kept */ }
  }, [search, sort, filters]);
  // Only an administrator can unlock, so only an administrator is sent there.
  const isAdmin = useContext(SessionContext)?.isAdminSession === true;
  const [data, setData] = useState<DocumentCatalog | null>(null);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  // Bumped when a paper's details were edited, so the list shows the new title.
  const [revision, setRevision] = useState(0);
  const request = useRef(0);
  // The libraries this person may add papers to; the Upload button exists only
  // when there is one. A failed read just means no button.
  const [libraries, setLibraries] = useState<DocumentLibrary[]>([]);
  const uploadable = useMemo(() => libraries.filter((library) => library.canUpload), [libraries]);
  const [uploading, setUploading] = useState(false);
  // Choosing documents to move: null while not selecting.
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [moving, setMoving] = useState(false);
  const [moved, setMoved] = useState<MoveOutcome | null>(null);
  const [tagging, setTagging] = useState(false);
  const [tagged, setTagged] = useState<TagOutcome | null>(null);
  const [categorizing, setCategorizing] = useState(false);
  const [categorized, setCategorized] = useState<CategoryOutcome | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState<DeleteOutcome | null>(null);
  const toggle = useCallback((id: string) => setSelected((current) => {
    if (!current) return current;
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const [notice, setNotice] = useState("");
  // Papers waiting in the household's tray; null for anyone it is not for.
  const [waiting, setWaiting] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    api<DocumentTray>("/api/library/document-tray")
      .then((tray) => { if (live) setWaiting(tray.available ? tray.items.length : null); })
      .catch(() => { if (live) setWaiting(null); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    api<{ libraries: DocumentLibrary[] }>("/api/library/document-libraries")
      .then((answer) => { if (live) setLibraries(answer.libraries); })
      .catch(() => { if (live) setLibraries([]); });
    return () => { live = false; };
  }, []);

  const load = useCallback(async (offset: number) => {
    const mine = ++request.current;
    try {
      const page = await api<DocumentCatalog>("/api/library/documents/catalog", {
        method: "POST",
        body: JSON.stringify({ q: query, sort, limit: PAGE, offset, filters })
      });
      if (mine !== request.current) return;
      setError("");
      setData((current) => (offset > 0 && current ? { ...page, documents: [...current.documents, ...page.documents] } : page));
    } catch (err) {
      if (mine !== request.current) return;
      setError(err instanceof Error ? err.message : t("documents.loadFailed"));
      if (offset === 0) setData({ documents: [], total: 0, facets: { libraries: [], formats: [], years: [], categories: [], tags: [], correspondents: [], status: [], sensitive: [] } });
    }
  }, [query, sort, filters, t]);

  useEffect(() => { void load(0); }, [load, revision]);

  const formatLabel = useCallback((id: string) => t(`documents.format.${id}`, { defaultValue: id.toUpperCase() }), [t]);
  const facets = data?.facets;
  const order: FacetDef<keyof DocumentFilters>[] = useMemo(() => [
    { key: "status", title: t("documents.filter.status"), searchable: false },
    { key: "sensitive", title: t("documents.sensitive.filter"), searchable: false },
    { key: "duplicates", title: t("documents.duplicates.filter"), searchable: false },
    { key: "categories", title: t("documents.filter.categories"), searchable: false },
    { key: "tags", title: t("documents.filter.tags"), searchable: true },
    { key: "correspondents", title: t("documents.filter.correspondents"), searchable: true },
    { key: "libraries", title: t("documents.filter.libraries"), searchable: false },
    { key: "years", title: t("documents.filter.years"), searchable: false },
    { key: "formats", title: t("documents.filter.formats"), searchable: false }
  ], [t]);
  const libraryNames = useMemo(() => Object.fromEntries((facets?.libraries ?? []).map((library) => [library.id, library.name])), [facets]);
  const labels = useMemo(() => ({
    status: Object.fromEntries((["active", "expiring", "expired", "archived", "scheduled"] as const).map((id) => [id, t(`documents.status.${id}`)])),
    sensitive: Object.fromEntries([...SENSITIVE_KINDS.map((id) => [id, t(`documents.sensitive.kind.${id}`)]), ["any", t("documents.sensitive.any")]]),
    duplicates: { any: t("documents.duplicates.any") },
    categories: Object.fromEntries((facets?.categories ?? []).map((category) => [category.id, category.id === "none" ? t("documents.filter.noCategory") : category.name])),
    libraries: libraryNames,
    years: { none: t("documents.filter.noDate") },
    formats: Object.fromEntries((facets?.formats ?? []).map((format) => [format.id, formatLabel(format.id)]))
  }), [libraryNames, facets, formatLabel, t]);
  const chipLabels = useMemo(() => ({ ...labels.libraries, ...labels.formats, ...labels.years, ...labels.categories, ...labels.status, ...labels.sensitive }), [labels]);
  // Papers found as kept twice, of what this person can open.
  const duplicateCount = data?.facets.duplicates?.[0]?.count ?? 0;
  // Papers that look sensitive and are kept as plain files: what a move would protect.
  // Papers, not findings: one paper of two kinds is one (sensitiveTotal); the
  // per-kind sum is only a fallback for an older server.
  const sensitiveCount = data?.facets.sensitiveTotal ?? (data?.facets.sensitive ?? []).reduce((sum, facet) => sum + facet.count, 0);
  // Papers that expire soon or have expired, of what this person may open:
  // worked out by the server when asked, never stored. Shown on the everyday view.
  const due = data?.due;
  const dueCount = due ? due.expiring + due.expired : 0;

  const documents = data?.documents ?? [];
  const filtered = query !== "" || Object.values(filters).some((list) => list.length > 0);
  const more = data ? data.total - documents.length : 0;
  // Filtered to one category or one tag and nothing else: that can be kept on
  // this device, and kept up to date with home (O3).
  const onlyFilter = Object.entries(filters).filter(([, list]) => list.length > 0);
  const keepableGroup: KeepTarget | null = !data?.keepOffline || query !== "" || onlyFilter.length !== 1 || onlyFilter[0][1].length !== 1
    ? null
    : onlyFilter[0][0] === "categories" && filters.categories[0] !== "none" && labels.categories[filters.categories[0]]
      ? { group: { category: filters.categories[0] }, name: labels.categories[filters.categories[0]] }
      : onlyFilter[0][0] === "tags"
        ? { group: { tag: filters.tags[0] }, name: filters.tags[0] }
        : null;

  return (
    <DashboardShell active="documents">
      <section className="audiobook-main-page documents-page">
        <LibraryPageHeader
          title={t("nav.documents")}
          subtitle={data ? t("documents.count", { count: data.total }) : undefined}
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder={t("documents.searchPlaceholder")}
        />
        <LibraryPageToolbar
          selection={selected ? {
            count: selected.size,
            actions: (
              <>
                <Button variant="toolbar" onClick={() => setSelected(new Set(documents.map((item) => item.id)))} disabled={documents.length === 0}>
                  <CheckCheck size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("common.all")}</span>
                </Button>
                <Button variant="toolbar" onClick={() => setCategorizing(true)} disabled={selected.size === 0}>
                  <FolderOpen size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.bulkCategory.button")}</span>
                </Button>
                <Button variant="toolbar" onClick={() => setTagging(true)} disabled={selected.size === 0}>
                  <Tags size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.bulkTags.button")}</span>
                </Button>
                {data?.keepOffline && (
                  <Button
                    variant="toolbar"
                    disabled={selected.size === 0}
                    onClick={() => setKeeping({ docs: documents.filter((item) => selected.has(item.id)).map((item) => ({ id: item.id, encrypted: item.encrypted })) })}
                  >
                    <Smartphone size={16} aria-hidden="true" />
                    <span className="toolbar-label">{t("documents.offline.keep")}</span>
                  </Button>
                )}
                <Button variant="toolbar" onClick={() => setMoving(true)} disabled={selected.size === 0}>
                  <FolderInput size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.move.button")}</span>
                </Button>
                <Button variant="toolbar" onClick={() => setDeleting(true)} disabled={selected.size === 0}>
                  <Trash2 size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.delete.button")}</span>
                </Button>
                <span className="library-toolbar-divider" aria-hidden="true" />
                <Button variant="toolbar" onClick={() => setSelected(null)}>
                  <X size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("common.done")}</span>
                </Button>
              </>
            )
          } : null}
          tools={
            <>
              <FacetFilterButton
                order={order}
                facets={{
                  // Only the statuses something is in, and categories that hold something of
                  // this person's — but what is ticked always stays, even at none, or the
                  // box could no longer untick a filter the page is still applying.
                  status: inUseOrChosen(facets?.status, filters.status),
                  sensitive: inUseOrChosen(facets?.sensitive, filters.sensitive),
                  duplicates: inUseOrChosen(facets?.duplicates, filters.duplicates),
                  categories: inUseOrChosen(facets?.categories, filters.categories),
                  tags: (facets?.tags ?? []).map((tag) => tag.name),
                  correspondents: (facets?.correspondents ?? []).map((correspondent) => correspondent.name),
                  libraries: (facets?.libraries ?? []).map((library) => library.id),
                  years: (facets?.years ?? []).map((year) => year.id),
                  formats: (facets?.formats ?? []).map((format) => format.id)
                }}
                labels={labels}
                value={filters}
                onChange={setFilters}
                empty={EMPTY}
              />
              <SortMenu<DocumentSort>
                presentation="labelled"
                value={sort}
                onChange={setSort}
                options={[
                  { value: "recent", label: t("documents.sort.recent") },
                  { value: "date", label: t("documents.sort.date") },
                  { value: "title", label: t("documents.sort.title") },
                  { value: "size", label: t("documents.sort.size") },
                  { value: "expires", label: t("documents.sort.expires") }
                ]}
              />
              {keepableGroup && (
                <Button variant="toolbar" onClick={() => { setKeptSummary(null); setKeeping(keepableGroup); }}>
                  <Smartphone size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.offline.keep")}</span>
                </Button>
              )}
              {keptCount > 0 && (
                <a className="library-toolbar-button" href={KEPT_HREF} onClick={(event) => followRoute(event, KEPT_HREF)} title={t("documents.offline.onDeviceCount", { count: keptCount })}>
                  <Smartphone size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.offline.onDeviceCount", { count: keptCount })}</span>
                </a>
              )}
              {/* Only when something is there: an empty bin is nothing to visit. */}
              {(data?.binned ?? 0) > 0 && (
                <a className="library-toolbar-button" href={BIN_HREF} onClick={(event) => followRoute(event, BIN_HREF)}>
                  <Trash2 size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.bin.button", { count: data!.binned! })}</span>
                </a>
              )}
              {waiting !== null && (
                <a
                  className="library-toolbar-button"
                  href={TO_FILE_HREF}
                  title={t("documents.tray.button", { count: waiting })}
                  aria-label={t("documents.tray.button", { count: waiting })}
                  onClick={(event) => followRoute(event, TO_FILE_HREF)}
                >
                  <Inbox size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.tray.title")}</span>
                  {waiting > 0 && <span className="filter-badge" aria-hidden="true">{waiting}</span>}
                </a>
              )}
              {/* Somewhere to move to: a second library this person may add to. */}
              {uploadable.length > 0 && (
                <Button variant="toolbar" onClick={() => { setNotice(""); setMoved(null); setTagged(null); setCategorized(null); setDeleted(null); setKeptSummary(null); setSelected(new Set()); }}>
                  <CheckSquare size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.select")}</span>
                </Button>
              )}
              {uploadable.length > 0 && (
                <Button variant="toolbar" className="primary" title={t("documents.upload.button")} aria-label={t("documents.upload.button")} onClick={() => { setNotice(""); setUploading(true); }}>
                  <Upload size={16} aria-hidden="true" />
                  <span className="toolbar-label">{t("documents.upload.button")}</span>
                </Button>
              )}
            </>
          }
        />
        <FacetFilterChips<keyof DocumentFilters> value={filters} onChange={setFilters} empty={EMPTY} labels={chipLabels} />

        {!seenExperimental && (
          <MessageBox
            tone="warning"
            title={t("documents.experimentalTitle")}
            action={<Button variant="secondary" compact onClick={() => {
              try { localStorage.setItem(EXPERIMENTAL_SEEN, "1"); } catch { /* shown again next time */ }
              setSeenExperimental(true);
            }}>{t("documents.experimentalSeen")}</Button>}
          >
            {t("documents.experimental")}
          </MessageBox>
        )}
        {error && <MessageBox tone="error" title={t("documents.loadFailedTitle")}>{error}</MessageBox>}
        {isAdmin && data && !data.locked && <ReadingPrompt />}
        {isAdmin && data && !data.locked && <EncryptionPrompt />}
        {dueCount > 0 && filters.status.length === 0 && (
          <MessageBox
            tone="warning"
            title={t("documents.lifecycle.dueTitle")}
            action={(
              <Button variant="secondary" compact onClick={() => setFilters({ ...filters, status: ["expiring", "expired"] })}>
                {t("documents.lifecycle.dueShow")}
              </Button>
            )}
          >
            {[
              due!.expiring > 0 ? t("documents.lifecycle.dueExpiring", { count: due!.expiring }) : null,
              due!.expired > 0 ? t("documents.lifecycle.dueExpired", { count: due!.expired }) : null
            ].filter(Boolean).join(" · ")}
          </MessageBox>
        )}
        {sensitiveCount > 0 && filters.sensitive.length === 0 && (
          <MessageBox
            tone="info"
            title={t("documents.sensitive.noticeTitle", { count: sensitiveCount })}
            action={(
              <Button variant="secondary" compact onClick={() => setFilters({ ...filters, sensitive: ["any"] })}>
                {t("documents.sensitive.noticeShow")}
              </Button>
            )}
          >
            {t("documents.sensitive.noticeBody")}
          </MessageBox>
        )}
        {duplicateCount > 0 && filters.duplicates.length === 0 && (
          <MessageBox
            tone="info"
            title={t("documents.duplicates.noticeTitle", { count: duplicateCount })}
            action={<a className="secondary-button compact-button" href={DUPLICATES_HREF} onClick={(event) => followRoute(event, DUPLICATES_HREF)}>{t("documents.duplicates.noticeShow")}</a>}
          >
            {t("documents.duplicates.noticeBody")}
          </MessageBox>
        )}
        {notice && <MessageBox tone="success" title={t("documents.upload.doneTitle")}>{notice}</MessageBox>}
        {keptSummary && (
          <MessageBox
            tone={keptSummary.failed + keptSummary.waiting > 0 ? "warning" : "success"}
            title={t("documents.offline.many.doneTitle")}
            action={<a className="secondary-button compact-button" href={KEPT_HREF} onClick={(event) => followRoute(event, KEPT_HREF)}>{t("documents.offline.openThem")}</a>}
          >
            <KeptSummaryLine summary={keptSummary} />
          </MessageBox>
        )}
        {moved && (
          <MessageBox tone={moved.failed + moved.forbidden > 0 ? "warning" : "success"} title={t("documents.move.doneTitle")}>{moveSummary(t, moved)}</MessageBox>
        )}
        {categorized && (
          <MessageBox tone={categorized.failed + categorized.forbidden > 0 ? "warning" : "success"} title={t("documents.bulkCategory.doneTitle")}>{categorySummary(t, categorized)}</MessageBox>
        )}
        {tagged && (
          <MessageBox tone={tagged.failed + tagged.forbidden > 0 ? "warning" : "success"} title={t("documents.bulkTags.doneTitle")}>{tagSummary(t, tagged)}</MessageBox>
        )}
        {deleted && (
          <MessageBox
            tone={deleted.failed + deleted.forbidden + deleted.protected > 0 ? "warning" : "success"}
            title={t("documents.delete.doneTitle")}
            action={deleted.binned > 0 ? (
              <a className="secondary-button compact" href={BIN_HREF} onClick={(event) => followRoute(event, BIN_HREF)}>{t("documents.bin.open")}</a>
            ) : undefined}
          >
            {deleteSummary(t, deleted)}
          </MessageBox>
        )}
        {data?.locked && (
          <MessageBox
            tone="warning"
            title={t("documents.lockedTitle")}
            action={isAdmin ? (
              <a className="secondary-button compact" href={UNLOCK_HREF} onClick={(event) => followRoute(event, UNLOCK_HREF)}>
                <LockOpen size={15} aria-hidden="true" />
                <span>{t("documents.unlock")}</span>
              </a>
            ) : undefined}
          >
            {isAdmin ? t("documents.lockedBodyAdmin") : t("documents.lockedBody")}
          </MessageBox>
        )}

        {data?.outside && (
          <MessageBox tone="info" title={t("documents.outsideTitle")}>
            {t("documents.outsideBody")}
          </MessageBox>
        )}
        {(data?.outside || error) && keptCount > 0 && (
          <MessageBox
            tone="info"
            title={t("documents.offline.onDeviceCount", { count: keptCount })}
            action={<a className="primary-button compact-button" href={KEPT_HREF} onClick={(event) => followRoute(event, KEPT_HREF)}>{t("documents.offline.openThem")}</a>}
          >
            {t("documents.offline.awayBody")}
          </MessageBox>
        )}

        {/* Locked or away from home: the notice above says why there is nothing; "no documents yet" would be untrue. */}
        {(data?.locked || data?.outside) && documents.length === 0 ? null : data && documents.length === 0 && !error ? (
          <div className="empty-state library-empty">
            <FileText size={48} aria-hidden="true" />
            <h2>{filtered ? t("documents.emptyFilteredTitle") : t("documents.emptyTitle")}</h2>
            <p className="muted">{filtered ? t("documents.emptyFilteredBody") : t("documents.emptyBody")}</p>
          </div>
        ) : (
          <ul className="documents-grid">
            {documents.map((item) => (
              <DocumentCard key={item.id} item={item} formatLabel={formatLabel} selected={selected ? selected.has(item.id) : null} onToggle={toggle} />
            ))}
          </ul>
        )}

        {more > 0 && (
          <div className="documents-more">
            <Button
              variant="secondary"
              disabled={loadingMore}
              onClick={() => {
                setLoadingMore(true);
                void load(documents.length).finally(() => setLoadingMore(false));
              }}
            >
              {loadingMore ? t("documents.loadingMore") : t("documents.loadMore", { count: Math.min(PAGE, more) })}
            </Button>
          </div>
        )}
      </section>

      {uploading && (
        <DocumentUpload
          libraries={uploadable}
          onClose={() => setUploading(false)}
          onUploaded={(count, libraryName, detailsFailed) => {
            setUploading(false);
            setNotice([
              t("documents.upload.done", { count, library: libraryName }),
              detailsFailed > 0 ? t("documents.upload.detailsFailed", { count: detailsFailed }) : ""
            ].filter(Boolean).join(" "));
            setRevision((n) => n + 1);
          }}
        />
      )}
      {deleting && selected && (
        <DeleteDocuments
          ids={documents.filter((item) => selected.has(item.id)).map((item) => item.id)}
          onClose={() => setDeleting(false)}
          onDeleted={(outcome) => { setDeleting(false); setSelected(null); setDeleted(outcome); setRevision((n) => n + 1); }}
        />
      )}
      {keeping && (
        <KeepManyDialog
          target={keeping}
          onClose={() => setKeeping(null)}
          onDone={(summary) => { setKeeping(null); if ("docs" in keeping) setSelected(null); setKeptSummary(summary); }}
        />
      )}
      {categorizing && selected && (
        <CategorizeDocuments
          ids={documents.filter((item) => selected.has(item.id)).map((item) => item.id)}
          onClose={() => setCategorizing(false)}
          onDone={(outcome) => { setCategorizing(false); setSelected(null); setCategorized(outcome); setRevision((n) => n + 1); }}
        />
      )}
      {tagging && selected && (
        <TagDocuments
          ids={documents.filter((item) => selected.has(item.id)).map((item) => item.id)}
          onClose={() => setTagging(false)}
          onDone={(outcome) => { setTagging(false); setSelected(null); setTagged(outcome); setRevision((n) => n + 1); }}
        />
      )}
      {moving && selected && (() => {
        const chosen = documents.filter((item) => selected.has(item.id));
        const from = new Set(chosen.map((item) => item.libraryId));
        return (
          <MoveDocuments
            ids={chosen.map((item) => item.id)}
            libraries={uploadable}
            fromLibraryId={from.size === 1 ? [...from][0] : undefined}
            fromEncrypted={chosen.some((item) => item.encrypted)}
            onClose={() => setMoving(false)}
            onMoved={(outcome) => { setMoving(false); setSelected(null); setMoved(outcome); setRevision((n) => n + 1); }}
          />
        );
      })()}
    </DashboardShell>
  );
}

/** A snippet from the server, with the words that matched marked. They arrive
 *  between ‹ and ›; nothing of it is ever treated as markup. */
function MatchSnippet({ text }: { text: string }) {
  const parts = text.split(/(‹[^›]*›)/g);
  return (
    <span>
      {parts.map((part, index) => (part.startsWith("‹") && part.endsWith("›")
        ? <mark key={index}>{part.slice(1, -1)}</mark>
        : <span key={index}>{part}</span>))}
    </span>
  );
}

function DocumentCard({ item, formatLabel, selected, onToggle }: {
  item: DocumentItem;
  formatLabel: (id: string) => string;
  /** null while documents are not being chosen; otherwise whether this one is. */
  selected: boolean | null;
  onToggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  const href = documentHref(item.id);
  const Icon = item.image ? FileImage : FileText;
  return (
    <li>
      <a
        className={`document-card${selected ? " is-selected" : ""}`}
        href={href}
        // While choosing documents a card is a tick box, not a link.
        {...(selected !== null ? { role: "checkbox", "aria-checked": selected } : {})}
        onClick={(event) => {
          if (selected === null) { followRoute(event, href); return; }
          event.preventDefault();
          onToggle(item.id);
        }}
      >
        {selected !== null && <span className="document-card-check" aria-hidden="true">{selected && <Check size={14} />}</span>}
        <span className={`document-card-sheet${item.coverUrl ? " has-cover" : ""}`} aria-hidden="true">
          {item.coverUrl ? <img src={item.coverUrl} alt="" loading="lazy" /> : <Icon size={34} />}
          {item.encrypted && <span className="document-card-lock"><LockKeyhole size={16} strokeWidth={2.3} /></span>}
          <span className="document-card-format">{formatLabel(item.format)}</span>
        </span>
        <span className="document-card-text">
          <strong title={item.title}>{item.title}</strong>
          <small className="document-card-meta">
            {item.correspondent && <><span className="document-card-from" title={item.correspondent}>{item.correspondent}</span><span aria-hidden="true">·</span></>}
            <span>
              {item.documentDate ? formatDate(item.documentDate, "medium", { utc: true })
                // Beside a correspondent, the bare date leaves the name room.
                : item.correspondent ? formatDate(item.addedAt, "medium")
                : t("documents.addedOn", { date: formatDate(item.addedAt, "medium") })}
            </span>
          </small>
          <LifecycleBadge item={item} />
          <SensitiveBadge item={item} />
          <small className={`document-card-place${item.encrypted ? " is-encrypted" : ""}`} title={item.encrypted ? t("documents.panel.encrypted") : undefined}>
            {item.encrypted
              ? <><Lock size={13} aria-hidden="true" /><span className="sr-only">{t("documents.panel.encrypted")}: </span></>
              : <FolderClosed size={13} aria-hidden="true" />}
            <span>{item.folder ? `${item.libraryName} / ${item.folder}` : item.libraryName}</span>
          </small>
          {/* Where it is, then what kind of paper, then its tags: a line each, each with its icon. */}
          {item.category && (
            <small className="document-card-place document-card-category">
              <DocumentCategoryIcon icon={item.category.icon} size={13} />
              <span className="sr-only">{t("documents.field.category")}: </span>
              <span>{item.category.name}</span>
            </small>
          )}
          {item.tags.length > 0 && (
            <small className="document-card-place document-card-tags" title={item.tags.join(", ")}>
              <Tag size={13} aria-hidden="true" />
              <span className="sr-only">{t("documents.field.tags")}: </span>
              <span>{item.tags.join(" · ")}</span>
            </small>
          )}
          {item.match && (
            <small className="document-card-match">
              <span className="document-card-match-page">{t("documents.pageNumber", { page: item.match.page })}</span>
              <MatchSnippet text={item.match.snippet} />
            </small>
          )}
        </span>
      </a>
    </li>
  );
}

/** "Looks like a passport": on a paper kept as a plain file that looks sensitive.
 *  Nothing on one kept encrypted, which is where such papers belong. */
function SensitiveBadge({ item }: { item: DocumentItem }) {
  const { t } = useTranslation();
  const label = useSensitiveLabel();
  const first = item.sensitive?.[0];
  if (item.encrypted || !first) return null;
  return (
    <small className="document-card-life is-sensitive" title={t("documents.sensitive.badgeTitle")}>
      <ShieldAlert size={12} aria-hidden="true" />
      {t("documents.sensitive.looksLike", { kind: label(first) })}
    </small>
  );
}

/** Archived, expired, or expiring soon: a word on the card, nothing otherwise. */
function LifecycleBadge({ item }: { item: DocumentItem }) {
  const { t } = useTranslation();
  if (item.archivedAt) return <small className="document-card-life is-archived">{t("documents.status.archived")}</small>;
  if (!item.expiresOn) return null;
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const ymd = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const today = ymd(now);
  const soon = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 60));
  if (item.expiresOn < today) return <small className="document-card-life is-expired">{t("documents.lifecycle.expired")}</small>;
  if (item.expiresOn <= soon) {
    return <small className="document-card-life is-expiring">{t("documents.lifecycle.expires", { date: formatDate(item.expiresOn, "long", { utc: true }) })}</small>;
  }
  return null;
}
