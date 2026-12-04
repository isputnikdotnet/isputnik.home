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
import { enqueueLibraryMove, processLibraryMoveQueue } from "../src/modules/library/document/move-library.js";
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
/** Run the document queues until no job waits. Another runner (the job worker)
 *  may hold a queue meanwhile, so this waits on a clock, not a count of rounds,
 *  and says so when the jobs never finish: giving up quietly let a test go on
 *  mid-scan under a loaded full run. */
async function settle(deadlineMs = 10_000) {
  const until = Date.now() + deadlineMs;
  for (;;) {
    await processDocumentScanQueue();
    await processDocumentTextQueue();
    const waiting = db.prepare("SELECT type, status, error FROM jobs WHERE status IN ('pending', 'running')").all() as { type: string; status: string; error: string | null }[];
    if (waiting.length === 0) return;
    if (Date.now() > until) throw new Error(`Document jobs never settled: ${JSON.stringify(waiting)}`);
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

describe("deleting a document: the recycle bin, and for good", () => {
  type Answer = { status: number; binned?: number; deleted?: number; restored?: number; forbidden?: number; failed?: number; protected?: number };
  const post = async (who: string, url: string, body: unknown): Promise<Answer> => {
    const res = await as(who, "POST", url, body);
    return { status: res.statusCode, ...(res.json() as object) };
  };
  const remove = (who: string, ids: string[]) => post(who, "/api/library/documents/delete", { ids });
  const purge = (who: string, ids: string[]) => post(who, "/api/library/documents/bin/purge", { ids });
  const restore = (who: string, ids: string[]) => post(who, "/api/library/documents/bin/restore", { ids });
  const bin = async (who: string) => ((await as(who, "GET", "/api/library/documents/bin")).json() as { documents: { id: string; title: string; fileName: string; purgeAfter: string; binnedBy: string | null }[]; days: number });
  const deed = async () => (await catalog()).find((doc) => doc.title === "House deed")!;

  it("puts it in the bin: out of every list, its file in the library's hidden bin folder", async () => {
    const { id } = await deed();
    expect(await remove("admin", [id])).toMatchObject({ status: 200, binned: 1, forbidden: 0, failed: 0 });
    expect(fs.existsSync(path.join(papers(), "House deed.pdf"))).toBe(false);
    expect(fs.existsSync(path.join(papers(), ".isputnik-bin", id, "House deed.pdf"))).toBe(true);
    expect((await catalog()).map((doc) => doc.title)).toEqual(["Leaflet"]);
    expect(await catalog("deed of sale")).toEqual([]);
    const binned = await bin("admin");
    expect(binned.days).toBe(30);
    expect(binned.documents).toEqual([expect.objectContaining({ id, title: "House deed", fileName: "House deed.pdf" })]);
    const days = (Date.parse(binned.documents[0].purgeAfter) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    // A scan does not find it again: the bin folder is not looked in.
    enqueueDocumentScan("papers");
    await settle();
    expect((await catalog()).map((doc) => doc.title)).toEqual(["Leaflet"]);
  });

  it("comes back whole on Restore, where it was", async () => {
    const { id } = await deed();
    await remove("admin", [id]);
    expect(await restore("admin", [id])).toMatchObject({ restored: 1, failed: 0 });
    expect(fs.existsSync(path.join(papers(), "House deed.pdf"))).toBe(true);
    expect(fs.existsSync(path.join(papers(), ".isputnik-bin", id))).toBe(false);
    expect((await catalog()).map((doc) => doc.title)).toEqual(["House deed", "Leaflet"]);
    expect((await catalog("deed of sale")).map((doc) => doc.id)).toEqual([id]);
    expect((await bin("admin")).documents).toEqual([]);
  });

  it("comes back under a new name when something else has taken its place", async () => {
    const { id } = await deed();
    await remove("admin", [id]);
    fs.writeFileSync(path.join(papers(), "House deed.pdf"), OTHER);
    await restore("admin", [id]);
    expect(fs.readdirSync(papers()).filter((name) => name.endsWith(".pdf")).sort()).toEqual(["House deed (2).pdf", "House deed.pdf", "Leaflet.pdf"]);
    expect(fs.readFileSync(path.join(papers(), "House deed (2).pdf")).equals(PDF)).toBe(true);
  });

  it("is deleted for good from the bin: file, picture, text and every row, in an ordinary library", async () => {
    const { id } = await deed();
    await remove("admin", [id]);
    expect(await purge("admin", [id])).toMatchObject({ status: 200, deleted: 1, failed: 0 });
    expect(everyFile(papers()).map(({ file }) => path.relative(papers(), file))).toEqual(["Leaflet.pdf"]);
    expect(holding(root, SECRET)).toEqual([]);
    expect(holding(thumbs, "first page picture")).toHaveLength(1); // the leaflet's
    expect(db.prepare("SELECT COUNT(*) AS n FROM library_items WHERE id = ?").get(id)).toEqual({ n: 0 });
    for (const table of ["document_items", "document_pages", "document_text", "document_tags", "document_item_category", "document_bin"]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE item_id = ?`).get(id)).toEqual({ n: 0 });
    }
    expect((await bin("admin")).documents).toEqual([]);
  });

  it("keeps an encrypted library's sealed file where it is, and removes it for good", async () => {
    const { id } = await deed();
    await move("admin", [id], vaultId);
    const sealed = everyFile(vault()).map(({ file }) => file).sort();
    expect(await remove("admin", [id])).toMatchObject({ binned: 1 });
    // Nothing moved and nothing plain was written: the bin is a row, here.
    expect(everyFile(vault()).map(({ file }) => file).sort()).toEqual(sealed);
    expect(holding(root, SECRET)).toEqual([]);
    expect((await catalog()).map((doc) => doc.title)).toEqual(["Leaflet"]);
    await purge("admin", [id]);
    expect(everyFile(vault()).map(({ file }) => path.basename(file))).toEqual(["isputnik-keys.json"]);
  });

  it("needs the right to delete in the library, for the bin as for good", async () => {
    const ids = (await catalog()).map((doc) => doc.id);
    // Mum may add to Papers and edit, but not delete.
    expect(await remove("mum", ids)).toMatchObject({ binned: 0, forbidden: 2 });
    expect(await remove("admin", [...ids, "no-such-document"])).toMatchObject({ binned: 2, failed: 1 });
    // Nor does she see the bin, restore from it, or empty it.
    expect((await bin("mum")).documents).toEqual([]);
    expect(await restore("mum", ids)).toMatchObject({ restored: 0, failed: 2 });
    expect(await purge("mum", ids)).toMatchObject({ deleted: 0, failed: 2 });
    expect((await bin("admin")).documents).toHaveLength(2);
  });

  it("writes down that a document went to the bin and was deleted, and not what it was", async () => {
    const { id } = await deed();
    await remove("admin", [id]);
    await purge("admin", [id]);
    const logged = db.prepare("SELECT event, detail FROM activity_logs WHERE event IN ('library.document.binned', 'library.document.deleted_document') ORDER BY created_at").all();
    expect(logged).toEqual([
      { event: "library.document.binned", detail: "Moved a document to the recycle bin." },
      { event: "library.document.deleted_document", detail: "Deleted a document from the recycle bin for good." }
    ]);
  });

  it("refuses a protected document, and a library that holds one; moving it is fine", async () => {
    const { id } = await deed();
    expect((await as("mum", "POST", `/api/library/documents/${id}/protect`, { protected: true })).statusCode).toBe(403);
    const res = await as("admin", "POST", `/api/library/documents/${id}/protect`, { protected: true });
    expect((res.json() as { document: { protected: boolean } }).document.protected).toBe(true);
    expect(await remove("admin", [id])).toMatchObject({ binned: 0, protected: 1 });
    expect(fs.existsSync(path.join(papers(), "House deed.pdf"))).toBe(true);
    const deleting = await app.inject({ method: "DELETE", url: "/api/library/document-libraries/papers", remoteAddress: HOME, headers: (await booted.session("admin")).headers });
    expect(deleting.statusCode).toBe(409);
    expect(await move("admin", [id], vaultId)).toMatchObject({ moved: 1 });
    await as("admin", "POST", `/api/library/documents/${id}/protect`, { protected: false });
    expect(await remove("admin", [id])).toMatchObject({ binned: 1 });
  });

  it("purges what has outlived its time, and keeps it forgotten after a backup brings it back", async () => {
    const { purgeExpiredBin, forgetPurged } = await import("../src/modules/library/document/bin.js");
    const { id } = await deed();
    await remove("admin", [id]);
    expect(purgeExpiredBin(new Date(Date.now() + 29 * 86_400_000))).toBe(0);
    expect(purgeExpiredBin(new Date(Date.now() + 31 * 86_400_000))).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM library_items WHERE id = ?").get(id)).toEqual({ n: 0 });
    // A restored backup brings the rows back (the file stays gone)…
    db.prepare("INSERT INTO library_items (id, library_id, type, folder_path, status) VALUES (?, 'papers', 'document', ?, 'ready')").run(id, id);
    db.prepare("INSERT INTO document_items (item_id, relative_path, title, format) VALUES (?, 'House deed.pdf', 'House deed', 'pdf')").run(id);
    // …and they are forgotten again.
    expect(forgetPurged()).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_items WHERE item_id = ?").get(id)).toEqual({ n: 0 });
  });

  it("brings back a document a retention rule binned as kept forever, so the rule does not bin it again", async () => {
    const { binDocument } = await import("../src/modules/library/document/bin.js");
    const { id } = await deed();
    binDocument(id, null, "retention");
    expect((await bin("admin")).documents[0]).toMatchObject({ id, binnedBy: null });
    await restore("admin", [id]);
    expect(db.prepare("SELECT retention FROM document_lifecycle WHERE item_id = ?").get(id)).toEqual({ retention: "keep" });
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

describe("moving a whole library", () => {
  it("moves every document as a task, leaving the recycle bin's behind", async () => {
    const [deed, leaflet] = await catalog();
    // One document in the recycle bin stays with the bin of its library.
    expect((await as("admin", "POST", "/api/library/documents/delete", { ids: [leaflet.id] })).statusCode).toBe(200);
    expect((await as("mum", "POST", "/api/library/document-libraries/papers/move-all", { libraryId: vaultId })).statusCode).toBe(403);
    expect((await as("admin", "POST", "/api/library/document-libraries/papers/move-all", { libraryId: "papers" })).statusCode).toBe(400);

    // A move of either library waits for one already queued.
    const queued = enqueueLibraryMove("archive", vaultId, "admin");
    expect((await as("admin", "POST", "/api/library/document-libraries/papers/move-all", { libraryId: vaultId })).statusCode).toBe(409);
    db.prepare("DELETE FROM jobs WHERE id = ?").run(queued);

    const started = await as("admin", "POST", "/api/library/document-libraries/papers/move-all", { libraryId: vaultId });
    expect(started.statusCode, started.body).toBe(202);
    const jobId = (started.json() as { job: { id: string } }).job.id;
    for (let i = 0; i < 100; i += 1) {
      await processLibraryMoveQueue();
      const job = db.prepare("SELECT status FROM jobs WHERE id = ?").get(jobId) as { status: string };
      if (job.status === "completed" || job.status === "failed") break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const job = db.prepare("SELECT status, payload FROM jobs WHERE id = ?").get(jobId) as { status: string; payload: string };
    expect(job.status).toBe("completed");
    expect((JSON.parse(job.payload) as { result: unknown }).result).toEqual({ moved: 1, failed: 0, leftBehind: 0, inBin: 1, stoppedLocked: false });
    expect(db.prepare("SELECT library_id FROM library_items WHERE id = ?").get(deed.id)).toEqual({ library_id: vaultId });
    expect(db.prepare("SELECT library_id FROM library_items WHERE id = ?").get(leaflet.id)).toEqual({ library_id: "papers" });
    // The plain original is gone; the log says how many, and between which kinds.
    expect(holding(papers(), SECRET)).toEqual([]);
    const detail = (db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.library_moved'").get() as { detail: string }).detail;
    expect(detail).toBe("Moved 1 document from a standard library to an encrypted one.");
  });

  it("is refused while documents are locked", async () => {
    lockDocuments();
    expect((await as("admin", "POST", "/api/library/document-libraries/papers/move-all", { libraryId: "archive" })).statusCode).toBe(423);
  });
});
