import type { FastifyInstance } from "fastify";
import { librarySettingsPlugin } from "./settings.js";
import { coversPlugin } from "./covers.js";
import { storagePlugin } from "./storage.js";
import { appStorageRoutesPlugin } from "./app-storage-routes.js";
import { systemDataRoutesPlugin } from "./system-data-routes.js";
import { startStorageMoveWorker } from "./shared/storage-move.js";
import { ensureAppStorageParts } from "./app-storage-service.js";
import { audiobookPlugin } from "./audiobook/index.js";
import { ebookPlugin } from "./ebook/index.js";
import { galleryPlugin } from "./gallery/index.js";
import { documentPlugin } from "./document/index.js";
import { libraryMembersPlugin } from "./shared/members.js";
import { scanRulesPlugin } from "./shared/scan-rules-routes.js";
import { folderLocksPlugin } from "./shared/folder-locks-routes.js";
import { registerTrashRoutes } from "./shared/trash-routes.js";
import { startTrashPurgeWorker } from "./shared/trash-retention.js";
import { reconcileOrphanedScans } from "./shared/job-recovery.js";
import { sweepOrphanLibraryThumbnails } from "./shared/thumbnail.js";
import { backfillAlphaKeys } from "./shared/alphabet-index.js";
import { registerFeedRoutes } from "./feed.js";
import { registerCategoryRoutes } from "./categories.js";
import { registerTagRoutes } from "./tags.js";
import { registerWorkRoutes } from "./works.js";
import { registerBookmarkRoutes } from "./bookmarks.js";
import { registerQuoteRoutes } from "./quotes.js";
import { registerQuoteImportRoutes } from "./quotes-import.js";
import { registerDailyQuoteRoutes } from "./quotes-daily.js";
import { librarySharesPlugin } from "./shared/shares/index.js";
import { registerPersonalLibraryRouteGuard } from "./gallery/personal/route-guard.js";

export async function libraryPlugin(app: FastifyInstance) {
  // First, so it sees every library route registered below (personal/route-guard.ts).
  registerPersonalLibraryRouteGuard(app);
  // The A–Z strip reads item_metadata.alpha_key, which migration 34 adds empty
  // (the values need JS — SQLite's UPPER is ASCII-only). Fill them before the
  // first browse request rather than on a timer, or the strip comes up blank on
  // the boot right after an upgrade. A no-op on every later boot.
  try {
    const indexed = backfillAlphaKeys();
    if (indexed > 0) app.log.info(`Indexed ${indexed} item${indexed === 1 ? "" : "s"} into the alphabet strip.`);
  } catch (err) {
    app.log.warn({ err }, "Alphabet backfill failed; browse letters may be incomplete.");
  }

  await app.register(librarySettingsPlugin);
  await app.register(coversPlugin);
  await app.register(storagePlugin);
  await app.register(systemDataRoutesPlugin);
  await app.register(appStorageRoutesPlugin);
  await app.register(libraryMembersPlugin);
  await app.register(audiobookPlugin);
  await app.register(ebookPlugin);
  await app.register(galleryPlugin);
  await app.register(documentPlugin);

  // Custom scan rules (cross-type; preview dispatches to the media scanner).
  await app.register(scanRulesPlugin);

  // Folder locks (cross-type; enforced inside trashBook, managed here).
  await app.register(folderLocksPlugin);

  // Cross-type routes live at the library level rather than inside one media
  // plugin: the home feeds (recent / continue across audiobooks + ebooks)…
  registerFeedRoutes(app);

  // …the global Categories browse (one taxonomy across every book-like type)…
  registerCategoryRoutes(app);

  // …the global Tags browse (polymorphic taggables, cross-type)…
  registerTagRoutes(app);

  // …grouping items into works (editions of the same title, cross-type)…
  registerWorkRoutes(app);

  // …the cross-type "all my bookmarks" listing (audiobook position + epub reader)…
  registerBookmarkRoutes(app);

  // …quotes / highlights (cross-type; in-reader captures + externally-typed quotes)…
  registerQuoteRoutes(app);
  registerQuoteImportRoutes(app);
  registerDailyQuoteRoutes(app);

  // …item-level sharing (guest links + user shares) for every book type, with
  // public guest routes that dispatch by the share's module…
  await app.register(librarySharesPlugin);

  // …and the Recycle Bin, whose sweeper auto-purges items past the retention window.
  registerTrashRoutes(app);
  const stopPurgeWorker = startTrashPurgeWorker();
  // Storage moves (the bin, thumbnails, renders, the library rooms) run as tasks
  // on the jobs table; one a restart interrupted is re-queued by the worker's
  // recovery pass, and carries on from the units it had not reached.
  const stopStorageMoveWorker = startStorageMoveWorker();
  // App storage is on (the 4.6 conversion switched it on for an install that used a
  // part) but a system library is missing: make it, so "on" means all four exist.
  try {
    const made = ensureAppStorageParts();
    if (made.length > 0) app.log.info(`App storage is on; made ${made.join(" and ")}.`);
  } catch (err) {
    app.log.warn({ err }, "Could not make the Photo Inbox or App files library; the Storage page offers to make it.");
  }

  // One-shot mop-up for libraries left claiming to scan by a task that no longer
  // exists — a scan given up on before the workers released the library, or one whose
  // job row "Clean task history" has since pruned. Left alone, such a library shows
  // the browse page's "Scanning…" notice forever AND is skipped by every nightly
  // scan (enqueueLibraryScans only queues libraries that aren't 'scanning'), so it
  // silently stops being cataloged. Deferred so the scan workers get their own
  // recovery pass first: a job left 'running' by a dead process still counts as
  // active here, and their 2s poll requeues it well inside the delay.
  const scanReconcile = setTimeout(() => {
    try {
      const unstuck = reconcileOrphanedScans();
      for (const library of unstuck) {
        app.log.warn(`Library "${library.name}" was marked as scanning with no task behind it; released so it can be scanned again.`);
      }
    } catch (err) {
      app.log.warn({ err }, "Stuck-scan reconciliation failed.");
    }
  }, 15_000);
  scanReconcile.unref?.();

  // One-shot mop-up for thumbnail buckets orphaned by library deletes from before
  // the delete routes removed them; deferred so it never slows boot.
  const orphanSweep = setTimeout(() => {
    try {
      const removed = sweepOrphanLibraryThumbnails();
      if (removed > 0) app.log.info(`Removed ${removed} orphaned library thumbnail bucket${removed === 1 ? "" : "s"}.`);
    } catch { /* best-effort */ }
  }, 30_000);
  orphanSweep.unref?.();

  app.addHook("onClose", async () => {
    stopPurgeWorker();
    stopStorageMoveWorker();
    clearTimeout(scanReconcile);
    clearTimeout(orphanSweep);
  });
}
