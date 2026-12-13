import {
  BookOpen,
  Clapperboard,
  Gauge,
  LockKeyhole,
  UsersRound,
  Gamepad2,
  Headphones,
  Network,
  Images,
  LayoutGrid,
  LibraryBig,
  NotebookPen,
  Server,
  Settings,
  ShieldCheck,
  Tags,
  FileText, type LucideIcon } from "lucide-react";
import { controlHref, type ControlSection } from "../../router";
// Plain module-level data + lookup functions, not components — they call i18n.t()
// directly rather than the useTranslation() hook (see docs/i18n-plan.md's
// namespace-key typing pitfall #3). `group.key`, `app.key`, `tab.kind` and
// `tab.section` are literal string unions, so the template-literal keys below
// type-check against the declared `control:nav.*` keys (pitfall #4).
import i18n from "../../i18n";

// The shape of the control panel, in one place (docs/control-panel-v2-plan.md).
// The left nav renders the groups, the tab row renders the tabs of the group — or
// of the application workspace — you are standing in, each page takes its eyebrow
// and <h1> from here, and the search palette indexes the lot. Adding a control
// page means adding one tab here; there is nowhere else to keep in sync.
//
// FIVE groups, opened from the panel's title by the Dashboard, which is in none:
//
//   * Infrastructure — running services and containers, their connections and
//     health, tasks, logs and activity.
//   * Libraries & Scanning — which folders supply content, how and when they are
//     scanned.
//   * Applications — a directory of the applications; choosing one opens its
//     WORKSPACE, which holds everything about that application.
//   * Security & Members — a directory of two SECTIONS, each a workspace with its
//     own short row: User Management and Security Policies (SECURITY_AREAS).
//   * System Settings — storage, backups and recovery, email, appearance.
//
// v2 replaced the six groups of 4.15–4.86 (Overview, Library, Members, Security,
// Maintenance, Settings), which sorted a feature's controls by KIND: Gallery's
// duplicate cleanup was in Maintenance, its maps in Settings, its phone backup in
// Library. To find everything about Gallery you had to know the taxonomy first.
//
// The Dashboard has a row too: Dashboard · Sign-ins · Sign-in locations
// (DASHBOARD_AREA) — who got in, and from where, beside how the server is doing.
//
// A group's pages are listed under it in the sidebar, opened while you are in it
// (ControlPanelNav) — the sidebar has the height a row of ten tabs across the page
// did not. Applications lists the applications there; its workspaces each draw
// their own ONE short row at the top of the page (Setup · Device Sync · Organize ·
// Settings — a shared vocabulary, not mandatory tabs: an application gets only the
// tabs it needs, and one with a single tab draws no row). Never a row of
// applications over a row of their tabs.
//
// A tab may own PAGES (4.73): destinations one step down that keep their own
// address and search entry while the tab row stays on their tab, and that open
// with a link back (ControlSectionHead). A page of one thing — a member, a group, a
// library's Manage page — has its own route outside this table and drops the row.
//
// A SHARED page is reached from several workspaces without becoming several
// implementations: Book categories from Ebooks and Audiobooks, Tags from every
// application that uses them. It has ONE address; opened from a workspace it
// carries ?from=<app>, and its eyebrow, selected tab and back link follow that
// (placeOf below). Without ?from= it sits where its canonical entry puts it.

export type GroupKey = "infrastructure" | "libraries" | "applications" | "security" | "settings";
export type AppKey = "gallery" | "videos" | "ebooks" | "audiobooks" | "documents" | "stories" | "familyTree" | "games" | "shared";
/** The workspace vocabulary. A workspace tab is labelled by its kind; its page's
 *  <h1> is still the section's own name (Settings › "Maps"). */
export type WorkspaceTabKind = "setup" | "deviceSync" | "organize" | "settings" | "streaming" | "downloads";

export interface ControlTabDef {
  section: ControlSection;
  /** Pages under this tab: their own addresses, this tab's row and selection. */
  pages?: ControlSection[];
  /** In an application workspace: which word of the vocabulary the tab is. */
  kind?: WorkspaceTabKind;
}

export interface ControlGroupDef {
  key: GroupKey;
  icon: LucideIcon;
  tabs: ControlTabDef[];
}

export interface ApplicationDef {
  key: AppKey;
  icon: LucideIcon;
  tabs: ControlTabDef[];
}

/** A set of pages with one short row across the page that is not an application:
 *  the Dashboard's own, and Security & Members' two sections. */
export type AreaKey = "dashboard" | "userManagement" | "securityPolicies";
export interface AreaDef {
  key: AreaKey;
  icon: LucideIcon;
  tabs: ControlTabDef[];
}

/** The Dashboard and its tabs. In no group: the panel's title opens it. */
export const DASHBOARD_AREA: AreaDef = {
  key: "dashboard",
  icon: Gauge,
  tabs: [{ section: "dashboard" }, { section: "alerts" }, { section: "signIns" }, { section: "signInLocations" }]
};

/** Security & Members' sections (owner, 2026-11-23): listed under the group in the
 *  sidebar as the applications are under theirs, four tabs each. */
export const SECURITY_AREAS: AreaDef[] = [
  {
    // Who the people are, and what each may open — the applications too.
    key: "userManagement",
    icon: UsersRound,
    tabs: [{ section: "users" }, { section: "groups" }, { section: "invites" }, { section: "appsAccess" }, { section: "photoSharing" }]
  },
  {
    // How the server is protected, and the rules that decide who gets in.
    key: "securityPolicies",
    icon: LockKeyhole,
    tabs: [{ section: "security" }, { section: "securityPolicies" }, { section: "securityTrusted" }, { section: "securityBlocked" }]
  }
];

/** The sections a group is divided into; none for most. */
export function areasOf(group: GroupKey): AreaDef[] {
  return group === "security" ? SECURITY_AREAS : [];
}

export const CONTROL_GROUPS: ControlGroupDef[] = [
  {
    key: "infrastructure",
    icon: Server,
    // What runs, whether it is connected, and what it has been doing. Services is
    // the containers' pairing; each application links to Activity, Tasks and Logs
    // with its filter already selected rather than keeping copies of them.
    tabs: [
      { section: "services", pages: ["appsSetup"] },
      { section: "tasks" },
      { section: "scheduledJobs" },
      { section: "logs" },
      { section: "diagnostics" },
      { section: "activity" }
    ]
  },
  {
    key: "libraries",
    icon: LibraryBig,
    // Which folders supply content, how they are scanned, and when — each library's
    // Manage page holds its folders, rules and schedule.
    tabs: [
      { section: "libraries" },
      { section: "libraryStats" }
    ]
  },
  {
    key: "applications",
    icon: LayoutGrid,
    // The directory. The workspaces are in APPLICATIONS below.
    tabs: [{ section: "applications" }]
  },
  {
    key: "security",
    icon: ShieldCheck,
    // The directory. The two sections are in SECURITY_AREAS above.
    tabs: [{ section: "securityMembers" }]
  },
  {
    key: "settings",
    icon: Settings,
    // System-wide: how the app looks and mails, where its files live and how much
    // room they take, backups and recovery. Quotes is the home widget's content.
    tabs: [
      { section: "appearance" },
      { section: "email" },
      { section: "notifications" },
      { section: "alertSettings" },
      { section: "storage", pages: ["storageContents"] },
      // Shared by every application that draws a map; each links here with ?from=.
      { section: "maps" },
      { section: "backup" },
      { section: "recycleBin" },
      { section: "quotes" },
      { section: "about" }
    ]
  }
];

// Each application's workspace. Order is the directory's. An application shows its
// libraries, connections, access and storage use and LINKS to their owners
// (Libraries, Infrastructure, Security, System Settings); it does not own them.
export const APPLICATIONS: ApplicationDef[] = [
  {
    key: "gallery",
    icon: Images,
    tabs: [
      // Its Overview lists the Organize tools too, so Gallery has no Organize tab
      // (owner, 2026-11-19): Duplicate cleanup, Missing photos and Video streaming
      // are pages under the Overview.
      { section: "gallerySetup", kind: "setup", pages: ["duplicateCleanup", "missingPhotos", "videoStreaming", "recognition"] },
      // "Back up my phone photos" is a Gallery task; the libraries it feeds stay in
      // Libraries & Scanning.
      { section: "phoneSync", kind: "deviceSync" },
      { section: "mapSetup", kind: "settings" }
    ]
  },
  {
    key: "videos",
    icon: Clapperboard,
    tabs: [
      // What is being watched right now is Diagnostics › Video's Live sessions
      // (Now playing was a page here until it joined it).
      // Genres is a page under the Overview, which lists it under Organize (owner,
      // 2026-11-19: no application has an Organize tab).
      { section: "videosSetup", kind: "setup", pages: ["genres"] },
      // Two tabs where the other applications have one Settings (owner, 2026-11-22):
      // watching and downloading are set apart, each with everything about it.
      { section: "videoSettings", kind: "streaming" },
      { section: "videoDownloads", kind: "downloads" }
    ]
  },
  {
    key: "ebooks",
    icon: BookOpen,
    // Book categories' canonical home; Audiobooks opens the same editor with ?from=.
    tabs: [
      { section: "ebooksSetup", kind: "setup", pages: ["categories"] }
    ]
  },
  {
    key: "audiobooks",
    icon: Headphones,
    tabs: [
      { section: "audiobooksSetup", kind: "setup" }
    ]
  },
  {
    // Papers (docs/documents-plan.md).
    key: "documents",
    icon: FileText,
    tabs: [
      // Document categories is a page under the Overview, which lists it under
      // Organize, as Genres is for Videos.
      { section: "documentsSetup", kind: "setup", pages: ["documentCategories", "documentCorrespondents"] },
      // The scanner's folder and who files what arrives in it.
      { section: "documentSettings", kind: "settings" }
    ]
  },
  {
    key: "stories",
    icon: NotebookPen,
    tabs: [
      { section: "storiesSetup", kind: "setup" },
      { section: "storySettings", kind: "settings" }
    ]
  },
  {
    // Import, export and the tree's own settings live in Family Tree itself;
    // Setup links there.
    key: "familyTree",
    icon: Network,
    tabs: [{ section: "familyTreeSetup", kind: "setup" }]
  },
  {
    // A container: Setup shows its connection and links to Infrastructure › Services.
    key: "games",
    icon: Gamepad2,
    tabs: [{ section: "gamesSetup", kind: "setup" }]
  },
  {
    // Not an application: what crosses them. Today, the one tag manager.
    key: "shared",
    icon: Tags,
    tabs: [{ section: "tags", kind: "organize" }]
  }
];

/** Shared pages, and the workspace tab each application opens them under. */
const SHARED_PAGE_PARENTS: Partial<Record<ControlSection, Partial<Record<AppKey, ControlSection>>>> = {
  // Categories is one page of two lists, books and documents (CategoryKindSwitch):
  // either list, opened from any of the three, stays in that workspace.
  categories: { ebooks: "ebooksSetup", audiobooks: "audiobooksSetup", documents: "documentsSetup" },
  documentCategories: { ebooks: "ebooksSetup", audiobooks: "audiobooksSetup", documents: "documentsSetup" },
  tags: { gallery: "gallerySetup", ebooks: "ebooksSetup", audiobooks: "audiobooksSetup", documents: "documentsSetup" },
  maps: { gallery: "mapSetup", stories: "storySettings", familyTree: "familyTreeSetup" }
};

/** Every destination there is: each tab, then the pages under it — what search
 *  indexes and what page titles come from. */
export const ALL_TABS: ControlTabDef[] = [
  ...DASHBOARD_AREA.tabs.filter((tab) => tab.section !== "dashboard"),
  ...CONTROL_GROUPS.flatMap((group) => [...group.tabs, ...areasOf(group.key).flatMap((area) => area.tabs)]),
  ...APPLICATIONS.flatMap((app) => app.tabs)
].flatMap((tab) => [tab, ...(tab.pages ?? []).map((section) => ({ section }))]);

const GROUP_BY_SECTION = new Map<ControlSection, ControlGroupDef>();
const APP_BY_SECTION = new Map<ControlSection, ApplicationDef>();
const PARENT_TAB = new Map<ControlSection, ControlSection>();
const AREA_BY_SECTION = new Map<ControlSection, AreaDef>();
const APPLICATIONS_GROUP = CONTROL_GROUPS.find((group) => group.key === "applications")!;

for (const group of CONTROL_GROUPS) {
  for (const tab of group.tabs) {
    for (const section of [tab.section, ...(tab.pages ?? [])]) GROUP_BY_SECTION.set(section, group);
    for (const page of tab.pages ?? []) PARENT_TAB.set(page, tab.section);
  }
}
for (const tab of DASHBOARD_AREA.tabs) AREA_BY_SECTION.set(tab.section, DASHBOARD_AREA);
for (const group of CONTROL_GROUPS) {
  for (const area of areasOf(group.key)) {
    for (const tab of area.tabs) {
      for (const section of [tab.section, ...(tab.pages ?? [])]) {
        GROUP_BY_SECTION.set(section, group);
        AREA_BY_SECTION.set(section, area);
      }
      for (const page of tab.pages ?? []) PARENT_TAB.set(page, tab.section);
    }
  }
}
for (const app of APPLICATIONS) {
  for (const tab of app.tabs) {
    for (const section of [tab.section, ...(tab.pages ?? [])]) {
      GROUP_BY_SECTION.set(section, APPLICATIONS_GROUP);
      APP_BY_SECTION.set(section, app);
    }
    for (const page of tab.pages ?? []) PARENT_TAB.set(page, tab.section);
  }
}

function isAppKey(value: string | null | undefined): value is AppKey {
  return APPLICATIONS.some((app) => app.key === value);
}

/** Where a section sits — given the ?from= it was opened with, for a shared page. */
export interface ControlPlace {
  /** Null for the Dashboard, which is in no group. */
  group: ControlGroupDef | null;
  /** The workspace it is in, if any. */
  app: ApplicationDef | null;
  /** The Dashboard's row or a Security & Members section, if it is in one. */
  area: AreaDef | null;
  /** The tab to show selected: the section's own, or the one it is a page of. */
  selected: ControlSection;
  /** The tab it is a page of, or null for a tab itself. */
  parent: ControlSection | null;
}

export function placeOf(section: ControlSection, from?: string | null): ControlPlace {
  if ((section === "categories" || section === "documentCategories" || section === "tags") && from === "shared") {
    return { group: APPLICATIONS_GROUP, app: null, area: null, selected: "applications", parent: "applications" };
  }
  const shared = SHARED_PAGE_PARENTS[section];
  if (shared && isAppKey(from)) {
    const parent = shared[from];
    const app = APPLICATIONS.find((candidate) => candidate.key === from)!;
    if (parent) return { group: APPLICATIONS_GROUP, app, area: null, selected: parent, parent };
  }
  const parent = PARENT_TAB.get(section) ?? null;
  return {
    group: GROUP_BY_SECTION.get(section) ?? null,
    app: APP_BY_SECTION.get(section) ?? null,
    area: AREA_BY_SECTION.get(section) ?? null,
    selected: parent ?? section,
    parent
  };
}

/** The ?from= of the current address — read where a shared page is drawn. */
export function currentFrom(): string | null {
  return new URLSearchParams(window.location.search).get("from");
}

/** The tab a page sits under (Storage contents → Storage), or null for a tab. */
export function parentTab(section: ControlSection, from?: string | null): ControlSection | null {
  return placeOf(section, from).parent;
}

/** The tab to show selected: the section's own, or the one it is a page of. */
export function selectedTab(section: ControlSection, from?: string | null): ControlSection {
  return placeOf(section, from).selected;
}

export function groupForSection(section: ControlSection): ControlGroupDef | null {
  return GROUP_BY_SECTION.get(section) ?? null;
}

/** The workspace's tab row, the section's, or the group's: what ControlTabs draws. */
export function tabRowFor(place: ControlPlace): ControlTabDef[] {
  return place.app?.tabs ?? place.area?.tabs ?? place.group?.tabs ?? [];
}

/** The displayed word for a nav group. Called at render/build time (never cached
 *  at module scope) so it stays reactive to a language switch. */
export function groupLabel(key: GroupKey): string {
  return i18n.t(`control:nav.groups.${key}`);
}

/** An application's name. */
export function appLabel(key: AppKey): string {
  return i18n.t(`control:nav.apps.${key}`);
}

/** A section's name: "User Management", "Security Policies", "Dashboard". */
export function areaLabel(key: AreaKey): string {
  return i18n.t(`control:nav.areas.${key}`);
}

/** One line on what an application is, for the directory. */
export function appDescription(key: AppKey): string {
  return i18n.t(`control:nav.appDescriptions.${key}`);
}

/** A workspace tab's word. */
export function kindLabel(kind: WorkspaceTabKind): string {
  return i18n.t(`control:nav.workspace.${kind}`);
}

/** The displayed word for a tab — also the page's own <h1>. */
export function tabLabel(section: ControlSection): string {
  return i18n.t(`control:nav.tabs.${section}`);
}

/** What a tab reads as in its row: its kind in a workspace, else its own name. */
export function rowLabel(tab: ControlTabDef): string {
  return tab.kind ? kindLabel(tab.kind) : tabLabel(tab.section);
}

/** The page's own name — its <h1>. The eyebrow above carries the rest of the path. */
export function sectionTitle(section: ControlSection): string {
  return tabLabel(section);
}

/** Where the page sits: "System Settings · Storage", "Applications · Gallery ·
 *  Organize", or the panel's own name for the Dashboard. */
export function sectionEyebrow(section: ControlSection, from?: string | null): string {
  const place = placeOf(section, from);
  // The Dashboard's own tabs sit under its name; the Dashboard under the panel's.
  if (!place.group) return place.area && section !== "dashboard" ? areaLabel(place.area.key) : i18n.t("control:nav.aria");
  const parts = [groupLabel(place.group.key)];
  if (place.app) parts.push(appLabel(place.app.key));
  if (place.area) parts.push(areaLabel(place.area.key));
  // A page under a tab names that tab, as its row reads ("… · Organize"); a tab
  // itself is selected in the row right above, so its eyebrow stops at the group
  // or the application.
  if (place.parent && place.parent !== "applications") {
    const parentDef = tabRowFor(place).find((tab) => tab.section === place.parent);
    parts.push(parentDef ? rowLabel(parentDef) : tabLabel(place.parent));
  }
  return parts.join(" · ");
}

export function sectionHref(section: ControlSection): string {
  return controlHref(section);
}
