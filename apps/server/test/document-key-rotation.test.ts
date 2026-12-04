// Replacing the documents key, phase E4 (keys/lock.ts, "A new documents key").
// Changing the passphrase leaves the key under it as it was, so an old copy of
// the wrapped key still opens it; rotation makes a new key. After it, the old
// documents key cannot open the current database — and an interruption at any point
// leaves a server that the passphrase still opens.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import multipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import { documentsDatabasePath, documentsDatabaseState } from "../src/db/documents-database.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import {
  documentsKey, forgetForRestart, onDocumentsKeyRotation, rotateDocumentsKey, setRemembered, setUpEncryption, unlockAtStart, unlockDocuments
} from "../src/modules/library/document/keys/lock.js";
import { unwrapKey } from "../src/modules/library/document/keys/envelope.js";
import { KEY_FILE, sealedDocumentPath } from "../src/modules/library/document/sealed/library.js";
import { openSealed } from "../src/modules/library/document/sealed/format.js";
import { setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { processDocumentTextQueue } from "../src/modules/library/document/text/scanner.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { multipart as body } from "./helpers/multipart.js";
import { makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const URL = "/api/library/manage/document-encryption";
const PASSPHRASE = "four unrelated plain words";
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n% the deed\n", "latin1"), Buffer.alloc(90_000, 0x41), Buffer.from("\n%%EOF\n", "latin1")]);

let root: string;
let booted: BootedApp;
let app: FastifyInstance;
let libraryId: string;
let firstRecoveryKey: string;
const vault = () => path.join(root, "vault");
const settings = () => (db.prepare("SELECT value FROM app_settings WHERE key = 'documents.encryption'").get() as { value: string }).value;

async function as(method: "GET" | "POST", url: string, payload?: unknown) {
  const session = await booted.session("admin");
  return app.inject({ method, url, remoteAddress: HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
const titles = async () => ((await as("POST", "/api/library/documents/catalog", { q: "freehold", sort: "title" })).json() as { documents: { id: string; title: string }[] }).documents;
const file = async (id: string) => (await as("GET", `/api/library/documents/${id}/file`));

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-rotate-")));
  fs.mkdirSync(vault());
  forgetForRestart();
  resetDb();
  for (const table of ["document_library_keys", "jobs", "activity_logs"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.encryption', 'documents.tray', 'documents.categories_seeded')").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  makeUser("admin", "admin");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(path.join(root, "thumbs"));
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  setDocumentEngine({
    status: async () => ({ available: true, version: "test", reason: null, pagesPerRequest: 4 }),
    ensure: async () => ({ pagesPerRequest: 4 }),
    read: async () => ({ pages: 1, results: [{ page: 1, source: "ocr", text: "the freehold of the corner house" }], thumbnail: null })
  });
  booted = await bootApp({ plugins: [[multipart, { limits: { files: 1, fields: 10, fieldSize: 100 * 1024 } }], documentPlugin] });
  app = booted.app;
  ({ recoveryKey: firstRecoveryKey } = await setUpEncryption(PASSPHRASE, "admin"));
  const made = await as("POST", "/api/library/document-libraries", { name: "Vault", sourcePath: vault(), encrypted: true });
  libraryId = (made.json() as { library: { id: string } }).library.id;
  const session = await booted.session("admin");
  const form = body([{ filename: "Deed.pdf", data: PDF }]);
  await app.inject({ method: "POST", url: `/api/library/document-libraries/${libraryId}/upload`, remoteAddress: HOME, headers: { ...session.headers, ...form.headers }, payload: form.payload });
  for (let i = 0; i < 50; i += 1) {
    await processDocumentTextQueue();
    if ((db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('pending', 'running')").get() as { n: number }).n === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  forgetForRestart();
  resetDb();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("replacing the documents key", () => {
  it("keeps everything open, under a new key, with a new recovery key", async () => {
    const before = Buffer.from(documentsKey()!);
    const keyFileBefore = fs.readFileSync(path.join(vault(), KEY_FILE), "utf8");
    const res = await as("POST", `${URL}/rotate`, { passphrase: PASSPHRASE });
    expect(res.statusCode).toBe(200);
    const next = (res.json() as { recoveryKey: string; keyRotatedAt: string | null }).recoveryKey;
    expect(next).toMatch(/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
    expect(next).not.toBe(firstRecoveryKey);
    expect((res.json() as { keyRotatedAt: string | null }).keyRotatedAt).toBeTruthy();
    expect(documentsKey()!.equals(before)).toBe(false);
    expect(documentsDatabaseState(db)).toBe("encrypted");

    // Search and files work at once, and again after a restart.
    const [doc] = await titles();
    expect(doc.title).toBe("Deed");
    expect((await file(doc.id)).rawPayload.equals(PDF)).toBe(true);
    forgetForRestart();
    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    expect((await file((await titles())[0].id)).rawPayload.equals(PDF)).toBe(true);

    // The old recovery key opens nothing; the new one does.
    forgetForRestart();
    expect(await unlockDocuments({ recoveryKey: firstRecoveryKey })).toBe(false);
    expect(await unlockDocuments({ recoveryKey: next })).toBe(true);
    // The library's own copy of the wrapped keys follows.
    expect(fs.readFileSync(path.join(vault(), KEY_FILE), "utf8")).not.toBe(keyFileBefore);
    expect(db.prepare("SELECT event FROM activity_logs WHERE event = 'documents.encryption.key_rotated'").all()).toHaveLength(1);
  });

  it("leaves the old documents key unable to open the current database", async () => {
    // What a backup taken before the rotation carries: the settings with the
    // old wrapped key. The passphrase of that time is still the passphrase.
    const oldSettings = settings();
    expect(await rotateDocumentsKey(PASSPHRASE, "admin")).not.toBeNull();
    forgetForRestart();
    const current = settings();
    db.prepare("UPDATE app_settings SET value = ? WHERE key = 'documents.encryption'").run(oldSettings);
    forgetForRestart();
    // The old key comes out of the old settings, and does not open today's database.
    await expect(unlockDocuments({ passphrase: PASSPHRASE })).rejects.toThrow(/does not open with this key/);
    expect(documentsDatabaseState(db)).toBe("stand-in");
    // Restore the current wrapping before checking that the new database opens.
    db.prepare("UPDATE app_settings SET value = ? WHERE key = 'documents.encryption'").run(current);
    forgetForRestart();
    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
  });

  it("needs the passphrase again, and changes nothing without it", async () => {
    const before = settings();
    const res = await as("POST", `${URL}/rotate`, { passphrase: "four unrelated wrong words" });
    expect(res.statusCode).toBe(403);
    expect(settings()).toBe(before);
    forgetForRestart();
    expect((await as("POST", `${URL}/rotate`, { passphrase: PASSPHRASE })).statusCode).toBe(409);
  });

  it("does not revoke an old library key, even for files added after replacement", async () => {
    const wrapped = (db.prepare("SELECT wrapped_key FROM document_library_keys WHERE library_id = ?").get(libraryId) as { wrapped_key: string }).wrapped_key;
    const oldLibraryKey = unwrapKey(documentsKey()!, wrapped, `isputnik.documents/library-key/v1/${libraryId}`)!;
    try {
      expect(await rotateDocumentsKey(PASSPHRASE, "admin")).not.toBeNull();
      const session = await booted.session("admin");
      const form = body([{ filename: "After replacement.pdf", data: PDF }]);
      const uploaded = await app.inject({ method: "POST", url: `/api/library/document-libraries/${libraryId}/upload`, remoteAddress: HOME, headers: { ...session.headers, ...form.headers }, payload: form.payload });
      expect(uploaded.statusCode).toBe(201);
      const id = (uploaded.json() as { ids: string[] }).ids[0];
      const opened = openSealed(sealedDocumentPath(vault(), id), oldLibraryKey);
      try { expect(opened.readAll()).toEqual(PDF); } finally { opened.close(); }
    } finally { oldLibraryKey.fill(0); }
  });

  it("follows a server that unlocks by itself", async () => {
    setRemembered(true, "admin");
    expect(await rotateDocumentsKey(PASSPHRASE, "admin")).not.toBeNull();
    forgetForRestart();
    expect(unlockAtStart()).toBe("unlocked");
    expect((await file((await titles())[0].id)).rawPayload.equals(PDF)).toBe(true);
  });
});

describe("a replacement that was interrupted", () => {
  /** A step after the database and the libraries, failing once. */
  function breakOnce(): () => void {
    let broken = false;
    return onDocumentsKeyRotation(() => {
      if (broken) return;
      broken = true;
      throw new Error("the power went");
    });
  }

  it("is finished by the next unlock, and shows a recovery key that works", async () => {
    const stop = breakOnce();
    await expect(rotateDocumentsKey(PASSPHRASE, "admin")).rejects.toThrow(/could not be replaced/);
    // Half done: the database is under the new key, the settings still say the old.
    expect(JSON.parse(settings())).toHaveProperty("pending");
    // The server goes on working until it is restarted.
    expect((await titles())).toHaveLength(1);

    forgetForRestart();
    const unlocked = await as("POST", `${URL}/unlock`, { passphrase: PASSPHRASE });
    expect(unlocked.statusCode).toBe(200);
    const shown = (unlocked.json() as { recoveryKey?: string }).recoveryKey;
    expect(shown).toMatch(/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
    expect(JSON.parse(settings())).not.toHaveProperty("pending");
    expect((await file((await titles())[0].id)).rawPayload.equals(PDF)).toBe(true);

    forgetForRestart();
    expect(await unlockDocuments({ recoveryKey: firstRecoveryKey })).toBe(false);
    expect(await unlockDocuments({ recoveryKey: shown! })).toBe(true);
    stop();
  });

  it("can be finished with the old recovery key too", async () => {
    const stop = breakOnce();
    await expect(rotateDocumentsKey(PASSPHRASE, "admin")).rejects.toThrow();
    forgetForRestart();
    // The passphrase is forgotten; the recovery key on paper is the old one.
    expect(await unlockDocuments({ recoveryKey: firstRecoveryKey })).toBe(true);
    expect((await file((await titles())[0].id)).rawPayload.equals(PDF)).toBe(true);
    expect(fs.existsSync(documentsDatabasePath())).toBe(true);
    stop();
  });
});
