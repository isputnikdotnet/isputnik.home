// Sensitive papers in Documents (docs/sensitive-info-plan.md, P1): a document whose
// text looks like a passport or a bank card is flagged by kind, shown in the
// catalog with a filter and a count, and quieted by "Not sensitive" from anyone
// who may edit it. Only the kind is kept, and nothing shows while the check is off.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { checkDocumentSensitive, checkPendingDocuments, setSensitiveCheck } from "../src/modules/library/document/sensitive.js";
import { SENSITIVE_DETECTOR_VERSION } from "../src/modules/library/shared/sensitive.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { storeDocumentPages } from "../src/modules/library/document/text/search.js";
import { NoDocumentEngineError, setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");
const PASSPORT = "PASSPORT\nP<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10";
const CARD = "Your new card 4111 1111 1111 1111 valid thru 12/29";

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string }).id;

async function as(who: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

const catalog = async (who: string, filters: Record<string, unknown> = {}) =>
  (await as(who, "POST", "/api/library/documents/catalog", { filters })).json() as {
    documents: { id: string; title: string; sensitive: { kind: string; confidence: string }[] }[];
    facets: { sensitive: { id: string; count: number }[]; sensitiveTotal: number };
  };

const read = (relativePath: string, text: string) => {
  const id = idOf(relativePath);
  storeDocumentPages(id, [{ page: 1, source: "ocr", text }]);
  return id;
};

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-sensitive-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-sensitive-thumbs-"));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_sensitive", "document_sensitive_checked", "jobs"]) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  db.prepare("DELETE FROM app_settings WHERE key = 'documents.sensitive'").run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  fs.mkdirSync(path.join(dir, "papers"));
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = 'papers'").run(path.join(dir, "papers"));
  grant("user", "mum", "papers", "contributor");
  grant("user", "dad", "papers", "viewer");
  for (const file of ["Scan 1.pdf", "Scan 2.pdf", "Receipt.pdf"]) fs.writeFileSync(path.join(dir, "papers", file), PDF);

  setDocumentEngine({
    status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
    ensure: async () => { throw new NoDocumentEngineError("none"); },
    read: async () => { throw new Error("not in this test"); }
  });
  booted = await bootApp({ plugins: [documentPlugin] });
  app = booted.app;
  enqueueDocumentScan("papers");
  await processDocumentScanQueue();
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("a document that looks like a sensitive paper", () => {
  it("is flagged by kind, counted, and found by the filter", async () => {
    checkDocumentSensitive(read("Scan 1.pdf", PASSPORT));
    checkDocumentSensitive(read("Scan 2.pdf", CARD));
    checkDocumentSensitive(read("Receipt.pdf", "Milk 1.20 Bread 2.10 Total 3.30"));

    const all = await catalog("mum");
    const byTitle = Object.fromEntries(all.documents.map((document) => [document.title, document.sensitive]));
    expect(byTitle["Scan 1"]).toEqual([{ kind: "identity", confidence: "checked", paper: "passport" }]);
    expect(byTitle["Scan 2"]).toEqual([{ kind: "payment_card", confidence: "checked" }]);
    expect(byTitle.Receipt).toEqual([]);
    expect(all.facets.sensitive).toEqual([{ id: "identity", count: 1 }, { id: "payment_card", count: 1 }]);

    expect((await catalog("mum", { sensitive: ["any"] })).documents.map((document) => document.title).sort()).toEqual(["Scan 1", "Scan 2"]);
    expect((await catalog("mum", { sensitive: ["payment_card"] })).documents.map((document) => document.title)).toEqual(["Scan 2"]);
  });

  it("counts a paper of two kinds once in the notice, and the filter shows it once", async () => {
    // A card and a passport on one page: two kinds, one paper.
    checkDocumentSensitive(read("Scan 1.pdf", `${PASSPORT}\n${CARD}`));
    checkDocumentSensitive(read("Scan 2.pdf", CARD));
    const all = await catalog("mum");
    expect(all.facets.sensitive).toEqual([{ id: "identity", count: 1 }, { id: "payment_card", count: 2 }]);
    expect(all.facets.sensitiveTotal).toBe(2);
    expect((await catalog("mum", { sensitive: ["any"] })).documents).toHaveLength(2);
  });

  it("looks at every paper again when an administrator adds a phrase, and names the paper", async () => {
    const id = read("Receipt.pdf", "ACME payroll summary for 2025, net pay 3000");
    checkDocumentSensitive(id);
    const headers = (await booted.session("admin")).headers;
    const saved = await app.inject({ method: "PUT", url: "/api/library/document-sensitive/phrases", headers, payload: { phrases: [{ paper: "w2", phrase: "payroll summary" }] } });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().builtIn.w2).toContain("wage and tax statement");
    expect(db.prepare("SELECT version FROM document_sensitive_checked WHERE item_id = ?").get(id)).toEqual({ version: 0 });
    checkPendingDocuments();
    const receipt = (await catalog("mum")).documents.find((document) => document.title === "Receipt");
    expect(receipt?.sensitive).toEqual([{ kind: "tax_social", confidence: "likely", paper: "w2" }]);
    expect((await app.inject({ method: "PUT", url: "/api/library/document-sensitive/phrases", headers: (await booted.session("mum")).headers, payload: { phrases: [] } })).statusCode).toBe(403);
  });

  it("keeps only the kind, never what matched", () => {
    const id = read("Scan 2.pdf", CARD);
    checkDocumentSensitive(id);
    const stored = JSON.stringify(db.prepare("SELECT * FROM document_sensitive WHERE item_id = ?").all(id));
    expect(stored).not.toContain("4111");
    expect(db.prepare("SELECT version FROM document_sensitive_checked WHERE item_id = ?").get(id)).toEqual({ version: SENSITIVE_DETECTOR_VERSION });
  });

  it("is quieted by \"Not sensitive\" from someone who may edit it, and not by a viewer", async () => {
    const id = read("Scan 1.pdf", PASSPORT);
    checkDocumentSensitive(id);
    const asDad = await as("dad", "GET", `/api/library/documents/${id}`);
    expect(asDad.json().document.canDismissSensitive).toBe(false);
    expect((await as("dad", "POST", `/api/library/documents/${id}/not-sensitive`)).statusCode).toBe(403);

    const dismissed = await as("mum", "POST", `/api/library/documents/${id}/not-sensitive`);
    expect(dismissed.statusCode).toBe(200);
    expect(dismissed.json().document.sensitive).toEqual([]);
    expect((await catalog("mum")).facets.sensitive).toEqual([]);

    // Read again, with nothing new: it stays quiet.
    checkDocumentSensitive(id);
    expect((await catalog("mum", { sensitive: ["any"] })).documents).toEqual([]);
    // A kind it had not found before brings it back.
    storeDocumentPages(id, [{ page: 1, source: "ocr", text: `${PASSPORT}\n${CARD}` }]);
    checkDocumentSensitive(id);
    expect((await catalog("mum", { sensitive: ["any"] })).documents.map((document) => document.id)).toEqual([id]);
  });

  it("shows nothing while an administrator has the check off, and catches up when it is on again", async () => {
    const id = read("Scan 1.pdf", PASSPORT);
    checkDocumentSensitive(id);
    expect((await as("mum", "PUT", "/api/library/document-sensitive/settings", { on: false })).statusCode).toBe(403);
    expect((await as("admin", "PUT", "/api/library/document-sensitive/settings", { on: false })).json()).toEqual({ on: false });
    expect((await catalog("mum")).documents.every((document) => document.sensitive.length === 0)).toBe(true);
    expect((await catalog("mum")).facets.sensitive).toEqual([]);

    // Read while it was off: not looked at, so the weekly check takes it.
    const card = read("Scan 2.pdf", CARD);
    expect(checkDocumentSensitive(card)).toEqual([]);
    setSensitiveCheck(true, "admin");
    expect(checkPendingDocuments()).toEqual({ checked: 1, flagged: 1 });
    expect(checkPendingDocuments()).toEqual({ checked: 0, flagged: 0 });
  });
});
