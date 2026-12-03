// Moving a document between libraries (document/move.ts): how a paper that
// already exists gets encrypted. It stays the same document — id, title, tags,
// category, text — and the plain original leaves its folder only after the
// sealed copy has been read back and matched.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import multipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { forgetForRestart, lockDocuments, setUpEncryption, unlockDocuments } from "../src/modules/library/document/keys/lock.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { setDocumentEngine, type DocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { enqueueDocumentTextScans, processDocumentTextQueue } from "../src/modules/library/document/text/scanner.js";
import { registerTagRoutes } from "../src/modules/library/tags.js";
import { libraryMembersPlugin } from "../src/modules/library/shared/members.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const SECRET = "the deed to the house on Linden street";
const PDF = Buffer.concat([Buffer.from(`%PDF-1.7\n% ${SECRET}\n`, "latin1"), Buffer.alloc(150_000, 0x41), Buffer.from("\n%%EOF\n", "latin1")]);
const OTHER = Buffer.from("%PDF-1.7\n% an ordinary leaflet\n%%EOF\n", "latin1");
const COVER = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("first page picture"), Buffer.alloc(300, 3)]);

let root: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;
let vaultId: string;
const papers = () => path.join(root, "papers");
const vault = () => path.join(root, "vault");
const plain2 = () => path.join(root, "archive");

async function as(who: string, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
interface Doc { id: string; title: string; fileName: string; libraryId: string; encrypted: boolean; coverUrl: string | null; category: { name: string } | null; tags: string[] }
const catalog = async (q = "") => ((await as("admin", "POST", "/api/library/documents/catalog", { q, sort: "title" })).json() as { documents: Doc[] }).documents;
const move = async (who: string, ids: string[], libraryId: string) => {
  const res = await as(who, "POST", "/api/library/documents/move", { ids, libraryId });
  return { status: res.statusCode, ...(res.json() as { moved?: number; forbidden?: number; failed?: number; encrypted?: boolean; problem?: string; error?: string }) };
};
function everyFile(dir: string): { file: string; bytes: Buffer }[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? everyFile(full) : [{ file: full, bytes: fs.readFileSync(full) }];
  });
}
const holding = (dir: string, needle: string) => everyFile(dir).filter(({ bytes }) => bytes.includes(needle)).map(({ file }) => path.relative(root, file));
async function settle() {
  for (let i = 0; i < 50; i += 1) {
    await processDocumentScanQueue();
    await processDocumentTextQueue();
    const waiting = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued', 'running')").get() as { n: number };
    if (waiting.n === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const engine = (): DocumentEngine => ({
  status: async () => ({ available: true, version: "test", reason: null, pagesPerRequest: 4 }),
  ensure: async () => ({ pagesPerRequest: 4 }),
  read: async (bytes) => ({ pages: 1, results: [{ page: 1, source: "ocr", text: bytes.includes(Buffer.from(SECRET)) ? "Deed of sale for the house" : "A leaflet" }], thumbnail: COVER })
});

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-move-")));
  thumbs = path.join(root, "thumbs");
  for (const dir of [thumbs, papers(), vault(), plain2()]) fs.mkdirSync(dir);
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_library_keys", "document_sealed_covers", "document_sealed_files", "document_item_category", "jobs", "activity_logs", "taggables", "tags"]) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.encryption', 'documents.tray', 'documents.categories_seeded')").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  forgetForRestart();
  makeUser("admin", "admin");
  makeUser("mum");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  for (const [id, dir] of [["papers", papers()], ["archive", plain2()]] as const) {
    makeLibrary(id, { createdBy: "admin", type: "document" });
    db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = ?").run(dir, id);
    grant("user", "admin", id, "manager");
  }
  grant("user", "mum", "papers", "contributor");
  fs.writeFileSync(path.join(papers(), "House deed.pdf"), PDF);
  fs.writeFileSync(path.join(papers(), "Leaflet.pdf"), OTHER);

  setDocumentEngine(engine());
  booted = await bootApp({ plugins: [[multipart, { limits: { files: 1, fields: 10, fieldSize: 100 * 1024 } }], documentPlugin, libraryMembersPlugin], afterRegister: (instance) => registerTagRoutes(instance) });
  app = booted.app;
  await setUpEncryption("four unrelated plain words", "admin");
  const made = await as("admin", "POST", "/api/library/document-libraries", { name: "Vault", sourcePath: vault(), encrypted: true });
  vaultId = (made.json() as { library: { id: string } }).library.id;
  enqueueDocumentScan("papers");
  await settle();
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  forgetForRestart();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("moving a document into an encrypted library", () => {
  it("does not write a plain picture from OCR that finishes after the move", async () => {
    const deed = (await catalog()).find((doc) => doc.title === "House deed")!;
    const lateCover = Buffer.concat([COVER, Buffer.from("late plain picture")]);
    const original = engine();
    let moved = false;
    setDocumentEngine({ ...original, read: async (...args) => {
      const answer = await original.read(...args);
      if (args[0].includes(Buffer.from(SECRET))) {
        expect(await move("admin", [deed.id], vaultId)).toMatchObject({ moved: 1, failed: 0 });
        moved = true;
        return { ...answer, thumbnail: lateCover };
      }
      return answer;
    } });
    db.prepare("DELETE FROM item_model_scans WHERE item_id = ?").run(deed.id);
    enqueueDocumentTextScans(["papers"]);
    await settle();
    expect(moved).toBe(true);
    expect((await catalog()).find((doc) => doc.id === deed.id)).toMatchObject({ libraryId: vaultId, encrypted: true });
    expect(holding(thumbs, "late plain picture")).toEqual([]);
  });

  it("seals it, removes the plain original, and keeps everything known about it", async () => {
    const before = (await catalog()).find((doc) => doc.title === "House deed")!;
    const categoryId = (db.prepare("SELECT id FROM document_categories WHERE name = 'House'").get() as { id: string }).id;
    await as("admin", "PATCH", `/api/library/documents/${before.id}`, { title: "Deed, Linden street", documentDate: "2019-06-03", categoryId, tags: ["house", "legal"] });
    expect(holding(papers(), SECRET)).toHaveLength(1);
    expect(holding(thumbs, "first page picture")).toHaveLength(2);

    const moved = await move("admin", [before.id], vaultId);
    expect(moved).toEqual({ status: 200, moved: 1, failed: 0, forbidden: 0, encrypted: true });

    // Not a readable byte of it is left anywhere: its folder, the vault, the thumbnail store.
    expect(fs.existsSync(path.join(papers(), "House deed.pdf"))).toBe(false);
    expect(holding(root, SECRET)).toEqual([]);
    expect(holding(thumbs, "first page picture")).toHaveLength(1); // the leaflet's, untouched
    expect(fs.existsSync(path.join(papers(), "Leaflet.pdf"))).toBe(true);

    // The same document, in its new library.
    const after = (await catalog()).find((doc) => doc.id === before.id)!;
    expect(after).toMatchObject({ title: "Deed, Linden street", fileName: "House deed.pdf", libraryId: vaultId, encrypted: true, category: { name: "House" }, tags: ["house", "legal"] });
    expect((await catalog("deed of sale")).map((doc) => doc.id)).toEqual([before.id]);
    expect((await as("admin", "GET", `/api/library/documents/${before.id}/file`)).rawPayload.equals(PDF)).toBe(true);
    expect((await as("admin", "GET", after.coverUrl!)).rawPayload.equals(COVER)).toBe(true);
    // It was not read again: the text went with it.
    expect(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type = 'SCAN_DOCUMENT_TEXT' AND status = 'queued'").get()).toEqual({ n: 0 });
  });

  it("does not come back when the old library is scanned again", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    await move("admin", [deed.id], vaultId);
    enqueueDocumentScan("papers");
    await settle();
    const all = await catalog();
    expect(all.map((doc) => [doc.title, doc.libraryId]).sort()).toEqual([["House deed", vaultId], ["Leaflet", "papers"]]);
  });

  it("moves several at once and says how each went", async () => {
    const ids = (await catalog()).map((doc) => doc.id);
    expect(await move("admin", [...ids, "no-such-document"], vaultId)).toMatchObject({ moved: 2, failed: 1, forbidden: 0 });
    expect(everyFile(papers())).toEqual([]);
    expect((await catalog()).every((doc) => doc.encrypted)).toBe(true);
  });

  it("writes down that a document moved, and not what it was", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    await move("admin", [deed.id], vaultId);
    const logged = db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.moved'").all() as { detail: string }[];
    expect(logged).toEqual([{ detail: "Moved a document from a standard library to an encrypted one." }]);
    expect(JSON.stringify(logged)).not.toContain("deed");
  });
});

describe("who may move, and when", () => {
  it("needs the right to take it out of one library and to add to the other", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    // Mum may add to Papers but not delete from it, and cannot open the vault at all.
    expect((await move("mum", [deed.id], vaultId)).status).toBe(404);
    grant("user", "mum", vaultId, "contributor");
    expect(await move("mum", [deed.id], vaultId)).toMatchObject({ moved: 0, forbidden: 1 });
    expect(fs.existsSync(path.join(papers(), "House deed.pdf"))).toBe(true);
  });

  it("cannot move into a locked library, and leaves the document where it was", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    lockDocuments();
    expect((await move("admin", [deed.id], vaultId)).status).toBe(404);
    expect(fs.readFileSync(path.join(papers(), "House deed.pdf")).equals(PDF)).toBe(true);
    // Locked, nothing of Documents is listed; unlocked again, it is where it was.
    expect(await catalog()).toEqual([]);
    expect(await unlockDocuments({ passphrase: "four unrelated plain words" })).toBe(true);
    expect((await catalog()).find((doc) => doc.id === deed.id)).toMatchObject({ libraryId: "papers", encrypted: false });
    expect(everyFile(vault()).map(({ file }) => path.basename(file))).toEqual(["isputnik-keys.json"]);
  });

  it("leaves everything as it was when the copy cannot be written", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    // The vault's folder is gone: nothing can be sealed into it.
    fs.rmSync(vault(), { recursive: true, force: true });
    const res = await move("admin", [deed.id], vaultId);
    expect(res).toMatchObject({ moved: 0, failed: 1 });
    expect(res.problem).toBeTruthy();
    expect(fs.readFileSync(path.join(papers(), "House deed.pdf")).equals(PDF)).toBe(true);
    expect((await catalog()).find((doc) => doc.id === deed.id)).toMatchObject({ libraryId: "papers" });
  });
});

describe("the other directions", () => {
  it("moves a document out of an encrypted library as a plain file, picture and all", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    await move("admin", [deed.id], vaultId);
    expect(await move("admin", [deed.id], "archive")).toMatchObject({ moved: 1, encrypted: false });

    expect(fs.readFileSync(path.join(plain2(), "House deed.pdf")).equals(PDF)).toBe(true);
    expect(everyFile(vault()).map(({ file }) => path.basename(file))).toEqual(["isputnik-keys.json"]);
    const after = (await catalog()).find((doc) => doc.id === deed.id)!;
    expect(after).toMatchObject({ libraryId: "archive", encrypted: false });
    expect(after.coverUrl).toMatch(/^\/api\/library\/covers\/archive\//);
    expect((await as("admin", "GET", `/api/library/documents/${deed.id}/file`)).rawPayload.equals(PDF)).toBe(true);
    // A scan of the library it now lives in finds the same document, not a new one.
    enqueueDocumentScan("archive");
    await settle();
    expect((await catalog()).filter((doc) => doc.title === "House deed")).toHaveLength(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM item_model_scans WHERE item_id = ? AND status = 'ok'").get(deed.id)).toEqual({ n: 1 });
  });

  it("moves between two ordinary libraries, giving way to a name already taken", async () => {
    fs.writeFileSync(path.join(plain2(), "Leaflet.pdf"), Buffer.from("%PDF-1.7\n% another leaflet\n%%EOF\n", "latin1"));
    const [leaflet] = (await catalog()).filter((doc) => doc.title === "Leaflet");
    expect(await move("admin", [leaflet.id], "archive")).toMatchObject({ moved: 1, encrypted: false });
    expect(fs.readFileSync(path.join(plain2(), "Leaflet (2).pdf")).equals(OTHER)).toBe(true);
    expect(fs.existsSync(path.join(papers(), "Leaflet.pdf"))).toBe(false);
  });

  it("says so when asked to move a document to where it already is", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    expect(await move("admin", [deed.id], "papers")).toMatchObject({ moved: 0, failed: 0, forbidden: 0 });
  });
});

describe("deleting a document", () => {
  const remove = async (who: string, ids: string[]) => {
    const res = await as(who, "POST", "/api/library/documents/delete", { ids });
    return { status: res.statusCode, ...(res.json() as { deleted?: number; forbidden?: number; failed?: number }) };
  };

  it("removes the file, the picture, the text and every row, in an ordinary library", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    expect(await remove("admin", [deed.id])).toMatchObject({ status: 200, deleted: 1, forbidden: 0, failed: 0 });
    expect(fs.existsSync(path.join(papers(), "House deed.pdf"))).toBe(false);
    expect(holding(root, SECRET)).toEqual([]);
    expect(holding(thumbs, "first page picture")).toHaveLength(1); // the leaflet's
    expect(db.prepare("SELECT COUNT(*) AS n FROM library_items WHERE id = ?").get(deed.id)).toEqual({ n: 0 });
    for (const table of ["document_items", "document_pages", "document_text", "document_tags", "document_item_category"]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE item_id = ?`).get(deed.id)).toEqual({ n: 0 });
    }
    expect((await catalog("deed of sale"))).toEqual([]);
    // It does not come back with the next scan: its file is gone.
    enqueueDocumentScan("papers");
    await settle();
    expect((await catalog()).map((doc) => doc.title)).toEqual(["Leaflet"]);
  });

  it("removes the sealed file and its picture, in an encrypted library", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    await move("admin", [deed.id], vaultId);
    expect(everyFile(vault()).length).toBeGreaterThan(1);
    expect(await remove("admin", [deed.id])).toMatchObject({ deleted: 1 });
    expect(everyFile(vault()).map(({ file }) => path.basename(file))).toEqual(["isputnik-keys.json"]);
    expect((await catalog()).map((doc) => doc.title)).toEqual(["Leaflet"]);
  });

  it("needs the right to delete in the library, and says how each went", async () => {
    const ids = (await catalog()).map((doc) => doc.id);
    // Mum may add to Papers and edit, but not delete.
    expect(await remove("mum", ids)).toMatchObject({ deleted: 0, forbidden: 2 });
    expect(await remove("admin", [...ids, "no-such-document"])).toMatchObject({ deleted: 2, failed: 1 });
    expect(everyFile(papers())).toEqual([]);
  });

  it("writes down that a document was deleted, and not what it was", async () => {
    const [deed] = (await catalog()).filter((doc) => doc.title === "House deed");
    await remove("admin", [deed.id]);
    const logged = db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.deleted_document'").all();
    expect(logged).toEqual([{ detail: "Deleted a document and its file." }]);
  });
});

describe("an administrator and a library that is not theirs", () => {
  it("cannot add themselves to it, and is written down when they open it another way", async () => {
    makeUser("dad");
    fs.mkdirSync(path.join(root, "dads"));
    makeLibrary("dads", { createdBy: "dad", type: "document" });
    db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home', owner_id = 'dad', owner_type = 'user' WHERE id = 'dads'").run(path.join(root, "dads"));
    db.prepare("DELETE FROM assignments WHERE object_type = 'library' AND object_id = 'dads'").run();
    grant("user", "dad", "dads", "manager");

    // No role, so no member list to add themselves to.
    expect((await as("admin", "POST", "/api/library/libraries/dads/members", { subjectType: "user", subjectId: "admin", role: "manager" })).statusCode).toBe(403);
    expect((await as("admin", "GET", "/api/library/document-libraries")).json()).toMatchObject({ libraries: expect.not.arrayContaining([expect.objectContaining({ id: "dads" })]) });

    // Making it public is theirs to do — and is never silent.
    expect((await as("admin", "PATCH", "/api/library/document-libraries/dads", { name: "Dads papers", visibility: "public" })).statusCode).toBe(200);
    const logged = db.prepare("SELECT actor_user_id, target_id FROM activity_logs WHERE event = 'library.document.access_taken'").all();
    expect(logged).toEqual([{ actor_user_id: "admin", target_id: "dads" }]);
    // A change to a library they could already open is not that event.
    expect((await as("admin", "PATCH", "/api/library/document-libraries/papers", { name: "Family papers" })).statusCode).toBe(200);
    expect(db.prepare("SELECT COUNT(*) AS n FROM activity_logs WHERE event = 'library.document.access_taken'").get()).toEqual({ n: 1 });
  });

  it("is written down when they open it that way while documents are locked", async () => {
    makeUser("dad");
    fs.mkdirSync(path.join(root, "dads"));
    makeLibrary("dads", { createdBy: "dad", type: "document" });
    db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home', owner_id = 'dad', owner_type = 'user' WHERE id = 'dads'").run(path.join(root, "dads"));
    db.prepare("DELETE FROM assignments WHERE object_type = 'library' AND object_id = 'dads'").run();
    grant("user", "dad", "dads", "manager");

    // Locked, nobody has a role on a document library; the check that decides
    // whether to write it down must not be fooled by that.
    lockDocuments();
    expect((await as("admin", "PATCH", "/api/library/document-libraries/dads", { name: "Dads papers", visibility: "public" })).statusCode).toBe(200);
    expect(db.prepare("SELECT actor_user_id, target_id FROM activity_logs WHERE event = 'library.document.access_taken'").all())
      .toEqual([{ actor_user_id: "admin", target_id: "dads" }]);
    // A change to a library they could already open is not that event, locked or not.
    expect((await as("admin", "PATCH", "/api/library/document-libraries/papers", { name: "Family papers" })).statusCode).toBe(200);
    expect(db.prepare("SELECT COUNT(*) AS n FROM activity_logs WHERE event = 'library.document.access_taken'").get()).toEqual({ n: 1 });
  });
});
