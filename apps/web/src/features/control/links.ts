import type { AppKey } from "./nav";
import type { LibraryType } from "./applications";
import { controlHref, groupHref, libraryManageHref, MEMBER_ACCESS_SECTIONS, memberHref, type MemberAccessSection } from "../../router";

// Addresses that land on a control page already narrowed to what you were looking
// at — a scan's library on Tasks, a cleanup's removals in the Recycle Bin, an
// address on Logs. Each page reads its own parameters on arrival (and Tasks keeps
// them in step as you change its filters), so these are ordinary links: Back,
// a new tab and a pasted address all work. Sign-ins has its own, signInsHref, next
// to the page that owns the dive.

export function withQuery(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

/** Backup overview, or one application's backup details. */
export function backupHref(app?: string): string {
  return withQuery(controlHref("backup"), { show: app ? `app:${app}` : undefined });
}

/** Gallery › Device Sync: administrative backup health, optionally one user. */
export function backupHealthHref(userId?: string): string {
  return withQuery(controlHref("phoneSync"), { show: userId ? `health:${userId}` : "health" });
}

/** Security › App access or Infrastructure › Services, opened on one container (`?app=`). */
export function appPageHref(section: "appsAccess" | "appsSetup", app: string): string {
  return withQuery(controlHref(section), { app });
}

/** Infrastructure › Tasks, filtered. `library` is a library id, `type` a job type. */
export function tasksHref(filters: { library?: string; status?: "failed" | "completed"; type?: string; application?: AppKey } = {}): string {
  return withQuery(controlHref("tasks"), filters);
}

/** System Settings › Recycle Bin, filtered. `source` is how an item was removed ("duplicate_cleanup"). */
export function recycleBinHref(filters: { library?: string; source?: string } = {}): string {
  return withQuery(controlHref("recycleBin"), filters);
}

/** Infrastructure › Logs, filtered to one address or one person (`user` is an account
 *  id) — or opened on a container (`app`): its events, at one `level`, or its
 *  server log (`log: "server"`). */
export function logsHref(filters: { ip?: string; user?: string; event?: string; q?: string; app?: string; level?: "error" | "warn"; log?: "server"; application?: AppKey } = {}): string {
  return withQuery(controlHref("logs"), filters);
}

/** Infrastructure › Scheduled jobs, narrowed to one application's jobs (`?application=`). */
export function scheduledJobsHref(filters: { application?: AppKey } = {}): string {
  return withQuery(controlHref("scheduledJobs"), filters);
}

/** Infrastructure › Activity, narrowed to one application (`?application=`). */
export function activityHref(filters: { application?: AppKey } = {}): string {
  return withQuery(controlHref("activity"), filters);
}

/** Security › Blocked IPs with the Block dialog open for `ip`. */
export function blockIpHref(ip: string): string {
  return withQuery(controlHref("securityBlocked"), { block: ip });
}

/** One library's Manage page under Libraries & Scanning › Libraries (it was the list, scrolled to
 *  the library's row, until the Manage page took over the row's dialogs in 4.73). */
export function libraryRowHref(libraryId: string, type?: LibraryType | "all"): string {
  return withQuery(libraryManageHref(libraryId), { type: type === "all" ? undefined : type });
}

/** Libraries & Scanning, showing only one application's media type. */
export function librariesHref(type?: LibraryType | "all" | null): string {
  return withQuery(controlHref("libraries"), { type: type && type !== "all" ? type : undefined });
}

/** System Settings › Storage, scrolled to one of its cards. */
export function storageHref(card?: "storage-containers" | "system-data" | "app-storage"): string {
  if (!card) return controlHref("storage");
  // System data and App storage are managed on a page of their own (?show=system).
  return card === "storage-containers" ? `${controlHref("storage")}#${card}` : `${withQuery(controlHref("storage"), { show: "system" })}#${card}`;
}

/** One person's page under Members › Users, on a tab. The old access tabs open
 *  Access at that section; "groups", "account" and anything else open Overview,
 *  where groups are. */
export function userAccessHref(userId: string, tab?: string): string {
  if (tab && (MEMBER_ACCESS_SECTIONS as readonly string[]).includes(tab)) return memberHref(userId, tab as MemberAccessSection);
  if (tab === "access" || tab === "security" || tab === "activity") return memberHref(userId, tab);
  return memberHref(userId, "overview");
}

/** One group's page under Members › Groups. The page is its members only, so
 *  the dialog's old tab name is accepted and ignored. */
export function groupAccessHref(groupId: string, _tab?: string): string {
  return groupHref(groupId);
}

/** A page's query parameter as it was on arrival, or "" — for seeding filter state. */
export function initialParam(name: string): string {
  return new URLSearchParams(window.location.search).get(name) ?? "";
}
