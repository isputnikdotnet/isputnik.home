// The recycle bin and deletion protection for documents (docs/documents-plan.md,
// "Document lifecycle", L2; the owner agreed 2026-12-02 to reverse "deleted for
// good").
//
// Deleting a document puts it here for documents.bin_days (30). Its main row is
// marked deleted, so it drops out of every list, count and search with no query
// changing; a document_bin row in the documents database says where it came from
// and when it goes. The FILE:
//
//   ordinary library    moves to <library>/.isputnik-bin/<item id>/<name>. The
//                       scanner skips dot entries, so it is not catalogued again;
//                       a flag alone would not do, since a scan revives any file
//                       it finds at a document's path.
//   encrypted library   stays where it is, sealed. Nothing plain is written.
//
// The nightly lifecycle job purges what has outlived its window through
// remove.ts, as Delete now does, and writes the id to a list beside the
// database (documents-purged.json, never in a backup, always newer than any):
// after a backup is restored, everything on it is forgotten again, so a purged
// title or its text does not come back.
//
// A PROTECTED document cannot be deleted at all — by hand or by a rule — and a
// library that holds one cannot be deleted either. Moving it is fine: it is the
// same document.
import fs from "node:fs";
import path from "node:path";
import { besideDatabase } from "../../../config.js";
import { db, logActivity } from "../../../db.js";
import { forgetDocuments } from "../../../db/documents-database.js";
import { pathIsInside } from "../shared/storage-roots.js";
import { deleteDocument } from "./remove.js";
import { isEncryptedLibrary } from "./sealed/library.js";
import type { LibraryRow } from "../../../db/rows.js";

export const BIN_FOLDER = ".isputnik-bin";
const DAYS_KEY = "documents.bin_days";
export const BIN_DAYS_DEFAULT = 30;
export const BIN_DAY_CHOICES = [7, 30, 90] as const;

export class BinError extends Error {
  constructor(message: string, readonly statusCode = 400, readonly code?: string) {
    super(message);
    this.name = "BinError";
  }
}

/** How many days a deleted document waits in the bin. */
export function binDays(): number {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(DAYS_KEY) as { value: string } | undefined;
  const days = Number(row?.value);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : BIN_DAYS_DEFAULT;
}

export function setBinDays(days: number, userId: string): void {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new BinError("Choose between 1 and 365 days.");
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(DAYS_KEY, String(days), userId);
}

// ── Protection ────────────────────────────────────────────────────────────────

export function isProtected(itemId: string): boolean {
  return (db.prepare("SELECT protected FROM document_lifecycle WHERE item_id = ?").get(itemId) as { protected: number } | undefined)?.protected === 1;
}

export function setDocumentProtected(itemId: string, on: boolean, by: string): void {
  db.prepare("INSERT OR IGNORE INTO document_lifecycle (item_id) VALUES (?)").run(itemId);
  if (on) {
    db.prepare("UPDATE document_lifecycle SET protected = 1, protected_by = ?, protected_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE item_id = ?").run(by, itemId);
  } else {
    db.prepare("UPDATE document_lifecycle SET protected = 0, protected_by = NULL, protected_at = NULL WHERE item_id = ?").run(itemId);
  }
}

/** How many documents of this library are protected, the bin included. */
export function protectedInLibrary(libraryId: string): number {
  return (db.prepare(`
    SELECT COUNT(*) AS n FROM document_lifecycle
    JOIN library_items ON library_items.id = document_lifecycle.item_id
    WHERE library_items.library_id = ? AND document_lifecycle.protected = 1
  `).get(libraryId) as { n: number }).n;
}

// ── Into the bin, and out of it ─────────────────────────────────────────────

type ItemRow = { id: string; library_id: string; deleted_at: string | null; relative_path: string; source_path: LibraryRow["source_path"] };

function itemRow(itemId: string): ItemRow | undefined {
  return db.prepare(`
    SELECT library_items.id, library_items.library_id, library_items.deleted_at, document_items.relative_path, libraries.source_path
    FROM library_items
    JOIN document_items ON document_items.item_id = library_items.id
    JOIN libraries ON libraries.id = library_items.library_id AND libraries.type = 'document'
    WHERE library_items.id = ?
  `).get(itemId) as ItemRow | undefined;
}

const toDisk = (root: string, relative: string) => path.join(root, ...relative.split("/"));

/** Remove a document's emptied folder in the bin, and the bin folder itself once
 *  nothing is left in it. Never removes anything that is not empty. */
function tidyBinFolder(root: string, itemId: string): void {
  for (const dir of [toDisk(root, `${BIN_FOLDER}/${itemId}`), toDisk(root, BIN_FOLDER)]) {
    try { fs.rmdirSync(dir); } catch { return; /* not empty, or already gone */ }
  }
}

function addDays(days: number, now = new Date()): string {
  return new Date(now.getTime() + days * 86_400_000).toISOString();
}

/** Put a document in the bin. `by` is the person; null when a retention rule did it. */
export function binDocument(itemId: string, by: string | null, reason: "manual" | "retention", now = new Date()): void {
  const row = itemRow(itemId);
  if (!row || row.deleted_at !== null) throw new BinError("That document is not there to delete.", 404);
  if (isProtected(itemId)) throw new BinError("This document is protected from deletion. Take the protection off first.", 409, "document.protected");

  let binnedPath = row.relative_path;
  let moved: { from: string; to: string } | null = null;
  if (!isEncryptedLibrary(row.library_id)) {
    const from = toDisk(row.source_path, row.relative_path);
    const name = path.posix.basename(row.relative_path);
    binnedPath = `${BIN_FOLDER}/${itemId}/${name}`;
    const to = toDisk(row.source_path, binnedPath);
    if (!pathIsInside(from, row.source_path) || !pathIsInside(to, row.source_path)) throw new BinError("The document's file is outside its library.", 400);
    if (fs.existsSync(from)) {
      try {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.renameSync(from, to);
        moved = { from, to };
      } catch {
        throw new BinError("The document's file could not be moved to the recycle bin. Nothing was changed.", 500);
      }
    }
  }
  try {
    db.transaction(() => {
      db.prepare("UPDATE document_items SET relative_path = ? WHERE item_id = ?").run(binnedPath, itemId);
      db.prepare("UPDATE library_items SET deleted_at = ?, updated_at = ? WHERE id = ?").run(now.toISOString(), now.toISOString(), itemId);
      db.prepare(`
        INSERT INTO document_bin (item_id, binned_at, binned_by, purge_after, reason, original_path) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(item_id) DO UPDATE SET binned_at = excluded.binned_at, binned_by = excluded.binned_by,
          purge_after = excluded.purge_after, reason = excluded.reason, original_path = excluded.original_path
      `).run(itemId, now.toISOString(), by, addDays(binDays(), now), reason, row.relative_path);
    })();
  } catch (err) {
    // The catalogue did not change: put the file back where it was.
    if (moved) { try { fs.renameSync(moved.to, moved.from); } catch { /* left in the bin folder, found by its id */ } }
    throw err;
  }
}

/** A free name beside `wanted` in the same folder: "name (2).pdf" and so on. */
function freePath(root: string, wanted: string): string {
  if (!fs.existsSync(toDisk(root, wanted))) return wanted;
  const dir = path.posix.dirname(wanted);
  const ext = path.posix.extname(wanted);
  const stem = path.posix.basename(wanted, ext);
  for (let n = 2; ; n += 1) {
    const candidate = `${dir === "." ? "" : `${dir}/`}${stem} (${n})${ext}`;
    if (!fs.existsSync(toDisk(root, candidate))) return candidate;
  }
}

/** Take a document out of the bin, back where it was. Returns how it came to be
 *  there, so a caller can tell a rule's doing from a person's. */
export function restoreDocument(itemId: string): "manual" | "retention" {
  const row = itemRow(itemId);
  const bin = db.prepare("SELECT reason, original_path FROM document_bin WHERE item_id = ?").get(itemId) as { reason: "manual" | "retention"; original_path: string } | undefined;
  if (!row || !bin || row.deleted_at === null) throw new BinError("That document is not in the recycle bin.", 404);

  let restoredPath = bin.original_path;
  if (!isEncryptedLibrary(row.library_id)) {
    const from = toDisk(row.source_path, row.relative_path);
    if (fs.existsSync(from)) {
      // Something else may have arrived at the old place since: keep both.
      restoredPath = freePath(row.source_path, bin.original_path);
      const to = toDisk(row.source_path, restoredPath);
      if (!pathIsInside(to, row.source_path)) throw new BinError("The document's old place is outside its library.", 400);
      try {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.renameSync(from, to);
      } catch {
        throw new BinError("The document's file could not be put back. It is still in the recycle bin.", 500);
      }
      tidyBinFolder(row.source_path, itemId);
    }
  }
  db.transaction(() => {
    db.prepare("UPDATE document_items SET relative_path = ? WHERE item_id = ?").run(restoredPath, itemId);
    db.prepare("UPDATE library_items SET deleted_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(itemId);
    db.prepare("DELETE FROM document_bin WHERE item_id = ?").run(itemId);
    // Back from a rule's bin: kept for good until someone decides again, so the
    // same rule does not bin it the next night (L3).
    if (bin.reason === "retention") {
      db.prepare("INSERT OR IGNORE INTO document_lifecycle (item_id) VALUES (?)").run(itemId);
      db.prepare("UPDATE document_lifecycle SET retention = 'keep' WHERE item_id = ?").run(itemId);
    }
  })();
  return bin.reason;
}

// ── For good ─────────────────────────────────────────────────────────────────

const ledgerPath = () => besideDatabase("documents-purged.json");

function readLedger(): string[] {
  try {
    const list = JSON.parse(fs.readFileSync(ledgerPath(), "utf8")) as unknown;
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function addToLedger(itemId: string): void {
  const list = readLedger();
  if (list.includes(itemId)) return;
  list.push(itemId);
  const file = ledgerPath();
  try {
    fs.writeFileSync(`${file}.part`, JSON.stringify(list), { mode: 0o600 });
    fs.renameSync(`${file}.part`, file);
  } catch { /* the document is gone either way; only a restored backup could bring its rows back */ }
}

/** Delete a document from the bin for good, file and all. */
export function purgeDocument(itemId: string): boolean {
  const row = itemRow(itemId);
  if (!deleteDocument(itemId)) return false;
  addToLedger(itemId);
  // The file went with remove.ts; its own folder in the bin goes too.
  if (row && row.relative_path.startsWith(`${BIN_FOLDER}/`)) {
    tidyBinFolder(row.source_path, itemId);
  }
  return true;
}

/** Purge what has outlived its window. Returns how many went. */
export function purgeExpiredBin(now = new Date()): number {
  const due = db.prepare("SELECT item_id FROM document_bin WHERE purge_after <= ?").all(now.toISOString()) as { item_id: string }[];
  let purged = 0;
  for (const { item_id: itemId } of due) {
    try {
      if (!purgeDocument(itemId)) continue;
    } catch {
      continue; // a file that could not be removed is tried again next night
    }
    purged += 1;
    logActivity({ event: "library.document.purged", targetType: "document", targetId: itemId, detail: "Deleted a document from the recycle bin for good, when its time there ran out." });
  }
  return purged;
}

/** After a backup was restored: forget again whatever had been purged. Main-database
 *  rows go at once; the documents database's rows go once it is open (this runs
 *  again at every unlock). Returns how many documents were forgotten. */
export function forgetPurged(): number {
  const list = readLedger();
  if (list.length === 0) return 0;
  let forgotten = 0;
  for (let start = 0; start < list.length; start += 500) {
    const batch = list.slice(start, start + 500);
    const marks = batch.map(() => "?").join(", ");
    db.transaction(() => {
      forgetDocuments(db, batch);
      forgotten += db.prepare(`DELETE FROM library_items WHERE type = 'document' AND id IN (${marks})`).run(...batch).changes;
    })();
  }
  return forgotten;
}

// ── What is in the bin ────────────────────────────────────────────────────────

export interface BinEntry {
  id: string;
  title: string;
  fileName: string;
  libraryId: string;
  libraryName: string;
  binnedAt: string;
  binnedBy: string | null;
  purgeAfter: string;
  reason: "manual" | "retention";
}

/** The bin's documents in these libraries, newest first. */
export function binnedDocuments(libraryIds: string[]): BinEntry[] {
  if (libraryIds.length === 0) return [];
  const rows = db.prepare(`
    SELECT library_items.id AS id, document_items.title AS title, document_bin.original_path AS originalPath,
      libraries.id AS libraryId, libraries.name AS libraryName, document_bin.binned_at AS binnedAt,
      users.display_name AS binnedBy, document_bin.purge_after AS purgeAfter, document_bin.reason AS reason
    FROM document_bin
    JOIN library_items ON library_items.id = document_bin.item_id AND library_items.deleted_at IS NOT NULL
    JOIN document_items ON document_items.item_id = library_items.id
    JOIN libraries ON libraries.id = library_items.library_id
    LEFT JOIN users ON users.id = document_bin.binned_by
    WHERE library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
    ORDER BY document_bin.binned_at DESC
  `).all(...libraryIds) as (Omit<BinEntry, "fileName" | "title"> & { title: string | null; originalPath: string })[];
  return rows.map(({ originalPath, title, ...row }) => {
    const fileName = path.posix.basename(originalPath);
    return { ...row, title: title ?? fileName, fileName };
  });
}

export function binCount(libraryIds: string[]): number {
  if (libraryIds.length === 0) return 0;
  return (db.prepare(`
    SELECT COUNT(*) AS n FROM document_bin
    JOIN library_items ON library_items.id = document_bin.item_id AND library_items.deleted_at IS NOT NULL
    WHERE library_items.library_id IN (${libraryIds.map(() => "?").join(", ")})
  `).get(...libraryIds) as { n: number }).n;
}
