import type { FastifyInstance } from "fastify";
import { db } from "../../../db.js";
import { documentRoutesPlugin } from "./routes.js";
import { documentOfflineRoutesPlugin } from "./offline.js";
import { documentTrayRoutesPlugin } from "./tray-routes.js";
import { startDocumentScanWorker } from "./scanner.js";
import { startLibraryMoveWorker } from "./move-library.js";
import { startDocumentTextWorker } from "./text/scanner.js";
import { registerDocumentMediaType } from "./media-type.js";
import { registerBackupExclusion } from "../../backups/exclusions.js";
import { OCR_PASS } from "./text/model-id.js";
import { documentTransportRoutesPlugin } from "./text/transport-routes.js";
import { memberLibraryRoutesPlugin } from "./member-library.js";
import { seedDocumentCategories } from "./categories.js";
import { documentEncryptionRoutesPlugin } from "./keys/routes.js";
import { lockDocuments, onDocumentsLock, onDocumentsUnlock } from "./keys/lock.js";
import { startDocumentsDatabase } from "./keys/database.js";
import { writeKeyFiles } from "./sealed/library.js";
import { applyPendingDocumentTagChanges } from "./tags.js";
import { documentsDatabaseState } from "../../../db/documents-database.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "./scanner.js";
import { enqueueDocumentTextScans, processDocumentTextQueue } from "./text/scanner.js";
import { runDocumentLifecycle } from "./lifecycle.js";
import { sendDisposalNotices, sendExpiryReminders } from "./reminders.js";
import { forgetPurged, purgeExpiredBin } from "./bin.js";
import { runRetention } from "./retention.js";
import { watchDocumentsUnlock } from "./keys/lock-alert.js";
import { catchUpOnDuplicates, duplicatesChanged, startDuplicateWorker } from "./duplicates/store.js";
import { documentDuplicateRoutesPlugin } from "./duplicates/routes.js";

// Documents: papers, as a media type under library/ (docs/documents-plan.md).
export async function documentPlugin(app: FastifyInstance) {
  // Metadata (titles, notes, search results and tray names) is as private as
  // the file itself. Raw file responses set this header in send.ts as well.
  app.addHook("onRequest", async (_request, reply) => { reply.header("Cache-Control", "private, no-store"); });
  registerDocumentMediaType();
  seedDocumentCategories();

  // The documents database: opened as it is when encryption is not set up, with
  // the remembered key when the server was told to remember, and otherwise left
  // closed until an administrator unlocks.
  const atStart = startDocumentsDatabase();
  if (atStart === "unlocked") app.log.info("Documents: unlocked with the key remembered on this server.");
  else if (atStart === "locked") app.log.info("Documents: locked until an administrator enters the passphrase.");
  else if (atStart === "remembered-key-missing") app.log.warn("Documents: set to unlock by themselves, but the remembered key is missing; locked until an administrator enters the passphrase.");
  else if (atStart === "unreadable") app.log.error("Documents: the documents database could not be opened. Document libraries are unavailable.");
  // Each encrypted library's key file, written again from what is stored: one
  // that a crash or an unreachable folder left behind catches up here.
  const behind = writeKeyFiles();
  if (behind.length > 0) app.log.warn(`Documents: the key file of ${behind.length} encrypted ${behind.length === 1 ? "library" : "libraries"} could not be written; the folder's own copy of the keys is out of date.`);

  // A tag renamed or deleted on the admin page while documents were locked reaches them
  // now. Registered after the database's own listener, so the real tables are
  // there; never allowed to fail an unlock.
  const catchUpOnTags = () => {
    try { applyPendingDocumentTagChanges(); } catch (err) { app.log.warn({ err }, "Documents: tag changes that waited for an unlock could not be applied; they stay waiting."); }
  };
  catchUpOnTags();

  // Documents purged from the recycle bin stay forgotten after a backup is
  // restored (bin.ts): their main rows go now, their documents-database rows at
  // every unlock, since that file may only open then.
  try {
    const forgotten = forgetPurged();
    if (forgotten > 0) app.log.info(`Documents: forgot ${forgotten} purged document${forgotten === 1 ? "" : "s"} a restored backup had brought back.`);
  } catch (err) { app.log.warn({ err }, "Documents: purged documents could not be forgotten again; tried at the next unlock."); }
  const stopForgettingPurged = onDocumentsUnlock(() => { try { forgetPurged(); } catch { /* tried again at the next unlock */ } });
  const stopCatchingUpOnTags = onDocumentsUnlock(catchUpOnTags);

  // After an unlock: catch up on what waited. A library made or changed while
  // locked is scanned, and what was not read is read.
  const stopCatchingUp = onDocumentsUnlock(() => {
    setImmediate(() => {
      // The lifecycle run that a lock made wait (lifecycle.ts).
      try { runDocumentLifecycle(); runRetention(); purgeExpiredBin(); sendExpiryReminders(); sendDisposalNotices(); } catch (err) { app.log.warn({ err }, "Documents: the lifecycle run after an unlock failed; it runs again tonight."); }
      const libraries = db.prepare("SELECT id, last_scanned_at FROM libraries WHERE type = 'document'").all() as { id: string; last_scanned_at: string | null }[];
      for (const library of libraries) if (!library.last_scanned_at) enqueueDocumentScan(library.id);
      enqueueDocumentTextScans(libraries.map((library) => library.id));
      void processDocumentScanQueue().then(() => processDocumentTextQueue());
    });
  });

  // A member's personal documents are theirs alone, and so is what was read out
  // of them: neither the text nor the page pictures go into a backup an
  // administrator can download. After a restore the files are read again.
  const PERSONAL_ITEMS = `
    SELECT library_items.id FROM library_items
    JOIN libraries ON libraries.id = library_items.library_id
    WHERE libraries.type = 'document' AND libraries.personal_user_id IS NOT NULL
  `;
  // The picture of a document's first page is the page: readable by anyone who
  // opens the file it is in. An encrypted library seals its pictures in its own
  // folder, so they never reach a backup; an ordinary library's are in the
  // thumbnail store, and are left out of every backup instead. They are derived,
  // so nothing is lost: in the backup's copy the documents are marked as not yet
  // read, and after a restore they are read again, which draws the pictures.
  const ORDINARY_ITEMS = `
    SELECT library_items.id FROM library_items
    JOIN libraries ON libraries.id = library_items.library_id
    WHERE libraries.type = 'document'
      AND libraries.id NOT IN (SELECT library_id FROM document_library_keys)
  `;
  registerBackupExclusion({
    what: "the page pictures of documents",
    scrubDatabase(copy) {
      const has = (name: string) => copy.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(name) != null;
      if (!has("document_library_keys") || !has("item_model_scans")) return 0;
      const pictures = copy.prepare(`UPDATE item_metadata SET cover_storage_key = NULL WHERE cover_storage_key IS NOT NULL AND item_id IN (${ORDINARY_ITEMS})`).run().changes;
      // Only where a picture went: a document that never had one is not read again for it.
      if (pictures > 0) copy.prepare(`DELETE FROM item_model_scans WHERE pass = '${OCR_PASS}' AND item_id IN (${ORDINARY_ITEMS})`).run();
      return pictures;
    },
    thumbnailBuckets() {
      return (db.prepare("SELECT id FROM libraries WHERE type = 'document'").all() as { id: string }[]).map((row) => row.id);
    }
  });

  registerBackupExclusion({
    what: "the text of personal documents",
    // The main database's copy: forget that these were read, so a restore reads
    // the files again. Only when the documents copy is being scrubbed too (below)
    // — an encrypted one keeps its text, and then nothing needs reading again.
    scrubDatabase(copy) {
      if (documentsDatabaseState(db) !== "plain") return 0;
      const has = (name: string) => copy.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(name) != null;
      if (!has("item_model_scans")) return 0;
      copy.prepare(`DELETE FROM item_model_scans WHERE pass = '${OCR_PASS}' AND item_id IN (${PERSONAL_ITEMS})`).run();
      copy.prepare(`UPDATE item_metadata SET cover_storage_key = NULL WHERE item_id IN (${PERSONAL_ITEMS})`).run();
      return 0; // what was left out is counted where the text is, below
    },
    // The documents database's copy, when it is not encrypted: the text itself.
    // Which documents are personal is asked of the live main database; the ids
    // are the same in the copy.
    scrubDocuments(copy) {
      const ids = (db.prepare(PERSONAL_ITEMS).all() as { id: string }[]).map((row) => row.id);
      let text = 0;
      for (let start = 0; start < ids.length; start += 500) {
        const batch = ids.slice(start, start + 500);
        const marks = batch.map(() => "?").join(", ");
        text += copy.prepare(`DELETE FROM document_text WHERE item_id IN (${marks})`).run(...batch).changes;
        copy.prepare(`DELETE FROM document_pages WHERE item_id IN (${marks})`).run(...batch);
      }
      // The index keeps removed words in its own segments until it is rebuilt.
      if (text > 0) copy.prepare("INSERT INTO document_text(document_text) VALUES ('optimize')").run();
      return text;
    },
    thumbnailBuckets() {
      return (db.prepare("SELECT id FROM libraries WHERE type = 'document' AND personal_user_id IS NOT NULL").all() as { id: string }[]).map((row) => row.id);
    }
  });
  await app.register(documentRoutesPlugin);
  await app.register(documentOfflineRoutesPlugin);
  await app.register(documentTrayRoutesPlugin);
  await app.register(documentEncryptionRoutesPlugin);
  await app.register(documentTransportRoutesPlugin);
  await app.register(memberLibraryRoutesPlugin);
  await app.register(documentDuplicateRoutesPlugin);


  const stopWatchingUnlock = watchDocumentsUnlock();
  // Papers kept twice: hashes and fingerprints catch up in the background, and
  // after an unlock (what was worked out while locked described nothing).
  const stopDuplicates = startDuplicateWorker();
  const stopDuplicatesOnLock = onDocumentsLock(duplicatesChanged);
  const stopDuplicatesOnUnlock = onDocumentsUnlock(() => { duplicatesChanged(); setTimeout(() => { void catchUpOnDuplicates(); }, 5_000).unref?.(); });
  const stopWorker = startDocumentScanWorker();
  const stopTextWorker = startDocumentTextWorker();
  const stopMoveWorker = startLibraryMoveWorker();
  app.addHook("onClose", async () => {
    stopWatchingUnlock();
    stopDuplicates();
    stopDuplicatesOnUnlock();
    stopDuplicatesOnLock();
    stopWorker();
    stopTextWorker();
    stopMoveWorker();
    stopCatchingUp();
    stopCatchingUpOnTags();
    stopForgettingPurged();
    lockDocuments();
  });
}
