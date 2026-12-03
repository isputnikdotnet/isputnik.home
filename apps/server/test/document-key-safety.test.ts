// What must stay true of the document keys when something goes wrong half way
// (keys/lock.ts, db/documents-database.ts). Each case here lost data, or the
// way back to it, before it was fixed:
//
//   a set-up interrupted between encrypting the database and storing its keys
//   a replacement of the documents key begun twice
//   a passphrase changed while the key was being replaced
//   a backup taken locked, after a server that stopped without closing
//   a library's own key file that could not be written
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/modules/library/document/index.js";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import {
  documentsDatabasePath, documentsDatabaseState, documentsSchema, openEncryptedDocumentsDatabase, resetDocumentsDatabaseForTest, snapshotDocumentsDatabase
} from "../src/db/documents-database.js";
import {
  changePassphrase, documentsKey, encryptionStatus, forgetForRestart, lockDocuments, onDocumentsKeyRotation, onDocumentsUnlock, replaceRecoveryKey, rotateDocumentsKey,
  setRemembered, setUpEncryption, takeRecoveryKeyUnseen, unlockDocuments
} from "../src/modules/library/document/keys/lock.js";
import { newPassphraseCost, passphraseKey, type PassphraseCost } from "../src/modules/library/document/keys/envelope.js";
import * as envelope from "../src/modules/library/document/keys/envelope.js";
import {
  KEY_FILE, keyFilesBehind, makeLibraryEncrypted, readSealedCover, sealedDocumentPath, storeSealedCover, writeKeyFiles
} from "../src/modules/library/document/sealed/library.js";
import { makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const PASSPHRASE = "four unrelated plain words";
const OTHER = "another set of plain words";
const RECOVERY = /^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/;

let root: string;
const settings = () => {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'documents.encryption'").get() as { value: string } | undefined;
  return row ? JSON.parse(row.value) as Record<string, unknown> & { recovery: { wrapped: unknown } } : null;
};
const addDocument = (id: string, title: string) =>
  db.prepare("INSERT INTO document_items (item_id, relative_path, format, title) VALUES (?, ?, 'pdf', ?)").run(id, `${id}.pdf`, title);
const titles = () => (db.prepare("SELECT title FROM document_items ORDER BY title").all() as { title: string }[]).map((row) => row.title);
/** A library_items row, so the sweep at unlock does not take the document for an orphan. */
function keepDocument(id: string) {
  db.prepare("INSERT INTO library_items (id, library_id, type, folder_path, status) VALUES (?, 'vault', 'document', ?, 'ready')").run(id, id);
}
function makeVault() {
  makeUser("admin", "admin");
  makeLibrary("vault", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ? WHERE id = 'vault'").run(root);
}
const databaseKeyHex = (documents: Buffer) =>
  Buffer.from(crypto.hkdfSync("sha256", documents, Buffer.alloc(0), "isputnik.documents/database/v1", 32)).toString("hex");

beforeEach(() => {
  forgetForRestart();
  resetDb();
  db.prepare("DELETE FROM document_library_keys").run();
  db.prepare("DELETE FROM app_settings WHERE key LIKE 'documents.%'").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  forgetForRestart();
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-safety-")));
});

afterEach(() => {
  vi.restoreAllMocks();
  forgetForRestart();
  resetDb();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  fs.rmSync(root, { recursive: true, force: true });
});

describe("setting up, interrupted", () => {
  it("encrypts nothing when its keys cannot be stored, and can be done again", async () => {
    makeVault();
    addDocument("deed", "The deed");
    keepDocument("deed");
    const prepare = db.prepare.bind(db);
    const spy = vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      if (sql.includes("INSERT INTO app_settings")) throw new Error("the disk is full");
      return prepare(sql);
    });
    await expect(setUpEncryption(PASSPHRASE, null)).rejects.toThrow(/disk is full/);
    spy.mockRestore();

    // As before: no keys on record, no encrypted file, the documents still there.
    expect(settings()).toBeNull();
    expect(documentsDatabaseState(db)).not.toBe("encrypted");
    expect(fs.existsSync(documentsDatabasePath())).toBe(false);
    expect(titles()).toEqual(["The deed"]);

    const { recoveryKey } = await setUpEncryption(PASSPHRASE, null);
    expect(recoveryKey).toMatch(RECOVERY);
    forgetForRestart();
    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    expect(titles()).toEqual(["The deed"]);
  });

  it("leaves a server the passphrase opens when the database could not be opened, and shows a recovery key then", async () => {
    let broken = false;
    const stop = onDocumentsUnlock(() => {
      if (broken) return;
      broken = true;
      throw new Error("the power went");
    });
    await expect(setUpEncryption(PASSPHRASE, null)).rejects.toThrow(/Encryption is set up/);
    stop();
    expect(encryptionStatus().state).toBe("locked");

    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    // The recovery key of the set-up was shown to nobody: the unlock route makes another.
    expect(takeRecoveryKeyUnseen()).toBe(true);
    const { recoveryKey } = replaceRecoveryKey(null);
    expect(takeRecoveryKeyUnseen()).toBe(false);
    forgetForRestart();
    expect(await unlockDocuments({ recoveryKey })).toBe(true);
  });

  it("encrypts the plain FILE, not the stand-in, when the server was restarted in between", () => {
    // A set-up stored its keys and the server stopped before the database was
    // encrypted: at the next start it is locked, the stand-in is attached, and
    // the plain file is still on disk.
    resetDocumentsDatabaseForTest(db);
    const file = documentsDatabasePath();
    const plain = new Database(file);
    plain.exec(documentsSchema("main"));
    plain.prepare("INSERT INTO document_items (item_id, relative_path, format, title) VALUES ('deed', 'deed.pdf', 'pdf', 'The deed')").run();
    plain.close();
    expect(documentsDatabaseState(db)).toBe("stand-in");

    openEncryptedDocumentsDatabase(db, crypto.randomBytes(32).toString("hex"));
    expect(documentsDatabaseState(db)).toBe("encrypted");
    expect(titles()).toEqual(["The deed"]);
    expect(fs.readFileSync(file).includes("The deed")).toBe(false);
  });
});

describe("replacing the documents key, interrupted", () => {
  function breakOnce(): () => void {
    let broken = false;
    return onDocumentsKeyRotation(() => {
      if (broken) return;
      broken = true;
      throw new Error("the power went");
    });
  }

  it("is finished, not begun again, by a second try", async () => {
    await setUpEncryption(PASSPHRASE, null);
    makeVault();
    makeLibraryEncrypted("vault", root);
    addDocument("deed", "The deed");
    keepDocument("deed");
    const stop = breakOnce();
    await expect(rotateDocumentsKey(PASSPHRASE, null)).rejects.toThrow(/could not be replaced/);
    const begun = settings()!.pending;
    expect(begun).toBeTruthy();

    // What opens the key cannot change under an unfinished replacement.
    await expect(changePassphrase({ passphrase: PASSPHRASE }, OTHER, null)).rejects.toThrow(/not finished/);
    expect(() => replaceRecoveryKey(null)).toThrow(/not finished/);
    expect(() => setRemembered(true, null)).toThrow(/not finished/);

    const again = await rotateDocumentsKey(PASSPHRASE, null);
    stop();
    expect(again!.recoveryKey).toMatch(RECOVERY);
    expect(settings()).not.toHaveProperty("pending");
    expect(titles()).toEqual(["The deed"]);

    forgetForRestart();
    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    expect(titles()).toEqual(["The deed"]);
    forgetForRestart();
    expect(await unlockDocuments({ recoveryKey: again!.recoveryKey })).toBe(true);
  });
});

describe("two changes at once", () => {
  it.each(["unlock", "passphrase"])("Lock now cancels an in-flight %s and any unlock queued before the lock", async (operation) => {
    const { recoveryKey } = await setUpEncryption(PASSPHRASE, null);
    const cost = (settings()!.passphrase as { cost: PassphraseCost }).cost;
    const derived = await passphraseKey(PASSPHRASE, cost);
    let release!: (key: Buffer) => void;
    const spy = vi.spyOn(envelope, "passphraseKey").mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = operation === "unlock" ? unlockDocuments({ passphrase: PASSPHRASE }) : changePassphrase({ passphrase: PASSPHRASE }, OTHER, null);
    const queued = unlockDocuments({ recoveryKey });
    // Install rejection handlers before releasing the delayed derivation.
    const settled = Promise.allSettled([pending, queued]);
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    lockDocuments();
    release(derived);
    expect((await settled).map((result) => result.status)).toEqual(["rejected", "rejected"]);
    expect(encryptionStatus().state).toBe("locked");
    spy.mockRestore();
    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
  });

  it("a passphrase changed while the key is replaced still opens the documents", async () => {
    await setUpEncryption(PASSPHRASE, null);
    makeVault();
    addDocument("deed", "The deed");
    keepDocument("deed");

    const [rotated, changed] = await Promise.all([
      rotateDocumentsKey(PASSPHRASE, null),
      changePassphrase({ passphrase: PASSPHRASE }, OTHER, null)
    ]);
    expect(rotated).not.toBeNull();
    expect(changed).toBe(true);

    forgetForRestart();
    expect(await unlockDocuments({ passphrase: OTHER })).toBe(true);
    expect(titles()).toEqual(["The deed"]);
    forgetForRestart();
    expect(await unlockDocuments({ recoveryKey: rotated!.recoveryKey })).toBe(true);
  });
});

describe("a backup taken while locked", () => {
  it("carries the write-ahead log a server that stopped without closing left behind", async () => {
    await setUpEncryption(PASSPHRASE, null);
    const keyHex = databaseKeyHex(documentsKey()!);
    addDocument("deed", "The deed");

    // The disk as a crash leaves it: the file, and beside it a log holding what
    // was written last.
    const file = documentsDatabasePath();
    const crashed = path.join(root, "crashed.sqlite");
    fs.copyFileSync(file, crashed);
    fs.copyFileSync(`${file}-wal`, `${crashed}-wal`);
    forgetForRestart();
    fs.copyFileSync(crashed, file);
    fs.copyFileSync(`${crashed}-wal`, `${file}-wal`);
    fs.rmSync(`${file}-shm`, { force: true });
    expect(documentsDatabaseState(db)).toBe("stand-in");

    const copy = path.join(root, "backup-documents.sqlite");
    expect(snapshotDocumentsDatabase(db, copy)).toBe("encrypted");
    expect(fs.existsSync(`${copy}-wal`)).toBe(true);

    const restored = new Database(copy);
    try {
      restored.pragma("cipher = 'sqlcipher'");
      restored.pragma("legacy = 4");
      restored.pragma(`key = "x'${keyHex}'"`);
      expect(restored.prepare("SELECT title FROM document_items").all()).toEqual([{ title: "The deed" }]);
    } finally {
      restored.close();
    }
  });

  it("carries no log when the server closed as it should", async () => {
    await setUpEncryption(PASSPHRASE, null);
    addDocument("deed", "The deed");
    forgetForRestart();
    const copy = path.join(root, "backup-documents.sqlite");
    expect(snapshotDocumentsDatabase(db, copy)).toBe("encrypted");
    expect(fs.existsSync(`${copy}-wal`)).toBe(false);
  });
});

describe("the picture of a document's first page", () => {
  const coverPath = (id: string) => sealedDocumentPath(root, id).replace(/\.isdoc$/, ".cover.isdoc");

  it("is not shown in another document's place", async () => {
    await setUpEncryption(PASSPHRASE, null);
    makeVault();
    makeLibraryEncrypted("vault", root);
    storeSealedCover("vault", root, "one", Buffer.from("the first document's picture"));
    storeSealedCover("vault", root, "two", Buffer.from("the second document's picture"));
    expect(readSealedCover("vault", root, "one")!.toString()).toBe("the first document's picture");

    fs.copyFileSync(coverPath("two"), coverPath("one"));
    expect(readSealedCover("vault", root, "one")).toBeNull();
    expect(readSealedCover("vault", root, "two")!.toString()).toBe("the second document's picture");
  });
});

describe("the method a passphrase is protected with", () => {
  it("is refused when it is not one this version knows", async () => {
    const cost = newPassphraseCost();
    await expect(passphraseKey(PASSPHRASE, cost)).resolves.toHaveLength(32);
    await expect(passphraseKey(PASSPHRASE, { ...cost, kdf: "scrypt" } as unknown as PassphraseCost)).rejects.toThrow(/does not know/);
  });
});

describe("a library's own key file", () => {
  it("is reported when it cannot be written, and written at the next unlock", async () => {
    await setUpEncryption(PASSPHRASE, null);
    makeVault();
    makeLibraryEncrypted("vault", root);
    const keyFile = path.join(root, KEY_FILE);
    const inFile = () => (JSON.parse(fs.readFileSync(keyFile, "utf8")) as { documentsKey: { recovery: { wrapped: unknown } } }).documentsKey.recovery.wrapped;
    expect(inFile()).toEqual(settings()!.recovery.wrapped);
    expect(keyFilesBehind()).toEqual([]);

    // The folder cannot take the new file: something that is not a file is in its place.
    fs.rmSync(keyFile);
    fs.mkdirSync(keyFile);
    fs.writeFileSync(path.join(keyFile, "in-the-way"), "");
    const { recoveryKey } = replaceRecoveryKey(null);
    expect(keyFilesBehind()).toHaveLength(1);

    // Reachable again. A restart and an unlock is enough: no further change of keys.
    fs.rmSync(keyFile, { recursive: true });
    forgetForRestart();
    expect(await unlockDocuments({ recoveryKey })).toBe(true);
    expect(keyFilesBehind()).toEqual([]);
    expect(inFile()).toEqual(settings()!.recovery.wrapped);
    expect(writeKeyFiles()).toEqual([]);
  });
});
