// Category keywords for documents: words that put a document with no category
// into one — what books have as keyword mappings, made for papers. They only
// fill an empty category, match whole words, and are an administrator's.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { listDocumentCategories, seedDocumentCategories, setDocumentCategory } from "../src/modules/library/document/categories.js";
import { categorizeIfEmpty, matchDocumentCategory, wordForm } from "../src/modules/library/document/keywords.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { storeDocumentPages } from "../src/modules/library/document/text/search.js";
import { NoDocumentEngineError, setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;

interface Keyword { id: string; categoryId: string; keyword: string; priority: number }

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string }).id;
const categoryId = (name: string) => listDocumentCategories().find((category) => category.name === name)!.id;
const categoryOf = (itemId: string) =>
  (db.prepare("SELECT category_id FROM document_item_category WHERE item_id = ?").get(itemId) as { category_id: string } | undefined)?.category_id ?? null;

async function as(who: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
const addKeywords = (name: string, keywords: string[], priority = 20) =>
  as("admin", "POST", "/api/library/manage/document-keywords", { categoryId: categoryId(name), keywords, priority });

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-kw-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-kw-thumbs-"));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_item_category", "document_categories", "document_category_keywords", "document_category_icons", "jobs"]) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.categories_seeded', 'documents.category_icons_seeded', 'documents.tray')").run();
  makeUser("admin", "admin");
  makeUser("mum");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  fs.mkdirSync(path.join(dir, "papers"));
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = ?").run(path.join(dir, "papers"), "papers");
  grant("user", "mum", "papers", "contributor");
  for (const file of ["Passport.pdf", "Tax 2024.pdf", "Taxi receipt.pdf", "Letter.pdf"]) fs.writeFileSync(path.join(dir, "papers", file), PDF);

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

describe("document category keywords", () => {
  it("stores keywords in word form and refuses one another category has", async () => {
    expect(wordForm("  Налоговая, ИНСПЕКЦИЯ! ")).toBe("налоговая инспекция");
    const first = await addKeywords("Taxes", ["Tax", "HMRC", "tax"]);
    expect(first.statusCode).toBe(201);
    expect(first.json().added).toEqual(["tax", "hmrc"]);
    const second = await addKeywords("Banking", ["hmrc", "Bank statement"]);
    expect(second.json().added).toEqual(["bank statement"]);
    expect(second.json().taken).toEqual(["hmrc"]);
    const list = (await as("admin", "GET", "/api/library/manage/document-keywords")).json().keywords as Keyword[];
    expect(list.map((keyword) => keyword.keyword).sort()).toEqual(["bank statement", "hmrc", "tax"]);
  });

  it("matches whole words in the title, file name and text", async () => {
    await addKeywords("Taxes", ["tax"]);
    await addKeywords("Identity", ["passport"]);
    expect(matchDocumentCategory(idOf("Tax 2024.pdf"))).toBe(categoryId("Taxes"));
    // "tax" is not in "taxi".
    expect(matchDocumentCategory(idOf("Taxi receipt.pdf"))).toBeNull();
    expect(matchDocumentCategory(idOf("Passport.pdf"))).toBe(categoryId("Identity"));
    // Text read from the paper counts too.
    const letter = idOf("Letter.pdf");
    expect(matchDocumentCategory(letter)).toBeNull();
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "Your passport renewal is due." }]);
    expect(matchDocumentCategory(letter)).toBe(categoryId("Identity"));
  });

  it("lets the higher priority win, then the longer keyword", async () => {
    const letter = idOf("Letter.pdf");
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "Bank statement for your tax return" }]);
    await addKeywords("Taxes", ["tax"], 20);
    await addKeywords("Banking", ["bank statement"], 20);
    expect(matchDocumentCategory(letter)).toBe(categoryId("Banking"));
    const tax = ((await as("admin", "GET", "/api/library/manage/document-keywords")).json().keywords as Keyword[]).find((keyword) => keyword.keyword === "tax")!;
    expect((await as("admin", "PATCH", `/api/library/manage/document-keywords/${tax.id}`, { priority: 50 })).statusCode).toBe(200);
    expect(matchDocumentCategory(letter)).toBe(categoryId("Taxes"));
  });

  it("fills only an empty category", async () => {
    await addKeywords("Taxes", ["tax"]);
    const tax = idOf("Tax 2024.pdf");
    setDocumentCategory(tax, categoryId("Other"));
    expect(categorizeIfEmpty(tax)).toBe(false);
    expect(categoryOf(tax)).toBe(categoryId("Other"));
  });

  it("applies to every document without a category", async () => {
    await addKeywords("Taxes", ["tax"]);
    await addKeywords("Identity", ["passport"]);
    const passport = idOf("Passport.pdf");
    setDocumentCategory(passport, categoryId("Other"));
    const applied = await as("admin", "POST", "/api/library/manage/document-keywords/apply");
    expect(applied.json()).toEqual({ categorized: 1 });
    expect(categoryOf(idOf("Tax 2024.pdf"))).toBe(categoryId("Taxes"));
    expect(categoryOf(passport)).toBe(categoryId("Other"));
    expect(categoryOf(idOf("Taxi receipt.pdf"))).toBeNull();
    // The log says how many, never which words.
    const detail = (db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.keywords_applied'").get() as { detail: string }).detail;
    expect(detail).toBe("Category keywords filed 1 document.");
  });

  it("drops a category's keywords with it", async () => {
    await addKeywords("Taxes", ["tax"]);
    expect((await as("admin", "DELETE", `/api/library/manage/document-categories/${categoryId("Taxes")}`)).statusCode).toBe(200);
    expect((await as("admin", "GET", "/api/library/manage/document-keywords")).json().keywords).toEqual([]);
    // The word is free for another category.
    expect((await addKeywords("Other", ["tax"])).json().added).toEqual(["tax"]);
  });

  it("is an administrator's", async () => {
    expect((await as("mum", "GET", "/api/library/manage/document-keywords")).statusCode).toBe(403);
    expect((await as("mum", "POST", "/api/library/manage/document-keywords/apply")).statusCode).toBe(403);
  });
});

describe("document category icons", () => {
  it("gives the starters an icon, and an administrator changes it", async () => {
    const list = (await as("admin", "GET", "/api/library/manage/document-categories")).json().categories as { id: string; name: string; icon: string | null }[];
    expect(list.find((category) => category.name === "Banking")!.icon).toBe("piggy-bank");
    const changed = await as("admin", "PUT", `/api/library/manage/document-categories/${categoryId("Banking")}/icon`, { icon: "wallet" });
    expect(changed.statusCode).toBe(200);
    expect((changed.json().categories as { name: string; icon: string | null }[]).find((category) => category.name === "Banking")!.icon).toBe("wallet");
    expect((await as("admin", "PUT", `/api/library/manage/document-categories/${categoryId("Banking")}/icon`, { icon: "../x" })).statusCode).toBe(400);
    expect((await as("mum", "PUT", `/api/library/manage/document-categories/${categoryId("Banking")}/icon`, { icon: "car" })).statusCode).toBe(403);
    // Back to the default.
    await as("admin", "PUT", `/api/library/manage/document-categories/${categoryId("Banking")}/icon`, { icon: null });
    expect(listDocumentCategories().find((category) => category.name === "Banking")!.icon).toBeNull();
  });

  it("comes to the starters of an install seeded before icons", () => {
    db.prepare("DELETE FROM document_category_icons").run();
    db.prepare("DELETE FROM app_settings WHERE key = 'documents.category_icons_seeded'").run();
    db.prepare("UPDATE document_categories SET name = 'Car stuff', key = 'car stuff' WHERE key = 'car'").run();
    seedDocumentCategories();
    const icons = new Map(listDocumentCategories().map((category) => [category.name, category.icon]));
    expect(icons.get("Medical")).toBe("stethoscope");
    // A renamed starter is left alone.
    expect(icons.get("Car stuff")).toBeNull();
  });

  it("travels with a document's category", async () => {
    setDocumentCategory(idOf("Passport.pdf"), categoryId("Identity"));
    const catalog = (await as("mum", "POST", "/api/library/documents/catalog", { sort: "title", filters: {} })).json() as {
      documents: { title: string; category: { name: string; icon: string | null } | null }[];
      facets: { categories: { name: string; icon: string | null }[] };
    };
    expect(catalog.documents.find((document) => document.title === "Passport")!.category).toMatchObject({ name: "Identity", icon: "id-card" });
    expect(catalog.facets.categories.find((category) => category.name === "Identity")!.icon).toBe("id-card");
  });
});
