// Turning a personal library on, adopting an existing library as one, orphaning one
// when its member is removed, and handing an orphaned one to someone else
// (docs/photo-sync-plan.md, decisions 3, 4 and 11; open questions 7 and 8).
import fs from "node:fs";
import path from "node:path";
import { db, logActivity } from "../../../../db.js";
import { deleteAssignmentsForObject } from "../../../../core/permissions.js";
import { setLibraryAccess } from "../../shared/library-access.js";
import { createLibraryRecord } from "../../shared/library-crud.js";
import { enqueueGalleryScan, processGalleryScanQueue } from "../scanner.js";
import { personalLibraryIdOf, personalLibraryOf } from "./personal-libraries.js";
import { movePhonesToLibrary, PHONE_SCOPE, revokePhonesOfLibrary } from "../sync/devices.js";
import { deleteGalleryLibraryRecord } from "../library-delete.js";
import { getPersonalSettings, personalParentFolder, sizeLimitBytes } from "./settings.js";
import type { LibraryRow, UserRow } from "../../../../db/rows.js";

export class PersonalLibraryError extends Error {
  constructor(message: string, readonly statusCode = 409, readonly code = "refused") {
    super(message);
  }
}

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/** Bytes and items in a library: its live (not deleted) gallery items. */
export function librarySize(libraryId: string): { bytes: number; items: number } {
  const row = db.prepare(`
    SELECT COUNT(li.id) AS items, COALESCE(SUM(COALESCE(gd.size, 0)), 0) AS bytes
    FROM library_items li LEFT JOIN gallery_details gd ON gd.item_id = li.id
    WHERE li.library_id = ? AND li.deleted_at IS NULL
  `).get(libraryId) as { items: number; bytes: number };
  return { bytes: row.bytes, items: row.items };
}

type Member = Pick<UserRow, "id" | "display_name" | "is_active" | "deleted_at">;

function activeMember(userId: string): Member {
  const user = db.prepare("SELECT id, display_name, is_active, deleted_at FROM users WHERE id = ?").get(userId) as Member | undefined;
  if (!user || user.deleted_at || !user.is_active) throw new PersonalLibraryError("Member not found.", 404, "no_member");
  return user;
}

/** A folder name from a person's name: no path separators or characters Windows
 *  refuses, no leading dot, never empty. */
function folderNameFor(name: string): string {
  const cleaned = [...name].map((ch) => (ch.charCodeAt(0) < 32 ? " " : ch)).join("")
    .replace(/[<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim();
  return cleaned || "Member";
}

function uniqueFolder(parent: string, base: string): string {
  let candidate = path.join(parent, base);
  for (let n = 2; fs.existsSync(candidate); n += 1) candidate = path.join(parent, `${base} (${n})`);
  return candidate;
}

/** Item shares and guest links on a library's photos that someone other than `keep`
 *  made. Album shares need nothing: they reach a photo only through what their
 *  creator may curate, which ends when the library becomes personal. */
function revokeItemSharesExcept(libraryId: string, keep: string | null): void {
  const items = "SELECT id FROM library_items WHERE library_id = ?";
  const by = keep ? "AND created_by != ?" : "";
  const params = keep ? [libraryId, keep] : [libraryId];
  db.prepare(`UPDATE shares SET revoked_at = ${NOW} WHERE module = 'gallery' AND revoked_at IS NULL AND resource_id IN (${items}) ${by}`).run(...params);
  db.prepare(`UPDATE share_links SET revoked_at = ${NOW} WHERE module = 'gallery' AND revoked_at IS NULL AND resource_id IN (${items}) ${by}`).run(...params);
}

/** Make a library someone's: the marker, the logical owner, nobody's grants, face
 *  scanning off until its new owner turns it on (docs/personal-faces-plan.md,
 *  decision 2), no item shares but their own, and no phones but theirs (a
 *  handed-over library's were revoked when it was orphaned; this makes sure). */
function markPersonal(libraryId: string, userId: string, adopted: boolean): void {
  db.prepare("UPDATE api_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE library_id = ? AND user_id != ? AND revoked_at IS NULL").run(libraryId, userId);
  db.prepare(`
    UPDATE libraries SET personal_user_id = ?, personal_orphaned_at = NULL,
      personal_adopted_at = ${adopted ? NOW : "NULL"},
      owner_id = ?, owner_type = 'user', updated_at = ${NOW}
    WHERE id = ?
  `).run(userId, userId, libraryId);
  deleteAssignmentsForObject("library", libraryId);
  db.prepare("DELETE FROM app_settings WHERE key = ?").run(`face_recognition.lib.${libraryId}`);
  revokeItemSharesExcept(libraryId, userId);
}

// ── Turn on and pause (an admin, from the member's page) ─────────────────────
//
// Owner, 2026-12-10: only an admin turns a member's personal library on or off, from
// their page under User Management. Off PAUSES it: the library and its files stay,
// the member can't open it and their phones' uploads are refused; on again brings it
// back as it was. A member never turns one on themselves.

/** Turn a member's personal library on: brings a paused one back, or makes a new one
 *  in the personal folder; one already on stays as it is. Returns its id. */
export function turnOnPersonalLibraryFor(memberId: string, actorId: string, ip: string | null, name?: string): string {
  const member = activeMember(memberId);
  const existing = personalLibraryOf(member.id);
  if (existing && !existing.paused) return existing.id;
  if (existing) {
    db.prepare(`UPDATE libraries SET personal_paused_at = NULL, updated_at = ${NOW} WHERE id = ?`).run(existing.id);
    logActivity({
      event: "library.personal.resumed",
      actorUserId: actorId,
      targetType: "library",
      targetId: existing.id,
      detail: `Turned ${member.display_name}'s personal library back on.`,
      ipAddress: ip
    });
    return existing.id;
  }
  const libraryId = createPersonalLibrary(member, ip, name);
  logActivity({
    event: "library.personal.created",
    actorUserId: actorId,
    targetType: "library",
    targetId: libraryId,
    detail: `Turned on ${member.display_name}'s personal library.`,
    ipAddress: ip
  });
  return libraryId;
}

/** A new, empty personal library in the personal folder, made in the member's name and
 *  marked theirs, with a first scan queued. Their live phones back up into it: a member
 *  with phones and no personal library has just turned theirs into an ordinary one
 *  (releasePersonalLibrary), and the phones were waiting for this. */
function createPersonalLibrary(member: Member, ip: string | null, name?: string): string {
  const settings = getPersonalSettings();
  if (!settings.enabled) throw new PersonalLibraryError("Personal libraries are off. Set them up on Device Sync first.", 409, "off");
  const parent = personalParentFolder(settings);
  if (!parent) throw new PersonalLibraryError("No folder is set for personal libraries.", 409, "no_folder");

  const wanted = (name?.trim() || `${member.display_name}'s library`).slice(0, 120);
  const libraryName = wanted.length >= 2 ? wanted : `${wanted} library`;
  let folder: string;
  try {
    fs.mkdirSync(parent, { recursive: true });
    folder = uniqueFolder(parent, folderNameFor(member.display_name));
    fs.mkdirSync(folder);
  } catch {
    throw new PersonalLibraryError("The folder for personal libraries can't be written to.", 409, "folder_unwritable");
  }

  const created = createLibraryRecord({
    type: "gallery",
    data: { name: libraryName, sourcePath: folder, visibility: "private", mode: "managed" },
    // The library is the member's from the start: made in their name, not the admin's.
    userId: member.id,
    ip: ip ?? ""
  });
  if ("error" in created) {
    try { fs.rmdirSync(folder); } catch { /* left for the admin */ }
    throw new PersonalLibraryError(created.error, created.status, "create_failed");
  }
  db.transaction(() => {
    markPersonal(created.libraryId, member.id, false);
    db.prepare("UPDATE api_tokens SET library_id = ? WHERE user_id = ? AND scope = ? AND revoked_at IS NULL")
      .run(created.libraryId, member.id, PHONE_SCOPE);
  })();

  enqueueGalleryScan(created.libraryId);
  void processGalleryScanQueue();
  return created.libraryId;
}

/** Pause a member's personal library: kept as it is, out of their reach and their
 *  phones', until it is turned on again. Their phones keep their sign-in. */
export function pausePersonalLibraryOf(memberId: string, actorId: string, ip: string | null): void {
  const member = activeMember(memberId);
  const existing = personalLibraryOf(member.id);
  if (!existing) throw new PersonalLibraryError(`${member.display_name} has no personal library.`, 404, "no_library");
  if (existing.paused) return;
  db.prepare(`UPDATE libraries SET personal_paused_at = ${NOW}, updated_at = ${NOW} WHERE id = ?`).run(existing.id);
  logActivity({
    event: "library.personal.paused",
    actorUserId: actorId,
    targetType: "library",
    targetId: existing.id,
    detail: `Paused ${member.display_name}'s personal library.`,
    ipAddress: ip
  });
}

// ── Replacing an empty one ───────────────────────────────────────────────────

/** A member has ONE personal library. Linking another to them replaces the one they
 *  have — paused too — only while it holds nothing (owner, 2026-12-10): it is then
 *  removed and their phones move across. One with photos in it is refused; delete it
 *  first. Returns the library to remove, or null when they have none. */
function emptyLibraryToReplace(member: Member): string | null {
  const current = personalLibraryOf(member.id);
  if (!current) return null;
  if (librarySize(current.id).items > 0) {
    throw new PersonalLibraryError(
      `${member.display_name} already has a personal library with photos in it. Only an empty one is replaced.`,
      409, "member_has_one"
    );
  }
  return current.id;
}

/** Makes `libraryId` the member's, removing the empty one it replaces (its folder on
 *  disk stays). */
function makeTheirs(libraryId: string, member: Member, replaced: string | null): void {
  // One transaction: a member owns one personal library at a time (a unique index),
  // so the empty one goes before the new one becomes theirs. It holds nothing, so
  // there are no thumbnails for its removal to touch outside the transaction.
  db.transaction(() => {
    if (replaced) {
      movePhonesToLibrary(replaced, libraryId);
      deleteGalleryLibraryRecord(replaced);
    }
    markPersonal(libraryId, member.id, true);
  })();
}

// ── Adopt (an admin, from Library › Storage) ─────────────────────────────────

/** Make an existing gallery library a member's personal library. Takes effect at once
 *  (open question 8): every grant to anyone else goes, and the admin can no longer
 *  open it. */
export function adoptPersonalLibrary(libraryId: string, userId: string, actorId: string, ip: string | null): void {
  const library = db.prepare("SELECT id, name, type, role, personal_user_id FROM libraries WHERE id = ?")
    .get(libraryId) as Pick<LibraryRow, "id" | "name" | "type" | "role" | "personal_user_id"> | undefined;
  if (!library || library.type !== "gallery") throw new PersonalLibraryError("Gallery library not found.", 404, "no_library");
  if (library.role) throw new PersonalLibraryError("A system library can't become a personal library.", 409, "system_library");
  if (library.personal_user_id) throw new PersonalLibraryError("This already is a personal library.", 409, "already_personal");
  const member = activeMember(userId);
  const replaced = emptyLibraryToReplace(member);

  makeTheirs(library.id, member, replaced);
  logActivity({
    event: "library.personal.adopted",
    actorUserId: actorId,
    targetType: "library",
    targetId: library.id,
    detail: `Made "${library.name}" ${member.display_name}'s personal library; every other grant to it was removed.${replaced ? " Their empty personal library was removed." : ""}`,
    ipAddress: ip
  });
}

// ── Release (the owner, from Profile › My library) ───────────────────────────
//
// Adoption is one-way for an admin, on purpose: an admin may never turn someone's
// private library back into one they can see. The OWNER may. The case it was made for
// (owner, 2026-12-11): an old phone history adopted as a personal library before the
// Immich migration's Duplicate cleanup had run over it (immich-migration-plan.md,
// step 4). Once ordinary it is in the cleanup's reach again, and the history is
// better kept that way, with the phone linked to it, than inside the personal library.

export interface ReleaseResult {
  /** The library that was personal, now an ordinary private one. */
  libraryId: string;
  /** The new, empty personal library the phones moved to — null when personal
   *  libraries are off or their folder can't be written, and the phones wait. */
  newLibraryId: string | null;
  phones: number;
}

/** The owner turns their live personal library into an ordinary gallery library, kept as
 *  it is: Private (only they hold a grant, as its manager) or Public (Everyone may view and
 *  download, as any new public library), visible to administrators like any ordinary one. Their phones are linked to it, so nothing in it is sent again,
 *  and back up into a new, empty personal library made in the same step. */
export function releasePersonalLibrary(userId: string, visibility: "public" | "private", ip: string | null): ReleaseResult {
  const member = activeMember(userId);
  const libraryId = personalLibraryIdOf(member.id);
  if (!libraryId) throw new PersonalLibraryError("You have no personal library to change.", 404, "no_library");
  const library = db.prepare("SELECT name FROM libraries WHERE id = ?").get(libraryId) as Pick<LibraryRow, "name">;

  const phones = db.transaction(() => {
    db.prepare(`
      UPDATE libraries SET personal_user_id = NULL, personal_orphaned_at = NULL, personal_paused_at = NULL,
        personal_adopted_at = NULL, owner_id = ?, owner_type = 'user', updated_at = ${NOW}
      WHERE id = ?
    `).run(member.id, libraryId);
    // Access starts clean, whatever grants were ever written to it: the owner, and
    // Everyone for a public one.
    deleteAssignmentsForObject("library", libraryId);
    setLibraryAccess(libraryId, { visibility, publicRole: "member", ownerType: "user", ownerId: member.id, createdBy: member.id });
    // Each live phone skips what it already sent here (sync/links.ts); the owner can
    // open the library as its manager, so the links count.
    const tokens = db.prepare("SELECT id FROM api_tokens WHERE user_id = ? AND scope = ? AND revoked_at IS NULL")
      .all(member.id, PHONE_SCOPE) as { id: string }[];
    const link = db.prepare("INSERT OR IGNORE INTO photo_sync_library_links (device_id, library_id, created_by) VALUES (?, ?, ?)");
    for (const token of tokens) link.run(token.id, libraryId, member.id);
    return tokens.length;
  })();

  let newLibraryId: string | null = null;
  try {
    newLibraryId = createPersonalLibrary(member, ip);
  } catch (err) {
    // Personal libraries are off, or their folder is unusable: the release stands, and
    // the phones' uploads are refused until an administrator turns a new one on.
    if (!(err instanceof PersonalLibraryError)) throw err;
  }

  logActivity({
    event: "library.personal.released",
    actorUserId: member.id,
    targetType: "library",
    targetId: libraryId,
    detail: `${member.display_name} made their personal library "${library.name}" an ordinary ${visibility} library${newLibraryId ? "; a new, empty personal library took its place" : "; no new personal library could be made"}.`,
    ipAddress: ip
  });
  if (newLibraryId) {
    logActivity({
      event: "library.personal.created",
      actorUserId: member.id,
      targetType: "library",
      targetId: newLibraryId,
      detail: `A new personal library for ${member.display_name}, in place of the one they made ordinary.`,
      ipAddress: ip
    });
  }
  return { libraryId, newLibraryId, phones };
}

// ── Orphan (member removed) and hand over ────────────────────────────────────

/** Decision 11: the member was removed, so their personal library is kept, belongs to
 *  nobody, and its item shares and phones end. Nothing is deleted. */
export function orphanPersonalLibraryOf(userId: string, actorId: string | null, ip: string | null): string | null {
  const libraryId = personalLibraryIdOf(userId);
  if (!libraryId) return null;
  db.transaction(() => {
    db.prepare(`UPDATE libraries SET personal_orphaned_at = ${NOW}, updated_at = ${NOW} WHERE id = ?`).run(libraryId);
    revokeItemSharesExcept(libraryId, null);
    revokePhonesOfLibrary(libraryId);
  })();
  logActivity({
    event: "library.personal.orphaned",
    actorUserId: actorId,
    targetType: "library",
    targetId: libraryId,
    detail: "The member was removed; their personal library was kept, with no owner.",
    ipAddress: ip
  });
  return libraryId;
}

/** Open question 7: an orphaned personal library may go to another member who has
 *  none. It stays private — theirs now. */
export function handOverPersonalLibrary(libraryId: string, toUserId: string, actorId: string, ip: string | null): void {
  const library = db.prepare("SELECT id, personal_user_id, personal_orphaned_at FROM libraries WHERE id = ?")
    .get(libraryId) as Pick<LibraryRow, "id" | "personal_user_id" | "personal_orphaned_at"> | undefined;
  if (!library?.personal_user_id) throw new PersonalLibraryError("Library not found.", 404, "no_library");
  if (!library.personal_orphaned_at) {
    throw new PersonalLibraryError("Only a personal library whose member was removed can be handed over.", 409, "not_orphaned");
  }
  const member = activeMember(toUserId);
  const replaced = emptyLibraryToReplace(member);

  makeTheirs(library.id, member, replaced);
  logActivity({
    event: "library.personal.handed_over",
    actorUserId: actorId,
    targetType: "library",
    targetId: library.id,
    detail: `Handed an orphaned personal library to ${member.display_name}.${replaced ? " Their empty personal library was removed." : ""}`,
    ipAddress: ip
  });
}

// ── Size ─────────────────────────────────────────────────────────────────────

/** For an upload into a personal library: the member's size limit and what is used,
 *  or null when there is no limit or the library is not personal. */
export function personalQuota(libraryId: string): { limitBytes: number; usedBytes: number } | null {
  const marker = db.prepare("SELECT personal_user_id FROM libraries WHERE id = ?").get(libraryId) as Pick<LibraryRow, "personal_user_id"> | undefined;
  if (!marker?.personal_user_id) return null;
  const limit = sizeLimitBytes();
  if (limit == null) return null;
  return { limitBytes: limit, usedBytes: librarySize(libraryId).bytes };
}

// ── Views ────────────────────────────────────────────────────────────────────

/** Why a member has no library to open: personal libraries aren't set up ("off",
 *  "no_folder"), an admin hasn't turned one on for them ("ask_admin"), or an admin
 *  paused theirs ("paused"). */
export type PersonalUnavailableReason = "off" | "no_folder" | "ask_admin" | "paused";

/** Profile › My library. */
export function myLibraryView(user: { id: string }) {
  const settings = getPersonalSettings();
  const libraryId = personalLibraryIdOf(user.id);
  let library: { id: string; name: string; adoptedAt: string | null; sizeBytes: number; items: number } | null = null;
  if (libraryId) {
    const row = db.prepare("SELECT id, name, personal_adopted_at FROM libraries WHERE id = ?")
      .get(libraryId) as Pick<LibraryRow, "id" | "name" | "personal_adopted_at">;
    const size = librarySize(libraryId);
    library = { id: row.id, name: row.name, adoptedAt: row.personal_adopted_at, sizeBytes: size.bytes, items: size.items };
  }
  let unavailable: PersonalUnavailableReason | null = null;
  if (!library) {
    if (personalLibraryOf(user.id)?.paused) unavailable = "paused";
    else if (!settings.enabled) unavailable = "off";
    else if (!personalParentFolder(settings)) unavailable = "no_folder";
    else unavailable = "ask_admin";
  }
  // Whether making this library ordinary would put a new personal library in its place
  // (personal libraries on, with a folder) or leave the phones waiting for an admin.
  const releaseMakesNew = settings.enabled && personalParentFolder(settings) != null;
  return { library, unavailable, sizeLimitBytes: sizeLimitBytes(settings), releaseMakesNew };
}

/** Library › Storage: every personal library, whose it is, its size and how many phones
 *  back up into it — nothing else. */
export function personalLibrariesForAdmin() {
  const rows = db.prepare(`
    SELECT l.id, l.name, l.personal_user_id, l.personal_orphaned_at, l.personal_adopted_at, l.personal_paused_at, l.created_at,
      u.display_name AS owner_name,
      (SELECT COUNT(*) FROM api_tokens t WHERE t.library_id = l.id AND t.scope = 'photo-sync' AND t.revoked_at IS NULL) AS phones
    FROM libraries l LEFT JOIN users u ON u.id = l.personal_user_id
    WHERE l.personal_user_id IS NOT NULL
    ORDER BY l.personal_orphaned_at IS NOT NULL, u.display_name COLLATE NOCASE
  `).all() as (Pick<LibraryRow, "id" | "name" | "personal_orphaned_at" | "personal_adopted_at" | "personal_paused_at" | "created_at">
    & { personal_user_id: string; owner_name: string | null; phones: number })[];
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    ownerId: row.personal_user_id,
    ownerName: row.owner_name ?? "",
    orphanedAt: row.personal_orphaned_at,
    adoptedAt: row.personal_adopted_at,
    pausedAt: row.personal_paused_at,
    createdAt: row.created_at,
    sizeBytes: librarySize(row.id).bytes,
    phones: row.phones
  }));
}
