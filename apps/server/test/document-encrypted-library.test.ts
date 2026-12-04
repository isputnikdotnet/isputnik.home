// An encrypted document library, phase E2 (docs/documents-plan.md, 2.3): the
// app stores the files itself, sealed. The rule this file owns: NO PLAIN BYTE of
// such a library is on disk — not in its folder, not in the thumbnail store —
// while everything a reader does (open, page, download, read text) still works,
// and stops the moment documents are locked.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import multipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { changePassphrase, forgetForRestart, lockDocuments, setUpEncryption, unlockDocuments } from "../src/modules/library/document/keys/lock.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { setHeicConverter } from "../src/modules/library/shared/heic.js";
import { KEY_FILE } from "../src/modules/library/document/sealed/library.js";
import { SealWriter } from "../src/modules/library/document/sealed/format.js";
import * as uploads from "../src/modules/uploads/index.js";
import { sealedTransfersOpen } from "../src/modules/library/document/send.js";
import { setDocumentEngine, type DocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { enqueueDocumentTextScans, processDocumentTextQueue } from "../src/modules/library/document/text/scanner.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { multipart as body, type Part } from "./helpers/multipart.js";
import { grant, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const PASSPHRASE = "four unrelated plain words";
const SECRET = "the deed to the house on Linden street";
// A PDF large enough to span many chunks, with a sentence that must never be found on disk.
const PDF = Buffer.concat([Buffer.from(`%PDF-1.7\n% ${SECRET}\n`, "latin1"), Buffer.alloc(300_000, 0x41), Buffer.from("\n%%EOF\n", "latin1")]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("a picture of a receipt"), Buffer.alloc(2000, 2)]);
const COVER = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("first page picture"), Buffer.alloc(500, 3)]);
const WORDS = "Vehicle registration certificate";

let root: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;
let libraryId: string;
const vault = () => path.join(root, "vault");
const drop = () => path.join(root, "scanner");

async function as(who: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, headers: Record<string, string> = {}) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: HOME, headers: { ...session.headers, ...headers }, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
async function upload(who: string, parts: Part[], library = libraryId) {
  const session = await booted.session(who);
  const form = body(parts);
  return app.inject({ method: "POST", url: `/api/library/document-libraries/${library}/upload`, remoteAddress: HOME, headers: { ...session.headers, ...form.headers }, payload: form.payload });
}
interface Doc { id: string; title: string; fileName: string; encrypted: boolean; coverUrl: string | null; sizeBytes: number; pageCount: number | null }
const catalog = async (who = "mum", q = "") => (await as(who, "POST", "/api/library/documents/catalog", { q, sort: "title" })).json() as { total: number; documents: Doc[]; locked: boolean };

/** A document's own sealed file, as against the picture of its first page. */
const isDocumentFile = (name: string) => name.endsWith(".isdoc") && !name.endsWith(".cover.isdoc");

/** Every file under a folder, with its bytes. */
function everyFile(dir: string): { file: string; bytes: Buffer }[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? everyFile(full) : [{ file: full, bytes: fs.readFileSync(full) }];
  });
}
/** The files anywhere on disk that hold any of these plain strings. */
function plainOnDisk(...needles: (string | Buffer)[]): string[] {
  return [...everyFile(vault()), ...everyFile(thumbs)]
    .filter(({ bytes }) => needles.some((needle) => bytes.includes(needle)))
    .map(({ file }) => path.relative(root, file));
}
async function readEverything() {
  for (let i = 0; i < 50; i += 1) {
    await processDocumentTextQueue();
    const waiting = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type = 'SCAN_DOCUMENT_TEXT' AND status IN ('pending', 'running')").get() as { n: number };
    if (waiting.n === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const engine = (): DocumentEngine => ({
  status: async () => ({ available: true, version: "test", reason: null, pagesPerRequest: 4 }),
  ensure: async () => ({ pagesPerRequest: 4 }),
  read: async (bytes) => ({
    pages: 1,
    // The engine was given the DOCUMENT, not ciphertext.
    results: [{ page: 1, source: "ocr", text: bytes.includes(Buffer.from(SECRET)) || bytes.subarray(0, 4).equals(PNG.subarray(0, 4)) ? WORDS : "ciphertext was sent" }],
    thumbnail: COVER
  })
});

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-vault-")));
  thumbs = path.join(root, "thumbs");
  fs.mkdirSync(thumbs);
  fs.mkdirSync(vault());
  fs.mkdirSync(drop());
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_library_keys", "document_sealed_covers", "document_sealed_files", "jobs", "activity_logs"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.encryption', 'documents.tray', 'documents.categories_seeded')").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  forgetForRestart();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  setDocumentEngine(engine());
  booted = await bootApp({ plugins: [[multipart, { limits: { files: 1, fields: 10, fieldSize: 100 * 1024 } }], documentPlugin] });
  app = booted.app;

  await setUpEncryption(PASSPHRASE, "admin");
  const made = await as("admin", "POST", "/api/library/document-libraries", { name: "Vault", sourcePath: vault(), encrypted: true });
  expect(made.statusCode).toBe(201);
  libraryId = (made.json() as { library: { id: string } }).library.id;
  grant("user", "mum", libraryId, "contributor");
});

afterEach(async () => {
  setHeicConverter(null);
  setDocumentEngine(null);
  await app.close();
  forgetForRestart();
  fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("making an encrypted library", () => {
  it("needs documents unlocked and an empty folder", async () => {
    fs.mkdirSync(path.join(root, "second"));
    fs.mkdirSync(path.join(root, "used"));
    fs.writeFileSync(path.join(root, "used", "old.pdf"), PDF);
    const notEmpty = await as("admin", "POST", "/api/library/document-libraries", { name: "Second", sourcePath: path.join(root, "used"), encrypted: true });
    expect(notEmpty.statusCode).toBe(422);
    expect(notEmpty.json().code).toBe("documents.folder_not_empty");

    lockDocuments();
    const locked = await as("admin", "POST", "/api/library/document-libraries", { name: "Second", sourcePath: path.join(root, "second"), encrypted: true });
    expect(locked.statusCode).toBe(409);
    expect(db.prepare("SELECT COUNT(*) AS n FROM libraries WHERE name = 'Second'").get()).toEqual({ n: 0 });
  });

  it("leaves the wrapped keys in the folder, and nothing that opens them", async () => {
    const keyFile = JSON.parse(fs.readFileSync(path.join(vault(), KEY_FILE), "utf8")) as { libraryId: string; libraryKey: string; documentsKey: { passphrase: { wrapped: string }; recovery: { wrapped: string } } };
    expect(keyFile.libraryId).toBe(libraryId);
    expect(keyFile.documentsKey.passphrase.wrapped).toBeTruthy();
    expect(keyFile.documentsKey.recovery.wrapped).toBeTruthy();
    expect(JSON.stringify(keyFile)).not.toContain(PASSPHRASE);
    expect(JSON.stringify(keyFile)).not.toContain("remembered");
  });

  it("writes the folder's copy again when the passphrase changes", async () => {
    const before = fs.readFileSync(path.join(vault(), KEY_FILE), "utf8");
    expect(await changePassphrase({ passphrase: PASSPHRASE }, "another set of plain words", "admin")).toBe(true);
    const after = fs.readFileSync(path.join(vault(), KEY_FILE), "utf8");
    expect(after).not.toBe(before);
    expect(JSON.parse(after).libraryKey).toBe(JSON.parse(before).libraryKey);
  });

  it("says which libraries are encrypted", async () => {
    const list = (await as("mum", "GET", "/api/library/document-libraries")).json() as { libraries: { id: string; encrypted: boolean; locked: boolean }[] };
    expect(list.libraries).toEqual([expect.objectContaining({ id: libraryId, encrypted: true, locked: false })]);
  });
});

describe("no plain byte on disk", () => {
  it("seals an upload as it arrives, and gives the document back whole", async () => {
    const res = await upload("mum", [{ filename: "Deed.pdf", data: PDF }, { filename: "receipt.png", data: PNG }]);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ uploaded: 2 });

    expect(plainOnDisk(SECRET, "%PDF", "a picture of a receipt", "Deed", "receipt")).toEqual([]);
    // Two sealed files and the key file; the staging folder holds nothing.
    const files = everyFile(vault()).map(({ file }) => path.basename(file));
    expect(files.filter(isDocumentFile)).toHaveLength(2);
    expect(files.filter((name) => !name.endsWith(".isdoc"))).toEqual([KEY_FILE]);

    const { documents } = await catalog();
    expect(documents.map((doc) => [doc.title, doc.fileName, doc.encrypted, doc.sizeBytes])).toEqual([
      ["Deed", "Deed.pdf", true, PDF.length], ["receipt", "receipt.png", true, PNG.length]
    ]);
    await readEverything();
    const file = await as("mum", "GET", `/api/library/documents/${documents[0].id}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    expect(file.headers["cache-control"]).toBe("private, no-store");
    expect(file.rawPayload.equals(PDF)).toBe(true);
  });

  it("answers a range by its chunks", async () => {
    await upload("mum", [{ filename: "Deed.pdf", data: PDF }]);
    const [doc] = (await catalog()).documents;
    const part = await as("mum", "GET", `/api/library/documents/${doc.id}/file`, undefined, { range: "bytes=65530-200000" });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toBe(`bytes 65530-200000/${PDF.length}`);
    expect(part.rawPayload.equals(PDF.subarray(65530, 200001))).toBe(true);
    const tail = await as("mum", "GET", `/api/library/documents/${doc.id}/file`, undefined, { range: `bytes=${PDF.length - 7}-${PDF.length - 1}` });
    expect(tail.rawPayload.toString("latin1")).toBe("\n%%EOF\n");
  });

  it("refuses a file that is not what its name says, and keeps none of the batch", async () => {
    const res = await upload("mum", [{ filename: "Deed.pdf", data: PDF }, { filename: "fake.pdf", data: "<html>not a pdf</html>" }]);
    expect(res.statusCode).toBe(415);
    expect(res.json().code).toBe("document.content_mismatch");
    expect(everyFile(vault()).map(({ file }) => path.basename(file))).toEqual([KEY_FILE]);
    expect((await catalog()).total).toBe(0);
  });

  it("gives two papers of the same name a place each", async () => {
    await upload("mum", [{ filename: "scan.pdf", data: PDF }]);
    await upload("mum", [{ filename: "scan.pdf", data: PDF }]);
    expect((await catalog()).documents.map((doc) => doc.fileName)).toEqual(["scan.pdf", "scan (2).pdf"]);
  });

  it("reads the text from the document itself and seals the page picture too", async () => {
    await upload("mum", [{ filename: "Deed.pdf", data: PDF }]);
    await readEverything();

    const [doc] = (await catalog("mum", "registration")).documents;
    expect(doc).toMatchObject({ title: "Deed", pageCount: 1 });
    expect(doc.coverUrl).toMatch(new RegExp(`^/api/library/documents/${doc.id}/cover`));
    const cover = await as("mum", "GET", doc.coverUrl!);
    expect(cover.statusCode).toBe(200);
    expect(cover.rawPayload.equals(COVER)).toBe(true);

    // The picture is in the library's folder, sealed; the thumbnail store has nothing of it.
    expect(everyFile(thumbs)).toEqual([]);
    expect(plainOnDisk(SECRET, "first page picture")).toEqual([]);
    expect(db.prepare("SELECT cover_storage_key FROM item_metadata WHERE item_id = ?").get(doc.id)).toEqual({ cover_storage_key: null });
    // Someone with no grant has no picture either.
    expect((await as("dad", "GET", doc.coverUrl!)).statusCode).toBe(404);
  });

  it("seals a paper filed from the scanner's folder and removes the plain one", async () => {
    fs.writeFileSync(path.join(drop(), "scan0001.pdf"), PDF);
    expect((await as("admin", "PUT", "/api/library/document-tray/settings", { path: drop() })).statusCode).toBe(200);
    const tray = (await as("admin", "GET", "/api/library/document-tray")).json() as { items: { id: string }[]; libraries: { id: string }[] };
    expect(tray.libraries.map((library) => library.id)).toContain(libraryId);
    const filed = await as("admin", "POST", `/api/library/document-tray/${tray.items[0].id}/file-into`, { libraryId, title: "House deed" });
    expect(filed.statusCode).toBe(201);

    expect(fs.existsSync(path.join(drop(), "scan0001.pdf"))).toBe(false);
    expect(plainOnDisk(SECRET, "%PDF", "scan0001")).toEqual([]);
    const file = await as("admin", "GET", `/api/library/documents/${(filed.json() as { id: string }).id}/file`);
    expect(file.rawPayload.equals(PDF)).toBe(true);
  });
});

// A phone photo of a paper, in a library that has no plain file to hand a
// decoder: it is decoded from the sealed bytes, in memory (heic.ts).
describe("a HEIC photo in an encrypted library", () => {
  const HEIC = Buffer.concat([Buffer.from("\0\0\0ftypheic\0\0\0\0mif1heic", "latin1"), Buffer.from("a phone photo of the car papers"), Buffer.alloc(3000, 4)]);
  const AS_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("the photo made a jpeg"), Buffer.alloc(400, 5)]);

  beforeEach(() => {
    const real = engine();
    setDocumentEngine({ ...real, read: async (bytes, type, options) =>
      bytes.equals(AS_JPEG) ? { pages: 1, results: [{ page: 1, source: "ocr", text: WORDS }], thumbnail: COVER } : real.read(bytes, type, options) });
  });

  it("is read from the photo itself, and nothing plain of it reaches the disk", async () => {
    const handed: Buffer[] = [];
    setHeicConverter(async (bytes) => { handed.push(bytes); return AS_JPEG; });
    expect((await upload("mum", [{ filename: "car papers.heic", data: HEIC }])).statusCode).toBe(201);
    await readEverything();

    // The decoder was given the photo, opened from its seal, not ciphertext.
    expect(handed).toHaveLength(1);
    expect(handed[0].equals(HEIC)).toBe(true);
    const [doc] = (await catalog("mum", "registration")).documents;
    expect(doc).toMatchObject({ title: "car papers", pageCount: 1 });
    expect(plainOnDisk("a phone photo of the car papers", "the photo made a jpeg", "ftypheic")).toEqual([]);
  });

  it("is shown as a picture made from it, to whoever may open it", async () => {
    setHeicConverter(async (bytes) => (bytes.equals(HEIC) ? AS_JPEG : null));
    await upload("mum", [{ filename: "car papers.heic", data: HEIC }]);
    const [doc] = (await catalog()).documents;

    const detail = (await as("mum", "GET", `/api/library/documents/${doc.id}`)).json() as { document: { previewUrl: string | null } };
    expect(detail.document.previewUrl).toBe(`/api/library/documents/${doc.id}/preview`);
    const shown = await as("mum", "GET", detail.document.previewUrl!);
    expect(shown.statusCode).toBe(200);
    expect(shown.headers["content-type"]).toBe("image/jpeg");
    expect(shown.headers["cache-control"]).toBe("private, no-store");
    expect(shown.rawPayload.equals(AS_JPEG)).toBe(true);
    expect(plainOnDisk("the photo made a jpeg", "a phone photo of the car papers")).toEqual([]);

    // No grant, no picture; locked, none either.
    expect((await as("dad", "GET", detail.document.previewUrl!)).statusCode).toBe(404);
    lockDocuments();
    expect((await as("mum", "GET", detail.document.previewUrl!)).statusCode).not.toBe(200);
  });

  it("says so when the photo cannot be decoded", async () => {
    setHeicConverter(async () => null);
    await upload("mum", [{ filename: "car papers.heic", data: HEIC }]);
    const [doc] = (await catalog()).documents;
    expect((await as("mum", "GET", `/api/library/documents/${doc.id}/preview`)).statusCode).toBe(422);
  });

  it.each([false, true])("does not send a preview across a lock during conversion (reopened: %s)", async (reopened) => {
    await upload("mum", [{ filename: "car papers.heic", data: HEIC }]);
    await readEverything();
    const [doc] = (await catalog()).documents;
    setHeicConverter(async () => {
      lockDocuments();
      if (reopened) await unlockDocuments({ passphrase: PASSPHRASE });
      return AS_JPEG;
    });
    const shown = await as("mum", "GET", `/api/library/documents/${doc.id}/preview`);
    expect(shown.statusCode).toBe(423);
    expect(shown.rawPayload.includes(AS_JPEG)).toBe(false);
  });
});

describe("while documents are locked", () => {
  let doc: Doc;
  beforeEach(async () => {
    await upload("mum", [{ filename: "Deed.pdf", data: PDF }]);
    await readEverything();
    [doc] = (await catalog()).documents;
  });

  it("hides the library and everything in it, and says that something is locked", async () => {
    lockDocuments();
    expect(await catalog()).toMatchObject({ total: 0, documents: [], locked: true });
    expect((await as("mum", "GET", `/api/library/documents/${doc.id}`)).statusCode).toBe(404);
    expect((await as("mum", "GET", `/api/library/documents/${doc.id}/file`)).statusCode).toBe(404);
    expect((await as("mum", "GET", `/api/library/documents/${doc.id}/cover`)).statusCode).toBe(404);
    expect((await as("mum", "GET", `/api/library/documents/${doc.id}/text`)).statusCode).toBe(404);
    expect((await upload("mum", [{ filename: "More.pdf", data: PDF }])).statusCode).toBe(404);
    expect(((await as("mum", "GET", "/api/library/document-libraries")).json() as { libraries: unknown[] }).libraries).toEqual([]);
    // An administrator managing libraries still sees that it exists, and that it is locked.
    const managed = (await as("admin", "GET", "/api/library/document-libraries?manage=1")).json() as { libraries: { id: string; locked: boolean }[] };
    expect(managed.libraries).toEqual([expect.objectContaining({ id: libraryId, locked: true })]);
  });

  it("opens again, with the same documents, after an unlock", async () => {
    lockDocuments();
    forgetForRestart();
    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    expect(await catalog()).toMatchObject({ total: 1, locked: false });
    expect((await as("mum", "GET", `/api/library/documents/${doc.id}/file`)).rawPayload.equals(PDF)).toBe(true);
  });

  it("does not read documents, and marks none of them failed", async () => {
    await upload("mum", [{ filename: "Later.pdf", data: PDF }]);
    lockDocuments();
    enqueueDocumentTextScans([libraryId]);
    await readEverything();
    expect(db.prepare("SELECT COUNT(*) AS n FROM item_model_scans WHERE status = 'failed'").get()).toEqual({ n: 0 });
    await unlockDocuments({ passphrase: PASSPHRASE });
    enqueueDocumentTextScans([libraryId]);
    await readEverything();
    expect((await catalog("mum", "registration")).total).toBe(2);
  });

  it("stops sending OCR page batches as soon as documents lock", async () => {
    let reads = 0;
    setDocumentEngine({ ...engine(), ensure: async () => ({ pagesPerRequest: 1 }), read: async () => {
      reads++;
      lockDocuments();
      return { pages: 3, results: [{ page: 1, source: "ocr", text: WORDS }], thumbnail: null };
    } });
    db.prepare("DELETE FROM item_model_scans WHERE item_id = ?").run(doc.id);
    enqueueDocumentTextScans([libraryId]);
    await readEverything();
    expect(reads).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_text").get()).toEqual({ n: 0 });
  });

  it.each([true, false])("ends a transfer that is under way when documents are locked (encrypted: %s)", async (encrypted) => {
    let targetLibrary = libraryId;
    if (!encrypted) {
      const plain = path.join(root, "plain");
      fs.mkdirSync(plain);
      const made = await as("admin", "POST", "/api/library/document-libraries", { name: "Plain", sourcePath: plain, encrypted: false });
      expect(made.statusCode).toBe(201);
      targetLibrary = made.json().library.id as string;
      grant("user", "mum", targetLibrary, "contributor");
    }
    const BIG = Buffer.concat([Buffer.from("%PDF-1.7\n", "latin1"), Buffer.alloc(64 * 1024 * 1024, 0x42)]);
    expect((await upload("mum", [{ filename: "Big.pdf", data: BIG }], targetLibrary)).statusCode).toBe(201);
    doc = (await catalog()).documents.find((entry) => entry.fileName === "Big.pdf")!;
    await app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = app.server.address() as { port: number };
    const session = await booted.session("mum");
    const received = await new Promise<{ bytes: number; cut: boolean }>((resolve) => {
      let bytes = 0;
      const request = http.get({ host: "127.0.0.1", port, path: `/api/library/documents/${doc.id}/file`, headers: session.headers }, (response) => {
        response.once("data", (chunk: Buffer) => {
          bytes += chunk.length;
          // Not reading any more: the server is now waiting on this slow reader.
          response.pause();
          setTimeout(() => {
            expect(sealedTransfersOpen()).toBe(encrypted ? 1 : 0);
            lockDocuments();
            response.resume();
          }, 50);
        });
        response.on("data", (chunk: Buffer) => { bytes += chunk.length; });
        response.on("end", () => resolve({ bytes, cut: false }));
        response.on("error", () => resolve({ bytes, cut: true }));
        response.on("aborted", () => resolve({ bytes, cut: true }));
      });
      request.on("error", () => resolve({ bytes, cut: true }));
    });
    expect(received.cut).toBe(true);
    expect(received.bytes).toBeLessThan(BIG.length);
    expect(sealedTransfersOpen()).toBe(0);
  });
});

describe("uploads interrupted by a lock", () => {
  it("aborts a sealed upload without leaving a catalogue row or incoming file", async () => {
    const write = SealWriter.prototype.write;
    vi.spyOn(SealWriter.prototype, "write").mockImplementationOnce(function (this: SealWriter, bytes) {
      write.call(this, bytes);
      lockDocuments();
    });
    const result = await upload("mum", [{ filename: "Interrupted.pdf", data: PDF }]);
    expect(result.statusCode).toBe(423);
    expect(db.prepare("SELECT COUNT(*) AS n FROM library_items WHERE library_id = ?").get(libraryId)).toEqual({ n: 0 });
    expect(everyFile(vault()).filter(({ file }) => file !== path.join(vault(), KEY_FILE))).toEqual([]);
  });

  it("discards a standard upload when Documents locks before the receive finishes", async () => {
    const plain = path.join(root, "plain");
    fs.mkdirSync(plain);
    const made = await as("admin", "POST", "/api/library/document-libraries", { name: "Plain", sourcePath: plain, encrypted: false });
    expect(made.statusCode).toBe(201);
    const id = made.json().library.id as string;
    grant("user", "mum", id, "contributor");
    const receive = uploads.receiveUploadBatch;
    vi.spyOn(uploads, "receiveUploadBatch").mockImplementationOnce(async (...args) => {
      const received = await receive(...args);
      lockDocuments();
      return received;
    });
    const result = await upload("mum", [{ filename: "Interrupted.pdf", data: PDF }], id);
    expect(result.statusCode).toBe(423);
    expect(fs.readdirSync(plain)).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM library_items WHERE library_id = ?").get(id)).toEqual({ n: 0 });
  });
});

describe("a sealed file that is gone or was swapped", () => {
  it("takes a document out of the catalogue when its file is gone", async () => {
    await upload("mum", [{ filename: "Deed.pdf", data: PDF }, { filename: "receipt.png", data: PNG }]);
    await readEverything();
    const sealed = everyFile(vault()).filter(({ file }) => isDocumentFile(file));
    fs.rmSync(sealed[0].file);
    enqueueDocumentScan(libraryId);
    await processDocumentScanQueue();
    expect((await catalog()).total).toBe(1);
  });

  it("does not hand out a file put in another document's place", async () => {
    await upload("mum", [{ filename: "Deed.pdf", data: PDF }, { filename: "receipt.png", data: PNG }]);
    await readEverything();
    const [first, second] = everyFile(vault()).filter(({ file }) => isDocumentFile(file));
    // The other document's sealed file, copied over this one: it is this
    // library's and opens with its key, but it is not the document asked for.
    fs.writeFileSync(first.file, second.bytes);
    const { documents } = await catalog();
    const answers = await Promise.all(documents.map((doc) => as("mum", "GET", `/api/library/documents/${doc.id}/file`)));
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([200, 404]);
    // The one that still opens is the one whose own file is in its place.
    const opened = answers.find((answer) => answer.statusCode === 200)!;
    expect([PDF, PNG].some((original) => opened.rawPayload.equals(original))).toBe(true);
  });
});
