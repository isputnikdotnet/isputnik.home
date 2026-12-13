import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Gauge, Home, ListChecks, Menu, Search } from "lucide-react";
import type { PublicUser } from "../../api";
import { DashboardShell } from "../../app/DashboardShell";
import { CONTROL_ALIAS_QUERY, controlHref, diagnosticsPartHref, followRoute, followReplace } from "../../router";
import type { ControlSection, DiagnosticsPart, DiagnosticsTab, MemberAccessSection, MemberPageTab } from "../../router";
import {
  APPLICATIONS,
  CONTROL_GROUPS,
  DASHBOARD_AREA,
  appLabel,
  areaLabel,
  areasOf,
  currentFrom,
  groupLabel,
  kindLabel,
  placeOf,
  rowLabel,
  tabLabel,
  tabRowFor,
  type ControlPlace,
  type ControlTabDef
} from "./nav";
import { ControlSearch, useControlSearchShortcut } from "./ControlSearch";
import { useAnchorScroll } from "./useAnchorScroll";
import { LoadErrorBoundary } from "../../shared/LoadErrorBoundary";
import { useSession } from "../../app/SessionContext";
// The control panel's own stylesheet: it loads with this page, not on every route (docs/css-map.md).
import "../../styles/admin.css";
import { Button } from "../../shared/Button";
import { Modal } from "../../shared/Modal";
import { useIsMobile } from "../../shared/useIsMobile";
import { RouteTab } from "../../shared/RouteTab";
import { BackBarSlot } from "./ControlBackBar";

// Each section is its own chunk, loaded when its tab is first opened. Imported
// statically they made this page one ~700 KB file — the dashboard's charts, the
// backup and security screens, the duplicate cleanup — downloaded whole to show
// any one tab. The page itself is now just the nav and the tab row.
const UsersSection = lazy(() => import("./sections/UsersSection").then((m) => ({ default: m.UsersSection })));
const InvitesSection = lazy(() => import("./sections/InvitesSection").then((m) => ({ default: m.InvitesSection })));
const AppSetupSection = lazy(() => import("./sections/AppSetupSection").then((m) => ({ default: m.AppSetupSection })));
const WorkspaceStatusLine = lazy(() => import("./sections/AppSetupSection").then((m) => ({ default: m.WorkspaceStatusLine })));
const ServicesSection = lazy(() => import("./sections/ServicesSection").then((m) => ({ default: m.ServicesSection })));
const SecurityMembersSection = lazy(() => import("./sections/SecurityMembersSection").then((m) => ({ default: m.SecurityMembersSection })));
const ApplicationsSection = lazy(() => import("./sections/ApplicationsSection").then((m) => ({ default: m.ApplicationsSection })));
const GenresSection = lazy(() => import("./sections/GenresSection").then((m) => ({ default: m.GenresSection })));
const LogsSection = lazy(() => import("./sections/LogsSection").then((m) => ({ default: m.LogsSection })));
const DiagnosticsSection = lazy(() => import("./sections/DiagnosticsSection").then((m) => ({ default: m.DiagnosticsSection })));
const AboutSection = lazy(() => import("./sections/AboutSection").then((m) => ({ default: m.AboutSection })));
const StorageSection = lazy(() => import("./sections/StorageSection").then((m) => ({ default: m.StorageSection })));
const StorageContentsSection = lazy(() => import("./sections/StorageContentsSection").then((m) => ({ default: m.StorageContentsSection })));
const LibrariesSection = lazy(() => import("./sections/LibrariesSection").then((m) => ({ default: m.LibrariesSection })));
const DashboardSection = lazy(() => import("./sections/DashboardSection").then((m) => ({ default: m.DashboardSection })));
const ActivitySection = lazy(() => import("./sections/ActivitySection").then((m) => ({ default: m.ActivitySection })));
const LibraryStatsSection = lazy(() => import("./sections/LibraryStatsSection").then((m) => ({ default: m.LibraryStatsSection })));
const TasksSection = lazy(() => import("./sections/TasksSection").then((m) => ({ default: m.TasksSection })));
const SignInsSection = lazy(() => import("./sections/SignInsSection").then((m) => ({ default: m.SignInsSection })));
const SignInLocationsSection = lazy(() => import("./sections/SignInsSection").then((m) => ({ default: m.SignInLocationsSection })));
const AlertsSection = lazy(() => import("./sections/AlertsSection").then((m) => ({ default: m.AlertsSection })));
const BackupSection = lazy(() => import("./sections/BackupSection").then((m) => ({ default: m.BackupSection })));
const CategoriesSection = lazy(() => import("./sections/CategoriesSection").then((m) => ({ default: m.CategoriesSection })));
const CategoryEditorPage = lazy(() => import("./sections/CategoriesSection").then((m) => ({ default: m.CategoryEditorPage })));
const MemberPage = lazy(() => import("./members/MemberPage").then((m) => ({ default: m.MemberPage })));
const DiagnosticsPartPage = lazy(() => import("./diagnostics/PartPage").then((m) => ({ default: m.DiagnosticsPartPage })));
const GroupPage = lazy(() => import("./members/GroupPage").then((m) => ({ default: m.GroupPage })));
const TagsSection = lazy(() => import("./sections/TagsSection").then((m) => ({ default: m.TagsSection })));
const GroupsSection = lazy(() => import("./sections/GroupsSection").then((m) => ({ default: m.GroupsSection })));
const ScheduledJobsSection = lazy(() => import("./sections/ScheduledJobsSection").then((m) => ({ default: m.ScheduledJobsSection })));
const QuotesSection = lazy(() => import("./sections/QuotesSection").then((m) => ({ default: m.QuotesSection })));
const MissingPhotosSection = lazy(() => import("./sections/MissingPhotosSection").then((m) => ({ default: m.MissingPhotosSection })));
const RecognitionSection = lazy(() => import("./sections/RecognitionSection").then((m) => ({ default: m.RecognitionSection })));
const VideoStreamingSection = lazy(() => import("./sections/VideoStreamingSection").then((m) => ({ default: m.VideoStreamingSection })));
const DuplicateCleanupSection = lazy(() => import("./sections/duplicates/DuplicateCleanupSection").then((m) => ({ default: m.DuplicateCleanupSection })));
const AppearanceSection = lazy(() => import("./sections/AppearanceSection").then((m) => ({ default: m.AppearanceSection })));
const MailSection = lazy(() => import("./sections/MailSection").then((m) => ({ default: m.MailSection })));
const AlertSettingsSection = lazy(() => import("./sections/AlertSettingsSection").then((m) => ({ default: m.AlertSettingsSection })));
const NotificationsSection = lazy(() => import("./sections/NotificationsSection").then((m) => ({ default: m.NotificationsSection })));
const DocumentCategoriesSection = lazy(() => import("./sections/DocumentCategoriesSection").then((m) => ({ default: m.DocumentCategoriesSection })));
const DocumentCorrespondentsSection = lazy(() => import("./sections/DocumentCorrespondentsSection").then((m) => ({ default: m.DocumentCorrespondentsSection })));
const DocumentSettingsSection = lazy(() => import("./sections/DocumentSettingsSection").then((m) => ({ default: m.DocumentSettingsSection })));
const StorySettingsSection = lazy(() => import("./sections/StorySettingsSection").then((m) => ({ default: m.StorySettingsSection })));
const PhotoSharingSection = lazy(() => import("./sections/PhotoSharingSection").then((m) => ({ default: m.PhotoSharingSection })));
const AppsAccessSection = lazy(() => import("./sections/AppsSection").then((m) => ({ default: m.AppsAccessSection })));
const PairingSection = lazy(() => import("./sections/PairingSection").then((m) => ({ default: m.PairingSection })));
const VideoSettingsSection = lazy(() => import("./sections/VideoSettingsSection").then((m) => ({ default: m.VideoSettingsSection })));
const VideoDownloadsSection = lazy(() => import("./sections/VideoSettingsSection").then((m) => ({ default: m.VideoDownloadsSection })));
const MapsSection = lazy(() => import("./sections/maps/MapsSection").then((m) => ({ default: m.MapsSection })));
const MapSetupSection = lazy(() => import("./sections/maps/MapSetupSection").then((m) => ({ default: m.MapSetupSection })));
const SecuritySection = lazy(() => import("./sections/SecuritySection").then((m) => ({ default: m.SecuritySection })));
const PhoneSyncSection = lazy(() => import("./sections/PhoneSyncSection").then((m) => ({ default: m.PhoneSyncSection })));
const RecycleBinSection = lazy(() => import("./sections/RecycleBinSection").then((m) => ({ default: m.RecycleBinSection })));

/** One account's page (members/MemberPage), a sub-page of Users the way the
 *  category editor is one of Categories. */
export interface MemberPageTarget {
  userId: string;
  tab: MemberPageTab;
  section?: MemberAccessSection;
}

/** One group's page (members/GroupPage), a sub-page of Groups. */
export interface GroupPageTarget {
  groupId: string;
}

export function ControlPanelPage({
  section,
  categoryId,
  libraryId,
  member,
  group,
  diagnosticsPart,
  diagnosticsTab
}: {
  section: ControlSection;
  categoryId?: string | null;
  /** A library's Manage page, a sub-page of Libraries. */
  libraryId?: string;
  member?: MemberPageTarget;
  group?: GroupPageTarget;
  /** One part's page, a sub-page of Diagnostics, and which of its tabs. */
  diagnosticsPart?: DiagnosticsPart;
  diagnosticsTab?: DiagnosticsTab;
}) {
  const { user } = useSession();
  const { t } = useTranslation(["common", "control"]);
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  // The phone's page menu: opened from the strip on top and from the bar below.
  const [menuOpen, setMenuOpen] = useState(false);
  // Where every page's back line is drawn (ControlBackBar): the work area's top.
  const [backBarSlot, setBackBarSlot] = useState<HTMLElement | null>(null);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  // A page change — from the menu, search or a link on the page — closes the menu.
  useEffect(() => setMenuOpen(false), [section]);
  useControlSearchShortcut(openSearch);
  useAnchorScroll(section);

  // The category editor is a sub-page of Categories, not a tab of its own, so it
  // keeps the nav highlight but drops the tab row.
  const editingCategory = section === "categories" && categoryId !== undefined;
  // So is a member's page of Users: its tabs are its own, drawn by the page.
  // And a library's Manage page, of Libraries.
  const subPage = editingCategory || libraryId !== undefined || member !== undefined || group !== undefined || diagnosticsPart !== undefined;

  // An old address — an alias, or the Dashboard with a retired ?view= — shows the
  // page it meant; the address bar is then tidied to that page's own. replaceState,
  // so Back never returns to the dead address, and the rest of the query and the
  // hash ride along, because a Sign-ins link carrying ?ip=… is a dive, not a page.
  useEffect(() => {
    // A part page reached by an old address (Now playing → Live sessions).
    if (diagnosticsPart !== undefined) {
      const own = diagnosticsPartHref(diagnosticsPart, diagnosticsTab ?? "overview");
      if (window.location.pathname !== own) window.history.replaceState(window.history.state, "", `${own}${window.location.search}${window.location.hash}`);
      return;
    }
    if (categoryId !== undefined || libraryId !== undefined || member !== undefined || group !== undefined || diagnosticsPart !== undefined) return;
    const canonical = controlHref(section);
    const params = new URLSearchParams(window.location.search);
    if (window.location.pathname === canonical && !params.has("view")) return;
    params.delete("view");
    for (const [key, value] of Object.entries(CONTROL_ALIAS_QUERY[window.location.pathname] ?? {})) {
      if (!params.has(key)) params.set(key, value);
    }
    const query = params.toString();
    window.history.replaceState(window.history.state, "", `${canonical}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [section, categoryId, libraryId, member, group, diagnosticsPart, diagnosticsTab]);

  // Where the page sits — a shared page (Tags, Book categories) by the ?from= it
  // was opened with — and so which row to draw: the workspace's, or the group's.
  const place = placeOf(section, currentFrom());
  // Only a workspace draws a row across the page (Setup · Device Sync · Organize ·
  // Settings, never more than four); a group's pages are listed under it in the
  // sidebar instead.
  // The Dashboard and Security & Members' two sections draw one the same way.
  const tabs = place.app || place.area ? tabRowFor(place) : [];
  // On a phone the menu lists every page, and its button names the one you are on,
  // so the tab row would be a third copy squeezed into 375px.
  const isMobile = useIsMobile();

  return (
    <DashboardShell
      active="control"
      sideNav={
        isMobile
          ? <ControlPanelPhoneStrip section={section} place={place} menuOpen={menuOpen} onMenu={openMenu} />
          : <ControlPanelNav place={place} section={section} onSearch={openSearch} />
      }
      bottomNav={
        isMobile
          ? <ControlPanelPhoneBar section={section} menuOpen={menuOpen} onMenu={openMenu} onSearch={openSearch} />
          : undefined
      }
    >
      <div className="control-panel control-panel-single">
        <section className={`work-area control-work${section === "backup" ? " backup-control-work" : ""}`}>
          {/* The back line, first on every page — above a workspace's tab row and
              status line, never under them (docs/UI-CONVENTIONS.md). */}
          <div ref={setBackBarSlot} className="control-backbar-slot" />
          <BackBarSlot.Provider value={backBarSlot}>
          {/* A group or workspace of one page draws no row. */}
          {!subPage && !isMobile && tabs.length > 1 && (
            <ControlTabs
              tabs={tabs}
              replaceVisit={(!!place.app || !!place.area) && !place.parent}
              selected={place.selected}
              label={t("control:nav.tabsAria", { group: place.app ? appLabel(place.app.key) : place.area ? areaLabel(place.area.key) : place.group ? groupLabel(place.group.key) : "" })}
            />
          )}
          {/* Inside the page, so the nav and tab row stay up while a section's
              chunk is on its way — or, offline, fails to arrive. */}
          <LoadErrorBoundary resetKey={`${section}:${categoryId ?? ""}:${libraryId ?? ""}:${member?.userId ?? ""}:${group?.groupId ?? ""}`}>
            <Suspense fallback={<p className="muted">{t("control:ui.loading")}</p>}>
              {/* In a workspace, past Setup: whether the application is ready, in
                  one line, with the way back to Setup. */}
              {!subPage && place.app && place.app.key !== "shared" && tabs.find((tab) => tab.section === place.selected)?.kind !== "setup" && (
                <WorkspaceStatusLine app={place.app.key} />
              )}
              <ControlSectionBody section={section} categoryId={categoryId} libraryId={libraryId} member={member} group={group} diagnosticsPart={diagnosticsPart} diagnosticsTab={diagnosticsTab} currentUser={user} />
            </Suspense>
          </LoadErrorBoundary>
          </BackBarSlot.Provider>
        </section>
      </div>

      {isMobile && menuOpen && <ControlPanelPhoneMenu section={section} place={place} onClose={closeMenu} />}
      {searchOpen && <ControlSearch onClose={() => setSearchOpen(false)} />}
    </DashboardShell>
  );
}

function ControlSectionBody({
  section,
  categoryId,
  libraryId,
  member,
  group,
  diagnosticsPart,
  diagnosticsTab,
  currentUser
}: {
  section: ControlSection;
  categoryId?: string | null;
  libraryId?: string;
  member?: MemberPageTarget;
  group?: GroupPageTarget;
  diagnosticsPart?: DiagnosticsPart;
  diagnosticsTab?: DiagnosticsTab;
  currentUser: PublicUser;
}) {
  switch (section) {
    case "dashboard":       return <DashboardSection />;
    case "securityMembers": return <SecurityMembersSection />;
    case "activity":        return <ActivitySection />;
    case "libraryStats":    return <LibraryStatsSection />;
    case "logs":            return <LogsSection />;
    case "diagnostics":     return diagnosticsPart ? <DiagnosticsPartPage part={diagnosticsPart} tab={diagnosticsTab ?? "overview"} /> : <DiagnosticsSection />;

    case "libraries":       return <LibrariesSection libraryId={libraryId} />;
    case "applications":    return <ApplicationsSection />;
    case "gallerySetup":    return <AppSetupSection app="gallery" />;
    case "videosSetup":     return <AppSetupSection app="videos" />;
    case "ebooksSetup":     return <AppSetupSection app="ebooks" />;
    case "audiobooksSetup": return <AppSetupSection app="audiobooks" />;
    case "documentsSetup": return <AppSetupSection app="documents" />;
    case "documentSettings": return <DocumentSettingsSection />;
    case "documentCategories": return <DocumentCategoriesSection />;
    case "documentCorrespondents": return <DocumentCorrespondentsSection />;
    case "storiesSetup":    return <AppSetupSection app="stories" />;
    case "familyTreeSetup": return <AppSetupSection app="familyTree" />;
    case "gamesSetup":      return <AppSetupSection app="games" />;
    case "phoneSync":       return <PhoneSyncSection />;
    case "storage":         return <StorageSection />;
    case "storageContents": return <StorageContentsSection />;
    case "categories":      return categoryId !== undefined ? <CategoryEditorPage categoryId={categoryId} /> : <CategoriesSection />;
    case "tags":            return <TagsSection />;
    case "genres":          return <GenresSection />;

    case "users":           return member
      ? <MemberPage key={member.userId} userId={member.userId} tab={member.tab} section={member.section} currentUser={currentUser} />
      : <UsersSection currentUser={currentUser} />;
    case "groups":          return group ? <GroupPage groupId={group.groupId} /> : <GroupsSection />;
    case "invites":         return <InvitesSection />;

    case "signIns":         return <SignInsSection />;
    case "signInLocations": return <SignInLocationsSection />;
    case "alerts":          return <AlertsSection />;
    case "security":
    case "securityPolicies":
    case "securityTrusted":
    case "securityBlocked": return <SecuritySection section={section} />;

    case "tasks":           return <TasksSection />;
    case "scheduledJobs":   return <ScheduledJobsSection />;
    case "backup":          return <BackupSection />;
    case "recycleBin":      return <RecycleBinSection currentUser={currentUser} />;
    case "duplicateCleanup": return <DuplicateCleanupSection currentUser={currentUser} />;
    case "missingPhotos":   return <MissingPhotosSection />;
    case "videoStreaming":  return <VideoStreamingSection />;
    case "recognition":     return <RecognitionSection />;

    case "appsAccess":      return <AppsAccessSection />;
    case "photoSharing":    return <PhotoSharingSection />;
    case "services":        return <ServicesSection />;
    case "appsSetup":       return <PairingSection />;
    case "videoSettings":   return <VideoSettingsSection />;
    case "videoDownloads":  return <VideoDownloadsSection />;

    case "appearance":      return <AppearanceSection />;
    case "quotes":          return <QuotesSection />;
    case "mapSetup":        return <MapSetupSection />;
    case "maps":            return <MapsSection />;
    case "storySettings":   return <StorySettingsSection />;
    case "email":           return <MailSection />;
    case "notifications":   return <NotificationsSection />;
    case "alertSettings":   return <AlertSettingsSection />;
    case "about":           return <AboutSection />;
  }
}

function ControlPanelNav({ place, section, onSearch }: { place: ControlPlace; section: ControlSection; onSearch: () => void }) {
  const { t } = useTranslation(["common", "control"]);
  const dashboardHref = controlHref("dashboard");
  // Lit on its tabs too (Sign-ins, Sign-in locations).
  const onDashboard = place.area?.key === "dashboard";

  return (
    <nav className="home-control-nav" aria-label={t("control:nav.aria")}>
      {/* The way back out, first — the same position Home holds in the main nav,
          so leaving the control panel is where the hand already expects it. */}
      <a className="home-nav-link control-nav-exit" href="/" onClick={(event) => followRoute(event, "/")}>
        <Home size={21} aria-hidden="true" />
        <span>{t("control:nav.exit")}</span>
      </a>

      <div className="home-control-group">
        {/* The panel's own name opens the Dashboard, which is in no group. */}
        <a
          className={`home-nav-link control-nav-title${onDashboard ? " is-active" : ""}`}
          href={dashboardHref}
          aria-current={section === "dashboard" ? "page" : undefined}
          onClick={(event) => followRoute(event, dashboardHref)}
        >
          <Gauge size={21} aria-hidden="true" />
          <span>{t("control:nav.dashboard")}</span>
        </a>
        {CONTROL_GROUPS.map((group) => {
          const Icon = group.icon;
          const active = group.key === place.group?.key;
          // Each group links to its first tab, which is its landing page.
          const href = controlHref(group.tabs[0].section);
          // The group you are in opens here and lists its pages — the sidebar has the
          // height a tab row across the page did not (Security & Members has ten).
          // Applications lists the applications; a workspace keeps its own short row.
          const areas = areasOf(group.key);
          const pages = !active || (group.key === "applications" && !place.app)
            ? []
            : areas.length > 0
              // Security & Members lists its two sections; each draws its own row.
              ? areas.map((area) => ({ key: area.key as string, label: areaLabel(area.key), section: area.tabs[0].section, current: place.area?.key === area.key }))
            : group.key === "applications"
              // Not Shared (Tags): the Applications directory lists it under Shared tools (owner, 2026-11-19).
              ? APPLICATIONS.filter((app) => app.key !== "shared").map((app) => ({ key: app.key, label: appLabel(app.key), section: app.tabs[0].section, current: place.app?.key === app.key }))
              : group.tabs.map((tab) => ({ key: tab.section, label: tabLabel(tab.section), section: tab.section, current: tab.section === place.selected }));
          return (
            <div key={group.key} className="control-nav-group">
              <a
                className={`home-nav-link${active ? " is-active" : ""}`}
                href={href}
                aria-current={active && pages.length === 0 ? "page" : undefined}
                aria-expanded={pages.length > 0 ? true : undefined}
                onClick={(event) => followRoute(event, href)}
              >
                <Icon size={21} aria-hidden="true" />
                <span>{groupLabel(group.key)}</span>
              </a>
              {pages.length > 0 && (
                <ul className="control-subnav" aria-label={groupLabel(group.key)}>
                  {pages.map((page) => {
                    const pageHref = controlHref(page.section);
                    return (
                      <li key={page.key}>
                        <a
                          className={page.current ? "is-active" : undefined}
                          href={pageHref}
                          aria-current={page.current ? "page" : undefined}
                          onClick={(event) => followRoute(event, pageHref)}
                        >
                          {page.label}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {/* Under the groups: search is a way into them, so it sits after the list
          it searches rather than above it. */}
      <Button variant="bare" className="control-search-trigger" onClick={onSearch}>
        <Search size={18} aria-hidden="true" />
        <span>{t("control:nav.searchTrigger")}</span>
        <kbd aria-hidden="true">Ctrl K</kbd>
      </Button>
    </nav>
  );
}

// The panel on a phone is three pieces, all drawn from nav.ts so they can never
// disagree with the desktop nav and tab rows:
//   * a one-line strip on top that says where you are (and opens the menu);
//   * a bar along the bottom, where the thumb is and where every other part of
//     the app keeps its tabs — Home · Menu · Tasks · Search;
//   * the menu: every group and page in one list, rising from the bottom.
function ControlPanelPhoneStrip({
  section,
  place,
  menuOpen,
  onMenu
}: {
  section: ControlSection;
  place: ControlPlace;
  menuOpen: boolean;
  onMenu: () => void;
}) {
  const { t } = useTranslation(["common", "control"]);
  const ActiveIcon = place.app?.icon ?? place.group?.icon ?? Gauge;
  // Where you are: the application inside Applications, the section inside Security &
  // Members, else the group, else the Dashboard (over its tabs) or the panel itself.
  const where = place.app ? appLabel(place.app.key)
    : place.area && (place.group || section !== "dashboard") ? areaLabel(place.area.key)
    : place.group ? groupLabel(place.group.key) : t("control:nav.aria");

  return (
    <nav className="home-control-nav control-phone-nav" aria-label={t("control:nav.aria")}>
      <Button
        variant="bare"
        className="control-phone-menu-trigger"
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        aria-label={t("control:nav.menuOpen", { page: `${where} › ${tabLabel(section)}` })}
        onClick={onMenu}
      >
        <ActiveIcon size={17} aria-hidden="true" />
        {where !== tabLabel(section) && <><small>{where}</small>
          <ChevronRight className="control-phone-menu-sep" size={14} aria-hidden="true" /></>}
        <strong>{tabLabel(section)}</strong>
        <ChevronDown className="control-phone-menu-chevron" size={16} aria-hidden="true" />
      </Button>
    </nav>
  );
}

// Tasks is the one page with a slot of its own: it is where a scan, a backup or a
// cleanup is followed, and following one is what the panel is opened for on a phone.
const PHONE_BAR_SHORTCUT: ControlSection = "tasks";

function ControlPanelPhoneBar({
  section,
  menuOpen,
  onMenu,
  onSearch
}: {
  section: ControlSection;
  menuOpen: boolean;
  onMenu: () => void;
  onSearch: () => void;
}) {
  const { t } = useTranslation(["common", "control"]);
  const shortcutHref = controlHref(PHONE_BAR_SHORTCUT);
  const onShortcut = section === PHONE_BAR_SHORTCUT;

  return (
    <nav className="home-mobile-nav control-phone-bar" aria-label={t("control:nav.barAria")}>
      <a className="home-mobile-nav-item" href="/" onClick={(event) => followRoute(event, "/")}>
        <Home size={20} aria-hidden="true" />
        <span>{t("control:nav.exit")}</span>
      </a>
      {/* Lit on every page but the shortcut's: any other page is one you reach
          through the menu, so this is the tab you are standing in. */}
      <Button
        variant="bare"
        className={`home-mobile-nav-item${!onShortcut ? " is-active" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={onMenu}
      >
        <Menu size={20} aria-hidden="true" />
        <span>{t("control:nav.menu")}</span>
      </Button>
      <a
        className={`home-mobile-nav-item${onShortcut ? " is-active" : ""}`}
        href={shortcutHref}
        aria-current={onShortcut ? "page" : undefined}
        onClick={(event) => followRoute(event, shortcutHref)}
      >
        <ListChecks size={20} aria-hidden="true" />
        <span>{tabLabel(PHONE_BAR_SHORTCUT)}</span>
      </a>
      <Button variant="bare" className="home-mobile-nav-item" aria-haspopup="dialog" onClick={onSearch}>
        <Search size={20} aria-hidden="true" />
        <span>{t("control:nav.search")}</span>
      </Button>
    </nav>
  );
}

function ControlPanelPhoneMenu({ section, place, onClose }: { section: ControlSection; place: ControlPlace; onClose: () => void }) {
  const { t } = useTranslation(["common", "control"]);

  // Forty-odd pages is taller than a phone: open on the one you are on.
  useEffect(() => {
    document.querySelector(".control-phone-menu [aria-current='page']")?.scrollIntoView({ block: "center" });
  }, []);

  // One entry: lit for a page under it too, but only the tab itself is "here".
  const entry = (target: ControlSection, label: string, current: boolean) => {
    const href = controlHref(target);
    return (
      <li key={target}>
        <a
          href={href}
          className={current ? "is-active" : undefined}
          aria-current={current ? "page" : undefined}
          onClick={(event) => {
            if (target === section) {
              event.preventDefault();
              onClose();
              return;
            }
            const sameWorkspace = !place.parent && (place.app ?? place.area)?.tabs.some((tab) => tab.section === target);
            (sameWorkspace ? followReplace : followRoute)(event, href);
          }}
        >
          {label}
        </a>
      </li>
    );
  };

  return (
    <Modal variant="panel" className="control-phone-menu" title={t("control:nav.aria")} onClose={onClose}>
      <div className="control-phone-menu-groups">
        <section className="control-phone-menu-group" aria-label={t("control:nav.dashboard")}>
          <ul>{DASHBOARD_AREA.tabs.map((tab) => entry(tab.section, tabLabel(tab.section), tab.section === place.selected))}</ul>
        </section>
        {CONTROL_GROUPS.map((group) => {
          const Icon = group.icon;
          const headingId = `control-phone-menu-${group.key}`;
          return (
            <section key={group.key} className="control-phone-menu-group" aria-labelledby={headingId}>
              <h2 id={headingId}>
                <Icon size={17} aria-hidden="true" />
                {groupLabel(group.key)}
              </h2>
              <ul>
                {group.tabs.map((tab) => entry(tab.section, tabLabel(tab.section), !place.app && tab.section === place.selected))}
                {/* Security & Members lists the pages of both its sections. */}
                {areasOf(group.key).flatMap((area) => area.tabs.map((tab) => entry(tab.section, tabLabel(tab.section), tab.section === place.selected)))}
                {/* Applications lists each workspace tab: "Gallery · Organize", or
                    the application alone when it has one tab. */}
                {group.key === "applications" && APPLICATIONS.filter((app) => app.key !== "shared").flatMap((app) => app.tabs.map((tab) => entry(
                  tab.section,
                  app.tabs.length > 1 && tab.kind ? `${appLabel(app.key)} · ${kindLabel(tab.kind)}` : appLabel(app.key),
                  place.app?.key === app.key && tab.section === place.selected
                )))}
              </ul>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}

// The in-page tab row for the active group or workspace. Each tab is a real link,
// so every destination in the control panel is bookmarkable and the search palette
// can jump straight to it.
function ControlTabs({
  tabs,
  selected,
  label,
  replaceVisit
}: {
  tabs: ControlTabDef[];
  /** The tab to light: the page's own, or the one it is a page of. */
  selected: ControlSection;
  label: string;
  replaceVisit: boolean;
}) {
  return (
    <div className="control-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => {
        const href = controlHref(tab.section);
        const active = tab.section === selected;
        return (
          <RouteTab
            key={tab.section}
            selected={active}
            className={active ? "active" : undefined}
            href={href}
            onClick={replaceVisit ? followReplace : followRoute}
          >
            {rowLabel(tab)}
          </RouteTab>
        );
      })}
    </div>
  );
}
