// The "To file" tray (docs/documents-plan.md, phase D3): one folder for the
// household that the scanner saves into, and the papers waiting in it.
//
// The folder IS the tray: there is no table of waiting papers, so what the page
// lists is always what is on disk, and a paper filed by hand in a file manager is
// simply gone from the list. A paper leaves the tray by being filed into a
// document library (moved there and catalogued) or discarded.
//
// Who sees it: administrators, and the people an administrator names (owner's
// decision, 2026-11-28). Everything in the tray is unfiled, so whoever can open it
// sees all of it; that is why it is a named list and not "anyone who can upload".
// The list lives in `assignments` under its own object, like the Photo Inbox's
// reviewers, so removing a member or a group cleans it up like any grant.
//
// Like a document library it answers only on the home network and never to a
// linked display. It is not a library, so the library fence does not cover it:
// trayOpenTo() is asked by every route.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { FastifyRequest } from "fastify";
import { db } from "../../../db.js";
import { EVERYONE_GROUP_ID, strongestGrantedRole, type AuthUser } from "../../../core/permissions.js";
import { networkClass } from "../../../core/security.js";
import { findStorageRootForPath, normaliseRelativePath, pathIsInside } from "../shared/storage-roots.js";
import { DOCUMENT_EXTENSIONS, verifiedFormat, type DocumentFormat } from "./formats.js";
import type { AppSettingRow, AssignmentRow, LibraryRow, UserGroupRow, UserRow } from "../../../db/rows.js";

const SETTINGS_KEY = "documents.tray";
export const TRAY_OBJECT_TYPE = "document_tray";
export const TRAY_OBJECT_ID = "filers";

/** Papers listed at once. A tray is meant to be emptied; more than this waits. */
export const TRAY_LIST_LIMIT = 500;
const WALK_DEPTH = 4;

export class TrayError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "TrayError";
  }
}

// ── The folder ───────────────────────────────────────────────────────────────

/** The drop folder as an administrator set it, or null when there is none. */
export function trayFolder(): string | null {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SETTINGS_KEY) as Pick<AppSettingRow, "value"> | undefined;
  if (!row) return null;
  try {
    const value = (JSON.parse(row.value) as { path?: unknown }).path;
    return typeof value === "string" && value.trim() ? value : null;
  } catch {
    return null;
  }
}

/** The drop folder must be a real folder inside a storage container, and apart
 *  from every library: inside one it would be scanned as that library's files,
 *  and around one it would offer that library's files to be filed. */
export function validateTrayFolder(input: string): string {
  const resolved = path.resolve(input.trim());
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new TrayError(`The folder is missing or cannot be reached: ${resolved}`);
  }
  if (!stat.isDirectory()) throw new TrayError(`That is not a folder: ${resolved}`);
  const real = fs.realpathSync(resolved);
  if (!findStorageRootForPath(real)) throw new TrayError("Choose a folder inside a configured storage container.");
  const norm = (value: string) => (process.platform === "win32" ? value.toLowerCase() : value);
  const libraries = db.prepare("SELECT name, source_path FROM libraries").all() as Pick<LibraryRow, "name" | "source_path">[];
  for (const library of libraries) {
    if (library.source_path.startsWith("video:")) continue;
    if (pathIsInside(norm(real), norm(library.source_path)) || pathIsInside(norm(library.source_path), norm(real))) {
      throw new TrayError(`This folder overlaps the library "${library.name}". The scanner's folder must be apart from every library.`, 409);
    }
  }
  return real;
}

export function setTrayFolder(folder: string | null, updatedBy: string): string | null {
  const value = folder === null ? null : validateTrayFolder(folder);
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(SETTINGS_KEY, JSON.stringify({ path: value }), updatedBy);
  return value;
}

// ── Who files ────────────────────────────────────────────────────────────────

/** Whether this person files: an administrator, or someone named. */
export function isFiler(user: AuthUser): boolean {
  return user.role === "admin" || strongestGrantedRole(TRAY_OBJECT_TYPE, TRAY_OBJECT_ID, user) !== null;
}

/** Whether the tray is open to this request at all: a filer, on their own
 *  device, on the home network. */
export function trayOpenTo(request: FastifyRequest): boolean {
  const user = request.user;
  if (!user || request.sessionKind === "device") return false;
  if (networkClass(request as { ip: string; headers: Record<string, unknown> }) === "internet") return false;
  return isFiler({ id: user.id, role: user.role });
}

export interface TrayFiler {
  subjectType: "user" | "group";
  subjectId: string;
  name: string;
  email: string | null;
  missing: boolean;
}

export interface TrayFilersView {
  filers: TrayFiler[];
  candidates: { users: { id: string; name: string }[]; groups: { id: string; name: string }[] };
}

export function trayFilersView(): TrayFilersView {
  const rows = db.prepare(`
    SELECT a.subject_type, a.subject_id,
      CASE a.subject_type WHEN 'user' THEN u.display_name ELSE g.name END AS name,
      u.email AS email,
      CASE WHEN a.subject_type = 'user' AND u.id IS NULL THEN 1
           WHEN a.subject_type = 'group' AND g.id IS NULL THEN 1 ELSE 0 END AS missing
    FROM assignments a
    LEFT JOIN users u ON a.subject_type = 'user' AND u.id = a.subject_id
    LEFT JOIN user_groups g ON a.subject_type = 'group' AND g.id = a.subject_id
    WHERE a.object_type = ? AND a.object_id = ? AND a.role != 'deny'
  `).all(TRAY_OBJECT_TYPE, TRAY_OBJECT_ID) as (Pick<AssignmentRow, "subject_type" | "subject_id"> & { name: string | null; email: UserRow["email"] | null; missing: number })[];
  const users = db.prepare("SELECT id, display_name AS name FROM users WHERE deleted_at IS NULL AND is_active = 1 AND role != 'admin' ORDER BY display_name COLLATE NOCASE")
    .all() as (Pick<UserRow, "id"> & { name: UserRow["display_name"] })[];
  const groups = db.prepare("SELECT id, name FROM user_groups WHERE id != ? ORDER BY name COLLATE NOCASE")
    .all(EVERYONE_GROUP_ID) as Pick<UserGroupRow, "id" | "name">[];
  return {
    filers: rows.map((row) => ({
      subjectType: row.subject_type as "user" | "group",
      subjectId: row.subject_id,
      name: row.name ?? row.subject_id,
      email: row.email,
      missing: row.missing === 1
    })).sort((a, b) => a.name.localeCompare(b.name)),
    candidates: { users, groups }
  };
}

/** Name a person or a group. Never Everyone: the tray is for named people. */
export function addTrayFiler(subjectType: "user" | "group", subjectId: string, createdBy: string): void {
  if (subjectType === "user") {
    const user = db.prepare("SELECT role FROM users WHERE id = ? AND deleted_at IS NULL AND is_active = 1").get(subjectId) as Pick<UserRow, "role"> | undefined;
    if (!user) throw new TrayError("No such member.", 404);
    if (user.role === "admin") throw new TrayError("Administrators always file.", 409);
  } else {
    if (subjectId === EVERYONE_GROUP_ID) throw new TrayError("The tray is for named people and groups, not everyone.", 400);
    if (!db.prepare("SELECT id FROM user_groups WHERE id = ?").get(subjectId)) throw new TrayError("No such group.", 404);
  }
  db.prepare(`
    INSERT INTO assignments (subject_type, subject_id, object_type, object_id, role, created_by)
    VALUES (?, ?, ?, ?, 'manager', ?)
    ON CONFLICT (subject_type, subject_id, object_type, object_id) DO UPDATE SET role = 'manager'
  `).run(subjectType, subjectId, TRAY_OBJECT_TYPE, TRAY_OBJECT_ID, createdBy);
}

export function removeTrayFiler(subjectType: "user" | "group", subjectId: string): boolean {
  return db.prepare("DELETE FROM assignments WHERE object_type = ? AND object_id = ? AND subject_type = ? AND subject_id = ?")
    .run(TRAY_OBJECT_TYPE, TRAY_OBJECT_ID, subjectType, subjectId).changes > 0;
}

// ── What is waiting ──────────────────────────────────────────────────────────

export interface TrayItem {
  /** Stands for the paper's place in the folder; never the path itself. */
  id: string;
  fileName: string;
  /** The folder inside the tray, "" for its top. */
  folder: string;
  sizeBytes: number;
  arrivedAt: string;
  /** Null when the file is not what its name says: it can be discarded, not filed. */
  format: DocumentFormat["id"] | null;
  image: boolean;
}

interface WaitingFile extends TrayItem {
  absolutePath: string;
  extension: string;
}

const idFor = (relativePath: string) => crypto.createHash("sha256").update(relativePath).digest("hex").slice(0, 24);

function walkTray(root: string): WaitingFile[] {
  const extensions = new Set(DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`));
  const files: WaitingFile[] = [];
  const walk = (dir: string, depth: number) => {
    if (files.length >= TRAY_LIST_LIMIT || depth > WALK_DEPTH) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= TRAY_LIST_LIMIT) return;
      // No links are followed, and nothing hidden is listed: the tray shows what
      // a scanner put there, and must not be a way to read another folder.
      if (entry.name.startsWith(".") || entry.name === "@eaDir" || entry.isSymbolicLink()) continue;
      const absolutePath = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(absolutePath, depth + 1); continue; }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).toLowerCase();
      if (!extensions.has(extension)) continue;
      let stat: fs.Stats;
      try { stat = fs.statSync(absolutePath); } catch { continue; }
      if (stat.size === 0) continue;
      const relativePath = normaliseRelativePath(path.relative(root, absolutePath));
      const format = verifiedFormat(absolutePath, extension);
      files.push({
        id: idFor(relativePath),
        absolutePath,
        extension,
        fileName: entry.name,
        folder: relativePath.includes("/") ? relativePath.slice(0, relativePath.lastIndexOf("/")) : "",
        sizeBytes: stat.size,
        arrivedAt: stat.mtime.toISOString(),
        format: format?.id ?? null,
        image: format?.image ?? false
      });
    }
  };
  walk(root, 0);
  // Oldest first: a tray is worked from the bottom.
  return files.sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt));
}

/** The papers waiting, or null when no folder is set or it cannot be reached. */
export function listTray(): WaitingFile[] | null {
  const folder = trayFolder();
  if (!folder) return null;
  try {
    if (!fs.statSync(folder).isDirectory()) return null;
  } catch {
    return null;
  }
  return walkTray(folder);
}

export function publicTrayItem(item: WaitingFile): TrayItem & { fileUrl: string; previewUrl: string | null } {
  const { absolutePath: _path, extension: _extension, ...rest } = item;
  void _path; void _extension;
  return {
    ...rest,
    fileUrl: `/api/library/document-tray/${item.id}/file`,
    // A kind a browser cannot show is shown as a picture made from it, as in a
    // library (document/heic.ts).
    previewUrl: item.format === "heic" ? `/api/library/document-tray/${item.id}/preview` : null
  };
}

/** One waiting paper by its id, re-read from the folder each time. */
export function trayItem(id: string): WaitingFile | null {
  if (!/^[0-9a-f]{24}$/.test(id)) return null;
  return listTray()?.find((item) => item.id === id) ?? null;
}

/** How many are waiting, for the button on the Documents page. */
export function trayCount(): number {
  return listTray()?.length ?? 0;
}

/** Move a file, across drives when it must: a rename where it works, otherwise a
 *  copy that is checked before the original goes. */
export function moveFile(from: string, to: string): void {
  try {
    fs.renameSync(from, to);
    return;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err;
  }
  fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
  if (fs.statSync(to).size !== fs.statSync(from).size) {
    fs.rmSync(to, { force: true });
    throw new Error("The copy did not match the original.");
  }
  fs.rmSync(from);
}
