// A document's correspondent and note, its history and reading it again (the
// details panel): kept in the documents database, set by whoever may edit, and
// saying nothing to someone who may not open the library.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { homePlugin } from "../src/modules/home/index.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { NoDocumentEngineError, setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;

interface Doc { id: string; title: string; correspondent: string | null; note?: string; textState?: string; canSeeHistory?: boolean }
interface Catalog {
  total: number;
  documents: Doc[];
  facets: { correspondents: { name: string; count: number }[] };
}

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string }).id;

async function as(who: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, opts: { remoteAddress?: string; kind?: "device" } = {}) {
  const session = await booted.session(who, opts.kind ? { kind: opts.kind } : {});
  return app.inject({ method, url, remoteAddress: opts.remoteAddress ?? HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
const catalog = async (who: string, filters: Record<string, string[]> = {}, opts: { remoteAddress?: string } = {}) =>
  (await as(who, "POST", "/api/library/documents/catalog", { sort: "title", filters }, opts)).json() as Catalog;

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-details-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-details-thumbs-"));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_item_category", "document_item_correspondent", "document_notes", "activity_logs", "item_model_scans", "jobs"]) {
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
  booted = await bootApp({ plugins: [documentPlugin, homePlugin] });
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

const search = async (who: string, q: string) =>
  ((await as(who, "POST", "/api/library/documents/catalog", { sort: "title", q })).json() as Catalog).documents.map((doc) => doc.title);
const edit = (who: string, relativePath: string, body: Record<string, unknown>) =>
  as(who, "PATCH", `/api/library/documents/${idOf(relativePath)}`, body);
const detail = async (who: string, relativePath: string) =>
  ((await as(who, "GET", `/api/library/documents/${idOf(relativePath)}`)).json() as { document: Doc }).document;

describe("a document's correspondent and note", () => {
  it("are set by whoever may edit, come back with it, and clear when blank", async () => {
    const res = await edit("mum", "Tax 2024.pdf", { correspondent: "  Tax   Office ", note: "Paid in full.\r\nKeep 7 years." });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { document: Doc }).document).toMatchObject({ correspondent: "Tax Office", note: "Paid in full.\nKeep 7 years.", canDelete: false });
    expect(await detail("dad", "Tax 2024.pdf")).toMatchObject({ correspondent: "Tax Office", note: "Paid in full.\nKeep 7 years." });

    await edit("mum", "Tax 2024.pdf", { correspondent: "", note: "   " });
    expect(await detail("mum", "Tax 2024.pdf")).toMatchObject({ correspondent: null, note: "" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM docs.document_notes").get()).toEqual({ n: 0 });
  });

  it("are not set by a viewer, nor by someone who cannot open the library", async () => {
    expect((await edit("dad", "Passport.pdf", { note: "x" })).statusCode).toBe(403);
    expect((await edit("guest", "Passport.pdf", { correspondent: "x" })).statusCode).toBe(404);
  });

  it("keeps one spelling of a correspondent typed differently", async () => {
    await edit("mum", "Tax 2024.pdf", { correspondent: "Tax Office" });
    await edit("mum", "Tax 2025.pdf", { correspondent: "tax office" });
    expect((await detail("mum", "Tax 2025.pdf")).correspondent).toBe("Tax Office");
  });

  it("lives in the documents database, not the main one", async () => {
    await edit("mum", "Passport.pdf", { correspondent: "Passport Office", note: "Renew in 2030" });
    expect(db.prepare("SELECT name FROM docs.document_item_correspondent").all()).toEqual([{ name: "Passport Office" }]);
    expect(db.prepare("SELECT body FROM docs.document_notes").all()).toEqual([{ body: "Renew in 2030" }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM main.sqlite_master WHERE name IN ('document_item_correspondent', 'document_notes')").get()).toEqual({ n: 0 });
  });
});

describe("filtering and searching by correspondent and note", () => {
  beforeEach(async () => {
    await edit("mum", "Tax 2024.pdf", { correspondent: "Tax Office" });
    await edit("mum", "Tax 2025.pdf", { correspondent: "Tax Office", note: "Ask the accountant" });
    await edit("mum", "Passport.pdf", { correspondent: "Passport Office" });
    await edit("guest", "Secret.pdf", { correspondent: "Tax Office", note: "accountant" });
  });

  it("counts and narrows only what the asker may open", async () => {
    const all = await catalog("mum");
    expect(all.facets.correspondents).toEqual([{ name: "Tax Office", count: 2 }, { name: "Passport Office", count: 1 }]);
    expect((await catalog("mum", { correspondents: ["tax office"] })).documents.map((doc) => doc.title)).toEqual(["Tax 2024", "Tax 2025"]);
    expect((await catalog("mum", { correspondents: ["Tax Office", "Passport Office"] })).total).toBe(3);
    expect((await catalog("mum", {}, { remoteAddress: OUTSIDE })).facets.correspondents).toEqual([]);
  });

  it("finds a document by who it is from and by its note", async () => {
    expect(await search("mum", "passport off")).toEqual(["Passport"]);
    expect(await search("mum", "accountant")).toEqual(["Tax 2025"]);
    // A LIKE wildcard typed in the search is a character, not a wildcard.
    expect(await search("mum", "%")).toEqual([]);
  });

  it("waits with the document in the recycle bin, and goes with it for good", async () => {
    db.prepare("UPDATE assignments SET role = 'manager' WHERE subject_id = 'mum' AND object_id = 'papers'").run();
    const id = idOf("Tax 2025.pdf");
    expect((await as("mum", "POST", "/api/library/documents/delete", { ids: [id] })).statusCode).toBe(200);
    // In the bin it keeps them, for a restore; it is in no count meanwhile.
    expect(db.prepare("SELECT COUNT(*) AS n FROM docs.document_notes").get()).toEqual({ n: 2 });
    expect((await catalog("mum")).facets.correspondents).toEqual([{ name: "Passport Office", count: 1 }, { name: "Tax Office", count: 1 }]);
    expect((await as("mum", "POST", "/api/library/documents/bin/purge", { ids: [id] })).statusCode).toBe(200);
    expect(db.prepare("SELECT COUNT(*) AS n FROM docs.document_notes").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM docs.document_item_correspondent").get()).toEqual({ n: 3 });
  });
});

describe("a document's history", () => {
  it("lists what happened to it, newest first, for administrators only", async () => {
    grant("user", "admin", "papers", "manager");
    const id = idOf("Passport.pdf");
    await as("mum", "GET", `/api/library/documents/${id}/file`);
    await edit("mum", "Passport.pdf", { note: "seen" });
    expect((await detail("admin", "Passport.pdf")).canSeeHistory).toBe(true);
    expect((await detail("mum", "Passport.pdf")).canSeeHistory).toBe(false);

    const res = await as("admin", "GET", `/api/library/documents/${id}/history`);
    expect(res.statusCode).toBe(200);
    const history = res.json() as { events: { event: string; who: string | null; outside: boolean }[]; source: string };
    expect(history.events.map((event) => event.event)).toEqual(["edited", "viewed"]);
    expect(history.events[1]).toMatchObject({ outside: false });
    expect(history.source).toBe("scan");

    expect((await as("mum", "GET", `/api/library/documents/${id}/history`)).statusCode).toBe(404);
    expect((await as("guest", "GET", `/api/library/documents/${id}/history`)).statusCode).toBe(404);
  });
});

describe("reading one document again", () => {
  it("forgets that it was read and queues it, for whoever may edit", async () => {
    const id = idOf("Passport.pdf");
    db.prepare("INSERT OR REPLACE INTO item_model_scans (item_id, pass, model, status) VALUES (?, 'ocr', 'x', 'ok')").run(id);
    expect((await detail("mum", "Passport.pdf")).textState).toBe("read");

    expect((await as("dad", "POST", `/api/library/documents/${id}/read-text`)).statusCode).toBe(403);
    const res = await as("mum", "POST", `/api/library/documents/${id}/read-text`);
    expect(res.statusCode).toBe(200);
    expect((res.json() as { document: Doc }).document.textState).toBe("waiting");
    expect(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type = 'SCAN_DOCUMENT_TEXT' AND payload LIKE '%papers%'").get()).toEqual({ n: 1 });
  });
});

describe("expiry and archiving (lifecycle L1)", () => {
  const day = (offset: number) => {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  const titles = async (who: string, status?: string[]) =>
    ((await as(who, "POST", "/api/library/documents/catalog", { sort: "title", filters: status ? { status } : {} })).json() as Catalog).documents.map((doc) => doc.title);
  const archive = (who: string, relativePath: string, archived: boolean) =>
    as(who, "POST", `/api/library/documents/${idOf(relativePath)}/archive`, { archived });

  it("keeps a valid-until date, with automatic archiving that goes when the date does", async () => {
    const res = await edit("mum", "Passport.pdf", { expiresOn: day(30), autoArchive: true });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { document: Record<string, unknown> }).document).toMatchObject({ expiresOn: day(30), autoArchive: true, archivedAt: null });
    await edit("mum", "Passport.pdf", { expiresOn: null });
    expect(await detail("mum", "Passport.pdf")).toMatchObject({ expiresOn: null, autoArchive: false });
    expect((await edit("mum", "Passport.pdf", { expiresOn: "2026-02-30" })).statusCode).toBe(400);
    expect((await edit("dad", "Passport.pdf", { expiresOn: day(3) })).statusCode).toBe(403);
    // It lives in the documents database.
    expect(db.prepare("SELECT COUNT(*) AS n FROM main.sqlite_master WHERE name = 'document_lifecycle'").get()).toEqual({ n: 0 });
  });

  it("archives a document out of the everyday list, search and counts, and back", async () => {
    await edit("mum", "Tax 2024.pdf", { correspondent: "Tax Office", tags: ["Filed"] });
    expect((await archive("dad", "Tax 2024.pdf", true)).statusCode).toBe(403);
    const res = await archive("mum", "Tax 2024.pdf", true);
    expect(res.statusCode).toBe(200);
    expect((res.json() as { document: Record<string, unknown> }).document).toMatchObject({ archivedBy: "mum" });
    expect((res.json() as { document: { archivedAt: string | null } }).document.archivedAt).not.toBeNull();

    expect(await titles("mum")).toEqual(["Passport", "Tax 2025"]);
    expect(await search("mum", "tax 2024")).toEqual([]);
    expect(await titles("mum", ["archived"])).toEqual(["Tax 2024"]);
    expect(await titles("mum", ["active", "archived"])).toEqual(["Passport", "Tax 2024", "Tax 2025"]);
    const all = await catalog("mum");
    // Counted under Archived, and in no other facet.
    expect((all.facets as unknown as { status: { id: string; count: number }[] }).status).toEqual([
      { id: "active", count: 2 }, { id: "expiring", count: 0 }, { id: "expired", count: 0 }, { id: "archived", count: 1 },
      { id: "scheduled", count: 0 }
    ]);
    expect(all.facets.correspondents).toEqual([]);
    // Still openable on its own page, by anyone who may open the library.
    expect((await detail("dad", "Tax 2024.pdf")).title).toBe("Tax 2024");

    await archive("mum", "Tax 2024.pdf", false);
    expect(await titles("mum")).toEqual(["Passport", "Tax 2024", "Tax 2025"]);
    const events = (db.prepare("SELECT event FROM activity_logs WHERE target_id = ? ORDER BY created_at").all(idOf("Tax 2024.pdf")) as { event: string }[]).map((row) => row.event);
    expect(events).toContain("library.document.archived");
    expect(events).toContain("library.document.unarchived");
  });

  it("sorts what is expiring soon from what has expired, and counts both as due", async () => {
    await edit("mum", "Passport.pdf", { expiresOn: day(-1) });
    await edit("mum", "Tax 2024.pdf", { expiresOn: day(0) });
    await edit("mum", "Tax 2025.pdf", { expiresOn: day(61) });
    await edit("guest", "Secret.pdf", { expiresOn: day(-5) });
    expect(await titles("mum", ["expired"])).toEqual(["Passport"]);
    expect(await titles("mum", ["expiring"])).toEqual(["Tax 2024"]);
    const answer = (await as("mum", "POST", "/api/library/documents/catalog", {})).json() as { due: { expiring: number; expired: number } };
    // Only what she may open: the other library's expired paper is not hers to count.
    expect(answer.due).toEqual({ expiring: 1, expired: 1 });
    await edit("mum", "Tax 2025.pdf", { expiresOn: day(60) });
    expect(await titles("mum", ["expiring"])).toEqual(["Tax 2024", "Tax 2025"]);
    // Archived, a paper is no longer due.
    await archive("mum", "Passport.pdf", true);
    expect(((await as("mum", "POST", "/api/library/documents/catalog", {})).json() as { due: { expired: number } }).due.expired).toBe(0);
  });

  it("sorts by valid until, soonest first, papers without one last", async () => {
    await edit("mum", "Tax 2025.pdf", { expiresOn: day(90) });
    await edit("mum", "Passport.pdf", { expiresOn: day(-3) });
    const sorted = ((await as("mum", "POST", "/api/library/documents/catalog", { sort: "expires" })).json() as Catalog).documents.map((doc) => doc.title);
    expect(sorted).toEqual(["Passport", "Tax 2025", "Tax 2024"]);
  });

  it("archives by itself only what has expired and was set to, once", async () => {
    const { runDocumentLifecycle } = await import("../src/modules/library/document/lifecycle.js");
    await edit("mum", "Passport.pdf", { expiresOn: day(-1), autoArchive: true });
    await edit("mum", "Tax 2024.pdf", { expiresOn: day(-1) });
    await edit("mum", "Tax 2025.pdf", { expiresOn: day(0), autoArchive: true });
    expect(runDocumentLifecycle()).toEqual({ archived: 1, locked: false });
    expect(runDocumentLifecycle()).toEqual({ archived: 0, locked: false });
    expect(await titles("mum", ["archived"])).toEqual(["Passport"]);
    expect(await detail("mum", "Passport.pdf")).toMatchObject({ archivedBy: null });
    // Restored by hand, it is not archived again the same day.
    await archive("mum", "Passport.pdf", false);
    await edit("mum", "Passport.pdf", { autoArchive: false });
    expect(runDocumentLifecycle()).toEqual({ archived: 0, locked: false });
  });

  it("puts a due count on the Home card for someone who may open those papers", async () => {
    await edit("mum", "Passport.pdf", { expiresOn: day(-1) });
    const card = async (who: string) => (await as(who, "GET", "/api/home/libraries")).json() as { documentsDue?: number };
    expect((await card("mum")).documentsDue).toBe(1);
    expect(await card("guest")).not.toHaveProperty("documentsDue");
  });
});

describe("managing correspondents (administrators)", () => {
  const URL = "/api/library/manage/document-correspondents";
  type List = { correspondents: { key: string; name: string; documents: number }[] };
  beforeEach(async () => {
    grant("user", "admin", "papers", "manager");
    await edit("mum", "Tax 2024.pdf", { correspondent: "Tax Office" });
    await edit("mum", "Tax 2025.pdf", { correspondent: "IRS" });
    await edit("mum", "Passport.pdf", { correspondent: "Passport Office" });
    await edit("guest", "Secret.pdf", { correspondent: "IRS" });
  });

  it("lists the names on documents of libraries the administrator may edit, and no others", async () => {
    const list = (await as("admin", "GET", URL)).json() as List;
    expect(list.correspondents).toEqual([
      { key: "irs", name: "IRS", documents: 1, words: [] },
      { key: "passport office", name: "Passport Office", documents: 1, words: [] },
      { key: "tax office", name: "Tax Office", documents: 1, words: [] }
    ]);
    expect((await as("mum", "GET", URL)).statusCode).toBe(403);
  });

  it("renames, merging into a name already in use, only where the administrator may edit", async () => {
    const res = await as("admin", "POST", `${URL}/rename`, { key: "irs", name: "Tax office" });
    expect(res.statusCode).toBe(200);
    expect((res.json() as List).correspondents).toEqual([
      { key: "passport office", name: "Passport Office", documents: 1, words: [] },
      { key: "tax office", name: "Tax office", documents: 2, words: [] }
    ]);
    expect((await detail("mum", "Tax 2024.pdf")).correspondent).toBe("Tax office");
    // The other library's paper, which the administrator cannot edit, keeps its own.
    expect(db.prepare("SELECT name FROM docs.document_item_correspondent WHERE item_id = ?").get(idOf("Secret.pdf"))).toEqual({ name: "IRS" });
    // The log says how many, never who.
    const logged = db.prepare("SELECT detail FROM activity_logs WHERE event = 'library.document.correspondent_renamed'").all() as { detail: string }[];
    expect(logged).toEqual([{ detail: "Renamed a correspondent on 1 document." }]);
  });

  it("takes a name off documents, and says so for one that is on none", async () => {
    const res = await as("admin", "POST", `${URL}/remove`, { key: "passport office" });
    expect(res.statusCode).toBe(200);
    expect((await detail("mum", "Passport.pdf")).correspondent).toBeNull();
    expect((await as("admin", "POST", `${URL}/remove`, { key: "passport office" })).statusCode).toBe(404);
    expect((await as("admin", "POST", `${URL}/rename`, { key: "nobody", name: "X" })).statusCode).toBe(404);
  });
});

describe("retention rules (lifecycle L3)", () => {
  const day = (offset: number) => {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  type Plan = { mode: string; source: string; disposeDate: string | null; missing: string | null; protected: boolean };
  const plan = async (who: string, file: string) => ((await detail(who, file)) as unknown as { retention: Plan }).retention;
  const switchAuto = async (on: boolean) => as("admin", "PUT", "/api/library/document-bin/settings", { autoDisposal: on });
  beforeEach(() => { grant("user", "admin", "papers", "manager"); });

  it("adds months on the calendar, clamped to the month's end", async () => {
    const { addPeriod } = await import("../src/modules/library/document/retention.js");
    expect(addPeriod("2025-01-31", 1, 0)).toBe("2025-02-28");
    expect(addPeriod("2024-01-31", 1, 0)).toBe("2024-02-29");
    expect(addPeriod("2024-02-29", 12, 0)).toBe("2025-02-28");
    expect(addPeriod("2025-03-10", 84, 0)).toBe("2032-03-10");
    expect(addPeriod("2025-12-20", 0, 30)).toBe("2026-01-19");
  });

  it("keeps everything forever until someone chooses otherwise", async () => {
    expect(await plan("admin", "Passport.pdf")).toMatchObject({ mode: "keep", source: "none", disposeDate: null });
  });

  it("works out a document's own rule, counted from each kind of date", async () => {
    await edit("admin", "Passport.pdf", { documentDate: "2020-05-01", retention: "delete", retentionFrom: "paper", retentionMonths: 84 });
    expect(await plan("admin", "Passport.pdf")).toMatchObject({ mode: "delete", source: "document", disposeDate: "2027-05-01" });
    await edit("admin", "Passport.pdf", { retention: "delete", retentionFrom: "expiry", retentionDays: 30 });
    expect(await plan("admin", "Passport.pdf")).toMatchObject({ disposeDate: null, missing: "expiry" });
    await edit("admin", "Passport.pdf", { expiresOn: "2030-01-10" });
    expect((await plan("admin", "Passport.pdf")).disposeDate).toBe("2030-02-09");
    await edit("admin", "Passport.pdf", { retention: "delete", retentionFrom: "date", disposeOn: "2031-06-01" });
    expect((await plan("admin", "Passport.pdf")).disposeDate).toBe("2031-06-01");
    // A rule needs its period or its date.
    expect((await edit("admin", "Passport.pdf", { retention: "delete", retentionFrom: "paper" })).statusCode).toBe(400);
    expect((await edit("admin", "Passport.pdf", { retention: "delete", retentionFrom: "date" })).statusCode).toBe(400);
  });

  it("is set only by someone who may delete in the library", async () => {
    // Mum may edit Papers but not delete there.
    expect((await edit("mum", "Passport.pdf", { retention: "delete", retentionFrom: "added", retentionDays: 30 })).statusCode).toBe(403);
    expect((await edit("mum", "Passport.pdf", { note: "fine" })).statusCode).toBe(200);
  });

  it("follows a category's rule only when told to, and an explicit Keep forever wins", async () => {
    const { listDocumentCategories } = await import("../src/modules/library/document/categories.js");
    const { seedDocumentCategories } = await import("../src/modules/library/document/categories.js");
    seedDocumentCategories();
    const taxes = listDocumentCategories().find((category) => category.name === "Taxes")!.id;
    await edit("admin", "Tax 2024.pdf", { categoryId: taxes, documentDate: "2018-04-15", retention: "category" });
    await edit("admin", "Tax 2025.pdf", { categoryId: taxes, documentDate: "2018-04-15" });
    // The preview says what a rule would do, before it is saved.
    const preview = (await as("admin", "POST", `/api/library/manage/document-categories/${taxes}/retention/preview`, { rule: { from: "paper", months: 84, days: 0 } })).json();
    expect(preview).toEqual({ documents: 1, earliest: "2025-04-15", dueNow: 1 });
    expect((await as("admin", "PUT", `/api/library/manage/document-categories/${taxes}/retention`, { rule: { from: "paper", months: 84, days: 0 } })).statusCode).toBe(200);
    expect(await plan("admin", "Tax 2024.pdf")).toMatchObject({ mode: "category", source: "category", disposeDate: "2025-04-15" });
    expect(await plan("admin", "Tax 2025.pdf")).toMatchObject({ mode: "keep", disposeDate: null });
    // Scheduled shows in the Status facet.
    const facets = ((await as("admin", "POST", "/api/library/documents/catalog", { filters: { status: ["scheduled"] } })).json() as { documents: { title: string }[] });
    expect(facets.documents.map((doc) => doc.title)).toEqual(["Tax 2024"]);
  });

  it("bins nothing while automatic deletion is off, and only what is due once it is on", async () => {
    const { runRetention } = await import("../src/modules/library/document/retention.js");
    await edit("admin", "Passport.pdf", { documentDate: day(-400), retention: "delete", retentionFrom: "paper", retentionMonths: 12 });
    await edit("admin", "Tax 2024.pdf", { documentDate: day(-10), retention: "delete", retentionFrom: "paper", retentionMonths: 12 });
    expect(runRetention()).toEqual({ binned: 0, skipped: "off" });
    expect((await as("mum", "PUT", "/api/library/document-bin/settings", { autoDisposal: true })).statusCode).toBe(403);
    await switchAuto(true);
    expect(runRetention()).toEqual({ binned: 1, skipped: null });
    expect(runRetention()).toEqual({ binned: 0, skipped: null });
    const bin = (await as("admin", "GET", "/api/library/documents/bin")).json() as { documents: { title: string; reason: string; binnedBy: string | null }[] };
    expect(bin.documents).toEqual([expect.objectContaining({ title: "Passport", reason: "retention", binnedBy: null })]);
  });

  it("never touches a protected document, and a restored one is kept forever after", async () => {
    const { runRetention } = await import("../src/modules/library/document/retention.js");
    const passport = idOf("Passport.pdf");
    await edit("admin", "Passport.pdf", { documentDate: day(-400), retention: "delete", retentionFrom: "paper", retentionMonths: 12 });
    await as("admin", "POST", `/api/library/documents/${passport}/protect`, { protected: true });
    await switchAuto(true);
    expect(runRetention()).toEqual({ binned: 0, skipped: null });
    await as("admin", "POST", `/api/library/documents/${passport}/protect`, { protected: false });
    expect(runRetention().binned).toBe(1);
    await as("admin", "POST", "/api/library/documents/bin/restore", { ids: [passport] });
    expect(await plan("admin", "Passport.pdf")).toMatchObject({ mode: "keep", disposeDate: null });
    expect(runRetention().binned).toBe(0);
  });
});
