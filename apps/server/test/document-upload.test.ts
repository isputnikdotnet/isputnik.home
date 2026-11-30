// Uploading papers (docs/documents-plan.md, phase D3): each file is checked by its
// content before any of them is given a place, and the route is as closed as the
// rest of a document library.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import multipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentRoutesPlugin } from "../src/modules/library/document/routes.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { multipart as body, type Part } from "./helpers/multipart.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 2)]);
const HTML = Buffer.from("<html><script>alert(1)</script></html>", "utf8");

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;

const filesOnDisk = () => fs.readdirSync(dir).sort();

async function upload(who: string, parts: Part[], opts: { remoteAddress?: string; kind?: "device" } = {}) {
  const session = await booted.session(who, opts.kind ? { kind: opts.kind } : {});
  const form = body(parts);
  return app.inject({
    method: "POST", url: "/api/library/document-libraries/papers/upload",
    remoteAddress: opts.remoteAddress ?? HOME,
    headers: { ...session.headers, ...form.headers }, payload: form.payload
  });
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-upload-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-upload-thumbs-"));
  resetDb();
  db.prepare("DELETE FROM document_items").run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("reader");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = 'papers'").run(dir);
  grant("user", "mum", "papers", "contributor");
  grant("user", "reader", "papers", "member");
  fs.writeFileSync(path.join(dir, "Passport.pdf"), PDF);

  booted = await bootApp({ plugins: [[multipart, { limits: { files: 1, fields: 10, fieldSize: 100 * 1024 } }], documentRoutesPlugin] });
  app = booted.app;
});

afterEach(async () => {
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("uploading documents", () => {
  it("gives each file a place and a document of its own, marked as uploaded", async () => {
    const res = await upload("mum", [{ filename: "Deed.pdf", data: PDF }, { filename: "card.png", data: PNG }]);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ uploaded: 2 });
    expect(filesOnDisk()).toEqual(["Deed.pdf", "Passport.pdf", "card.png"]);
    expect(db.prepare(`
      SELECT document_items.relative_path AS folder_path, document_items.format, document_items.source
      FROM library_items JOIN document_items ON document_items.item_id = library_items.id ORDER BY 1
    `).all()).toEqual([
      { folder_path: "Deed.pdf", format: "pdf", source: "upload" },
      { folder_path: "card.png", format: "png", source: "upload" }
    ]);
    // The log says how many, never which.
    expect(db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.uploaded'").all()).toEqual([{ detail: "Uploaded 2 documents." }]);
  });

  it("never overwrites a paper that is already there", async () => {
    const res = await upload("mum", [{ filename: "Passport.pdf", data: PDF }]);
    expect(res.statusCode).toBe(201);
    expect(filesOnDisk()).toEqual(["Passport (2).pdf", "Passport.pdf"]);
  });

  it("refuses the whole upload when one file is not what its name says", async () => {
    const res = await upload("mum", [{ filename: "Deed.pdf", data: PDF }, { filename: "invoice.pdf", data: HTML }]);
    expect(res.statusCode).toBe(415);
    expect(res.json()).toMatchObject({ code: "document.content_mismatch" });
    expect(filesOnDisk()).toEqual(["Passport.pdf"]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_items").get()).toEqual({ n: 0 });
  });

  it("refuses a kind of file a document library does not hold", async () => {
    const res = await upload("mum", [{ filename: "setup.exe", data: Buffer.from("MZ") }]);
    expect(res.statusCode).toBe(415);
    expect(filesOnDisk()).toEqual(["Passport.pdf"]);
  });

  it("keeps a hostile name inside the library", async () => {
    const res = await upload("mum", [{ filename: "../../outside.pdf", data: PDF }, { filename: ".hidden.pdf", data: PDF }]);
    expect(res.statusCode).toBe(201);
    expect(filesOnDisk()).toEqual(["Passport.pdf", "hidden.pdf", "outside.pdf"]);
    expect(fs.existsSync(path.join(dir, "..", "outside.pdf"))).toBe(false);
  });

  it("needs the library's upload right", async () => {
    expect((await upload("reader", [{ filename: "Deed.pdf", data: PDF }])).statusCode).toBe(403);
    expect(filesOnDisk()).toEqual(["Passport.pdf"]);
  });

  it("is refused in a read-only library", async () => {
    db.prepare(`UPDATE libraries SET policy_json = '{"mode":"external"}' WHERE id = 'papers'`).run();
    expect((await upload("admin", [{ filename: "Deed.pdf", data: PDF }])).statusCode).toBe(404);
    grant("user", "admin", "papers", "manager");
    expect((await upload("admin", [{ filename: "Deed.pdf", data: PDF }])).statusCode).toBe(403);
    expect(filesOnDisk()).toEqual(["Passport.pdf"]);
  });

  it("is not there from outside, nor for a linked display", async () => {
    expect((await upload("mum", [{ filename: "Deed.pdf", data: PDF }], { remoteAddress: OUTSIDE })).statusCode).toBe(404);
    expect((await upload("mum", [{ filename: "Deed.pdf", data: PDF }], { kind: "device" })).statusCode).toBe(404);
    expect(filesOnDisk()).toEqual(["Passport.pdf"]);
  });
});
