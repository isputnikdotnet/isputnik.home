import { useCallback, useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Copy, FolderOpen } from "lucide-react";
import { api } from "../../api";
import { galleryLibraryHref, memberHref, navigate } from "../../router";
import { SessionContext } from "../../app/SessionContext";
import { Button } from "../../shared/Button";
import { formatDate } from "../../shared/dates";
import { MessageBox } from "../../shared/MessageBox";
import { formatBytes } from "../../shared/utils";
import { PhonesSection } from "./PhonesSection";
import { BackupActivity } from "./BackupActivity";
import { FamilyCopies } from "./FamilyCopies";
import { useQueryPage } from "../../shared/useQueryPage";

/** Warn this full, before phones are refused at the limit (server: sync/routes.ts NEAR_LIMIT). */
const NEAR_LIMIT = 0.9;

interface MyLibraryView {
  library: { id: string; name: string; adoptedAt: string | null; sizeBytes: number; items: number } | null;
  /** Why there is none: not set up ("off", "no_folder"), not turned on for them
   *  ("ask_admin") or paused by an admin ("paused"). */
  unavailable: "off" | "no_folder" | "ask_admin" | "paused" | null;
  sizeLimitBytes: number | null;
}

// Profile › My library: a private gallery library only this member can open —
// not other members, not admins (docs/photo-sync-plan.md, phase 1). See how much it
// holds against any limit, open it, and back phones up into it (PhonesSection,
// phase 2). Only an admin turns it on or pauses it, from the member's page (owner,
// 2026-12-10); without one this says whom to ask.
export function MyLibrarySection() {
  const { t } = useTranslation();
  const session = useContext(SessionContext);
  const [page, go] = useQueryPage();
  const [view, setView] = useState<MyLibraryView | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setView(await api<MyLibraryView>("/api/profile/personal-library"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("profile.myLibrary.loadFailed"));
    }
  }, [t]);

  useEffect(() => { if (page !== "backup" && page !== "copies") void load(); }, [load, page]);

  const library = view?.library ?? null;
  const limit = view?.sizeLimitBytes ?? null;

  if (page === "backup") return <BackupActivity onBack={() => go(null)} />;
  if (page === "copies") return <FamilyCopies onBack={() => go(null)} />;

  return (
    <section className="opds-access" aria-labelledby="my-library-heading">
      <h2 id="my-library-heading">{t("profile.myLibrary.heading")}</h2>
      <p className="opds-intro">{t("profile.myLibrary.intro")}</p>

      {error && <MessageBox tone="error" title={t("profile.myLibrary.errorTitle")}>{error}</MessageBox>}

      {library && (
        <>
          {library.adoptedAt && (
            <MessageBox tone="info" title={t("profile.myLibrary.adoptedTitle")}>
              {t("profile.myLibrary.adoptedBody", { name: library.name, date: formatDate(library.adoptedAt) })}
            </MessageBox>
          )}
          <dl className="my-library-facts">
            <dt>{t("profile.myLibrary.nameLabel")}</dt>
            <dd>{library.name}</dd>
            <dt>{t("profile.myLibrary.sizeLabel")}</dt>
            <dd>
              {limit != null
                ? t("profile.myLibrary.sizeOfLimit", { used: formatBytes(library.sizeBytes), limit: formatBytes(limit) })
                : formatBytes(library.sizeBytes)}
              {" · "}
              {t("profile.myLibrary.items", { count: library.items })}
            </dd>
          </dl>
          {limit != null && library.sizeBytes >= limit && (
            <MessageBox tone="warning" title={t("profile.myLibrary.fullTitle")}>{t("profile.myLibrary.fullBody")}</MessageBox>
          )}
          {/* Before the limit, not at it (phase 5): phones are refused once it is reached. */}
          {limit != null && library.sizeBytes < limit && library.sizeBytes >= limit * NEAR_LIMIT && (
            <MessageBox tone="warning" title={t("profile.myLibrary.nearLimitTitle", { percent: Math.floor((library.sizeBytes / limit) * 100) })}>
              {t("profile.myLibrary.nearLimitBody", { left: formatBytes(limit - library.sizeBytes) })}
            </MessageBox>
          )}
          <p className="opds-intro">{t("profile.myLibrary.notBackup")}</p>
          <div className="opds-actions">
            <Button variant="primary" onClick={() => navigate(galleryLibraryHref(library.id))}>
              <FolderOpen size={16} aria-hidden="true" />
              {t("profile.myLibrary.open")}
            </Button>
            <Button variant="secondary" onClick={() => go("backup")}>
              <BarChart3 size={16} aria-hidden="true" />
              {t("profile.backupActivity.title")}
            </Button>
            <Button variant="secondary" onClick={() => go("copies")}>
              <Copy size={16} aria-hidden="true" />
              {t("profile.familyCopies.title")}
            </Button>
          </div>
          <PhonesSection />
        </>
      )}

      {view && !library && view.unavailable && (
        <MessageBox
          tone="info"
          title={view.unavailable === "ask_admin"
            ? t("profile.myLibrary.askAdminTitle")
            : view.unavailable === "paused" ? t("profile.myLibrary.pausedTitle") : t("profile.myLibrary.unavailableTitle")}
          // An admin turns their own on where they turn anyone's on: their page under Users.
          action={session?.isAdminSession && (view.unavailable === "ask_admin" || view.unavailable === "paused")
            ? <Button variant="secondary" compact onClick={() => navigate(memberHref(session.user.id))}>{t("profile.myLibrary.turnOnAsAdmin")}</Button>
            : undefined}
        >
          {t(`profile.myLibrary.unavailable.${view.unavailable}`)}
        </MessageBox>
      )}
    </section>
  );
}
