// Test seeding helpers. Importing src/db.js opens the in-memory database (see
// vitest.config.ts) and builds the full schema, so these write straight into the
// real tables the access-control code reads.
import { db } from "../../src/db.js";
import { config } from "../../src/config.js";
import { resetDocumentsDatabaseForTest } from "../../src/db/documents-database.js";
import { forgetPaperPhrases } from "../../src/modules/library/shared/sensitive-phrases.js";

type ObjectRole = "viewer" | "member" | "contributor" | "manager" | "deny";

// Guard against catastrophe: resetDb() DELETEs every table, so it must only ever
// run against the throwaway in-memory database. If vitest is launched without its
// config (e.g. `npx vitest` from the repo root instead of `npm test`), DB_PATH is
// unset and src/db.ts opens the REAL data/db/isputnik.sqlite — wiping live data.
// Fail loudly instead. DB_PATH=":memory:" is set by apps/server/vitest.config.ts.
if (config.dbPath !== ":memory:") {
  throw new Error(
    `Refusing to run tests against a non-memory database (DB_PATH="${config.dbPath}"). ` +
    "Run the suite via `npm test` (or `npm test --workspace apps/server`), which loads " +
    "apps/server/vitest.config.ts and sets DB_PATH=\":memory:\"."
  );
}

// Clear every table the access tests touch. FKs are toggled off so order and the
// created_by/owner references don't matter — each test starts from empty.
export function resetDb(): void {
  db.pragma("foreign_keys = OFF");
  const tables = [
    "assignments", "access_settings", "invite_groups", "gallery_share_exclusions", "group_members", "shares", "share_links", "api_tokens", "inbox_delivery_seen", "shared_person_seen", "user_gallery_person", "user_family_person", "gallery_music_tracks",
    "device_link_requests", "device_link_windows", "games_guest_invites", "sessions", "viewing_profiles", "viewing_profile_pin", "video_profile_my_list", "mfa_challenges",
    "webauthn_credentials", "webauthn_challenges",
    "login_attempts", "blocked_ips", "trusted_networks", "sync_networks", "photo_sync_files", "photo_sync_folders", "photo_sync_device_status", "photo_sync_library_links", "photo_sync_activity", "photo_sync_activity_devices", "known_login_networks",
    "item_saves", "quotes", "quote_imports", "item_categories", "item_people", "series_items",
    "audio_chapters", "audio_files", "document_files",
    "playback_progress", "track_progress", "reading_progress",
    "audio_bookmarks", "reading_bookmarks",
    "audiobook_details", "ebook_details", "gallery_details", "gallery_faces", "gallery_face_scans", "gallery_face_exclusions", "gallery_people", "item_metadata",
    "item_model_scans", "gallery_scene_vectors",
    "tv_photo_picks", "gallery_slideshow_items", "gallery_slideshows", "gallery_album_items", "gallery_albums",
    "gallery_saved_places", "gallery_recent_places",
    // The four dismissal tables. Their caches were dropped with the pages that read
    // them (migration 31); these hold decisions and a cleanup still writes them.
    "gallery_duplicate_ignores", "gallery_duplicate_folder_ignores",
    "gallery_duplicate_contained_ignores", "gallery_duplicate_folder_overlap_ignores",
    "duplicate_job_errors", "duplicate_job_actions", "duplicate_job_folder_preferences",
    "duplicate_job_result_members", "duplicate_job_result_folders", "duplicate_job_results",
    "duplicate_job_libraries", "duplicate_jobs",
    "notes", "recommendations", "taggables", "tags", "collection_items", "collections", "work_items", "works",
    "video_refs", "video_my_list", "video_home_layouts", "video_home_user_layouts",
    "story_block_items", "story_block_points", "story_blocks", "story_chapters", "story_audio", "story_saves", "stories", "story_collections",
    "family_tree_photos", "family_tree_event_photos", "family_tree_children", "family_tree_unions", "family_tree_person_names", "family_tree_persons",
    "family_tree_events", "family_tree_citations", "family_tree_sources",
    "library_scan_rule_paths", "library_scan_rules", "library_folder_locks",
    // Deleting goes through trashBook, so any suite that removes an item leaves rows
    // here; without this they accumulate across tests and land in the next one's counts.
    "trashed_items",
    "library_items", "people", "series", "libraries", "user_groups", "users",
    "activity_logs", "app_settings", "app_pairings", "diagnostic_reports", "admin_alerts", "sensitive_alert_seen"
  ];
  for (const table of tables) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  db.pragma("foreign_keys = ON");
  // The document tables live in a database of their own (db/documents-database.ts):
  // back to an empty one, unencrypted, with no file left on disk.
  resetDocumentsDatabaseForTest(db);
  forgetPaperPhrases();
}

export function makeUser(id: string, role: "admin" | "member" = "member"): string {
  db.prepare(
    "INSERT INTO users (id, email, password_hash, display_name, role) VALUES (?, ?, 'x', ?, ?)"
  ).run(id, `${id}@test.local`, id, role);
  return id;
}

export function makeGroup(id: string, createdBy: string): string {
  db.prepare("INSERT INTO user_groups (id, name, created_by) VALUES (?, ?, ?)").run(id, id, createdBy);
  return id;
}

export function addToGroup(groupId: string, userId: string): void {
  db.prepare("INSERT INTO group_members (group_id, user_id) VALUES (?, ?)").run(groupId, userId);
}

export function grant(
  subjectType: "user" | "group",
  subjectId: string,
  objectId: string,
  role: ObjectRole,
  objectType = "library"
): void {
  db.prepare(
    "INSERT INTO assignments (subject_type, subject_id, object_type, object_id, role) VALUES (?, ?, ?, ?, ?)"
  ).run(subjectType, subjectId, objectType, objectId, role);
}

/** Name someone a Photo Inbox reviewer (gallery/inbox-reviewers.ts): "details" can
 *  write on its photos, "keep" can also keep, discard and hand out drop links. */
export function grantReviewer(subjectType: "user" | "group", subjectId: string, level: "details" | "keep"): void {
  grant(subjectType, subjectId, "reviewers", level === "keep" ? "manager" : "contributor", "photo_inbox");
}

export function makeLibrary(
  id: string,
  opts: { createdBy: string; type?: string; policyJson?: string; ownerId?: string; ownerType?: "user" | "group"; role?: "inbox" | "app-files" }
): string {
  db.prepare(
    "INSERT INTO libraries (id, name, type, source_path, created_by, policy_json, owner_id, owner_type, role) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(id, id, opts.type ?? "audiobook", `/src/${id}`, opts.createdBy, opts.policyJson ?? "{}", opts.ownerId ?? null, opts.ownerType ?? null, opts.role ?? null);
  return id;
}

// Insert a user-to-user item share. expiresAt: ISO string, or null for permanent.
export function makeShare(opts: {
  module: string;
  resourceId: string;
  userId: string;
  createdBy: string;
  expiresAt?: string | null;
  revoked?: boolean;
}): void {
  db.prepare(
    "INSERT INTO shares (id, module, resource_id, user_id, created_by, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(
    `share-${opts.resourceId}-${opts.userId}`,
    opts.module,
    opts.resourceId,
    opts.userId,
    opts.createdBy,
    opts.expiresAt ?? null,
    opts.revoked ? new Date().toISOString() : null
  );
}

export const futureIso = (ms = 3_600_000): string => new Date(Date.now() + ms).toISOString();
export const pastIso = (ms = 3_600_000): string => new Date(Date.now() - ms).toISOString();
