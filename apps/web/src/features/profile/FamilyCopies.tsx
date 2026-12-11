import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, FolderOpen, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../../api";
import { galleryLibraryHref, navigate, profileHref } from "../../router";
import { Button } from "../../shared/Button";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { MessageBox } from "../../shared/MessageBox";
import { Pager } from "../../shared/Pager";
import { PageBack } from "../../shared/useQueryPage";
import { formatDateTime, formatNumber } from "../../shared/dates";
import { formatBytes } from "../../shared/utils";
import "../../styles/family-copies.css";

interface FamilyCopy {
  itemId: string;
  relativePath: string;
  kind: "photo" | "video";
  size: number;
  takenAt: string | null;
  coverUrl: string | null;
  matches: { itemId: string; libraryId: string; libraryName: string; relativePath: string }[];
}

interface FamilyCopiesView {
  libraryId: string;
  targets: { id: string; name: string }[];
  total: number;
  totalBytes: number;
  pending: number;
  checking: { processed: number; total: number; startedAt: string } | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  page: number;
  totalPages: number;
  copies: FamilyCopy[];
}

interface DeleteCounts { done: number; notCopies: number; locked: number; missing: number; failed: number; error?: string }

const URL = "/api/profile/personal-library/family-copies";

// Profile › My library › Copies in family libraries (server: personal/family-copies.ts).
// The owner's own duplicate check: photos in their personal library that are byte for
// byte already in a family library they can open, and a way to delete THEIR copies.
// The cleanup wizard never reads a personal library (its results are every admin's),
// so this is the only place the two meet. Family copies are never touched.
export function FamilyCopies({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [view, setView] = useState<FamilyCopiesView | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirm, setConfirm] = useState<"selected" | "all" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [outcome, setOutcome] = useState<DeleteCounts | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const sequence = ++request.current;
    try {
      const next = await api<FamilyCopiesView>(`${URL}?page=${page}`);
      if (sequence !== request.current) return;
      setView(next);
      setError("");
    } catch (err) {
      if (sequence === request.current) setError(err instanceof Error ? err.message : t("profile.familyCopies.loadFailed"));
    }
  }, [page, t]);

  // A response that arrives after the page left (or its page changed) is dropped.
  const forgetPending = useCallback(() => { ++request.current; }, []);
  useEffect(() => { void load(); return forgetPending; }, [load, forgetPending]);

  // While a check reads files, follow it.
  const checking = view?.checking != null;
  useEffect(() => {
    if (!checking) return;
    const timer = window.setInterval(() => { void load(); }, 1500);
    return () => window.clearInterval(timer);
  }, [checking, load]);

  const startCheck = async () => {
    setOutcome(null);
    try {
      setView(await api<FamilyCopiesView>(`${URL}/check`, { method: "POST" }));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("profile.familyCopies.checkFailed"));
    }
  };

  const toggle = (itemId: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(itemId)) next.delete(itemId); else next.add(itemId);
    return next;
  });
  const pageIds = view?.copies.map((copy) => copy.itemId) ?? [];
  const pageAllSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const togglePage = () => setSelected((current) => {
    const next = new Set(current);
    for (const id of pageIds) { if (pageAllSelected) next.delete(id); else next.add(id); }
    return next;
  });

  const confirmCount = confirm === "all" ? view?.total ?? 0 : selected.size;
  const runDelete = async () => {
    setDeleting(true);
    setDeleteError("");
    try {
      const body = confirm === "all" ? { all: true } : { itemIds: [...selected] };
      const counts = await api<DeleteCounts>(`${URL}/delete`, { method: "POST", body: JSON.stringify(body) });
      setOutcome(counts);
      setSelected(new Set());
      setConfirm(null);
      await load();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t("profile.familyCopies.deleteFailed"));
    } finally {
      setDeleting(false);
    }
  };

  const targetNames = view?.targets.map((target) => target.name).join(", ") ?? "";

  return <section className="family-copies" aria-labelledby="family-copies-title">
    <PageBack label={t("profile.myLibrary.heading")} href={profileHref("library")} onBack={onBack} />
    <div className="family-copies-head">
      <div>
        <h2 id="family-copies-title">{t("profile.familyCopies.title")}</h2>
        <p>{t("profile.familyCopies.intro")}</p>
      </div>
      <div className="family-copies-actions">
        {view && <Button variant="secondary" onClick={() => navigate(galleryLibraryHref(view.libraryId))}>
          <FolderOpen size={16} aria-hidden="true" />{t("profile.myLibrary.open")}
        </Button>}
        {view && view.targets.length > 0 && <Button variant="primary" onClick={() => void startCheck()} disabled={checking}>
          <RefreshCw size={16} aria-hidden="true" />{checking ? t("profile.familyCopies.checking") : t("profile.familyCopies.check")}
        </Button>}
      </div>
    </div>

    {error && <MessageBox tone="error" title={t("profile.familyCopies.loadFailed")}>{error}</MessageBox>}
    {!view && !error && <p role="status" className="family-copies-muted">{t("profile.familyCopies.loading")}</p>}

    {view && <>
      {view.targets.length === 0
        ? <MessageBox tone="info" title={t("profile.familyCopies.noTargetsTitle")}>{t("profile.familyCopies.noTargets")}</MessageBox>
        : <p className="family-copies-muted">
            {t("profile.familyCopies.comparedWith", { names: targetNames })}
            {view.lastCheckedAt && <>{" · "}{t("profile.familyCopies.lastChecked", { time: formatDateTime(view.lastCheckedAt) })}</>}
          </p>}

      {view.checking && <MessageBox tone="info" title={t("profile.familyCopies.checking")}>
        <p>{t("profile.familyCopies.progress", { processed: formatNumber(view.checking.processed), total: formatNumber(view.checking.total) })}</p>
        <progress className="family-copies-progress" max={Math.max(1, view.checking.total)} value={view.checking.processed}
          aria-label={t("profile.familyCopies.checking")} />
      </MessageBox>}
      {view.lastError && !view.checking && <MessageBox tone="error" title={t("profile.familyCopies.checkFailed")}>{view.lastError}</MessageBox>}
      {!view.checking && view.pending > 0 && <MessageBox tone="warning" title={t("profile.familyCopies.pendingTitle", { count: view.pending })}
        action={<Button variant="secondary" compact onClick={() => void startCheck()}>{t("profile.familyCopies.check")}</Button>}>
        {t("profile.familyCopies.pendingBody")}
      </MessageBox>}

      {outcome && <MessageBox tone={outcome.failed > 0 ? "warning" : "success"} title={t("profile.familyCopies.deleted", { count: outcome.done })}>
        <p>{t("profile.familyCopies.deletedBody")}</p>
        {outcome.notCopies > 0 && <p>{t("profile.familyCopies.notCopies", { count: outcome.notCopies })}</p>}
        {outcome.locked > 0 && <p>{t("profile.familyCopies.locked", { count: outcome.locked })}</p>}
        {outcome.failed > 0 && <p>{t("profile.familyCopies.failed", { count: outcome.failed })}{outcome.error ? ` ${outcome.error}` : ""}</p>}
      </MessageBox>}

      {view.targets.length > 0 && !view.checking && view.pending === 0 && view.total === 0 && !outcome &&
        <MessageBox tone="success" title={t("profile.familyCopies.noneTitle")}>{t("profile.familyCopies.none")}</MessageBox>}

      {view.total > 0 && <section className="family-copies-card" aria-labelledby="family-copies-found">
        <div className="family-copies-card-head">
          <h3 id="family-copies-found"><Copy size={18} aria-hidden="true" />
            {t("profile.familyCopies.found", { count: view.total, size: formatBytes(view.totalBytes) })}</h3>
          <div className="family-copies-actions">
            {selected.size > 0 && <Button variant="danger" compact onClick={() => setConfirm("selected")}>
              <Trash2 size={15} aria-hidden="true" />{t("profile.familyCopies.deleteSelected", { count: selected.size })}
            </Button>}
            <Button variant={selected.size > 0 ? "secondary" : "danger"} compact onClick={() => setConfirm("all")}>
              {t("profile.familyCopies.deleteAll", { count: view.total })}
            </Button>
          </div>
        </div>
        <label className="family-copies-select-page">
          <input type="checkbox" checked={pageAllSelected} onChange={togglePage} />
          {t("profile.familyCopies.selectPage")}
        </label>
        <ul className="family-copies-list">
          {view.copies.map((copy) => <li key={copy.itemId} className={selected.has(copy.itemId) ? "is-selected" : undefined}>
            <label className="family-copies-row">
              <input type="checkbox" checked={selected.has(copy.itemId)} onChange={() => toggle(copy.itemId)}
                aria-label={t("profile.familyCopies.selectOne", { name: copy.relativePath })} />
              {copy.coverUrl
                ? <img className="family-copies-thumb" src={copy.coverUrl} alt="" loading="lazy" />
                : <span className="family-copies-thumb" aria-hidden="true" />}
              <span className="family-copies-text">
                <strong>{copy.relativePath}</strong>
                <small>{formatBytes(copy.size)}{copy.kind === "video" ? ` · ${t("profile.familyCopies.video")}` : ""}</small>
                {copy.matches.map((match) => <small key={match.itemId} className="family-copies-match">
                  {t("profile.familyCopies.alsoIn", { library: match.libraryName, path: match.relativePath })}
                </small>)}
              </span>
            </label>
          </li>)}
        </ul>
        <Pager page={view.page} totalPages={view.totalPages} onChange={setPage} label={t("profile.familyCopies.pages")} />
      </section>}
    </>}

    {confirm && <ConfirmDialog
      title={t("profile.familyCopies.confirmTitle", { count: confirmCount })}
      confirmLabel={t("profile.familyCopies.confirmLabel")}
      busyLabel={t("profile.familyCopies.deleting")}
      confirmIcon={<Trash2 size={16} aria-hidden="true" />}
      danger
      rich
      busy={deleting}
      error={deleteError}
      onConfirm={() => void runDelete()}
      onCancel={() => { setConfirm(null); setDeleteError(""); }}
    >
      <p>{t("profile.familyCopies.confirmBody")}</p>
      <p>{t("profile.familyCopies.confirmNotMoved")}</p>
    </ConfirmDialog>}
  </section>;
}
