// Categories and tags on documents: one managed category per document and
// free-form tags from the shared tag system, like a book — and neither says
// anything about a document to someone who may not open its library.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { listDocumentCategories, seedDocumentCategories } from "../src/modules/library/document/categories.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { NoDocumentEngineError, setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { registerTagRoutes } from "../src/modules/library/tags.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;

interface Doc { id: string; title: string; category: { id: string; name: string } | null; tags: string[] }
interface Catalog {
  total: number;
  documents: Doc[];
  facets: { categories: { id: string; name: string; count: number }[]; tags: { name: string; count: number }[] };
}

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string }).id;
const categoryId = (name: string) => listDocumentCategories().find((category) => category.name === name)!.id;

async function as(who: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, opts: { remoteAddress?: string; kind?: "device" } = {}) {
  const session = await booted.session(who, opts.kind ? { kind: opts.kind } : {});
  return app.inject({ method, url, remoteAddress: opts.remoteAddress ?? HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
const catalog = async (who: string, filters: Record<string, string[]> = {}, opts: { remoteAddress?: string } = {}) =>
  (await as(who, "POST", "/api/library/documents/catalog", { sort: "title", filters }, opts)).json() as Catalog;

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-cat-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-cat-thumbs-"));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_item_category", "document_categories", "jobs", "taggables", "tags"]) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.categories_seeded', 'documents.tray')").run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  makeUser("guest");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  for (const name of ["papers", "other"]) {
    fs.mkdirSync(path.join(dir, name));
    makeLibrary(name, { createdBy: "admin", type: "document" });
    db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = ?").run(path.join(dir, name), name);
  }
  grant("user", "mum", "papers", "contributor");
  grant("user", "dad", "papers", "viewer");
  grant("user", "guest", "other", "contributor");
  for (const file of ["Passport.pdf", "Tax 2024.pdf", "Tax 2025.pdf"]) fs.writeFileSync(path.join(dir, "papers", file), PDF);
  fs.writeFileSync(path.join(dir, "other", "Secret.pdf"), PDF);

  setDocumentEngine({
    status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
    ensure: async () => { throw new NoDocumentEngineError("none"); },
    read: async () => { throw new Error("not in this test"); }
  });
  booted = await bootApp({ plugins: [documentPlugin], afterRegister: (instance) => registerTagRoutes(instance) });
  app = booted.app;
  for (const library of ["papers", "other"]) {
    enqueueDocumentScan(library);
    await processDocumentScanQueue();
  }
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(thumbs, { recursive: true, force: true });
});

describe("the list of categories", () => {
  it("starts with the usual kinds of paper, once", () => {
    const names = listDocumentCategories().map((category) => category.name);
    expect(names.slice(0, 4)).toEqual(["Identity", "Taxes", "Banking", "Insurance"]);
    expect(names).toContain("Other");
    // An administrator who empties the list is not given it back.
    db.prepare("DELETE FROM document_categories").run();
    seedDocumentCategories();
    expect(listDocumentCategories()).toEqual([]);
  });

  it("is kept by administrators: add, rename, reorder, remove", async () => {
    const manage = "/api/library/manage/document-categories";
    expect((await as("mum", "GET", manage)).statusCode).toBe(403);
    expect((await as("mum", "POST", manage, { name: "Pets" })).statusCode).toBe(403);

    const added = await as("admin", "POST", manage, { name: "  Pets  " });
    expect(added.statusCode).toBe(201);
    const list = () => listDocumentCategories().map((category) => category.name);
    expect(list().at(-1)).toBe("Pets");
    // One "Taxes": the same name in another case is the same category.
    expect((await as("admin", "POST", manage, { name: "taxes" })).statusCode).toBe(409);

    expect((await as("admin", "PATCH", `${manage}/${categoryId("Pets")}`, { name: "Animals" })).statusCode).toBe(200);
    expect((await as("admin", "PATCH", `${manage}/${categoryId("Animals")}`, { name: "Medical" })).statusCode).toBe(409);
    expect((await as("admin", "PATCH", `${manage}/nope`, { name: "X" })).statusCode).toBe(404);

    await as("admin", "PUT", `${manage}/order`, { ids: [categoryId("Animals"), categoryId("Taxes")] });
    expect(list().slice(0, 3)).toEqual(["Animals", "Taxes", "Identity"]);
  });

  it("is read by anyone who can see documents, by name only, and not by a linked display", async () => {
    const listed = (await as("mum", "GET", "/api/library/document-categories")).json() as { categories: Record<string, unknown>[] };
    expect(Object.keys(listed.categories[0]).sort()).toEqual(["icon", "id", "name", "sortOrder"]);
    expect((await as("mum", "GET", "/api/library/document-categories", undefined, { kind: "device" })).statusCode).toBe(404);
  });
});

describe("a document's category and tags", () => {
  const edit = (who: string, relativePath: string, body: Record<string, unknown>) =>
    as(who, "PATCH", `/api/library/documents/${idOf(relativePath)}`, body);

  it("are set by whoever may edit, and come back with the document", async () => {
    const res = await edit("mum", "Tax 2024.pdf", { categoryId: categoryId("Taxes"), tags: ["Accountant", "2024"] });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { document: Doc }).document).toMatchObject({ category: { name: "Taxes" }, tags: ["2024", "Accountant"] });
    const listed = (await catalog("mum")).documents.find((doc) => doc.title === "Tax 2024")!;
    expect(listed).toMatchObject({ category: { id: categoryId("Taxes"), name: "Taxes" }, tags: ["2024", "Accountant"] });

    // Leaving a field out leaves it alone; null and [] clear.
    await edit("mum", "Tax 2024.pdf", { title: "Tax return 2024" });
    expect((await catalog("mum")).documents.find((doc) => doc.title === "Tax return 2024")).toMatchObject({ category: { name: "Taxes" }, tags: ["2024", "Accountant"] });
    const cleared = await edit("mum", "Tax 2024.pdf", { categoryId: null, tags: [] });
    expect((cleared.json() as { document: Doc }).document).toMatchObject({ category: null, tags: [] });
  });

  it("are not set by a viewer, nor to a category that does not exist", async () => {
    expect((await edit("dad", "Passport.pdf", { tags: ["x"] })).statusCode).toBe(403);
    expect((await edit("mum", "Passport.pdf", { categoryId: "nope" })).statusCode).toBe(400);
    expect((await edit("guest", "Passport.pdf", { tags: ["x"] })).statusCode).toBe(404);
  });

  it("survive a rescan, and a removed category leaves its documents with none", async () => {
    await edit("mum", "Passport.pdf", { categoryId: categoryId("Identity"), tags: ["Mum"] });
    enqueueDocumentScan("papers");
    await processDocumentScanQueue();
    expect((await catalog("mum")).documents.find((doc) => doc.title === "Passport")).toMatchObject({ category: { name: "Identity" }, tags: ["Mum"] });

    const removed = await as("admin", "DELETE", `/api/library/manage/document-categories/${categoryId("Identity")}`);
    expect(removed.statusCode).toBe(200);
    expect((await catalog("mum")).documents.find((doc) => doc.title === "Passport")).toMatchObject({ category: null, tags: ["Mum"] });
  });
});

describe("filtering by category and tag", () => {
  beforeEach(async () => {
    const taxes = categoryId("Taxes");
    await as("mum", "PATCH", `/api/library/documents/${idOf("Tax 2024.pdf")}`, { categoryId: taxes, tags: ["Accountant", "Filed"] });
    await as("mum", "PATCH", `/api/library/documents/${idOf("Tax 2025.pdf")}`, { categoryId: taxes, tags: ["Accountant"] });
    await as("guest", "PATCH", `/api/library/documents/${idOf("Secret.pdf")}`, { categoryId: taxes, tags: ["Accountant", "Hidden"] });
  });

  it("narrows the list, and counts only what the asker may open", async () => {
    const all = await catalog("mum");
    expect(all.total).toBe(3);
    // Mum cannot open the other library: its document is in neither count.
    expect(all.facets.categories.find((category) => category.name === "Taxes")).toMatchObject({ count: 2 });
    expect(all.facets.categories.at(-1)).toEqual({ id: "none", name: "", count: 1 });
    expect(all.facets.tags).toEqual([{ name: "Accountant", count: 2 }, { name: "Filed", count: 1 }]);

    expect((await catalog("mum", { categories: [categoryId("Taxes")] })).documents.map((doc) => doc.title)).toEqual(["Tax 2024", "Tax 2025"]);
    expect((await catalog("mum", { categories: ["none"] })).documents.map((doc) => doc.title)).toEqual(["Passport"]);
    expect((await catalog("mum", { tags: ["accountant", "FILED"] })).documents.map((doc) => doc.title)).toEqual(["Tax 2024"]);
    expect((await catalog("mum", { tags: ["Hidden"] })).total).toBe(0);
  });

  it("says nothing from outside", async () => {
    const outside = await catalog("mum", {}, { remoteAddress: OUTSIDE });
    expect(outside).toMatchObject({ total: 0, facets: { categories: [], tags: [] } });
  });
});

describe("documents on the shared Tags pages", () => {
  interface TagList { tags: { name: string; count: number; documentCount: number }[] }
  beforeEach(async () => {
    await as("mum", "PATCH", `/api/library/documents/${idOf("Passport.pdf")}`, { tags: ["Travel"] });
    await as("guest", "PATCH", `/api/library/documents/${idOf("Secret.pdf")}`, { tags: ["Travel", "Hidden"] });
  });

  it("are counted and listed for someone who may open them, and only those", async () => {
    const mine = (await as("mum", "GET", "/api/library/tags")).json() as TagList;
    expect(mine.tags).toEqual([expect.objectContaining({ name: "Travel", count: 1, documentCount: 1 })]);
    const detail = (await as("mum", "GET", "/api/library/tags/Travel/books")).json() as { tag: { documents: { title: string; libraryName: string }[] } };
    expect(detail.tag.documents).toEqual([expect.objectContaining({ title: "Passport", libraryName: "papers" })]);
  });

  it("are not there from outside, and never for a linked display", async () => {
    for (const opts of [{ remoteAddress: OUTSIDE }, { kind: "device" as const }]) {
      expect(((await as("mum", "GET", "/api/library/tags", undefined, opts)).json() as TagList).tags).toEqual([]);
      // A tag only documents wear does not exist for someone who can open none of
      // them: not an empty page, no page.
      expect((await as("mum", "GET", "/api/library/tags/Travel/books", undefined, opts)).statusCode).toBe(404);
    }
  });
});

describe("where a document's tags are kept", () => {
  it("keeps them out of the shared tag tables in the main database", async () => {
    const id = idOf("Passport.pdf");
    expect((await as("mum", "PATCH", `/api/library/documents/${id}`, { tags: ["Identity papers", "Abroad"] })).statusCode).toBe(200);
    expect(db.prepare("SELECT COUNT(*) AS n FROM main.tags WHERE key IN ('identity papers', 'abroad')").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM main.taggables WHERE entity_id = ?").get(id)).toEqual({ n: 0 });
    expect(db.prepare("SELECT name FROM docs.document_tags WHERE item_id = ? ORDER BY name").all(id)).toEqual([{ name: "Abroad" }, { name: "Identity papers" }]);
  });
});

describe("filing from the tray", () => {
  it("puts the paper in a category at the same time", async () => {
    const drop = path.join(dir, "scanner");
    fs.mkdirSync(drop);
    fs.writeFileSync(path.join(drop, "scan1.pdf"), PDF);
    expect((await as("admin", "PUT", "/api/library/document-tray/settings", { path: drop })).statusCode).toBe(200);
    grant("user", "admin", "papers", "manager");
    const tray = (await as("admin", "GET", "/api/library/document-tray")).json() as { items: { id: string }[] };
    const filed = await as("admin", "POST", `/api/library/document-tray/${tray.items[0].id}/file-into`, { libraryId: "papers", categoryId: categoryId("Medical") });
    expect(filed.statusCode).toBe(201);
    const id = (filed.json() as { id: string }).id;
    expect(db.prepare("SELECT category_id FROM document_item_category WHERE item_id = ?").get(id)).toEqual({ category_id: categoryId("Medical") });
  });
});
