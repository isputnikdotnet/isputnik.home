// When the documents database is open, and how (docs/documents-plan.md, 2.3
// "The database"; the mechanics are db/documents-database.ts).
//
//   encryption not set up   the file is attached as it is, unencrypted
//   set up, and unlocked    the file is attached with its key
//   set up, and locked      an empty stand-in is attached: ALL of Documents is
//                           closed, ordinary libraries included (owner's
//                           decision, 2026-11-30) — their titles and text are in
//                           the same encrypted file as everyone else's
//
// The database's key is not the documents key itself but one made from it for
// this purpose alone, so the two can never be confused or reused.
import crypto from "node:crypto";
import { db } from "../../../../db.js";
import { log } from "../../../../core/logger.js";
import {
  adoptLegacyDocumentTables, closeDocumentsDatabase, documentsDatabaseState, dropPlainPreviousDocumentsDatabase, openEncryptedDocumentsDatabase,
  openPlainDocumentsDatabase, rekeyDocumentsDatabase, sweepOrphanDocuments
} from "../../../../db/documents-database.js";
import { wipe } from "./envelope.js";
import { encryptionStatus, onDocumentsKeyRotation, onDocumentsLock, onDocumentsUnlock, unlockAtStart } from "./lock.js";

/** The documents database's raw SQLCipher key, as hex. Exported for the test
 *  vectors (docs/documents-encryption-format.md, "Test vectors"). */
export function databaseKey(documentsKey: Buffer): string {
  const key = Buffer.from(crypto.hkdfSync("sha256", documentsKey, Buffer.alloc(0), "isputnik.documents/database/v1", 32));
  const hex = key.toString("hex");
  wipe(key);
  return hex;
}

/** Documents an earlier preview build described in the MAIN database: their
 *  file path was the row's folder_path, their title was in item_metadata, their
 *  tags were in the shared tag tables. Each is moved into the documents database
 *  and blanked where it was. Recognised by a folder_path that is not the row's
 *  own id; returns how many there were. */
function takeDocumentsOutOfMain(): number {
  const rows = db.prepare(`
    SELECT library_items.id AS id, item_metadata.title AS title, item_metadata.sort_title AS sort_title, item_metadata.source AS source
    FROM library_items
    JOIN libraries ON libraries.id = library_items.library_id AND libraries.type = 'document'
    LEFT JOIN item_metadata ON item_metadata.item_id = library_items.id
    WHERE library_items.folder_path <> library_items.id
  `).all() as { id: string; title: string | null; sort_title: string | null; source: string | null }[];
  if (rows.length === 0) return 0;
  db.transaction(() => {
    const name = db.prepare("UPDATE document_items SET title = COALESCE(?, title), sort_title = COALESCE(?, sort_title), title_manual = ? WHERE item_id = ?");
    const tags = db.prepare(`
      INSERT OR IGNORE INTO document_tags (item_id, key, name)
      SELECT taggables.entity_id, tags.key, tags.display_name FROM taggables JOIN tags ON tags.id = taggables.tag_id
      WHERE taggables.entity_type = 'library_item' AND taggables.entity_id = ?
    `);
    const worn = db.prepare("SELECT tag_id FROM taggables WHERE entity_type = 'library_item' AND entity_id = ?");
    const untag = db.prepare("DELETE FROM taggables WHERE entity_type = 'library_item' AND entity_id = ?");
    const freed = new Set<string>();
    const blank = db.prepare("UPDATE item_metadata SET title = NULL, sort_title = NULL, alpha_key = NULL, alpha_script = NULL, alpha_override = NULL, source = 'scan' WHERE item_id = ?");
    const opaque = db.prepare("UPDATE library_items SET folder_path = id WHERE id = ?");
    for (const row of rows) {
      name.run(row.title, row.sort_title, row.source === "manual" ? 1 : 0, row.id);
      tags.run(row.id);
      for (const tag of worn.all(row.id) as { tag_id: string }[]) freed.add(tag.tag_id);
      untag.run(row.id);
      blank.run(row.id);
      opaque.run(row.id);
    }
    // A tag that only documents wore would still say, in the main database,
    // that someone had papers called that. Tags something else wears stay.
    const unused = db.prepare("DELETE FROM tags WHERE id = ? AND NOT EXISTS (SELECT 1 FROM taggables WHERE tag_id = ?)");
    for (const tagId of freed) unused.run(tagId, tagId);
  })();
  return rows.length;
}

/** Once a real database is open: bring over what a preview build kept in the
 *  main database, and drop rows whose documents are gone. */
function settle(): void {
  const adopted = adoptLegacyDocumentTables(db);
  const taken = takeDocumentsOutOfMain();
  if (adopted + taken > 0) {
    log.info(`Documents: moved the catalogue of ${Math.max(adopted, taken)} documents out of the main database.`);
    // Moved, but not gone: the main database's file still holds the old rows in
    // pages it has not reused, and so does every backup made before now. Said on
    // the settings page until an administrator cleans up (plainResidue below).
    db.prepare(`
      INSERT INTO app_settings (key, value, updated_at) VALUES ('${RESIDUE_KEY}', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      ON CONFLICT(key) DO NOTHING
    `).run(JSON.stringify({ since: new Date().toISOString() }));
  }
  sweepOrphanDocuments(db);
}

const RESIDUE_KEY = "documents.plain_residue";

/** When document titles and text were moved out of the main database, if what
 *  they left behind there has not been cleaned up yet. */
export function plainResidueSince(): string | null {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(RESIDUE_KEY) as { value: string } | undefined;
  if (!row) return null;
  try {
    const since = (JSON.parse(row.value) as { since?: unknown }).since;
    return typeof since === "string" ? since : null;
  } catch {
    return null;
  }
}

/** Rewrite the main database's file so the pages that held document titles and
 *  text are gone from it, and empty its write-ahead log. Blocks the server for
 *  as long as the rewrite takes (seconds on a household's database). What it
 *  cannot do: scrub the disk under the file, or reach into old backups. */
export function cleanUpPlainResidue(): void {
  db.exec("VACUUM main");
  db.pragma("wal_checkpoint(TRUNCATE)");
  db.prepare("DELETE FROM app_settings WHERE key = ?").run(RESIDUE_KEY);
}

// Unlock: the file opens with its key. If that fails the unlock fails with it
// (lock.ts drops the key again): documents that cannot be listed are not open.
onDocumentsUnlock((documentsKey) => {
  openEncryptedDocumentsDatabase(db, databaseKey(documentsKey));
  settle();
  dropPlainPrevious();
});

// Encryption on (set up just now, or at any unlock or start since): a plain
// documents database a restore left aside goes (documents-database.ts).
function dropPlainPrevious(): void {
  if (dropPlainPreviousDocumentsDatabase()) {
    log.info("Documents: deleted the unencrypted documents database a restore had left aside; with encryption on it was the last readable copy of document text on disk.");
  }
}

// A new documents key: the database file goes under the key made from it.
onDocumentsKeyRotation((from, to) => {
  rekeyDocumentsDatabase(db, databaseKey(from), databaseKey(to));
});

// Lock: the file is detached, which also drops its key from the connection.
// A query still running on the connection keeps it attached for that instant;
// the fence already refuses every request, and this tries again until it goes.
onDocumentsLock(() => {
  if (closeDocumentsDatabase(db)) return;
  let tries = 0;
  const again = () => {
    if (closeDocumentsDatabase(db)) return;
    tries += 1;
    if (tries < 200) setTimeout(again, 25);
    else log.error("Documents: the documents database could not be closed after a lock; restart the server to close it.");
  };
  setTimeout(again, 0);
});

/** At start. Says how things stand, for the log. */
export function startDocumentsDatabase(): "plain" | "unlocked" | "locked" | "remembered-key-missing" | "unreadable" {
  if (encryptionStatus().state === "off") {
    try {
      openPlainDocumentsDatabase(db);
      settle();
      return "plain";
    } catch (err) {
      log.error({ err }, "Documents: the documents database could not be opened.");
      return "unreadable";
    }
  }
  dropPlainPrevious();
  try {
    const result = unlockAtStart();
    return result === "off" ? "plain" : result;
  } catch (err) {
    log.error({ err }, "Documents: the documents database could not be opened with the remembered key.");
    return "unreadable";
  }
}

/** Whether a real documents database is attached, as against the stand-in. */
export function documentsDatabaseOpen(): boolean {
  return documentsDatabaseState(db) !== "stand-in";
}
