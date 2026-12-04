// Shared create/update logic for libraries of any type. Type-specific routes parse
// their (core-extending) schema and delegate here; type-specific settings keys are
// passed via extraSettings / preserved on update.
import { nanoid } from "nanoid";
import { z } from "zod";
import { db, logActivity } from "../../../db.js";
import type { LibraryType } from "./library-types.js";
import { validateLibrarySource } from "./library-source.js";
import { pathIsInside } from "./storage-roots.js";
import { setLibraryAccess, validateLibraryOwner } from "./library-access.js";
import {
  defaultCompanionExtensions,
  defaultScanExtensions,
  normalizeExtensions,
  normalizeLibrarySettings,
  normalizeScanSources,
  normalizeBackSides,
  BACK_SIDE_SOURCE_IDS,
  BACK_PATTERN_MAX_LENGTH,
  TAG_ENCODINGS,
  type BackSidesSettings,
  type ProgressMode,
  type ScanSourceConfig,
  type TagEncoding
} from "./library-settings.js";
import { METADATA_SOURCE_IDS } from "./metadata-sources.js";
import { parsePolicy } from "../../../core/permissions.js";
import type { LibraryRow } from "../../../db/rows.js";

const scanSourcesSchema = z.array(z.object({
  id: z.enum(METADATA_SOURCE_IDS),
  enabled: z.boolean()
})).max(20);

// Back sides of scanned prints (gallery): ordered sources + the library's own
// patterns. Normalised again on save (normalizeBackSides), which drops anything
// this shape let through but a file name can't carry.
const backSidesSchema = z.object({
  sources: z.array(z.object({ id: z.enum(BACK_SIDE_SOURCE_IDS), enabled: z.boolean() })).max(10),
  patterns: z.array(z.string().trim().min(2).max(BACK_PATTERN_MAX_LENGTH)).max(20)
});

const extensionSchema = z.string().trim().regex(/^\.?[a-zA-Z0-9]{1,10}$/);

export const coreLibraryCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  sourcePath: z.string().trim().min(1).max(1000),
  defaultLanguage: z.string().trim().min(2).max(12).default("en"),
  ownerId: z.string().trim().min(1).max(64).nullable().optional(),
  ownerType: z.enum(["user", "group"]).nullable().optional(),
  visibility: z.enum(["private", "public"]).default("public"),
  // Baseline role for all signed-in users when the library is public.
  publicRole: z.enum(["viewer", "member", "contributor"]).default("member"),
  // Library mode: managed (writable) or external/read-only (e.g. a Plex/ABS folder).
  mode: z.enum(["managed", "external"]).default("managed"),
  // Primary content extensions — what the scanner catalogues and uploads accept.
  scanExtensions: z.array(extensionSchema).min(1).max(40).optional(),
  // Upload-only companion files (covers, sidecars, documents). Empty = none.
  companionExtensions: z.array(extensionSchema).max(40).optional(),
  scanSources: scanSourcesSchema.optional(),
  backSides: backSidesSchema.optional(),
  maxUploadMB: z.number().int().min(1).max(10240).nullable().optional(),
  // Default legacy charset for tag mojibake repair (audiobook); null clears it.
  tagEncoding: z.enum(TAG_ENCODINGS).nullable().optional(),
  // Progress model (audiobook): linear book cursor vs. per-episode tracking.
  progressMode: z.enum(["linear", "episodic"]).optional(),
  // The library's default layout (docs/scan-layout-plan.md): ordered patterns
  // saved as the root-anchored scan rule BEFORE the first scan is queued, so that
  // scan already reads folder names the way the admin said. Omitted = scanner
  // defaults. Only the create route uses it; edits go through the Layout panel.
  defaultLayouts: z.array(z.string().trim().min(1).max(500)).min(1).max(10).optional()
  // The Photo Inbox used to be an `inbox` flag here. It is a system library now
  // (libraries.role), made by the app, never by this schema.
});

export const coreLibraryUpdateSchema = coreLibraryCreateSchema.omit({ sourcePath: true });

// parseBody's generic flattens zod defaults away, so accept the input shape and
// apply the same fallbacks the schema defaults declare.
export type CoreLibraryCreateInput = z.input<typeof coreLibraryCreateSchema>;
export type CoreLibraryUpdateInput = z.input<typeof coreLibraryUpdateSchema>;

export interface LibraryCrudError {
  status: number;
  error: string;
}

function buildPolicyJson(mode: "managed" | "external", maxUploadMB: number | null | undefined): string {
  return JSON.stringify({
    mode,
    ...(maxUploadMB != null ? { maxUploadMB } : {})
  });
}

// The per-file upload cap applied when a library policy doesn't set one. Unset
// used to resolve to "no limit", so one careless or compromised household
// account could stream files until the disk — and the SQLite database sharing
// it — filled. Default to the same ceiling an admin can already configure (the
// app never assumed larger uploads); a library that needs less sets maxUploadMB
// lower. Bytes, ready to hand to receiveUpload.
export const DEFAULT_MAX_UPLOAD_MB = 10240; // 10 GB, matching the maxUploadMB schema max

export function resolveUploadMaxBytes(maxUploadMB: number | null | undefined): number {
  return (maxUploadMB ?? DEFAULT_MAX_UPLOAD_MB) * 1024 * 1024;
}

function resolveOwner(data: { ownerId?: string | null; ownerType?: "user" | "group" | null }) {
  const ownerId = data.ownerId ?? null;
  const ownerType = ownerId ? (data.ownerType ?? "user") : null;
  return { ownerId, ownerType };
}

// Reject a source folder that overlaps an existing library — the same folder, or one
// nested inside the other. Overlapping scans would index the same files twice. Source
// paths are stored as realpaths (see validateLibrarySource); compare case-insensitively
// on Windows so C:\Media and c:\media are recognised as the same folder.
export function findOverlappingLibrary(sourcePath: string): string | null {
  const rows = db.prepare("SELECT name, source_path FROM libraries").all() as Pick<LibraryRow, "name" | "source_path">[];
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const target = norm(sourcePath);
  for (const row of rows) {
    const existing = norm(row.source_path);
    if (pathIsInside(target, existing) || pathIsInside(existing, target)) {
      return row.name;
    }
  }
  return null;
}

export function createLibraryRecord(opts: {
  type: LibraryType;
  data: CoreLibraryCreateInput;
  userId: string;
  ip: string;
  // Type-specific settings keys merged into settings_json (e.g. cover_filenames).
  extraSettings?: Record<string, unknown>;
  // A system library the app is making for itself (gallery only; system-libraries.ts).
  // Never taken from a request body.
  role?: LibraryRow["role"];
}): { libraryId: string } | LibraryCrudError {
  const { type, data } = opts;

  let sourcePath: string;
  try {
    sourcePath = validateLibrarySource(data.sourcePath);
  } catch (err) {
    return { status: 400, error: err instanceof Error ? err.message : "Invalid library source path" };
  }

  const overlapping = findOverlappingLibrary(sourcePath);
  if (overlapping) {
    return {
      status: 409,
      error: `This folder overlaps the existing library "${overlapping}". Pick a folder that isn't already used by another library.`
    };
  }

  // A system library has no owner and no access rules of its own: the Inbox's
  // reviewers decide who sees it, and App files' files follow their owners
  // (gallery/system-library-access.ts, phase 4).
  const accessless = type === "gallery" && Boolean(opts.role);
  const { ownerId, ownerType } = accessless ? { ownerId: null, ownerType: null } : resolveOwner(data);
  const ownerError = validateLibraryOwner(ownerId, ownerType);
  if (ownerError) {
    return ownerError;
  }

  // One library holds each system role (a unique index backs this up).
  if (type === "gallery" && opts.role) {
    const holder = db.prepare("SELECT name FROM libraries WHERE role = ?").get(opts.role) as Pick<LibraryRow, "name"> | undefined;
    if (holder) {
      return { status: 409, error: `"${holder.name}" already is the ${opts.role === "inbox" ? "Photo Inbox" : "App files library"}.` };
    }
  }

  const visibility = data.visibility ?? "public";
  const publicRole = data.publicRole ?? "member";
  const scanExtensions = data.scanExtensions ? normalizeExtensions(data.scanExtensions) : defaultScanExtensions(type);
  const settings: Record<string, unknown> = {
    ...(opts.extraSettings ?? {}),
    default_language: data.defaultLanguage ?? "en",
    scan_extensions: scanExtensions.length > 0 ? scanExtensions : defaultScanExtensions(type),
    companion_extensions: data.companionExtensions
      ? normalizeExtensions(data.companionExtensions)
      : defaultCompanionExtensions(type),
    scan_sources: normalizeScanSources(type, data.scanSources),
    back_sides: normalizeBackSides(data.backSides),
    ...(data.tagEncoding ? { tag_encoding: data.tagEncoding } : {}),
    ...(data.progressMode ? { progress_mode: data.progressMode } : {})
  };

  const libraryId = nanoid(16);
  db.prepare(`
    INSERT INTO libraries (id, name, type, source_path, settings_json, created_by, owner_id, owner_type, policy_json, role)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    libraryId, data.name, type, sourcePath, JSON.stringify(settings), opts.userId,
    ownerId, ownerType, buildPolicyJson(data.mode ?? "managed", data.maxUploadMB),
    type === "gallery" ? opts.role ?? null : null
  );

  // Unified access model: Everyone grant (if public) + owner as manager.
  if (!accessless) {
    setLibraryAccess(libraryId, {
      visibility,
      publicRole,
      ownerType,
      ownerId,
      createdBy: opts.userId
    });
  }

  logActivity({
    event: `library.${type}.created`,
    actorUserId: opts.userId,
    targetType: "library",
    targetId: libraryId,
    detail: `Created ${type} library "${data.name}" and queued a scan.`,
    ipAddress: opts.ip
  });

  return { libraryId };
}

export function updateLibraryRecord(opts: {
  type: LibraryType;
  id: string;
  data: CoreLibraryUpdateInput;
  userId: string;
  ip: string;
}): { updated: true } | LibraryCrudError {
  const { type, id, data } = opts;
  const existing = db.prepare("SELECT id, name, settings_json, policy_json, role FROM libraries WHERE id = ? AND type = ?")
    .get(id, type) as Pick<LibraryRow, "id" | "name" | "settings_json" | "policy_json" | "role"> | undefined;
  if (!existing) {
    return { status: 404, error: `${type === "audiobook" ? "Audiobook" : "Library"} library not found` };
  }
  // A system library keeps the name the app gave it: the Storage page, the
  // guides and the Review page all call it that.
  if (existing.role && data.name !== existing.name) {
    return { status: 409, error: `"${existing.name}" is a system library, so it can't be renamed.` };
  }

  const accessless = Boolean(existing.role);
  const { ownerId, ownerType } = accessless ? { ownerId: null, ownerType: null } : resolveOwner(data);
  const ownerError = validateLibraryOwner(ownerId, ownerType);
  if (ownerError) {
    return ownerError;
  }

  const visibility = data.visibility ?? "public";
  const publicRole = data.publicRole ?? "member";

  // Merge core fields into existing settings, preserving type-specific keys.
  const settings = normalizeLibrarySettings(type, existing.settings_json);
  if (data.defaultLanguage) settings.default_language = data.defaultLanguage;
  if (data.scanExtensions) {
    const extensions = normalizeExtensions(data.scanExtensions);
    if (extensions.length > 0) settings.scan_extensions = extensions;
  }
  if (data.companionExtensions) {
    // Empty list is a valid choice: uploads then accept scan extensions only.
    settings.companion_extensions = normalizeExtensions(data.companionExtensions);
  }
  if (data.scanSources) {
    settings.scan_sources = normalizeScanSources(type, data.scanSources);
  }
  if (data.backSides) {
    settings.back_sides = normalizeBackSides(data.backSides);
  }
  if (data.tagEncoding !== undefined) {
    if (data.tagEncoding === null) {
      delete settings.tag_encoding;
    } else {
      settings.tag_encoding = data.tagEncoding;
    }
  }
  if (data.progressMode !== undefined) {
    settings.progress_mode = data.progressMode;
  }

  db.prepare(`
    UPDATE libraries
    SET name = ?, owner_id = ?, owner_type = ?, policy_json = ?, settings_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE id = ?
  `).run(
    data.name, ownerId, ownerType,
    buildPolicyJson(data.mode ?? "managed", data.maxUploadMB),
    JSON.stringify(settings), id
  );

  // Re-sync the Everyone + owner assignments with the new visibility/owner.
  if (!accessless) {
    setLibraryAccess(id, {
      visibility,
      publicRole,
      ownerType,
      ownerId,
      createdBy: opts.userId
    });
  }

  logActivity({
    event: `library.${type}.updated`,
    actorUserId: opts.userId,
    targetType: "library",
    targetId: id,
    detail: `Updated ${type} library "${data.name}".`,
    ipAddress: opts.ip
  });

  return { updated: true };
}

export interface AdminLibrarySettings {
  defaultLanguage: string | null;
  scanExtensions: string[];
  companionExtensions: string[];
  scanSources: ScanSourceConfig[];
  backSides: BackSidesSettings;
  maxUploadMB: number | null;
  tagEncoding: TagEncoding | null;
  progressMode: ProgressMode;
}

// Settings payload for admin views (create/edit/rescan dialogs in the Control Panel).
export function serializeLibrarySettingsForAdmin(
  type: LibraryType,
  settingsJson: string | null | undefined,
  policyJson: string | null | undefined
): AdminLibrarySettings {
  const settings = normalizeLibrarySettings(type, settingsJson);
  const policy = parsePolicy(policyJson);
  return {
    defaultLanguage: settings.default_language ?? null,
    scanExtensions: settings.scan_extensions,
    companionExtensions: settings.companion_extensions,
    scanSources: settings.scan_sources,
    backSides: settings.back_sides,
    maxUploadMB: policy.maxUploadMB ?? null,
    tagEncoding: (settings as { tag_encoding?: TagEncoding }).tag_encoding ?? null,
    progressMode: (settings as { progress_mode?: ProgressMode }).progress_mode ?? "linear"
  };
}
