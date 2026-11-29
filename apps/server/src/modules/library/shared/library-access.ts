// Library access — a thin shim over the unified engine in core/permissions.ts.
// Keeps the old function names/signatures so existing call sites are untouched while
// the codebase migrates. All role resolution now goes through `assignments`.
import { db } from "../../../db.js";
import { userHasItemShare } from "./share-access.js";
import { BOOK_TYPES_SQL, mediaKind, type MediaModule } from "./library-types.js";
import {
  EVERYONE_GROUP_ID,
  resolveObjectRole,
  roleAllows as coreRoleAllows,
  libraryCapabilities as coreLibraryCapabilities,
  parsePolicy,
  deleteAssignmentsForSubject,
  deleteAssignmentsForObject,
  type AuthUser,
  type ObjectRole,
  type LibraryAction
} from "../../../core/permissions.js";
import type { DocumentFileRow, LibraryItemRow, LibraryRow, UserRow } from "../../../db/rows.js";
// Library checks on the system libraries are answered by their own rules (phase 4).
import "../gallery/system-library-access.js";
// …and a home-network-only library is fenced off for requests from outside.
import { libraryHiddenHere } from "./library-network.js";
import { canSeeAppFile, isAppFilesLibrary } from "../gallery/app-files-access.js";
import { canSeeThroughPeople, deleteAccessSettingsForSubject } from "../gallery/people-access.js";

// The unified role set (was: viewer/subscriber/contributor/curator/admin).
export type LibraryRole = ObjectRole;

const asUser = (userId: string, userRole: string): AuthUser => ({ id: userId, role: userRole });

export interface LibraryRoleInput {
  id?: string;
  // Extra row fields callers may carry; unused for resolution (assignments only).
  owner_id?: string | null;
  owner_type?: string | null;
  policy_json?: string | null;
}

export type LibraryAccessRow = Pick<LibraryRow, "id" | "owner_id" | "owner_type" | "policy_json" | "type">;

// Who created a live album share, and which library the shared photo sits in.
type AlbumShareCreatorRow = {
  creator_id: UserRow["id"];
  creator_role: UserRow["role"];
  library_id: LibraryItemRow["library_id"];
};

function allows(library: LibraryRoleInput, userId: string, userRole: string, action: LibraryAction): boolean {
  if (!library.id) return false;
  return coreRoleAllows(resolveObjectRole("library", library.id, asUser(userId, userRole)), action);
}

export function canUserAccessLibrary(library: LibraryRoleInput, userId: string, userRole: string): boolean {
  return library.id ? resolveObjectRole("library", library.id, asUser(userId, userRole)) !== null : false;
}

// Library ids the user can access, resolved once. Use this to filter per-book result
// rows instead of calling canUserAccessLibrary per row — role resolution costs two
// queries per call, and there are only a handful of libraries.
export function accessibleLibraryIds(userId: string, userRole: string, type?: string): Set<string> {
  const rows = (type
    ? db.prepare("SELECT id FROM libraries WHERE type = ?").all(type)
    : db.prepare("SELECT id FROM libraries").all()) as Pick<LibraryRow, "id">[];
  return new Set(rows.filter((row) => canUserAccessLibrary(row, userId, userRole)).map((row) => row.id));
}
export function canUserWriteLibrary(library: LibraryRoleInput, userId: string, userRole: string): boolean {
  return allows(library, userId, userRole, "edit");
}
function canUserDownloadLibrary(library: LibraryRoleInput, userId: string, userRole: string): boolean {
  return allows(library, userId, userRole, "download");
}
// "Curate" (series/structure) folds into the Contributor "edit" capability now.
export function canUserCurateLibrary(library: LibraryRoleInput, userId: string, userRole: string): boolean {
  return allows(library, userId, userRole, "edit");
}
export function canUserManageLibraryMembers(library: LibraryRoleInput, userId: string, userRole: string): boolean {
  return allows(library, userId, userRole, "manage");
}

export interface LibraryCapabilities {
  role: LibraryRole | null;
  canView: boolean;
  canDownload: boolean;
  canUpload: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canCurate: boolean;
  canManageMembers: boolean;
  canManageLibrary: boolean;
}

export function libraryCapabilities(library: LibraryRoleInput, userId: string, userRole: string): LibraryCapabilities {
  if (!library.id) {
    return { role: null, canView: false, canDownload: false, canUpload: false, canEdit: false, canDelete: false, canCurate: false, canManageMembers: false, canManageLibrary: false };
  }
  const caps = coreLibraryCapabilities(asUser(userId, userRole), library.id, parsePolicy(library.policy_json));
  return {
    role: caps.role,
    canView: caps.canView,
    canDownload: caps.canDownload,
    canUpload: caps.canUpload,
    canEdit: caps.canEdit,
    canDelete: caps.canDelete,
    canCurate: caps.canEdit,        // curate folded into contributor
    canManageMembers: caps.canManage,
    canManageLibrary: caps.canManage
  };
}

// Cleanup when a user/group is deleted — removes all their assignments (libraries,
// people shared with them, …) and the settings that ride along with them.
export function deleteLibraryMembersForSubject(subjectType: "user" | "group", subjectId: string) {
  deleteAssignmentsForSubject(subjectType, subjectId);
  deleteAccessSettingsForSubject(subjectType, subjectId);
}

// --- Writing access (create / edit / delete) --------------------------------------

// Seed the access assignments for a library: the Everyone grant (public) and the
// owner's manager grant. Called on create and re-sync on edit. publicRole maps the
// old 'subscriber' onto the new 'member'.
export function setLibraryAccess(libraryId: string, opts: {
  visibility: "public" | "private";
  publicRole?: "viewer" | "member" | "contributor" | "subscriber" | null;
  ownerType?: "user" | "group" | null;
  ownerId?: string | null;
  createdBy: string;
}): void {
  const everyoneRole: ObjectRole =
    opts.publicRole === "viewer" ? "viewer" : opts.publicRole === "contributor" ? "contributor" : "member";
  if (opts.visibility === "public") {
    db.prepare(`
      INSERT INTO assignments (subject_type, subject_id, object_type, object_id, role, created_by)
      VALUES ('group', ?, 'library', ?, ?, ?)
      ON CONFLICT (subject_type, subject_id, object_type, object_id) DO UPDATE SET role = excluded.role
    `).run(EVERYONE_GROUP_ID, libraryId, everyoneRole, opts.createdBy);
  } else {
    db.prepare("DELETE FROM assignments WHERE subject_type = 'group' AND subject_id = ? AND object_type = 'library' AND object_id = ?")
      .run(EVERYONE_GROUP_ID, libraryId);
  }
  if (opts.ownerId && opts.ownerType) {
    db.prepare(`
      INSERT INTO assignments (subject_type, subject_id, object_type, object_id, role, created_by)
      VALUES (?, ?, 'library', ?, 'manager', ?)
      ON CONFLICT (subject_type, subject_id, object_type, object_id) DO UPDATE SET role = excluded.role
    `).run(opts.ownerType, opts.ownerId, libraryId, opts.createdBy);
  }
}

export function deleteLibraryAccess(libraryId: string): void {
  deleteAssignmentsForObject("library", libraryId);
}

// Validate a library's logical owner exists before it is written. A user or group
// may own any number of libraries (of any type).
export function validateLibraryOwner(
  ownerId: string | null,
  ownerType: "user" | "group" | null
): { status: number; error: string } | null {
  if (!ownerId) return null;

  if (ownerType === "user") {
    const ownerExists = db.prepare(
      "SELECT id FROM users WHERE id = ? AND deleted_at IS NULL AND is_active = 1"
    ).get(ownerId);
    if (!ownerExists) return { status: 400, error: "Owner user not found." };
  } else if (ownerType === "group") {
    const groupExists = db.prepare("SELECT id FROM user_groups WHERE id = ?").get(ownerId);
    if (!groupExists) return { status: 400, error: "Owner group not found." };
  }

  return null;
}

export function getAccessibleLibrary(
  id: string,
  userId: string,
  userRole: string,
  type?: string
): LibraryAccessRow | null {
  const typeClause = type ? "AND type = ?" : "";
  const params = type ? [id, type] : [id];
  const library = db.prepare(`
    SELECT id, owner_id, owner_type, policy_json, type
    FROM libraries
    WHERE id = ? ${typeClause}
  `).get(...params) as LibraryAccessRow | undefined;

  if (!library) return null;
  if (!canUserAccessLibrary(library, userId, userRole)) return null;
  return library;
}

// A live "share album with a user" (`gallery_album` share) grants the recipient
// access to any CURRENT member of that album — but only to photos sitting in a
// library the share's CREATOR may curate. That bound mirrors the guest album link
// and the snapshot set share: a share can never hand out a photo the sharer lacked
// the right to share, even as the album's membership changes underneath it.
export function userHasGalleryAlbumShareForItem(itemId: string, userId: string): boolean {
  const rows = db.prepare(`
    SELECT users.id AS creator_id, users.role AS creator_role, library_items.library_id AS library_id
    FROM shares
    JOIN gallery_album_items ON gallery_album_items.album_id = shares.resource_id
    JOIN library_items ON library_items.id = gallery_album_items.item_id AND library_items.deleted_at IS NULL
    JOIN users ON users.id = shares.created_by
    WHERE shares.module = 'gallery_album'
      AND shares.user_id = ?
      AND gallery_album_items.item_id = ?
      AND shares.revoked_at IS NULL
      AND (shares.expires_at IS NULL OR shares.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `).all(userId, itemId) as AlbumShareCreatorRow[];
  return rows.some((row) => canUserCurateLibrary({ id: row.library_id }, row.creator_id, row.creator_role));
}

// The same reach for WRITING: an album sent with "Ask for notes" carries an
// 'edit' share (docs/photo-review-plan.md, phase 3), which lets the recipient
// write dates, places, people and notes on the album's photos — again bounded
// by what the share's creator may curate, so nobody can hand out an edit right
// they do not hold.
export function userHasGalleryAlbumEditShareForItem(itemId: string, userId: string): boolean {
  const rows = db.prepare(`
    SELECT users.id AS creator_id, users.role AS creator_role, library_items.library_id AS library_id
    FROM shares
    JOIN gallery_album_items ON gallery_album_items.album_id = shares.resource_id
    JOIN library_items ON library_items.id = gallery_album_items.item_id AND library_items.deleted_at IS NULL
    JOIN users ON users.id = shares.created_by
    WHERE shares.module = 'gallery_album'
      AND shares.permission = 'edit'
      AND shares.user_id = ?
      AND gallery_album_items.item_id = ?
      AND shares.revoked_at IS NULL
      AND (shares.expires_at IS NULL OR shares.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `).all(userId, itemId) as AlbumShareCreatorRow[];
  return rows.some((row) => canUserCurateLibrary({ id: row.library_id }, row.creator_id, row.creator_role));
}

/** Write access to ONE gallery asset's own metadata: the library's edit right,
 *  or an album sent to this person with "Ask for notes". Bulk edits and moves
 *  keep asking for the library right. */
export function canUserWriteAsset(itemId: string, library: LibraryRoleInput & { type?: string }, userId: string, userRole: string): boolean {
  if (canUserWriteLibrary(library, userId, userRole)) return true;
  return library.type === "gallery" && userHasGalleryAlbumEditShareForItem(itemId, userId);
}

// Book-level read access: library access (any role), OR an explicit user-to-user
// share of this single book even when its library is private. `module` is the
// item's share namespace ("audiobook" | "ebook" | "gallery") — pass the right one
// or a share of the wrong type silently fails to resolve. Gallery items are also
// reachable through a live album share (see above).
//
// `module` is null for a library type that has no share namespace (mediaKind): then
// the library role is the only way in. And none of the role-less ways in below
// reaches a library fenced off from this request (library-network.ts).
export function canUserAccessBook(bookId: string, library: LibraryRoleInput, userId: string, userRole: string, module: MediaModule | null): boolean {
  if (canUserAccessLibrary(library, userId, userRole)) return true;
  if (!module || libraryHiddenHere(library.id)) return false;
  // A file in App files is seen through what owns it (gallery/app-files-access.ts).
  if (module === "gallery" && isAppFilesLibrary(library.id) && canSeeAppFile({ id: userId, role: userRole }, bookId)) return true;
  if (userHasItemShare(module, bookId, userId)) return true;
  if (module === "gallery" && userHasGalleryAlbumShareForItem(bookId, userId)) return true;
  // A photo shared with them by person (gallery/people-access.ts).
  return module === "gallery" && canSeeThroughPeople({ id: userId, role: userRole }, bookId);
}

// Book-level download: needs the Member+ download capability, OR a user share
// (per-item, or — for gallery — a live album share), OR — for gallery — a photo
// shared by person, which is view AND download (docs/people-sharing-plan.md, D4).
export function canUserDownloadBook(bookId: string, library: LibraryRoleInput, userId: string, userRole: string, module: MediaModule | null): boolean {
  if (canUserDownloadLibrary(library, userId, userRole)) return true;
  if (!module || libraryHiddenHere(library.id)) return false;
  if (module === "gallery" && isAppFilesLibrary(library.id) && canSeeAppFile({ id: userId, role: userRole }, bookId)) return true;
  if (userHasItemShare(module, bookId, userId)) return true;
  if (module === "gallery" && userHasGalleryAlbumShareForItem(bookId, userId)) return true;
  return module === "gallery" && canSeeThroughPeople({ id: userId, role: userRole }, bookId);
}

export function getLibraryForBook(bookId: string): LibraryAccessRow | null {
  return (db.prepare(`
    SELECT libraries.id, libraries.owner_id, libraries.owner_type, libraries.policy_json, libraries.type
    FROM library_items
    JOIN libraries ON libraries.id = library_items.library_id
    WHERE library_items.id = ? AND library_items.deleted_at IS NULL
  `).get(bookId) as LibraryAccessRow | undefined) ?? null;
}

// A book_documents row the user may read: it exists, belongs to the book, is
// available, and the caller can access the book (library role or a share). Shared
// by the reading-progress and ebook-bookmark routes — both anchor on (book, document).
export function getReadableDocument(bookId: string, documentId: string, user: { id: string; role: string }) {
  const row = db.prepare(`
    SELECT
      document_files.id,
      document_files.status,
      libraries.id AS library_id,
      libraries.type AS library_type
    FROM document_files
    JOIN library_items ON library_items.id = document_files.item_id
    JOIN libraries ON libraries.id = library_items.library_id
    WHERE document_files.id = ?
      AND document_files.item_id = ?
      AND library_items.deleted_at IS NULL
      AND libraries.type IN (${BOOK_TYPES_SQL})
  `).get(documentId, bookId) as
    | (Pick<DocumentFileRow, "id" | "status"> & { library_id: LibraryRow["id"]; library_type: LibraryRow["type"] })
    | undefined;

  if (!row || row.status !== "available") return null;
  // row.id is the DOCUMENT id — access resolves by the library id.
  if (!canUserAccessBook(bookId, { id: row.library_id }, user.id, user.role, mediaKind(row.library_type))) return null;
  return row;
}
