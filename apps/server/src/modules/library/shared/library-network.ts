// A library's network rule (docs/documents-plan.md, R2): `home` means the library
// answers only to requests from inside the house — a trusted zone or a private
// address, which is also what a VPN gives — and is simply not there for anyone
// else, whatever role they hold, admins included.
//
// It is enforced as a FENCE on the access resolver (core/permissions.ts), not route
// by route: a request from outside has no role on the library, so every list, search,
// tag, bookmark, cover and file route that asks "may this person open it?" answers
// as if the library did not exist. The paths that let someone in WITHOUT a library
// role (an item share, an album share, a guest link) ask libraryHiddenHere() too —
// library-access.ts and the guest share routes.
//
// Judged per request, from the request the handler is answering
// (core/viewer-context.ts). Code with no request — a scan, a scheduled job, startup —
// is the server itself and is never fenced. A check made in a hook BEFORE the handler
// has no request either, so a hook must never be the only gate on library content;
// today's hooks only restrict (the personal-library guard), and the handler asks again.
//
// Fails closed: a request whose address cannot be believed (a forwarded header with
// no proxy trust configured) counts as outside — core/security.ts, networkClass().
import { db } from "../../../db.js";
import { registerObjectFence } from "../../../core/permissions.js";
import { networkClass } from "../../../core/security.js";
import { currentRequest, viewerMemo } from "../../../core/viewer-context.js";
import type { LibraryRow } from "../../../db/rows.js";

export const LIBRARY_NETWORK_RULES = ["anywhere", "home"] as const;
export type LibraryNetworkRule = (typeof LIBRARY_NETWORK_RULES)[number];

/** Whether the request being answered comes from outside the house. */
function fromOutside(): boolean {
  const request = currentRequest();
  if (!request) return false;
  return viewerMemo("library.network:outside", () =>
    networkClass(request as { ip: string; headers: Record<string, unknown> }) === "internet");
}

// Worked out once per request: there are a handful of libraries, and a row mapper
// may ask about the same one thousands of times.
function homeOnlyLibraryIds(): Set<string> {
  return viewerMemo("library.network:home-only", () => new Set(
    (db.prepare("SELECT id FROM libraries WHERE network_rule = 'home'").all() as Pick<LibraryRow, "id">[]).map((row) => row.id)
  ));
}

/** Whether the request being answered comes from a linked display (a TV). */
function fromLinkedDisplay(): boolean {
  return currentRequest()?.sessionKind === "device";
}

function documentLibraryIds(): Set<string> {
  return viewerMemo("library.network:documents", () => new Set(
    (db.prepare("SELECT id FROM libraries WHERE type = 'document'").all() as Pick<LibraryRow, "id">[]).map((row) => row.id)
  ));
}

// A media type's own reason to hide a library from every request (an encrypted
// document library while documents are locked). Registered by that type's
// module, so this shared layer names no media type's internals.
const hiders: ((libraryId: string) => boolean)[] = [];
export function registerLibraryHider(hider: (libraryId: string) => boolean): void {
  hiders.push(hider);
}

// For ONE kind of question only: "would this person have a role on a library
// here, if it were not hidden by its media type?" Three places ask it: the menu,
// so it can say "Documents are locked" to someone who has documents instead of
// showing them nothing at all; and a change to a document library's settings,
// so an administrator who gives themselves a way in while documents are locked
// is recorded as one (document/routes.ts); and the documents list, with
// ignoringNetworkRule, to tell someone away from home why it is empty. The network
// rule (unless that is lifted too) and the linked-display rule still apply inside it. Never wrap anything that reads or
// returns a library's content in this.
let hidersOff = 0;
export function ignoringLibraryHiders<T>(question: () => T): T {
  hidersOff += 1;
  try {
    return question();
  } finally {
    hidersOff -= 1;
  }
}

// For ONE question only: "would this person have a role on a home-only library
// if this request came from inside?" The documents list asks it to say "documents
// open only at home" to someone who has some, where "no documents yet" would be
// untrue. Same care as ignoringLibraryHiders: never wrap anything that reads or
// returns a library's content in this.
let networkOff = 0;
export function ignoringNetworkRule<T>(question: () => T): T {
  networkOff += 1;
  try {
    return question();
  } finally {
    networkOff -= 1;
  }
}

/** Whether this library is hidden from the request being answered: a
 *  home-network-only library asked for from outside, or a document library asked
 *  for by a linked display. The document routes refuse a display themselves; this
 *  is what keeps the shared routes (tags, covers, bookmarks) from showing one a
 *  document's tag or first page. */
export function libraryHiddenHere(libraryId: string | null | undefined): boolean {
  if (!libraryId) return false;
  // Only requests: a job with no request is the server itself, and asks the
  // media type's own check where it matters.
  if (hidersOff === 0 && currentRequest() && hiders.some((hider) => hider(libraryId))) return true;
  if (fromLinkedDisplay() && documentLibraryIds().has(libraryId)) return true;
  return networkOff === 0 && fromOutside() && homeOnlyLibraryIds().has(libraryId);
}

export function libraryNetworkRule(libraryId: string): LibraryNetworkRule {
  const row = db.prepare("SELECT network_rule FROM libraries WHERE id = ?").get(libraryId) as Pick<LibraryRow, "network_rule"> | undefined;
  return row?.network_rule === "home" ? "home" : "anywhere";
}

export function setLibraryNetworkRule(libraryId: string, rule: LibraryNetworkRule): boolean {
  return db.prepare("UPDATE libraries SET network_rule = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
    .run(rule, libraryId).changes > 0;
}

registerObjectFence("library", libraryHiddenHere);
