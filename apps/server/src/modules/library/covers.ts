import fs from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseQuery } from "../../core/shared.js";
import { resolveCoverKey, LIBRARY_BUCKET_RE } from "./shared/thumbnail.js";
import { getAccessibleLibrary, userHasGalleryAlbumShareForItem } from "./shared/library-access.js";
import { userHasItemShare } from "./shared/share-access.js";
import { mediaKind } from "./shared/library-types.js";
import { libraryHiddenHere } from "./shared/library-network.js";
import { db } from "../../db.js";
import { appFileItemForThumbnail, canSeeAppFile, isAppFilesLibrary } from "./gallery/app-files-access.js";
import { canSeeThumbnailThroughPeople } from "./gallery/people-access.js";
import { canSeeTree } from "../familytree/tree-access.js";

// `v` is the cache-busting version token (see below); its value is opaque.
const coverQuerySchema = z.object({ v: z.string().optional() });

function mimeTypeForCover(storageKey: string) {
  return {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp"
  }[path.extname(storageKey).toLowerCase()] ?? "application/octet-stream";
}

/** A thumbnail of something SENT to this viewer: the item shared with them on its
 *  own, or a photo in an album shared with them (bounded, as every album share is,
 *  by what its sender may share). The album page, For you and the lightbox draw
 *  their tiles from this route, so without it a photo reached only by a share —
 *  from a library the viewer cannot open — showed as a broken image. A face crop
 *  goes with its photo: a photo seen through a share shows all its people
 *  (people-access.ts, peopleOnlyViewOf). */
function canSeeThumbnailThroughShares(userId: string, storageKey: string): boolean {
  const item = db.prepare(`
    SELECT library_items.id, library_items.library_id, libraries.type FROM library_items
    JOIN libraries ON libraries.id = library_items.library_id
    WHERE library_items.deleted_at IS NULL AND library_items.id IN (
      SELECT item_id FROM item_metadata WHERE cover_storage_key = ?
      UNION SELECT item_id FROM gallery_details WHERE preview_storage_key = ?
      UNION SELECT item_id FROM gallery_faces WHERE thumb_storage_key = ?)
    LIMIT 1
  `).get(storageKey, storageKey, storageKey) as { id: string; library_id: string; type: string } | undefined;
  if (!item) return false;
  const module = mediaKind(item.type);
  // A type with no share namespace has no shares; a library fenced off from this
  // request gives nothing through one either (shared/library-network.ts).
  if (!module || libraryHiddenHere(item.library_id)) return false;
  if (userHasItemShare(module, item.id, userId)) return true;
  return module === "gallery" && userHasGalleryAlbumShareForItem(item.id, userId);
}

export async function coversPlugin(app: FastifyInstance) {
  // Thumbnails arrive in bursts — one gallery timeline page is 80 <img>s at once,
  // and a few "Load more" clicks would drain the global per-IP budget and 429 the
  // real API calls. This route gets its own, larger bucket: the files are tiny,
  // auth-gated, and immutably cached (?v=), so the ceiling only bounds scripted abuse.
  app.get("/api/library/covers/*", {
    preHandler: app.authenticate,
    config: { rateLimit: { max: 6000, timeWindow: "1 minute" } }
  }, async (request, reply) => {
    const storageKey = (request.params as { "*": string })["*"];
    // Thumbnails under a library bucket (item covers, previews, series covers,
    // face crops) are only for people who can see that library. The keys are
    // deterministic (<libraryId>/<shard>/<item>-cover.webp), so authentication
    // alone let any signed-in user fetch a private library's thumbnails by
    // reconstructing a key. resolveCoverKey derives the bucket from the RESOLVED
    // path (so an encoded-slash/.. key can't dodge the check) and rejects
    // non-image keys; gate the library-scoped buckets on library access. The
    // shared "people"/"categories" buckets are cross-library by design and don't
    // match LIBRARY_BUCKET_RE, so they pass through.
    const resolved = resolveCoverKey(storageKey);
    if (!resolved) {
      return reply.code(404).send({ error: "Cover not found" });
    }
    const user = request.user!;
    // Seen only because a person in the photo was shared with this viewer: the
    // browser keeps it minutes, not a year, so a withdrawn share clears soon
    // (docs/people-sharing-plan.md).
    let throughPeople = false;
    // Portraits are the tree's own pictures: whoever the tree is blocked for
    // does not get them either (familytree/tree-access.ts, D14).
    if (resolved.bucket === "familytree" && !canSeeTree(user)) {
      return reply.code(404).send({ error: "Cover not found" });
    }
    if (LIBRARY_BUCKET_RE.test(resolved.bucket) && !getAccessibleLibrary(resolved.bucket, user.id, user.role)) {
      // App files has no library access: a thumbnail there is seen through what
      // owns its item (gallery/app-files-access.ts).
      const appFile = isAppFilesLibrary(resolved.bucket) ? appFileItemForThumbnail(storageKey) : null;
      if (!appFile || !canSeeAppFile(user, appFile)) {
        throughPeople = canSeeThumbnailThroughPeople(user, storageKey);
        // Kept as short as a people-shared one: a revoked share clears soon.
        if (!throughPeople && canSeeThumbnailThroughShares(user.id, storageKey)) throughPeople = true;
        if (!throughPeople) return reply.code(404).send({ error: "Cover not found" });
      }
    }
    const parsed = parseQuery(coverQuerySchema, request.query);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid query", details: parsed.error });
    }
    try {
      const absolutePath = resolved.absolutePath;
      const stat = await fs.stat(absolutePath);

      // A `?v=` query param means the caller mints a fresh URL whenever the image
      // changes (callers pass the item's updated_at — see mapAsset). That URL is
      // therefore safe to cache immutably: the browser never re-requests it, and a
      // real change arrives under a new URL. This is what stops a person/timeline
      // grid of hundreds of thumbnails from re-hitting the server on every view.
      const versioned = typeof parsed.data.v === "string" && parsed.data.v !== "";
      if (versioned && throughPeople) {
        reply.header("Cache-Control", "private, max-age=300");
      } else if (versioned) {
        reply.header("Cache-Control", "private, max-age=31536000, immutable");
      } else {
        // Un-versioned keys (face-crop avatars, in-place-overwritten covers) keep the
        // same URL across edits, so cache by a content validator (size + mtime): the
        // browser revalidates each load and we 304 when unchanged, but serve the new
        // image the moment the file is replaced — no stale cover lingering after an edit.
        const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
        reply.header("Cache-Control", "private, no-cache").header("ETag", etag);
        if (request.headers["if-none-match"] === etag) {
          return reply.code(304).send();
        }
      }

      const cover = await fs.readFile(absolutePath);
      return reply
        .type(mimeTypeForCover(storageKey))
        .header("Content-Length", cover.byteLength)
        .send(cover);
    } catch {
      return reply.code(404).send({ error: "Cover not found" });
    }
  });
}
