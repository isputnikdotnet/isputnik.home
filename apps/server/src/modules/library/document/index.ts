import type { FastifyInstance } from "fastify";
import { db } from "../../../db.js";
import { documentRoutesPlugin } from "./routes.js";
import { documentTrayRoutesPlugin } from "./tray-routes.js";
import { startDocumentScanWorker } from "./scanner.js";
import { startDocumentTextWorker } from "./text/scanner.js";
import { registerDocumentMediaType } from "./media-type.js";
import { registerBackupExclusion } from "../../backups/exclusions.js";
import { OCR_PASS } from "./text/model-id.js";
import { seedDocumentCategories } from "./categories.js";
import { documentEncryptionRoutesPlugin } from "./keys/routes.js";
import { lockDocuments, unlockAtStart } from "./keys/lock.js";

// Documents: papers, as a media type under library/ (docs/documents-plan.md).
export async function documentPlugin(app: FastifyInstance) {
  registerDocumentMediaType();
  seedDocumentCategories();

  // A member's personal documents are theirs alone, and so is what was read out
  // of them: neither the text nor the page pictures go into a backup an
  // administrator can download. After a restore the files are read again.
  const PERSONAL_ITEMS = `
    SELECT library_items.id FROM library_items
    JOIN libraries ON libraries.id = library_items.library_id
    WHERE libraries.type = 'document' AND libraries.personal_user_id IS NOT NULL
  `;
  registerBackupExclusion({
    what: "the text of personal documents",
    scrubDatabase(copy) {
      // A copy from before documents existed has none of these tables.
      const has = (name: string) => copy.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(name) != null;
      if (!has("document_text") || !has("document_pages")) return 0;
      const text = copy.prepare(`DELETE FROM document_text WHERE item_id IN (${PERSONAL_ITEMS})`).run().changes;
      copy.prepare(`DELETE FROM document_pages WHERE item_id IN (${PERSONAL_ITEMS})`).run();
      // Not "read" any more: a restore reads them again from the files.
      copy.prepare(`DELETE FROM item_model_scans WHERE pass = '${OCR_PASS}' AND item_id IN (${PERSONAL_ITEMS})`).run();
      copy.prepare(`UPDATE item_metadata SET cover_storage_key = NULL WHERE item_id IN (${PERSONAL_ITEMS})`).run();
      // The index keeps removed words in its own segments until it is rebuilt.
      if (text > 0) copy.prepare("INSERT INTO document_text(document_text) VALUES ('optimize')").run();
      return text;
    },
    thumbnailBuckets() {
      return (db.prepare("SELECT id FROM libraries WHERE type = 'document' AND personal_user_id IS NOT NULL").all() as { id: string }[]).map((row) => row.id);
    }
  });
  await app.register(documentRoutesPlugin);
  await app.register(documentTrayRoutesPlugin);
  await app.register(documentEncryptionRoutesPlugin);

  // Encrypted documents start locked; a server set to remember unlocks itself.
  const atStart = unlockAtStart();
  if (atStart === "unlocked") app.log.info("Documents: unlocked with the key remembered on this server.");
  else if (atStart === "locked") app.log.info("Documents: locked until an administrator enters the passphrase.");
  else if (atStart === "remembered-key-missing") app.log.warn("Documents: set to unlock by themselves, but the remembered key is missing; locked until an administrator enters the passphrase.");

  const stopWorker = startDocumentScanWorker();
  const stopTextWorker = startDocumentTextWorker();
  app.addHook("onClose", async () => {
    stopWorker();
    stopTextWorker();
    lockDocuments();
  });
}
