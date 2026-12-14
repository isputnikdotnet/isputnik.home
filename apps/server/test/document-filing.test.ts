// Filing help (D5): a document's date and correspondent read from what it says,
// beside the category its keywords give. Only empty details are filled, what was
// filled is marked until a person saves it, and correspondents never cross
// from one library to another.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { setDocumentCorrespondent } from "../src/modules/library/document/details.js";
import { documentTags, setDocumentTags } from "../src/modules/library/document/tags.js";
import { listDocumentCategories } from "../src/modules/library/document/categories.js";
import { datesInText, fillFromText, letterheadNames, paperDate } from "../src/modules/library/document/filing.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { storeDocumentPages } from "../src/modules/library/document/text/search.js";
import { NoDocumentEngineError, setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");
const TODAY = new Date("2026-12-03T12:00:00Z");

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string }).id;
const dateOf = (itemId: string) =>
  (db.prepare("SELECT document_date FROM document_items WHERE item_id = ?").get(itemId) as { document_date: string | null }).document_date;
const correspondentOf = (itemId: string) =>
  (db.prepare("SELECT name FROM document_item_correspondent WHERE item_id = ?").get(itemId) as { name: string } | undefined)?.name ?? null;
const categoryId = (name: string) => listDocumentCategories().find((category) => category.name === name)!.id;

async function as(who: string, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-filing-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-filing-thumbs-"));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_item_category", "document_item_correspondent", "document_tags", "document_auto_filled", "document_correspondent_words", "document_categories", "document_category_keywords", "document_category_icons", "jobs"]) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.categories_seeded', 'documents.category_icons_seeded', 'documents.tray')").run();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(thumbs);
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  for (const library of ["papers", "private"]) {
    fs.mkdirSync(path.join(dir, library));
    makeLibrary(library, { createdBy: "admin", type: "document" });
    db.prepare("UPDATE libraries SET source_path = ?, network_rule = 'home' WHERE id = ?").run(path.join(dir, library), library);
  }
  grant("user", "mum", "papers", "contributor");
  grant("user", "dad", "papers", "viewer");
  for (const file of ["Scan 20240315.pdf", "Letter.pdf", "Statement.pdf", "Old.pdf"]) fs.writeFileSync(path.join(dir, "papers", file), PDF);
  fs.writeFileSync(path.join(dir, "private", "Clinic.pdf"), PDF);

  setDocumentEngine({
    status: async () => ({ available: false, version: null, reason: "none", pagesPerRequest: 1 }),
    ensure: async () => { throw new NoDocumentEngineError("none"); },
    read: async () => { throw new Error("not in this test"); }
  });
  booted = await bootApp({ plugins: [documentPlugin] });
  app = booted.app;
  for (const library of ["papers", "private"]) {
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

describe("dates on a paper", () => {
  it("are found however they are written, in the order they stand", () => {
    expect(datesInText("Issued 2024-03-15, due 01.04.2024", TODAY)).toEqual(["2024-03-15", "2024-04-01"]);
    expect(datesInText("Dear Sir, 15 March 2024. On March 20, 2024 we wrote", TODAY)).toEqual(["2024-03-15", "2024-03-20"]);
    expect(datesInText("Москва, «5» декабря 2023 г.", TODAY)).toEqual(["2023-12-05"]);
    expect(datesInText("the 3rd of Sept. 2025", TODAY)).toEqual(["2025-09-03"]);
    // Slashes: day first, unless only the other way is a real day.
    expect(datesInText("04/05/2024 and 04/25/2024", TODAY)).toEqual(["2024-05-04", "2024-04-25"]);
    // Two-digit years with dots.
    expect(datesInText("от 12.06.98 и 12.06.21", TODAY)).toEqual(["1998-06-12", "2021-06-12"]);
  });

  it("give the paper the latest that is not the end of a period", () => {
    // Employed since 2019, the certificate itself made in 2026.
    expect(paperDate("работает с 3 сентября 2019 года. Москва, 12 мая 2026", TODAY)).toBe("2026-05-12");
    expect(paperDate("Billing period: 1 January – 31 January 2026. Issued 5 February 2026", TODAY)).toBe("2026-02-05");
    expect(paperDate("Policy period: 1 January 2025 to 31 December 2025", TODAY)).toBe("2025-01-01");
    expect(paperDate("Valid until: 30 June 2025", TODAY)).toBeNull();
  });

  it("leave out what is no date, or not yet one", () => {
    expect(datesInText("31.02.2024, 2027-01-01, account 12345678, version 1.2.3", TODAY)).toEqual([]);
    expect(datesInText("Invoice 15 Widgets 2024", TODAY)).toEqual([]);
  });
});

describe("filling a document from its text", () => {
  it("takes the file name's date first, then the text's, and marks it", () => {
    const scan = idOf("Scan 20240315.pdf");
    storeDocumentPages(scan, [{ page: 1, source: "ocr", text: "Letter of 1 February 2024" }]);
    expect(fillFromText(scan, [], TODAY).date).toBe(true);
    expect(dateOf(scan)).toBe("2024-03-15");
    const letter = idOf("Letter.pdf");
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "Letter of 1 February 2024" }]);
    fillFromText(letter, [], TODAY);
    expect(dateOf(letter)).toBe("2024-02-01");
    expect(db.prepare("SELECT field FROM document_auto_filled WHERE item_id = ?").all(letter)).toEqual([{ field: "date" }]);
  });

  it("names a correspondent already used in the same library, never another's", () => {
    setDocumentCorrespondent(idOf("Statement.pdf"), "Barclays Bank");
    setDocumentCorrespondent(idOf("Clinic.pdf"), "Riverside Clinic");
    const letter = idOf("Letter.pdf");
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "BARCLAYS BANK plc — your appointment at Riverside Clinic" }]);
    expect(fillFromText(letter, [], TODAY).correspondent).toBe(true);
    expect(correspondentOf(letter)).toBe("Barclays Bank");
  });

  it("never changes what a person set", () => {
    const letter = idOf("Letter.pdf");
    db.prepare("UPDATE document_items SET document_date = '2020-01-01' WHERE item_id = ?").run(letter);
    setDocumentCorrespondent(letter, "Mum");
    setDocumentCorrespondent(idOf("Statement.pdf"), "Barclays Bank");
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "Barclays Bank, 15 March 2024" }]);
    expect(fillFromText(letter, [], TODAY)).toEqual({ date: false, correspondent: false, category: false });
    expect(dateOf(letter)).toBe("2020-01-01");
    expect(correspondentOf(letter)).toBe("Mum");
  });
});

describe("correspondents by their match words", () => {
  it("count a word as the name, only where the name is already used", async () => {
    grant("user", "admin", "papers", "manager");
    grant("user", "admin", "private", "manager");
    setDocumentCorrespondent(idOf("Statement.pdf"), "Barclays Bank");
    setDocumentCorrespondent(idOf("Clinic.pdf"), "Riverside Clinic");
    const words = await as("admin", "POST", "/api/library/manage/document-correspondents/words", { key: "barclays bank", name: "Barclays Bank", words: ["BRCL", "Barclays plc", "x"] });
    expect(words.statusCode, words.body).toBe(200);
    expect((words.json().correspondents as { name: string; words: string[] }[]).find((entry) => entry.name === "Barclays Bank")?.words).toEqual(["barclays plc", "brcl"]);
    const letter = idOf("Letter.pdf");
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "Statement from BRCL, account summary" }]);
    expect(fillFromText(letter, [], TODAY).correspondent).toBe(true);
    expect(correspondentOf(letter)).toBe("Barclays Bank");

    // A word another correspondent has stays theirs.
    const clash = (await as("admin", "POST", "/api/library/manage/document-correspondents/words", { key: "riverside clinic", name: "Riverside Clinic", words: ["BRCL", "RSC"] })).json();
    expect(clash.taken).toEqual(["brcl"]);
    // In a library where the name is not used, its words name nobody.
    const clinic = idOf("Clinic.pdf");
    setDocumentCorrespondent(clinic, null);
    storeDocumentPages(clinic, [{ page: 1, source: "ocr", text: "BRCL" }]);
    expect(fillFromText(clinic, [], TODAY).correspondent).toBe(false);

    // A rename carries the words; removing the name everywhere drops them.
    await as("admin", "POST", "/api/library/manage/document-correspondents/rename", { key: "barclays bank", name: "Barclays" });
    expect(db.prepare("SELECT DISTINCT key, name FROM document_correspondent_words WHERE word = 'brcl'").all()).toEqual([{ key: "barclays", name: "Barclays" }]);
    await as("admin", "POST", "/api/library/manage/document-correspondents/remove", { key: "barclays" });
    expect(db.prepare("SELECT word FROM document_correspondent_words WHERE key = 'barclays'").all()).toEqual([]);
  });

  it("are read off a letterhead only as an offer", async () => {
    expect(letterheadNames("Northwind Insurance Ltd\n12 High Street\nLondon NW1 4AB\nDear Ms Example,")).toEqual(["Northwind Insurance Ltd"]);
    expect(letterheadNames("ООО «Ромашка»\nг. Москва, ул. Ленина, д. 1\nСправка")).toEqual(["ООО «Ромашка»"]);
    expect(letterheadNames("Dear customer, our bank has changed its terms.\nCall 0800 123 456")).toEqual([]);
    const letter = idOf("Letter.pdf");
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "Northwind Insurance Ltd\nPolicy schedule" }]);
    expect(fillFromText(letter, [], TODAY).correspondent).toBe(false);
    const offered = (await as("mum", "GET", `/api/library/documents/${letter}/suggestions`)).json();
    expect(offered.correspondents).toEqual(["Northwind Insurance Ltd"]);
  });
});

describe("filing help over the API", () => {
  it("offers what the words suggest, and saving a detail drops its mark", async () => {
    setDocumentCorrespondent(idOf("Statement.pdf"), "Barclays Bank");
    setDocumentCorrespondent(idOf("Old.pdf"), "HMRC");
    await as("admin", "POST", "/api/library/manage/document-keywords", { categoryId: categoryId("Banking"), keywords: ["barclays"], priority: 20 });
    const letter = idOf("Letter.pdf");
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "Barclays Bank, 15 March 2024. Copy to HMRC on 20.03.2024" }]);
    fillFromText(letter);

    const detail = (await as("mum", "GET", `/api/library/documents/${letter}`)).json().document as { autoFilled: string[] };
    expect(detail.autoFilled).toEqual(["category", "correspondent", "date"]);
    const offered = (await as("mum", "GET", `/api/library/documents/${letter}/suggestions`)).json();
    // Everything the words say, what it has included: the panel hides what is in the field.
    expect(offered).toMatchObject({ dates: ["2024-03-15", "2024-03-20"], correspondents: ["Barclays Bank", "HMRC"], categoryId: categoryId("Banking") });

    expect((await as("mum", "PATCH", `/api/library/documents/${letter}`, { correspondent: "HMRC" })).statusCode).toBe(200);
    const after = (await as("mum", "GET", `/api/library/documents/${letter}`)).json().document as { autoFilled: string[] };
    expect(after.autoFilled).toEqual(["category", "date"]);
    // A viewer may not edit, so is offered nothing.
    expect((await as("dad", "GET", `/api/library/documents/${letter}/suggestions`)).statusCode).toBe(403);
  });

  it("fills in every document at once, for an administrator", async () => {
    setDocumentCorrespondent(idOf("Statement.pdf"), "Barclays Bank");
    storeDocumentPages(idOf("Letter.pdf"), [{ page: 1, source: "ocr", text: "Barclays Bank, 15 March 2024" }]);
    expect((await as("mum", "POST", "/api/library/manage/documents/fill-from-text")).statusCode).toBe(403);
    const filled = await as("admin", "POST", "/api/library/manage/documents/fill-from-text");
    expect(filled.statusCode).toBe(200);
    // Letter: date and correspondent. Scan 20240315: its file name's date.
    expect(filled.json()).toEqual({ dates: 2, correspondents: 1, categories: 0 });
    const detail = (db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.filled_from_text'").get() as { detail: string }).detail;
    expect(detail).toBe("Filled in from the text: 2 dates, 1 correspondent, 0 categories.");
  });
});

describe("tags", () => {
  it("are offered when the text names one the library uses, never put on by the app", async () => {
    setDocumentTags(idOf("Statement.pdf"), ["Flat on Linden St", "Taxes 2024"]);
    setDocumentTags(idOf("Clinic.pdf"), ["Riverside"]);
    const letter = idOf("Letter.pdf");
    storeDocumentPages(letter, [{ page: 1, source: "ocr", text: "About the flat on Linden St, and the Riverside clinic" }]);
    fillFromText(letter);
    expect(documentTags(letter)).toEqual([]);
    const offered = (await as("mum", "GET", `/api/library/documents/${letter}/suggestions`)).json();
    // Riverside is another library's: never offered here.
    expect(offered.tags).toEqual(["Flat on Linden St"]);
  });

  it("are added to and taken off several documents at once", async () => {
    const statement = idOf("Statement.pdf");
    const letter = idOf("Letter.pdf");
    setDocumentTags(statement, ["Bank", "Old"]);
    setDocumentTags(letter, ["Old"]);
    const current = await as("mum", "POST", "/api/library/documents/tags/current", { ids: [statement, letter, idOf("Clinic.pdf")] });
    // The private library's document is not mum's to see: not counted.
    expect(current.json()).toEqual({ items: 2, tags: [{ name: "Old", count: 2 }, { name: "Bank", count: 1 }] });

    const changed = await as("mum", "POST", "/api/library/documents/tags", { ids: [statement, letter, idOf("Clinic.pdf")], add: ["House move"], remove: ["old"] });
    expect(changed.json()).toEqual({ changed: 2, forbidden: 0, failed: 1 });
    expect(documentTags(statement)).toEqual(["Bank", "House move"]);
    expect(documentTags(letter)).toEqual(["House move"]);
    const detail = (db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.tags_changed'").get() as { detail: string }).detail;
    expect(detail).toBe("Changed the tags of 2 documents.");
  });

  it("are changed in bulk only where the person may edit", async () => {
    const statement = idOf("Statement.pdf");
    const changed = await as("dad", "POST", "/api/library/documents/tags", { ids: [statement], add: ["Mine"] });
    expect(changed.json()).toEqual({ changed: 0, forbidden: 1, failed: 0 });
    expect(documentTags(statement)).toEqual([]);
    expect((await as("dad", "POST", "/api/library/documents/tags", { ids: [statement] })).statusCode).toBe(400);
  });
});

describe("a category for several documents", () => {
  const categoryOf = (id: string) => (db.prepare("SELECT category_id FROM document_item_category WHERE item_id = ?").get(id) as { category_id: string } | undefined)?.category_id ?? null;

  it("is put on, or taken off, every document the person may edit", async () => {
    const statement = idOf("Statement.pdf");
    const letter = idOf("Letter.pdf");
    const [taxes, banking] = listDocumentCategories();
    db.prepare("INSERT INTO document_item_category (item_id, category_id) VALUES (?, ?)").run(letter, banking!.id);
    db.prepare("INSERT INTO document_auto_filled (item_id, field) VALUES (?, 'category')").run(letter);

    const put = await as("mum", "POST", "/api/library/documents/category", { ids: [statement, letter, idOf("Clinic.pdf")], categoryId: taxes!.id });
    expect(put.json()).toEqual({ changed: 2, forbidden: 0, failed: 1 });
    expect([categoryOf(statement), categoryOf(letter)]).toEqual([taxes!.id, taxes!.id]);
    // Chosen by a person now, not the app's guess.
    expect(db.prepare("SELECT 1 FROM document_auto_filled WHERE item_id = ? AND field = 'category'").get(letter)).toBeUndefined();
    expect((db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.category_changed'").get() as { detail: string }).detail)
      .toBe("Put 2 documents in a category.");

    // Already there: nothing to change.
    expect((await as("mum", "POST", "/api/library/documents/category", { ids: [statement], categoryId: taxes!.id })).json()).toEqual({ changed: 0, forbidden: 0, failed: 0 });
    expect((await as("mum", "POST", "/api/library/documents/category", { ids: [statement, letter], categoryId: null })).json()).toEqual({ changed: 2, forbidden: 0, failed: 0 });
    expect([categoryOf(statement), categoryOf(letter)]).toEqual([null, null]);
  });

  it("is refused where the person may not edit, and for a category that is gone", async () => {
    const statement = idOf("Statement.pdf");
    const [taxes] = listDocumentCategories();
    expect((await as("dad", "POST", "/api/library/documents/category", { ids: [statement], categoryId: taxes!.id })).json()).toEqual({ changed: 0, forbidden: 1, failed: 0 });
    expect((await as("mum", "POST", "/api/library/documents/category", { ids: [statement], categoryId: "gone" })).statusCode).toBe(400);
    expect((await as("mum", "POST", "/api/library/documents/category", { ids: [statement] })).statusCode).toBe(400);
    expect(categoryOf(statement)).toBeNull();
  });
});
