// A document library for a member, in one step: a fresh folder, private, the
// member its owner, home network only, and encrypted when asked. The
// administrator who makes it gets no role on it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { forgetForRestart, lockDocuments, setUpEncryption } from "../src/modules/library/document/keys/lock.js";
import { cleanRelativeFolder } from "../src/modules/library/document/member-library.js";
import { setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { NoDocumentEngineError } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const PASSPHRASE = "correct horse battery staple, twice";

let root: string;
let booted: BootedApp;
let app: FastifyInstance;

async function as(who: string, method: "GET" | "POST", url: string, payload?: unknown) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
const make = (body: Record<string, unknown>) => as("admin", "POST", "/api/library/document-libraries/for-member", { storageRootId: "root1", ...body });
const listed = async (who: string) =>
  ((await as(who, "GET", "/api/library/document-libraries")).json() as { libraries: { id: string; name: string; canUpload?: boolean; encrypted?: boolean }[] }).libraries;

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-member-")));
  resetDb();
  for (const table of ["document_items", "document_library_keys", "jobs", "activity_logs"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.encryption', 'documents.member_library_place', 'documents.categories_seeded')").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  forgetForRestart();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("UPDATE users SET display_name = 'Mum' WHERE id = 'mum'").run();
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(path.join(root, ".thumbs"));
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  setDocumentEngine({
    status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
    ensure: async () => { throw new NoDocumentEngineError("none"); },
    read: async () => { throw new Error("not in this test"); }
  });
  booted = await bootApp({ plugins: [documentPlugin] });
  app = booted.app;
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  forgetForRestart();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("a document library for a member", () => {
  it("is private, the member's, in a new folder, and the admin gets no role on it", async () => {
    const made = await make({ userId: "mum", folder: "Documents/People", encrypted: false });
    expect(made.statusCode, made.body).toBe(201);
    const library = made.json().library as { id: string; name: string; folder: string };
    expect(library.name).toBe("Mum's papers");
    expect(library.folder).toBe(path.join(root, "Documents", "People", "Mum"));
    expect(fs.statSync(library.folder).isDirectory()).toBe(true);
    const row = db.prepare("SELECT owner_id, owner_type, network_rule FROM libraries WHERE id = ?").get(library.id);
    expect(row).toEqual({ owner_id: "mum", owner_type: "user", network_rule: "home" });

    expect((await listed("mum")).find((entry) => entry.id === library.id)?.canUpload).toBe(true);
    expect((await listed("dad")).some((entry) => entry.id === library.id)).toBe(false);
    expect((await listed("admin")).some((entry) => entry.id === library.id)).toBe(false);

    // A second one for the same member gets a folder of its own.
    const again = (await make({ userId: "mum", name: "Mum's medical", folder: "Documents/People", encrypted: false })).json().library as { folder: string };
    expect(again.folder).toBe(path.join(root, "Documents", "People", "Mum (2)"));
    // The log names neither the member's papers nor the library.
    const detail = (db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.member_library_created'").get() as { detail: string }).detail;
    expect(detail).toBe("Made a standard private document library for a member.");
  });

  it("is encrypted when asked, which needs documents unlocked", async () => {
    expect((await make({ userId: "mum", encrypted: true })).json().code).toBe("documents.locked");
    // Nothing was made on the way to that refusal.
    expect(fs.existsSync(path.join(root, "Documents"))).toBe(false);
    await setUpEncryption(PASSPHRASE, "admin");
    const made = await make({ userId: "mum", encrypted: true });
    expect(made.statusCode).toBe(201);
    const id = (made.json().library as { id: string }).id;
    expect(db.prepare("SELECT 1 FROM document_library_keys WHERE library_id = ?").get(id)).toBeTruthy();
    expect((await listed("mum")).find((entry) => entry.id === id)?.encrypted).toBe(true);
    lockDocuments();
    expect((await make({ userId: "dad", encrypted: true })).statusCode).toBe(409);
  });

  it("starts the window where the last one was made", async () => {
    expect((await as("admin", "GET", "/api/library/document-libraries/for-member")).json().place).toEqual({ storageRootId: null, folder: "Documents" });
    await make({ userId: "mum", folder: "Family/Papers", encrypted: false });
    expect((await as("admin", "GET", "/api/library/document-libraries/for-member")).json().place).toEqual({ storageRootId: "root1", folder: "Family/Papers" });
  });

  it("refuses what is not a member, a container or a folder inside it", async () => {
    expect((await make({ userId: "nobody", encrypted: false })).statusCode).toBe(404);
    expect((await make({ userId: "mum", storageRootId: "gone", encrypted: false })).statusCode).toBe(404);
    expect((await make({ userId: "mum", folder: "../outside", encrypted: false })).statusCode).toBe(400);
    expect(cleanRelativeFolder("C:/Windows")).toBeNull();
    expect(cleanRelativeFolder(".hidden/x")).toBeNull();
    expect(cleanRelativeFolder("")).toEqual([]);
    expect((await as("mum", "POST", "/api/library/document-libraries/for-member", { userId: "mum", storageRootId: "root1", encrypted: false })).statusCode).toBe(403);
  });
});
