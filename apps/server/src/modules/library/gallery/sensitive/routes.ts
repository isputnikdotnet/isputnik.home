// Photos of sensitive papers (docs/sensitive-info-plan.md, P2): "Not sensitive"
// for whoever may edit the photo's library, and the administrator's switch with
// what it depends on (Applications › Gallery › Overview).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { logActivity } from "../../../../db.js";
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
}
