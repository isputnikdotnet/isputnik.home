// Photos of sensitive papers (docs/sensitive-info-plan.md, P2): "Not sensitive"
// for whoever may edit the photo's library, and the administrator's switch with
// what it depends on (Applications › Gallery › Overview).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../../../../db.js";
import { parseBody } from "../../../../core/shared.js";
import { canUserWriteLibrary, getLibraryForBook } from "../../shared/library-access.js";
import { resolveGalleryScopeLibraryIds } from "../catalog-scope.js";
import { getGalleryAsset } from "../catalog-asset.js";
import { placeLanguage } from "../places.js";
import { sceneSearchEnabled } from "../scene/settings.js";
import { dismissPhotoSensitive, photoCheckOn, setPhotoCheck } from "./store.js";
import { checkPhotos } from "./check.js";
import { log } from "../../../../core/logger.js";

export async function gallerySensitiveRoutesPlugin(app: FastifyInstance) {
  app.post("/api/library/gallery/assets/:id/not-sensitive", { preHandler: app.authenticate }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const user = request.user!;
    // Opened through its library, as the finding is shown: never through a share.
    const asset = getGalleryAsset(user.id, resolveGalleryScopeLibraryIds(user), id, placeLanguage(request));
    const library = getLibraryForBook(id);
    if (!asset || !library || library.type !== "gallery") return reply.code(404).send({ error: "Photo not found" });
    if (!canUserWriteLibrary(library, user.id, user.role)) {
      return reply.code(403).send({ error: "You can't edit photos in this library." });
    }
    // That someone said so; never what kind it looked like.
    if (dismissPhotoSensitive(id, user.id)) {
      logActivity({ event: "library.gallery.not_sensitive", actorUserId: user.id, targetType: "library_item", targetId: id, detail: "Marked a photo as not sensitive.", ipAddress: request.ip });
    }
    return reply.send({ asset: getGalleryAsset(user.id, resolveGalleryScopeLibraryIds(user), id, placeLanguage(request)) });
  });

  // The switch, and whether it can do anything: photos are checked only once
  // search by what a photo shows has described them.
  app.get("/api/library/gallery/sensitive/settings", { preHandler: app.requireAdmin }, async () => ({
    on: photoCheckOn(),
    sceneSearch: sceneSearchEnabled()
  }));

  app.put("/api/library/gallery/sensitive/settings", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(z.object({ on: z.boolean() }), request.body);
    if (parsed.error) return reply.code(400).send({ error: "Say on or off.", details: parsed.error });
    const wasOn = photoCheckOn();
    setPhotoCheck(parsed.data.on, request.user!.id);
    logActivity({ event: "library.gallery.sensitive_settings", actorUserId: request.user!.id, targetType: "settings", targetId: "gallery.sensitive", detail: `Turned ${parsed.data.on ? "on" : "off"} the check for photos of sensitive papers.`, ipAddress: request.ip });
    // Turned on: look now rather than at the next night's run.
    if (parsed.data.on && !wasOn) {
      setImmediate(() => { checkPhotos().catch((err: unknown) => log.warn(`sensitive photos: the check failed: ${err instanceof Error ? err.message : String(err)}`)); });
    }
    return reply.send({ on: photoCheckOn(), sceneSearch: sceneSearchEnabled() });
  });

  // Before sharing (P3): of these photos, or an album's, how many look like a
  // sensitive paper by a CHECKED finding (a number whose check digits agree), by
  // kind. A likely finding does not ask: asking too often teaches people to click
  // through. Only photos this person can open in Gallery are counted, and it
  // never blocks anything: the page warns and lets them share anyway.
  app.post("/api/library/gallery/sensitive/before-share", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = parseBody(z.object({
      itemIds: z.array(z.string().min(1).max(64)).max(5000).default([]),
      albumId: z.string().min(1).max(64).optional(),
      intoAlbumId: z.string().min(1).max(64).optional()
    }), request.body ?? {});
    if (parsed.error) return reply.code(400).send({ error: "Choose photos or an album.", details: parsed.error });
    const user = request.user!;
    const { itemIds, albumId, intoAlbumId } = parsed.data;
    // Into an album: only worth asking when that album is shared with anyone.
    const shared = intoAlbumId ? albumIsShared(intoAlbumId) : true;
    const none = { count: 0, kinds: [] as { kind: string; count: number }[], shared };
    if (!photoCheckOn() || !shared) return reply.send(none);
    const libIds = resolveGalleryScopeLibraryIds(user);
    if (libIds.length === 0) return reply.send(none);
    const ids = new Set(itemIds);
    if (albumId) {
      for (const row of db.prepare("SELECT item_id FROM gallery_album_items WHERE album_id = ?").all(albumId) as { item_id: string }[]) ids.add(row.item_id);
    }
    if (ids.size === 0) return reply.send(none);
    const flagged = new Map<string, Set<string>>();
    const list = [...ids];
    for (let start = 0; start < list.length; start += 500) {
      const batch = list.slice(start, start + 500);
      const rows = db.prepare(`
        SELECT gs.item_id AS id, gs.kind AS kind FROM gallery_sensitive gs
        JOIN library_items li ON li.id = gs.item_id AND li.deleted_at IS NULL
        WHERE gs.confidence = 'checked' AND gs.item_id IN (${batch.map(() => "?").join(", ")})
          AND li.library_id IN (${libIds.map(() => "?").join(", ")})
          AND NOT EXISTS (SELECT 1 FROM gallery_sensitive_checked c WHERE c.item_id = gs.item_id AND c.dismissed_at IS NOT NULL)
      `).all(...batch, ...libIds) as { id: string; kind: string }[];
      for (const row of rows) {
        const kinds = flagged.get(row.id) ?? new Set<string>();
        kinds.add(row.kind);
        flagged.set(row.id, kinds);
      }
    }
    const byKind = new Map<string, number>();
    for (const kinds of flagged.values()) for (const kind of kinds) byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
    return reply.send({
      count: flagged.size,
      kinds: [...byKind].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
      shared
    });
  });
}

/** Whether an album is shared: a live guest link, or with someone by name. */
function albumIsShared(albumId: string): boolean {
  return db.prepare(`
    SELECT 1 FROM share_links WHERE module = 'gallery_album' AND resource_id = ? AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    UNION ALL
    SELECT 1 FROM shares WHERE module = 'gallery_album' AND resource_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    LIMIT 1
  `).get(albumId, albumId) !== undefined;
}
