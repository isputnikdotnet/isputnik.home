import type { FastifyInstance } from "fastify";
import { galleryRoutesPlugin } from "./routes.js";
import { galleryPeopleRoutesPlugin } from "./people-routes.js";
import { galleryAlbumRoutesPlugin } from "./album-routes.js";
import { gallerySlideshowRoutesPlugin } from "./slideshow-routes.js";
import { galleryMusicRoutesPlugin } from "./music-routes.js";
import { galleryInboxRoutesPlugin } from "./inbox-routes.js";
import { galleryDropRoutesPlugin } from "./drop-routes.js";
import { galleryReviewRoutesPlugin } from "./review-routes.js";
import { galleryVoiceNoteRoutesPlugin } from "./voice-note-routes.js";
import { galleryPeopleAccessRoutesPlugin } from "./people-access-routes.js";
import {
  galleryDuplicateJobRoutesPlugin,
  startDuplicateScanWorker
} from "./duplicates/index.js";
import { importBucketMusicIfDue, removeBuiltinMusic } from "./music.js";
import { startSlideshowRenderWorker } from "./slideshow-render-queue.js";
import { startTranscodeWorker } from "./transcode.js";
import { startFaststartWorker } from "./faststart.js";
import { galleryStreamPlugin } from "./stream.js";
import { galleryBackSideRoutesPlugin } from "./back-routes.js";
import { startGalleryScanWorker } from "./scanner.js";
import { startFaceScanWorker } from "./faces/scanner.js";
import { facesGatewayPlugin } from "./faces/gateway-plugin.js";
import { startSceneScanWorker } from "./scene/scanner.js";
import { gallerySceneRoutesPlugin } from "./scene/routes.js";
import { gallerySensitiveRoutesPlugin } from "./sensitive/routes.js";
import { registerGalleryStats } from "./stats.js";
import { galleryTvRoutesPlugin } from "./tv-picks.js";
import { personalLibraryRoutesPlugin } from "./personal/routes.js";
import { photoSyncRoutesPlugin } from "./sync/routes.js";
import { photoSyncDavPlugin } from "./sync/dav.js";
import { registerGalleryMediaType } from "./media-type.js";
import { startPhotoPlaceNaming } from "./places.js";

export async function galleryPlugin(app: FastifyInstance) {
  registerGalleryStats();
  registerGalleryMediaType();

  await app.register(galleryRoutesPlugin);
  await app.register(galleryPeopleRoutesPlugin);
  await app.register(facesGatewayPlugin);
  await app.register(gallerySceneRoutesPlugin);
  await app.register(gallerySensitiveRoutesPlugin);
  await app.register(galleryAlbumRoutesPlugin);
  await app.register(gallerySlideshowRoutesPlugin);
  // Photos on the TV: the On TV list, and the fence that keeps a TV to it.
  await app.register(galleryTvRoutesPlugin);
  await app.register(galleryMusicRoutesPlugin);
  await app.register(galleryInboxRoutesPlugin);
  await app.register(galleryDropRoutesPlugin);
  await app.register(galleryReviewRoutesPlugin);
  await app.register(galleryVoiceNoteRoutesPlugin);
  await app.register(galleryPeopleAccessRoutesPlugin);
  await app.register(galleryDuplicateJobRoutesPlugin);
  await app.register(galleryStreamPlugin);
  await app.register(galleryBackSideRoutesPlugin);
  await app.register(personalLibraryRoutesPlugin);
  await app.register(photoSyncRoutesPlugin);
  // /dav — the phones' WebDAV endpoint; its own plugin, so its raw-body parsers stay in it.
  await app.register(photoSyncDavPlugin);

  // Slideshows use only user-uploaded music now; purge any built-in beds a prior
  // version seeded (idempotent, best-effort — safe when the store isn't configured).
  try { removeBuiltinMusic(); } catch { /* best-effort; uploads still work */ }

  const stopWorker = startGalleryScanWorker();
  const stopFaceWorker = startFaceScanWorker();
  const stopSceneWorker = startSceneScanWorker();
  const stopRenderWorker = startSlideshowRenderWorker();
  const stopTranscodeWorker = startTranscodeWorker();
  const stopFaststartWorker = startFaststartWorker();
  const stopDuplicateWorker = startDuplicateScanWorker();
  // Photos named after where they were taken, once there is a place names
  // database to name them from (docs/map-approach-proposal.md, phase 2).
  const stopPlaceNaming = startPhotoPlaceNaming();

  // Slideshow music uploaded before an App files library existed moves
  // itself into that library once there is one (docs/app-storage-plan.md, phase
  // 3): shortly after boot and every six hours after that.
  const importMusic = async () => {
    try {
      const result = await importBucketMusicIfDue();
      if (result && (result.moved > 0 || result.failed > 0)) {
        app.log.info(`Moved ${result.moved} slideshow music track${result.moved === 1 ? "" : "s"} into the App files library${result.failed > 0 ? `; ${result.failed} could not be moved` : ""}.`);
      }
    } catch (err) {
      app.log.warn({ err }, "Could not move slideshow music into the library; will try again later.");
    }
  };
  const musicKickoff = setTimeout(() => { void importMusic(); }, 60 * 1000);
  musicKickoff.unref?.();
  const musicTimer = setInterval(() => { void importMusic(); }, 6 * 60 * 60 * 1000);
  musicTimer.unref?.();

  app.addHook("onClose", async () => {
    stopWorker();
    stopFaceWorker();
    stopSceneWorker();
    stopRenderWorker();
    stopTranscodeWorker();
    stopFaststartWorker();
    stopDuplicateWorker();
    stopPlaceNaming();
    clearTimeout(musicKickoff);
    clearInterval(musicTimer);
  });
}
