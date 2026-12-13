import { useState, useEffect, startTransition } from "react";

// Every leaf destination in the control panel — one value per tab. The nav
// groups they hang off are described in features/control/nav.ts.
export type ControlSection =
  // The panel's landing page, opened from its title — not in a group. Sign-ins and
  // Sign-in locations are its tabs (nav.ts DASHBOARD_AREA).
  | "dashboard" | "alerts" | "signIns" | "signInLocations"
  // Infrastructure. Services is the overview; appsSetup is a container's Pairing, a page under it
  | "services" | "appsSetup" | "videoStreaming" | "tasks" | "scheduledJobs" | "logs" | "diagnostics" | "activity"
  // Libraries & Scanning
  | "libraries" | "libraryStats"
  // Applications: the directory, then each application's workspace tabs and pages
  | "applications"
  | "gallerySetup" | "videosSetup" | "ebooksSetup" | "audiobooksSetup" | "documentsSetup" | "storiesSetup" | "familyTreeSetup" | "gamesSetup"
  | "phoneSync" | "duplicateCleanup" | "missingPhotos" | "recognition" | "mapSetup"
  | "genres" | "videoSettings" | "videoDownloads"
  | "categories"
  | "storySettings" | "documentSettings" | "documentCategories" | "documentCorrespondents"
  | "tags"
  // Security & Members: the directory, then its two sections' tabs
  | "securityMembers"
  | "users" | "groups" | "invites" | "appsAccess" | "photoSharing"
  | "security" | "securityPolicies" | "securityTrusted" | "securityBlocked"
  // System Settings
  | "appearance" | "email" | "notifications" | "alertSettings" | "storage" | "storageContents" | "maps" | "backup" | "recycleBin" | "quotes" | "about";

// The canonical address of every control-panel destination. The nav, the tab
// rows and the search palette all link through controlHref(), so this table is
// the single place a section's URL is written down. Every tab has one — nothing
// in the control panel is reachable only by clicking, which is what lets search
// jump straight to a setting.
export const CONTROL_PATHS: Record<ControlSection, string> = {
  dashboard: "/control",
  // The Dashboard's tabs (2026-11-23; Security & Members' pages before that).
  signIns: "/control/sign-ins",
  signInLocations: "/control/sign-in-locations",
  // What needs an administrator (docs/admin-alerts-plan.md).
  alerts: "/control/alerts",

  // Infrastructure. Services: a card per service; each container's Pairing (Settings ›
  // Apps until v2) is a page under it, opened on one container with ?app=.
  services: "/control/infrastructure",
  appsSetup: "/control/infrastructure/services/pairing",

  tasks: "/control/infrastructure/tasks",
  scheduledJobs: "/control/infrastructure/scheduled-jobs",
  logs: "/control/infrastructure/logs",
  diagnostics: "/control/infrastructure/diagnostics",
  activity: "/control/infrastructure/activity",

  libraries: "/control/libraries",
  libraryStats: "/control/libraries/statistics",

  // Applications: the directory, then /control/apps/<app>/<tab>[/<page>].
  applications: "/control/apps",
  // Each workspace opens on Setup: what it needs, whether it is on, and links to
  // the libraries, connection, access and storage it uses.
  gallerySetup: "/control/apps/gallery/setup",
  videosSetup: "/control/apps/videos/setup",
  ebooksSetup: "/control/apps/ebooks/setup",
  audiobooksSetup: "/control/apps/audiobooks/setup",
  documentsSetup: "/control/apps/documents/setup",
  storiesSetup: "/control/apps/stories/setup",
  familyTreeSetup: "/control/apps/family-tree/setup",
  gamesSetup: "/control/apps/games/setup",
  // Device Sync. The section keeps its first name (Security › Phone sync until 4.73).
  phoneSync: "/control/apps/gallery/device-sync",
  duplicateCleanup: "/control/apps/gallery/duplicate-cleanup",
  missingPhotos: "/control/apps/gallery/missing-photos",
  recognition: "/control/apps/gallery/recognition",
  videoStreaming: "/control/apps/gallery/video-streaming",
  mapSetup: "/control/apps/gallery/settings",
  genres: "/control/apps/videos/genres",
  // Videos' two tabs beside its Overview (2026-11-22): Video Streaming keeps the
  // section's first name (it was the one Settings tab), Video Downloads is new.
  videoSettings: "/control/apps/videos/streaming",
  videoDownloads: "/control/apps/videos/downloads",
  // One editor for both book applications: Audiobooks opens it with ?from=audiobooks.
  categories: "/control/apps/ebooks/categories",
  storySettings: "/control/apps/stories/settings",
  documentSettings: "/control/apps/documents/settings",
  documentCategories: "/control/apps/documents/categories",
  documentCorrespondents: "/control/apps/documents/correspondents",
  // Shared organization: tags cross every application. An app's Organize page opens
  // it with ?from=<app>.
  tags: "/control/apps/shared",

  users: "/control/members",
  groups: "/control/members/groups",
  invites: "/control/members/invites",
  // Who sees photos of whom, for everyone; after the table, so not a member's id.
  photoSharing: "/control/members/photo-sharing",

  // The group's directory took its root; the Overview moved one step down.
  securityMembers: "/control/security",
  security: "/control/security/overview",
  securityPolicies: "/control/security/policies",
  securityTrusted: "/control/security/trusted-networks",
  securityBlocked: "/control/security/blocked-ips",
  appsAccess: "/control/security/apps",

  appearance: "/control/settings",
  email: "/control/settings/email",
  notifications: "/control/settings/notifications",
  alertSettings: "/control/settings/alerts",
  storage: "/control/settings/storage",
  storageContents: "/control/settings/storage/contents",
  // The one page the map features are set on; an application opens it with ?from=<app>.
  maps: "/control/settings/maps",
  backup: "/control/settings/backups",
  recycleBin: "/control/settings/recycle-bin",
  quotes: "/control/settings/quotes",
  about: "/control/settings/about"
};

/** A shared page (Book categories, Tags) opened from one application's workspace:
 *  the same address, with ?from=<app> so its eyebrow, selected tab and back link
 *  follow where it was opened from (docs/control-panel-v2-plan.md). */
export function controlHrefFrom(section: ControlSection, from: string | null | undefined): string {
  const href = CONTROL_PATHS[section];
  return from ? `${href}?from=${encodeURIComponent(from)}` : href;
}

export function controlHref(section: ControlSection): string {
  return CONTROL_PATHS[section];
}

// One member's page under Members › Users: everything about one account, on
// tabs that are each a real address (the same rule as the panel's own tabs).
// It replaced the Access dialog in 4.24 — a dialog over the list ran out of
// room once it carried the profile, groups, four kinds of access and a preview.
// Four tabs since 2026-12-10 (owner): Overview · Access · Sign-in & security ·
// Activity. The five access tabs before it (libraries … shared) are now sections of
// Access; their addresses stay and open Access at that section.
export type MemberPageTab = "overview" | "access" | "security" | "activity";
export type MemberAccessSection = "libraries" | "photos" | "family" | "stories" | "shared";
export const MEMBER_ACCESS_SECTIONS: readonly MemberAccessSection[] = ["libraries", "photos", "family", "stories", "shared"];

export function memberHref(userId: string, tab: MemberPageTab | MemberAccessSection = "overview"): string {
  const base = `${CONTROL_PATHS.users}/${encodeURIComponent(userId)}`;
  return tab === "overview" ? base : `${base}/${tab}`;
}

// One group's page under Members › Groups: who is in it. It replaced the
// group's Access dialog in 4.25; what a group is given is set where each thing
// lives, so the page has no tabs.
export function groupHref(groupId: string): string {
  return `${CONTROL_PATHS.groups}/${encodeURIComponent(groupId)}`;
}

// One part of iSputnik's page under Infrastructure › Diagnostics: this server
// ("home") or a container — its checks and tests (docs/diagnostics-pages-plan.md).
export type DiagnosticsPart = "home" | "video" | "games" | "faces";
export const DIAGNOSTICS_PARTS: readonly DiagnosticsPart[] = ["home", "video", "games", "faces"];
/** A part page's tabs (allowed there since 2026-11-17): Overview has no suffix. */
export type DiagnosticsTab = "overview" | "tests" | "sessions" | "logs" | "reports";
export const DIAGNOSTICS_TABS: readonly DiagnosticsTab[] = ["overview", "tests", "sessions", "logs", "reports"];
export function diagnosticsPartHref(part: DiagnosticsPart, tab: DiagnosticsTab = "overview"): string {
  return `${CONTROL_PATHS.diagnostics}/${part}${tab === "overview" ? "" : `/${tab}`}`;
}

// One library's Manage page under Library › Libraries (4.73): its settings, access,
// scanning and the rest in one place, instead of an icon per dialog on its row.
export function libraryManageHref(libraryId: string): string {
  return `${CONTROL_PATHS.libraries}/${encodeURIComponent(libraryId)}`;
}

/** The story editor's panes as addresses — its nav links to real URLs the same
 *  way the control panel's does, so Back, new-tab and a pasted link all work. */
export function storyEditorHref(storyId: string, chapterId?: string): string {
  if (chapterId) return `/stories/${storyId}/edit/chapters/${chapterId}`;
  return `/stories/${storyId}/edit`;
}

// Addresses the control panel used to live at. They keep resolving so existing
// bookmarks, docs links and the odd typed URL still land somewhere sensible —
// the panel has been reorganised more than once and old links outlive it.
const CONTROL_ALIASES: Record<string, ControlSection> = {
  "/admin": "dashboard",

  // v1's six groups (4.15–4.86): Overview, Library, Members, Security, Maintenance,
  // Settings. Their addresses that moved in v2 (docs/control-panel-v2-plan.md).
  "/control/overview": "dashboard",
  "/control/overview/activity": "activity",
  "/control/overview/statistics": "libraryStats",
  "/control/overview/logs": "logs",
  "/control/libraries/organization": "applications",
  "/control/libraries/organization/categories": "categories",
  "/control/libraries/organization/tags": "tags",
  "/control/libraries/organization/genres": "genres",
  "/control/libraries/device-sync": "phoneSync",
  "/control/libraries/storage": "storage",
  "/control/libraries/storage/contents": "storageContents",
  "/control/maintenance/tasks": "tasks",
  "/control/maintenance/scheduled-jobs": "scheduledJobs",
  "/control/maintenance/backup": "backup",
  "/control/maintenance/recycle-bin": "recycleBin",
  "/control/maintenance/duplicate-cleanup": "duplicateCleanup",
  "/control/maintenance/missing-photos": "missingPhotos",
  "/control/maintenance/videos": "videoStreaming",
  // Infrastructure's until 4.90, when it joined Gallery › Organize.
  "/control/infrastructure/video-streaming": "videoStreaming",
  // Gallery › Organize until its Overview listed the same tools (4.91).
  "/control/apps/gallery/organize": "gallerySetup",
  "/control/apps/gallery/organize/duplicate-cleanup": "duplicateCleanup",
  "/control/apps/gallery/organize/missing-photos": "missingPhotos",
  "/control/apps/gallery/organize/video-streaming": "videoStreaming",
  "/control/settings/stories": "storySettings",
  "/control/settings/apps": "appsSetup",
  "/control/settings/video": "videoSettings",
  // Videos › Settings until it became Video Streaming and Video Downloads (4.92).
  "/control/apps/videos/settings": "videoSettings",
  // A workspace's own address opens its first tab, Setup.
  "/control/apps/gallery": "gallerySetup",
  "/control/apps/videos": "videosSetup",
  "/control/apps/ebooks": "ebooksSetup",
  "/control/apps/audiobooks": "audiobooksSetup",
  "/control/apps/documents": "documentsSetup",
  "/control/apps/stories": "storiesSetup",
  "/control/apps/family-tree": "familyTreeSetup",
  "/control/apps/games": "gamesSetup",
  "/control/apps/shared/tags": "tags",
  "/control/infrastructure/services": "services",

  "/control/status": "dashboard",
  "/control/database": "dashboard",
  "/control/maintenance/database": "dashboard",
  "/control/system/database": "dashboard",
  "/control/system": "dashboard",
  // Dashboard briefly lived at its own sub-path before absorbing System (the
  // group's former landing tab) and taking over the group's root address.
  "/control/overview/dashboard": "dashboard",

  // The per-media-type stat pages became one Statistics page, then a Dashboard
  // view, and a page of its own again when the Dashboard's views became tabs.
  "/control/status/audiobook-stats": "libraryStats",
  "/control/status/stats": "libraryStats",
  "/control/status/ebook-stats": "libraryStats",
  "/control/status/ebooks-stats": "libraryStats",
  "/control/status/gallery-stats": "libraryStats",
  "/control/status/galleries-stats": "libraryStats",
  "/control/library/stats": "libraryStats",
  "/control/libraries/stats": "libraryStats",

  // Sign-ins: a Members tab (Sessions), an Overview tab, the Dashboard's opening
  // view, and now Security's — it answers "who got in, and from where".
  "/control/overview/sign-ins": "signIns",
  "/control/security/sign-ins": "signIns",
  "/control/security/sign-in-locations": "signInLocations",
  "/control/accounts/sessions": "signIns",
  "/control/sessions": "signIns",
  "/control/members/sessions": "signIns",

  // Tasks: a Libraries tab, an Overview tab, a Dashboard view, and now the first
  // page of Maintenance, beside the schedule that starts most of them.
  "/control/overview/tasks": "tasks",
  "/control/libraries/tasks": "tasks",
  "/control/libraries/jobs": "tasks",
  "/control/maintenance/jobs": "tasks",
  "/control/jobs": "tasks",

  "/control/activity": "logs",
  "/control/logs": "logs",

  // Libraries of every type are managed on the one Libraries page.
  "/control/library": "libraries",
  "/control/ebooks": "libraries",
  "/control/library/ebooks": "libraries",
  "/control/libraries/ebooks": "libraries",

  "/control/storage": "storage",
  "/control/storage/contents": "storageContents",
  "/control/categories": "categories",
  "/control/categories/tags": "tags",
  "/control/tags": "tags",
  // Categories, Tags and Video genres were Library tabs until 4.73, when they moved
  // under Organization; Phone sync was a Security tab and became Device Sync.
  "/control/libraries/categories": "categories",
  "/control/libraries/tags": "tags",
  "/control/libraries/genres": "genres",
  // Each application's Organize tab until its Overview listed the same (4.91).
  "/control/apps/videos/organize": "genres",
  "/control/apps/ebooks/organize": "ebooksSetup",
  "/control/apps/audiobooks/organize": "audiobooksSetup",
  "/control/apps/ebooks/organize/categories": "categories",
  "/control/security/phone-sync": "phoneSync",
  "/control/libraries/phone-sync": "phoneSync",

  "/control/accounts": "users",
  "/control/users": "users",
  "/control/accounts/groups": "groups",
  "/control/groups": "groups",
  "/control/accounts/invites": "invites",
  "/control/invites": "invites",

  // Maintenance opens on Tasks, its first tab.
  "/control/maintenance": "tasks",
  "/control/config/backup": "backup",
  "/control/system/backup": "backup",
  "/control/libraries/scheduled-jobs": "scheduledJobs",
  "/control/scheduled-jobs": "scheduledJobs",
  "/control/recycle-bin": "recycleBin",
  "/control/trash": "recycleBin",

  // Utilities held the cleanup pages and Quotes until 4.15, when its pages went
  // to Maintenance and Settings and the group itself was retired.
  "/control/utilities": "duplicateCleanup",
  "/control/utilities/missing-photos": "missingPhotos",
  "/control/utilities/quotes": "quotes",
  "/control/libraries/missing-photos": "missingPhotos",
  "/control/missing-photos": "missingPhotos",
  // Duplicates were three pages before Duplicate cleanup absorbed the other two,
  // and have lived under Maintenance, Utilities and a "Duplicates" tab. Every
  // address any of them has ever had lands on the cleanup.
  "/control/utilities/duplicate-cleanup": "duplicateCleanup",
  "/control/utilities/duplicate-photos": "duplicateCleanup",
  "/control/utilities/duplicate-folders": "duplicateCleanup",
  "/control/libraries/duplicate-photos": "duplicateCleanup",
  "/control/duplicate-photos": "duplicateCleanup",
  "/control/maintenance/duplicate-photos": "duplicateCleanup",
  "/control/utilities/duplicates/photos": "duplicateCleanup",
  "/control/duplicate-folders": "duplicateCleanup",
  "/control/maintenance/duplicate-folders": "duplicateCleanup",
  "/control/utilities/duplicates/folders": "duplicateCleanup",
  "/control/maintenance/folders-elsewhere": "duplicateCleanup",
  "/control/utilities/stored-elsewhere": "duplicateCleanup",
  "/control/utilities/duplicates/stored-elsewhere": "duplicateCleanup",
  "/control/utilities/duplicates": "duplicateCleanup",

  // Maps was a group of its own (4.4–4.14) with Data and Routing tabs before those
  // became cards on its one page. The cards were then spread over Gallery › Settings,
  // Stories › Settings and Security › Sign-in locations (4.91) and are one System
  // Settings page again, at /control/settings/maps, as it began.
  "/control/maps": "maps",
  "/control/maps/data": "maps",
  "/control/maps/routing": "maps",

  // The games' status, events and log were one Settings tab (4.33–4.37), then the
  // containers had a group of their own, Apps (4.38–4.44), until its pages went to
  // the groups whose questions they answer (docs/dashboard-and-backups-plan.md):
  // status to the Dashboard, events and log to Logs (?app= picks the source),
  // access to Security, pairing and the video settings to Settings.
  "/control/settings/games": "dashboard",
  "/control/apps/installed": "dashboard",
  "/control/apps/access": "appsAccess",
  "/control/apps/events": "logs",
  "/control/apps/logs": "logs",
  "/control/apps/setup": "appsSetup",

  // Config split into the Settings tabs; its old landing page was Appearance.
  "/control/config": "appearance",
  "/control/about": "about"
};

// What an old address meant beyond its page: the Apps group's Logs tab was a
// container's server log, which on Overview › Logs is the "server" view of an
// app. ControlPanelPage adds these to the query when it tidies the address.
export const CONTROL_ALIAS_QUERY: Record<string, Record<string, string>> = {
  "/control/apps/logs": { log: "server" }
};

// The Dashboard's views became pages when its second tab row went (4.15). A link
// still carrying ?view= — a bookmark, an old guide — names the page it meant.
const LEGACY_DASHBOARD_VIEWS: Record<string, ControlSection> = {
  system: "dashboard",
  activity: "activity",
  content: "activity",
  playback: "activity",
  libraries: "libraryStats",
  tasks: "tasks",
  signins: "signIns",
  logins: "signIns",
  devices: "signIns",
  locations: "signInLocations"
};

// The gallery's browse views, under the same rule as the control panel's tabs:
// every one is a real address. They were local `view` state until the left nav
// started listing them, at which point items that looked like links but swallowed
// the click became the wrong thing — nothing could be opened in a new tab, and
// the browser's own Back stepped out of the gallery entirely rather than back to
// the previous view.
//
// Folders keeps its own route below rather than a bare path here, because it
// carries the folder being looked at; this table's entry is its root.
export type GalleryView = "timeline" | "memories" | "albums" | "slideshows" | "folder" | "people" | "places" | "map";

export const GALLERY_VIEW_PATHS: Record<GalleryView, string> = {
  timeline: "/gallery",
  memories: "/gallery/memories",
  albums: "/gallery/albums",
  slideshows: "/gallery/slideshows",
  folder: "/gallery/folders",
  people: "/gallery/people",
  places: "/gallery/places",
  map: "/gallery/map"
};

export function galleryHref(view: GalleryView): string {
  return GALLERY_VIEW_PATHS[view];
}

/** One library's folder tree in the Gallery (the Folders view narrowed to it). */
export function galleryLibraryHref(libraryId: string): string {
  return `${GALLERY_VIEW_PATHS.folder}?library=${encodeURIComponent(libraryId)}`;
}

/** The Timeline newest-upload-first: the side nav's "Recently added", and where
 *  the Home page's "New photos" card leads. A sort of the one view, not a view
 *  of its own, so it is the Timeline's address with the sort in the query. */
export function galleryRecentHref(): string {
  return `${GALLERY_VIEW_PATHS.timeline}?sort=added`;
}

// The Photo Inbox review page: /gallery/inbox opens the first Inbox this user can
// see, /gallery/inbox/<libraryId> a particular one. Not a browse view — an Inbox
// is a library flagged for review, and the page is how it is emptied.
/** The For you page (docs/for-you-plan.md). */
export const FOR_YOU_PATH = "/for-you";

/** One person's photos in the Gallery's People view. */
export function galleryPersonHref(personId: string): string {
  return `/gallery/people/${encodeURIComponent(personId)}`;
}

/** Duplicate cleanup for a photo library's manager, outside the control panel. */
export function galleryDuplicatesHref(): string {
  return "/gallery/duplicates";
}

export function galleryInboxHref(libraryId: string | null): string {
  return libraryId ? `/gallery/inbox/${encodeURIComponent(libraryId)}` : "/gallery/inbox";
}

// Review mode over an Inbox: one photo at a time, four questions, Previous and
// Next (docs/photo-review-plan.md). `folder` narrows it to one delivery; null is
// the whole Inbox, "" the files at its root.
export function galleryReviewHref(libraryId: string, folder: string | null): string {
  const base = `/gallery/review/${encodeURIComponent(libraryId)}`;
  return folder == null ? base : `${base}?folder=${encodeURIComponent(folder)}`;
}

// Review mode over an album sent with "Ask for notes" (phase 3). `from` names
// the Home card, so finishing the album can clear it.
export function galleryReviewAlbumHref(albumId: string, recommendationId: string | null = null): string {
  const base = `/gallery/review/album/${encodeURIComponent(albumId)}`;
  return recommendationId ? `${base}?from=${encodeURIComponent(recommendationId)}` : base;
}

// Profile's panels, same rule as the control panel: each is a real address, so a
// device, a two-factor setup, or a share audit can be linked to and returned to.
export type ProfileTab = "account" | "security" | "library" | "shares" | "appearance";

export const PROFILE_PATHS: Record<ProfileTab, string> = {
  account: "/profile",
  security: "/profile/security",
  // A member's personal library (docs/photo-sync-plan.md, phase 1).
  library: "/profile/library",
  shares: "/profile/shares",
  appearance: "/profile/appearance"
};

export function profileHref(tab: ProfileTab): string {
  return PROFILE_PATHS[tab];
}

// Cards inside a Profile tab, by the id each section carries — for links that
// land on one of them (profileAnchorHref).
export const PROFILE_ANCHORS = {
  language: { tab: "account", id: "language" },
  ereader: { tab: "account", id: "send-to-ereader" },
  readerAccess: { tab: "security", id: "reader-access" },
  devices: { tab: "security", id: "linked-devices" }
} as const satisfies Record<string, { tab: ProfileTab; id: string }>;
export type ProfileAnchor = keyof typeof PROFILE_ANCHORS;

export function profileAnchorHref(anchor: ProfileAnchor): string {
  const { tab, id } = PROFILE_ANCHORS[anchor];
  return `${PROFILE_PATHS[tab]}#${id}`;
}

// Addresses Profile no longer has as tabs, and the card each now is. Reader
// tokens had a tab of their own from 4.15 (before that, Control panel ›
// Settings, where only administrators could reach them) until they joined
// the signed-in devices on Security; the Devices tab split between Security
// (devices) and Account (Send to e-reader, installing the app) at the same time. ProfilePage rewrites these to profileAnchorHref so the page lands
// on the card.
export const PROFILE_RETIRED_PATHS: Record<string, ProfileAnchor> = {
  "/profile/reader-access": "readerAccess",
  "/control/settings/reader-access": "readerAccess",
  "/profile/devices": "devices"
};

const PROFILE_TAB_BY_PATH = new Map<string, ProfileTab>([
  // Theme had its own page before it moved under Profile.
  ["/theme", "appearance" as ProfileTab],
  // Retired addresses resolve ahead of the control panel, so a member following
  // an old link isn't turned away.
  ...Object.entries(PROFILE_RETIRED_PATHS).map(([path, anchor]) => [path, PROFILE_ANCHORS[anchor].tab as ProfileTab] as const),
  ...Object.entries(PROFILE_PATHS).map(([tab, path]) => [path, tab as ProfileTab] as const)
]);

// Folders is the one gallery view whose address isn't just a path — it is matched
// by its own regex in getRoute — so it is left out of the lookup rather than
// claiming the bare "/gallery/folders" ahead of it. The regex covers that too.
const GALLERY_VIEW_BY_PATH = new Map<string, GalleryView>(
  Object.entries(GALLERY_VIEW_PATHS)
    .filter(([view]) => view !== "folder")
    .map(([view, path]) => [path, view as GalleryView] as const)
);

// Aliases first, canonical paths second: a later entry wins, so a stale alias can
// never shadow the page that actually owns the address.
const CONTROL_SECTION_BY_PATH = new Map<string, ControlSection>([
  ...Object.entries(CONTROL_ALIASES),
  ...Object.entries(CONTROL_PATHS).map(([section, path]) => [path, section as ControlSection] as const)
]);

export type Route =
  | { name: "install" }
  | { name: "welcome" }
  | { name: "login" }
  // Linking a display: the panel it shows, and the screen the phone lands on.
  // Both are reachable signed out — the panel because the device has nobody to
  // sign in as yet, the confirmation because a scan can arrive on a phone that
  // isn't signed in either (it signs in and comes back).
  | { name: "deviceLink" }
  | { name: "deviceLinkConfirm"; userCode: string }
  | { name: "home" }
  | { name: "libraryFeed"; mode: "recent" | "continue" }
  | { name: "audiobooks" }
  | { name: "likes" }
  | { name: "bookmarks" }
  | { name: "quotes" }
  | { name: "downloads" }
  | { name: "audiobookBook"; id: string }
  | { name: "audiobookPlayer"; id: string }
  | { name: "ebooks" }
  | { name: "ebookBook"; id: string }
  | { name: "documents" }
  | { name: "documentsToFile"; id?: string }
  | { name: "documentsBin" }
  | { name: "documentsDuplicates" }
  | { name: "documentsKept"; id?: string }
  | { name: "document"; id: string }
  | { name: "gallery"; view: GalleryView }
  | { name: "galleryAsset"; id: string }
  | { name: "galleryFolder"; folder: string; libraryId: string | null }
  | { name: "galleryInbox"; libraryId: string | null }
  | { name: "galleryDuplicates" }
  /** Review mode over one Inbox, optionally one delivery (`folder`; "" = the root). */
  | { name: "galleryReview"; libraryId: string; folder: string | null }
  /** Review mode over an album someone sent with "Ask for notes"; `from` is the
   *  card it came from, dismissed once she has been through the album. */
  | { name: "galleryReviewAlbum"; albumId: string; recommendationId: string | null }
  | { name: "galleryAlbum"; id: string }
  | { name: "gallerySlideshow"; id: string }
  | { name: "galleryPerson"; id: string }
  /** Video (docs/video-architecture.md): pages of this app over the video
   *  engine's catalog. Never under /video — that prefix is the engine's. */
  | { name: "videoHome" }
  | { name: "videoMyList" }
  /** /shows and /movies: the video page narrowed to one kind, at its own address. */
  | { name: "videoBrowse"; kind: "shows" | "movies" }
  | { name: "videoTitle"; kind: "shows" | "movies"; id: string }
  | { name: "videoSet"; id: string }
  | { name: "videoPerson"; id: string }
  /** The player, for one episode or movie (its id in the engine). */
  | { name: "videoWatch"; id: string }
  | { name: "familyTree"; focusId?: string }
  | { name: "familyPeople" }
  | { name: "familyFamilies" }
  | { name: "familyMap"; personId: string | null }
  | { name: "familyPerson"; id: string }
  | { name: "familyPersonPhotos"; id: string }
  | { name: "ebookAuthorDetail"; personName: string }
  | { name: "ebookSeries" }
  | { name: "ebookSeriesDetail"; seriesId: string }
  | { name: "collections" }
  | { name: "collectionDetail"; id: string }
  | { name: "stories" }
  | { name: "storyDetail"; id: string }
  | { name: "storyChapter"; id: string; chapterId: string }
  | { name: "storyCollection"; id: string }
  | { name: "storyEditor"; id: string; pane: "overview" | "chapter"; chapterId?: string }
  | { name: "authors" }
  | { name: "personDetail"; personName: string }
  | { name: "audiobookAuthorDetail"; personName: string }
  | { name: "audiobookNarrators" }
  | { name: "audiobookNarratorDetail"; personName: string }
  | { name: "audiobookSeries" }
  | { name: "audiobookSeriesDetail"; seriesId: string }
  | { name: "categories" }
  | { name: "categoryDetail"; categoryKey: string }
  | { name: "tags" }
  | { name: "tagDetail"; tagName: string }
  | { name: "control"; section: ControlSection }
  | { name: "controlCategoryEditor"; categoryId: string | null }
  /** One library's Manage page under Library › Libraries (libraryManageHref). */
  | { name: "controlLibrary"; libraryId: string }
  /** One account's page under Members › Users (memberHref). */
  | { name: "controlMember"; userId: string; tab: MemberPageTab; section?: MemberAccessSection }
  /** One group's page under Members › Groups (groupHref). */
  | { name: "controlGroup"; groupId: string }
  /** One part's page under Infrastructure › Diagnostics (diagnosticsPartHref). */
  | { name: "controlDiagnosticsPart"; part: DiagnosticsPart; tab: DiagnosticsTab }
  | { name: "about" }
  | { name: "help" }
  | { name: "helpGuides" }
  | { name: "guide"; slug: string }
  | { name: "profile"; tab: ProfileTab }
  | { name: "invite"; token: string }
  | { name: "share"; token: string }
  /** A Photo Inbox drop link: upload without an account. */
  | { name: "drop"; token: string }
  /** For you: everything waiting on this person, and what they can open. */
  | { name: "forYou" };

export function getRoute(): Route {
  const path = window.location.pathname;
  const inviteMatch = path.match(/^\/invite\/([^/]+)$/);

  if (inviteMatch) {
    return { name: "invite", token: inviteMatch[1] };
  }

  const shareMatch = path.match(/^\/share\/([^/]+)$/);
  if (shareMatch) {
    return { name: "share", token: shareMatch[1] };
  }

  const dropMatch = path.match(/^\/drop\/([^/]+)$/);
  if (dropMatch) {
    return { name: "drop", token: dropMatch[1] };
  }

  if (path === "/install") {
    return { name: "install" };
  }

  if (path === "/welcome") {
    return { name: "welcome" };
  }

  if (path === "/login") {
    return { name: "login" };
  }

  // Both are read off a TV screen and typed, so any case is accepted: a phone that
  // capitalises, or someone copying the code's capitals, typed /LINK/… and was sent
  // to sign in with the code forgotten.
  if (/^\/link\/?$/i.test(path)) {
    return { name: "deviceLink" };
  }

  // The QR's target. The code is matched loosely and normalised by the page —
  // someone reading it off a screen will type it lowercase, or with the dash.
  const deviceCodeMatch = path.match(/^\/link\/([A-Za-z0-9-]{1,20})$/i);
  if (deviceCodeMatch) {
    return { name: "deviceLinkConfirm", userCode: deviceCodeMatch[1] };
  }

  if (path === "/audiobooks") {
    return { name: "audiobooks" };
  }

  if (path === "/ebooks") {
    return { name: "ebooks" };
  }

  // Documents: the list, and one paper open over it.
  if (path === "/documents") {
    return { name: "documents" };
  }
  // Before the one-paper address: "to-file" is a page, not a document's id.
  if (path === "/documents/to-file") {
    return { name: "documentsToFile" };
  }
  // The recycle bin: also a page, not a document's id.
  if (path === "/documents/bin") {
    return { name: "documentsBin" };
  }
  // Possible duplicates: a page too.
  if (path === "/documents/duplicates") {
    return { name: "documentsDuplicates" };
  }
  // Documents kept on this device, and one of them opened: offline pages.
  if (path === "/documents/on-this-device") {
    return { name: "documentsKept" };
  }
  const keptMatch = path.match(/^\/documents\/on-this-device\/([^/]+)$/);
  if (keptMatch) {
    return { name: "documentsKept", id: decodeURIComponent(keptMatch[1]) };
  }
  // One scan from the tray, on a page of its own, as a document is.
  const trayMatch = path.match(/^\/documents\/to-file\/([0-9a-f]{24})$/);
  if (trayMatch) {
    return { name: "documentsToFile", id: trayMatch[1] };
  }
  const documentMatch = path.match(/^\/documents\/([^/]+)$/);
  if (documentMatch) {
    return { name: "document", id: decodeURIComponent(documentMatch[1]) };
  }

  // Gallery (photos + videos). Every browse view is its own path — see
  // GALLERY_VIEW_PATHS above — and the asset route opens the lightbox over the
  // timeline. Folders is matched separately below since it carries a path.
  const galleryView = GALLERY_VIEW_BY_PATH.get(path);
  if (galleryView) {
    return { name: "gallery", view: galleryView };
  }

  // Safe after the view table above: that is an exact-path Map, so it claims
  // /gallery/albums but never /gallery/albums/<id>.
  const galleryAlbumMatch = path.match(/^\/gallery\/albums\/([^/]+)$/);
  if (galleryAlbumMatch) {
    return { name: "galleryAlbum", id: galleryAlbumMatch[1] };
  }

  const gallerySlideshowMatch = path.match(/^\/gallery\/slideshows\/([^/]+)$/);
  if (gallerySlideshowMatch) {
    return { name: "gallerySlideshow", id: gallerySlideshowMatch[1] };
  }

  const galleryPersonMatch = path.match(/^\/gallery\/people\/([^/]+)$/);
  if (galleryPersonMatch) {
    return { name: "galleryPerson", id: galleryPersonMatch[1] };
  }

  const galleryAssetMatch = path.match(/^\/gallery\/assets\/([^/]+)$/);
  if (galleryAssetMatch) {
    return { name: "galleryAsset", id: galleryAssetMatch[1] };
  }

  // Review mode (docs/photo-review-plan.md): one Inbox's photos one at a time,
  // `?folder=` narrowing to a delivery. A full-screen page without the shell.
  const galleryReviewAlbumMatch = path.match(/^\/gallery\/review\/album\/([^/]+)\/?$/);
  if (galleryReviewAlbumMatch) {
    return {
      name: "galleryReviewAlbum",
      albumId: decodeURIComponent(galleryReviewAlbumMatch[1]),
      recommendationId: new URLSearchParams(window.location.search).get("from")
    };
  }

  const galleryReviewMatch = path.match(/^\/gallery\/review\/([^/]+)\/?$/);
  if (galleryReviewMatch) {
    return {
      name: "galleryReview",
      libraryId: decodeURIComponent(galleryReviewMatch[1]),
      folder: new URLSearchParams(window.location.search).get("folder")
    };
  }

  if (/^\/gallery\/duplicates\/?$/.test(path)) return { name: "galleryDuplicates" };

  // The Photo Inbox review page, with or without a particular Inbox named.
  const galleryInboxMatch = path.match(/^\/gallery\/inbox(?:\/([^/]+))?\/?$/);
  if (galleryInboxMatch) {
    return { name: "galleryInbox", libraryId: galleryInboxMatch[1] ? decodeURIComponent(galleryInboxMatch[1]) : null };
  }

  // A folder deep link, so one can be opened in its own tab. The folder is a path
  // relative to its library and keeps its slashes, hence `(.*)` rather than a single
  // segment; the empty tail is the library root. `library` scopes the view, because
  // the same relative folder can exist in more than one gallery library.
  const galleryFolderMatch = path.match(/^\/gallery\/folders\/?(.*)$/);
  if (galleryFolderMatch) {
    return {
      name: "galleryFolder",
      folder: decodeURIComponent(galleryFolderMatch[1]),
      libraryId: new URLSearchParams(window.location.search).get("library")
    };
  }

  // Video: Shows and Movies, and one title of either.
  if (path === "/videos") {
    return { name: "videoHome" };
  }
  if (path === "/videos/my-list") {
    return { name: "videoMyList" };
  }
  const videoPersonMatch = path.match(/^\/videos\/people\/([^/]+)$/);
  if (videoPersonMatch) {
    return { name: "videoPerson", id: decodeURIComponent(videoPersonMatch[1]) };
  }
  if (path === "/shows" || path === "/movies") {
    return { name: "videoBrowse", kind: path === "/shows" ? "shows" : "movies" };
  }
  const videoSetMatch = path.match(/^\/movies\/sets\/([^/]+)$/);
  if (videoSetMatch) {
    return { name: "videoSet", id: decodeURIComponent(videoSetMatch[1]) };
  }
  const videoTitleMatch = path.match(/^\/(shows|movies)\/([^/]+)$/);
  if (videoTitleMatch) {
    return { name: "videoTitle", kind: videoTitleMatch[1] as "shows" | "movies", id: decodeURIComponent(videoTitleMatch[2]) };
  }
  const videoWatchMatch = path.match(/^\/watch\/([^/]+)$/);
  if (videoWatchMatch) {
    return { name: "videoWatch", id: decodeURIComponent(videoWatchMatch[1]) };
  }

  // Family tree: the chart (optionally focused on one person — a real path so
  // re-centering builds browser history), the people list, and person profiles.
  // The profile shows a photo preview; this is its "see everything" page — kept
  // inside the family tree because the set (curated attachments + face-cluster
  // photos) has no equivalent view in the gallery.
  const familyPersonPhotosMatch = path.match(/^\/family\/people\/([^/]+)\/photos$/);
  if (familyPersonPhotosMatch) {
    return { name: "familyPersonPhotos", id: familyPersonPhotosMatch[1] };
  }

  const familyPersonMatch = path.match(/^\/family\/people\/([^/]+)$/);
  if (familyPersonMatch) {
    return { name: "familyPerson", id: familyPersonMatch[1] };
  }

  if (path === "/family/people") {
    return { name: "familyPeople" };
  }

  // Family names only — the "pick a branch" entry point into the chart.
  if (path === "/family/families") {
    return { name: "familyFamilies" };
  }

  // Where the family's lives happened. ?person= narrows it to one person (the
  // profile's "Show on map").
  if (path === "/family/map") {
    return { name: "familyMap", personId: new URLSearchParams(window.location.search).get("person") };
  }

  const familyFocusMatch = path.match(/^\/family\/tree\/([^/]+)$/);
  if (familyFocusMatch) {
    return { name: "familyTree", focusId: familyFocusMatch[1] };
  }

  if (path === "/family") {
    return { name: "familyTree" };
  }

  // Cross-type home feeds behind the dashboard's "View all" links.
  if (path === "/recent") {
    return { name: "libraryFeed", mode: "recent" };
  }

  if (path === "/continue") {
    return { name: "libraryFeed", mode: "continue" };
  }

  if (path === "/collections") {
    return { name: "collections" };
  }

  const collectionDetailMatch = path.match(/^\/collections\/([^/]+)$/);
  if (collectionDetailMatch) {
    return { name: "collectionDetail", id: collectionDetailMatch[1] };
  }

  if (path === "/stories") {
    return { name: "stories" };
  }

  // The editor is its own address, so an author can link straight back into it
  // — and so is each pane inside it: the story's overview, and one address per
  // chapter, since the editor shows a single chapter at a time.
  const storyEditorChapterMatch = path.match(/^\/stories\/([^/]+)\/edit\/chapters\/([^/]+)$/);
  if (storyEditorChapterMatch) {
    return {
      name: "storyEditor",
      id: storyEditorChapterMatch[1],
      pane: "chapter",
      chapterId: storyEditorChapterMatch[2]
    };
  }

  // Story details used to be a pane of its own; its fields now sit on the
  // overview, so the address it had still lands there.
  const storyEditorMatch = path.match(/^\/stories\/([^/]+)\/edit(?:\/details)?$/);
  if (storyEditorMatch) {
    return { name: "storyEditor", id: storyEditorMatch[1], pane: "overview" };
  }

  // A chapter is its own page — /stories/:id is the story's front page.
  const storyChapterMatch = path.match(/^\/stories\/([^/]+)\/chapters\/([^/]+)$/);
  if (storyChapterMatch) {
    return { name: "storyChapter", id: storyChapterMatch[1], chapterId: storyChapterMatch[2] };
  }

  // A collection (the shelf) — matched before the single-segment story detail,
  // or /stories/collections/<id> would read as a story called "collections".
  const storyCollectionMatch = path.match(/^\/stories\/collections\/([^/]+)$/);
  if (storyCollectionMatch) {
    return { name: "storyCollection", id: storyCollectionMatch[1] };
  }

  const storyDetailMatch = path.match(/^\/stories\/([^/]+)$/);
  if (storyDetailMatch) {
    return { name: "storyDetail", id: storyDetailMatch[1] };
  }

  // Single, cross-type Authors browse (audiobooks + ebooks, with a type filter).
  if (path === "/authors") {
    return { name: "authors" };
  }

  // Canonical, cross-type person page: one author/narrator across audiobooks +
  // ebooks. The per-type /audiobooks|ebooks/(authors|narrators)/:name paths
  // below still resolve and render the same page (kept for existing links).
  const personDetailMatch = path.match(/^\/people\/(.+)$/);
  if (personDetailMatch) {
    return { name: "personDetail", personName: decodeURIComponent(personDetailMatch[1]) };
  }

  const ebookBookMatch = path.match(/^\/ebooks\/books\/([^/]+)$/);
  if (ebookBookMatch) {
    return { name: "ebookBook", id: ebookBookMatch[1] };
  }

  // Old per-type author lists now alias the single unified /authors page.
  if (path === "/ebooks/authors") {
    return { name: "authors" };
  }

  const ebookAuthorDetailMatch = path.match(/^\/ebooks\/authors\/(.+)$/);
  if (ebookAuthorDetailMatch) {
    return { name: "ebookAuthorDetail", personName: decodeURIComponent(ebookAuthorDetailMatch[1]) };
  }

  if (path === "/ebooks/series") {
    return { name: "ebookSeries" };
  }

  const ebookSeriesDetailMatch = path.match(/^\/ebooks\/series\/([^/]+)$/);
  if (ebookSeriesDetailMatch) {
    return { name: "ebookSeriesDetail", seriesId: ebookSeriesDetailMatch[1] };
  }

  // Global, cross-type Likes (audiobooks + ebooks + gallery). Both older paths stay
  // as aliases: /favorites is what this was called before the rename, and it is in
  // people's bookmarks and PWA shortcuts.
  if (path === "/likes" || path === "/favorites" || path === "/audiobooks/saved") {
    return { name: "likes" };
  }

  // Cross-type personal-library pages; old /audiobooks/* paths kept as aliases.
  if (path === "/bookmarks" || path === "/audiobooks/bookmarks") {
    return { name: "bookmarks" };
  }

  if (path === "/quotes") {
    return { name: "quotes" };
  }

  if (path === "/downloads" || path === "/audiobooks/downloads") {
    return { name: "downloads" };
  }

  // For you (docs/for-you-plan.md). /shared was "Shared with me", /inbox the
  // older "Sent to me"; both keep resolving for links already sent.
  if (path === "/for-you" || path === "/shared" || path === "/audiobooks/shared" || path === "/inbox") {
    return { name: "forYou" };
  }

  const audiobookBookMatch = path.match(/^\/audiobooks\/books\/([^/]+)$/);
  if (audiobookBookMatch) {
    return { name: "audiobookBook", id: audiobookBookMatch[1] };
  }

  const audiobookPlayerMatch = path.match(/^\/player\/([^/]+)$/);
  if (audiobookPlayerMatch) {
    return { name: "audiobookPlayer", id: audiobookPlayerMatch[1] };
  }

  if (path === "/audiobooks/authors") {
    return { name: "authors" };
  }

  const audiobookAuthorDetailMatch = path.match(/^\/audiobooks\/authors\/(.+)$/);
  if (audiobookAuthorDetailMatch) {
    return { name: "audiobookAuthorDetail", personName: decodeURIComponent(audiobookAuthorDetailMatch[1]) };
  }

  if (path === "/audiobooks/narrators") {
    return { name: "audiobookNarrators" };
  }

  const audiobookNarratorDetailMatch = path.match(/^\/audiobooks\/narrators\/(.+)$/);
  if (audiobookNarratorDetailMatch) {
    return { name: "audiobookNarratorDetail", personName: decodeURIComponent(audiobookNarratorDetailMatch[1]) };
  }

  if (path === "/audiobooks/series") {
    return { name: "audiobookSeries" };
  }

  const audiobookSeriesDetailMatch = path.match(/^\/audiobooks\/series\/([^/]+)$/);
  if (audiobookSeriesDetailMatch) {
    return { name: "audiobookSeriesDetail", seriesId: audiobookSeriesDetailMatch[1] };
  }

  // Global, cross-type Categories browse (audiobooks + ebooks).
  if (path === "/categories") {
    return { name: "categories" };
  }

  const categoryDetailMatch = path.match(/^\/categories\/([^/]+)$/);
  if (categoryDetailMatch) {
    return { name: "categoryDetail", categoryKey: categoryDetailMatch[1] };
  }

  // Global, cross-type Tags browse (audiobooks + ebooks).
  if (path === "/tags") {
    return { name: "tags" };
  }

  const tagDetailMatch = path.match(/^\/tags\/(.+)$/);
  if (tagDetailMatch) {
    return { name: "tagDetail", tagName: decodeURIComponent(tagDetailMatch[1]) };
  }

  // The whole control panel resolves off the one path table above. The category
  // editor is the single control route that isn't a section, so it is matched
  // after the table — that way /control/libraries/categories/tags-style tab
  // paths win over the editor's `:id` wildcard.
  const profileTab = PROFILE_TAB_BY_PATH.get(path);
  if (profileTab) {
    return { name: "profile", tab: profileTab };
  }

  if (path === "/admin" || path.startsWith("/control")) {
    const section = CONTROL_SECTION_BY_PATH.get(path);
    if (section === "dashboard") {
      const view = new URLSearchParams(window.location.search).get("view");
      return { name: "control", section: (view && LEGACY_DASHBOARD_VIEWS[view]) || section };
    }
    if (section) {
      return { name: "control", section };
    }

    // Under Ebooks' Overview since 4.91; Ebooks › Organize in v2, Library ›
    // Organization (4.73), Library and the panel's root before that.
    const categoryEditMatch = path.match(/^\/control\/(?:apps\/ebooks\/(?:organize\/)?|libraries\/(?:organization\/)?)?categories\/([^/]+)$/);
    if (categoryEditMatch) {
      return { name: "controlCategoryEditor", categoryId: categoryEditMatch[1] === "new" ? null : categoryEditMatch[1] };
    }

    // Now playing was a page of its own (Videos › Overview, Infrastructure before
    // 4.90) until it joined Diagnostics › Video's Live sessions, which showed the same.
    if (path === "/control/apps/videos/now-playing" || path === "/control/infrastructure/now-playing") {
      return { name: "controlDiagnosticsPart", part: "video", tab: "sessions" };
    }

    const diagnosticsMatch = path.match(/^\/control\/infrastructure\/diagnostics\/(home|video|games|faces)(?:\/(tests|sessions|logs|reports))?$/);
    if (diagnosticsMatch) {
      return { name: "controlDiagnosticsPart", part: diagnosticsMatch[1] as DiagnosticsPart, tab: (diagnosticsMatch[2] ?? "overview") as DiagnosticsTab };
    }

    // A library's Manage page, after the table: /control/libraries/storage is a tab,
    // not a library whose id is "storage".
    const libraryMatch = path.match(/^\/control\/libraries\/([^/]+)$/);
    if (libraryMatch) {
      return { name: "controlLibrary", libraryId: decodeURIComponent(libraryMatch[1]) };
    }

    // A group's page, ahead of the member's, which would otherwise read
    // /control/members/groups/<id> as a member called "groups".
    const groupMatch = path.match(/^\/control\/members\/groups\/([^/]+)$/);
    if (groupMatch) {
      return { name: "controlGroup", groupId: decodeURIComponent(groupMatch[1]) };
    }

    // A member's page, after the table for the same reason: /control/members/groups
    // is a tab, not a member whose id is "groups".
    const memberMatch = path.match(/^\/control\/members\/([^/]+)(?:\/(access|security|activity|libraries|photos|family|stories|shared))?$/);
    if (memberMatch) {
      const userId = decodeURIComponent(memberMatch[1]);
      const segment = memberMatch[2];
      if (segment && (MEMBER_ACCESS_SECTIONS as readonly string[]).includes(segment)) {
        return { name: "controlMember", userId, tab: "access", section: segment as MemberAccessSection };
      }
      return { name: "controlMember", userId, tab: (segment as MemberPageTab | undefined) ?? "overview" };
    }
  }

  if (path === "/about") {
    return { name: "about" };
  }

  if (path === "/help") {
    return { name: "help" };
  }

  // Every guide, grouped by topic — ahead of the guide match, which would read
  // "guides" as a slug.
  if (path === "/help/guides") {
    return { name: "helpGuides" };
  }

  // One user guide, rendered in-app from the copy of docs/users/ in the build.
  const guideMatch = path.match(/^\/help\/([a-z0-9-]+)$/);
  if (guideMatch) {
    return { name: "guide", slug: guideMatch[1] };
  }

  return { name: "home" };
}

// Reads the `?from=` referrer param (a path to return to), if present. Used so
// detail pages reached via an in-app link can offer a "Back" to the origin page
// instead of always falling back to their list.
//
// The value ends up in a "Back" link's href, so it has to be a path on THIS site
// and nothing else. Anything else would send someone off-site from a link that
// appears on your own domain — a click-through this page effectively vouches for.
// A left click is caught by followRoute, but a middle- or ctrl-click bypasses it
// and follows the raw href, so the value itself must be safe.
//
// Don't pattern-match the raw string for that. Spotting "//evil.com" and
// "/\evil.com" (browsers normalize a backslash in the authority position) leaves
// the same hole one step further along: the URL parser strips ASCII tab, newline
// and carriage return from ANYWHERE in the input before resolving, so
// "/<tab>/evil.com" — which passes any per-character check on the second
// character — lands on evil.com. Resolve it the way the browser will and compare
// the origin instead; that covers this and every other normalisation quirk.
export function getReferrer(): string | null {
  const raw = new URLSearchParams(window.location.search).get("from");
  if (!raw || !raw.startsWith("/")) return null;
  let resolved: URL;
  try {
    resolved = new URL(raw, window.location.origin);
  } catch {
    return null;
  }
  if (resolved.origin !== window.location.origin) return null;
  // The normalized form, so the href is exactly what was just validated.
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

// Every in-app pushState carries a depth counter, so goBack() can tell "there is
// app history behind this entry" (history.back() stays on-site) apart from "this
// page was the landing point" (a deep link, a new tab — Back must navigate to a
// fallback or it would leave the app / do nothing). window.history.length can't
// make that call: it counts the previous site's entries too.
// `from` is the page this entry was pushed from, so leaveTo() can tell whether
// stepping back would land on the page it means to open.
function nextHistoryState(): { appNav: number; from: string } {
  return {
    appNav: (window.history.state?.appNav ?? 0) + 1,
    from: `${window.location.pathname}${window.location.search}`
  };
}

// Push a path with the depth stamp but without dispatching popstate — for pages
// that put drill-down state in the address bar while rendering it from their own
// React state (Sign-ins' dive). navigate() is this plus the popstate dispatch.
export function pushPath(path: string) {
  window.history.pushState(nextHistoryState(), "", path);
}

export function navigate(path: string) {
  pushPath(path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

// Navigate without adding a history entry — for a page's INTERNAL views (a
// story's chapters): the whole visit stays one step in the trail, so Back
// leaves to the previous page instead of replaying every view. The current
// entry's state rides along untouched, which keeps goBack()'s "did they get
// here inside the app?" answer honest.
export function replaceNavigate(path: string) {
  window.history.replaceState(window.history.state, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

// The Back button's behaviour everywhere: return to the previous page when the
// visitor navigated here inside the app, else go to the page's natural parent.
export function goBack(fallback: string) {
  if (window.history.state?.appNav) window.history.back();
  // A direct link has no in-app parent to pop. Replace it so the next Back
  // cannot reopen the detail the visitor just left.
  else replaceNavigate(fallback);
}

// A Back button that names ONE page (the player's arrow beside the film's title)
// must open that page, not whatever came before. Step back when the previous
// entry IS that page (no duplicate in the trail); otherwise swap this entry for
// it, so the browser's own Back still leaves to where the visitor was before.
export function leaveTo(target: string) {
  if (window.history.state?.appNav && window.history.state?.from === target) window.history.back();
  else replaceNavigate(target);
}

export function followLeaveTo(event: React.MouseEvent<HTMLAnchorElement>, target: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  event.preventDefault();
  leaveTo(target);
}

// goBack for anchor-shaped Back buttons: a plain left click steps back through
// history; modified clicks fall through to the href (open-in-new-tab keeps
// working, and a new tab has no trail to step back along anyway).
export function followBack(event: React.MouseEvent<HTMLAnchorElement>, fallback: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  event.preventDefault();
  goBack(fallback);
}

// Where to go once someone has signed in, when they didn't arrive at the sign-in
// screen by choice. Today that means one thing: scanning a device-link QR on a
// phone that happens to be signed out, which without this lands on the home page
// having silently dropped the thing they were trying to do.
//
// sessionStorage, not localStorage — it belongs to this tab and this errand, and
// should not still be waiting a week later. Only a same-origin path is ever
// stored or returned, so a poisoned value can't become an off-site redirect.
const PENDING_PATH_KEY = "isputnik:after-sign-in";

export function rememberPathAfterSignIn(path: string): void {
  if (!path.startsWith("/") || path.startsWith("//")) return;
  try {
    window.sessionStorage.setItem(PENDING_PATH_KEY, path);
  } catch {
    // Private mode, or storage full. The errand is lost, not the sign-in.
  }
}

/** Reads and clears it: an interrupted errand is resumed once, never twice. */
export function takePathAfterSignIn(): string | null {
  try {
    const path = window.sessionStorage.getItem(PENDING_PATH_KEY);
    window.sessionStorage.removeItem(PENDING_PATH_KEY);
    return path && path.startsWith("/") && !path.startsWith("//") ? path : null;
  } catch {
    return null;
  }
}

// Reads one query param off the current URL.
export function queryParam(key: string): string | null {
  return new URLSearchParams(window.location.search).get(key);
}

// Writes one query param without adding a history entry. For view state that
// belongs in the URL so it survives a reload and can be linked — the A–Z strip's
// letter — but must not turn Back into a walk through every letter someone
// clicked. Pass null to drop the param. No popstate is dispatched: the caller
// already holds this state in React, and re-running the router would remount the
// page under it.
export function replaceQuery(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value == null || value === "") url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  // Keep the existing state: replacing the entry must not wipe the appNav depth
  // counter goBack() relies on.
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function followRoute(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  event.preventDefault();
  navigate(path);
}

// followRoute for a link between one page's INTERNAL views — a story's chapters
// as a reader steps through them, the editor's panes as an author does. The
// click replaces the history entry instead of stacking one, so the whole visit
// is a single step in the trail and Back (or the page's own way out) leaves to
// wherever the visitor came from rather than replaying the views inside it.
export function followReplace(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  event.preventDefault();
  replaceNavigate(path);
}

// Route changes go through startTransition so React keeps the page you are on
// rendered while the next one's lazy chunk arrives, instead of tearing it down
// and falling to the Suspense boundary above the route table. That fallback is
// the auth Shell, so without this every navigation to a not-yet-loaded route
// flashed the sign-in chrome for as long as the chunk took to fetch.
export function useRoute() {
  const [route, setRoute] = useState(getRoute);

  useEffect(() => {
    const onPop = () => startTransition(() => setRoute(getRoute()));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return route;
}
