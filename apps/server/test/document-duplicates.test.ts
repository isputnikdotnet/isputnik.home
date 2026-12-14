// Papers kept twice (docs/duplicate-documents-plan.md): the same file found by
// its hash, the same paper scanned twice found by its text and numbers, shown
// only to those who can open every copy; "Keep this one" carries over what the
// other copy had and sends it to the Bin; "Not duplicates" is remembered; a
// daily admin alert counts them.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { storeDocumentPages } from "../src/modules/library/document/text/search.js";
import { NoDocumentEngineError, setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { forgetDuplicateCache, hashPendingDocuments } from "../src/modules/library/document/duplicates/store.js";
import { fingerprintOf, numbersLevel, numbersOf, printFromBlob, printToBlob, textLevel } from "../src/modules/library/document/duplicates/fingerprint.js";
import { sweepDuplicateAlerts, duplicateAlertView } from "../src/modules/library/document/duplicates/alert.js";
import { setDocumentTags, documentTags } from "../src/modules/library/document/tags.js";
import { documentNote, setDocumentNote } from "../src/modules/library/document/details.js";
import { listAlerts } from "../src/core/alerts.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const pdf = (body: string) => Buffer.from(`%PDF-1.7\n1 0 obj\n<<${body}>>\nendobj\n%%EOF\n`, "latin1");

/** A bank statement: the words every month shares, and that month's numbers. */
const statement = (month: string, amounts: string[]) => [
  "First Example Bank statement of account for the period ending", month,
  "Account holder Anna Example account number 4402 7781 0093 sort code 20 45 77",
  "Opening balance carried forward from the previous statement period", amounts[0],
  "Card payment grocery store high street", amounts[1], "Direct debit electricity supplier monthly plan", amounts[2],
  "Salary payment received from employer limited", amounts[3], "Closing balance at the end of the statement period", amounts[4],
  "Please check this statement carefully and tell us about anything that looks wrong within thirty days",
  "Calls may be recorded for training and monitoring purposes and our lines are open every day of the week"
].join(" ");
const MARCH = statement("31/03/2025", ["1,204.50", "56.20", "71.00", "2,450.00", "3,527.30"]);
const APRIL = statement("30/04/2025", ["3,527.30", "48.75", "71.00", "2,450.00", "5,857.55"]);
/** The March statement read again from a second scan: a few OCR slips. */
// A license read from two photos: the same numbers, different misreadings.
const LICENSE = "Minnesota driver license class D DL number K123456789012 date of birth 04/12/1961 issued 03/02/2023 expires 04/12/2031 height 5-06 weight 140 eyes BRN sex F address 1234 Maple Avenue apartment 5 Minneapolis MN 55401 restrictions none endorsements none organ donor veteran no real id compliant signature holder";
const LICENSE_PHOTO = "Minnesata driver license ciass D DL nurnber K123456789012 date of birth 04/12/1961 lssued 03/02/2023 expires 04/12/2031 helght 5-06 weight 140 eyes BRN sex F adress 1234 Maple Avenue apartmont 5 Minneapolis MN 55401 restrictlons none endorsements none organ donar veteran no real id compliant slgnature holder";
const CHECK = "Pay to the order of Larissa 1,250.00 dollars memo rent 03/24/2025 check 1047 routing 091000019 account 4455667788";
const CHECK_PHOTO = "Pay to the order of Larlssa 1,250.00 dollars mamo rent 03/24/2025 check 1047 routlng 091000019 account 4455667788";
const form = (year: string, wages: string, tax: string) => `Form 1040 U.S. Individual Income Tax Return ${year} filing status married filing jointly wages salaries tips ${wages} taxable interest 120 total income ${wages} standard deduction 27700 taxable income ${tax} total tax 4,210 federal income tax withheld 5,000 refund 790 routing 091000019 account 4455667788 signature date occupation`;
const FORM_2023 = form("2023", "61,200.00", "33,500.00");
const FORM_2024 = form("2024", "64,800.00", "37,100.00");
const MARCH_AGAIN = MARCH.replace("grocery", "groccry").replace("monitoring", "rnonitoring").replace("training", "tralning");

let dir: string;
let booted: BootedApp;
let app: FastifyInstance;

const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string }).id;

async function as(who: string, method: "GET" | "POST", url: string, payload?: unknown) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress: HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

type Group = { level: string; documents: { id: string; title: string; tags: string[] }[] };
const groups = async (who: string) => ((await as(who, "GET", "/api/library/documents/duplicates")).json() as { groups: Group[] }).groups;
const titles = (group: Group) => group.documents.map((document) => document.title).sort();

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-duplicates-")));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_hashes", "document_fingerprints", "document_duplicate_dismissed", "document_duplicate_seen", "document_tags", "document_notes", "document_bin", "jobs", "admin_alerts"]) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  forgetDuplicateCache();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("dad");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(path.join(dir, ".thumbs"));
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(dir);
  for (const name of ["papers", "private"]) {
    fs.mkdirSync(path.join(dir, name));
    makeLibrary(name, { createdBy: "admin", type: "document" });
    db.prepare("UPDATE libraries SET source_path = ? WHERE id = ?").run(path.join(dir, name), name);
  }
  grant("user", "mum", "papers", "manager");
  grant("user", "admin", "papers", "manager");
  grant("user", "admin", "private", "manager");
  grant("user", "dad", "papers", "viewer");
  fs.writeFileSync(path.join(dir, "papers", "Bill.pdf"), pdf("/A 1"));
  fs.writeFileSync(path.join(dir, "papers", "Bill copy.pdf"), pdf("/A 1"));
  fs.writeFileSync(path.join(dir, "papers", "March.pdf"), pdf("/B 2"));
  fs.writeFileSync(path.join(dir, "papers", "March scan.pdf"), pdf("/C 3"));
  fs.writeFileSync(path.join(dir, "papers", "April.pdf"), pdf("/D 4"));
  fs.writeFileSync(path.join(dir, "private", "Bill.pdf"), pdf("/A 1"));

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
  await hashPendingDocuments();
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("the fingerprint of a text", () => {
  it("finds a second scan of one statement, and not the next month's", () => {
    expect(textLevel(fingerprintOf(MARCH), fingerprintOf(MARCH_AGAIN))).not.toBeNull();
    expect(textLevel(fingerprintOf(MARCH), fingerprintOf(APRIL))).toBeNull();
    expect(textLevel(fingerprintOf(MARCH), fingerprintOf(MARCH))).toBe("text");
  });

  it("matches two photos of one license by their numbers, when misreadings break up the runs of words", () => {
    // Every few words misread differently, as a phone photo is read twice.
    expect(textLevel(fingerprintOf(LICENSE), fingerprintOf(LICENSE_PHOTO))).toBeNull();
    expect(numbersLevel(fingerprintOf(LICENSE), fingerprintOf(LICENSE_PHOTO))).toBe("maybe");
    // A short check: too few words for runs, its numbers say it.
    expect(numbersLevel(fingerprintOf(CHECK), fingerprintOf(CHECK_PHOTO))).toBe("maybe");
    // Next year's form, and next month's statement: the words, never the numbers.
    expect(numbersLevel(fingerprintOf(FORM_2023), fingerprintOf(FORM_2024))).toBeNull();
    expect(numbersLevel(fingerprintOf(MARCH), fingerprintOf(APRIL))).toBeNull();
    // Too few numbers to mean anything.
    expect(numbersLevel(fingerprintOf("Dear neighbour, the garden party is on 14 June at our house, bring a dish and chairs please"), fingerprintOf("Dear neighbour, the garden party is on 14 June at our house, bring a dish and chairs please"))).toBeNull();
  });

  it("stores both halves, and reads a fingerprint stored before the words' half", () => {
    const print = fingerprintOf(CHECK);
    const back = printFromBlob(printToBlob(print));
    expect(back.minhash).toBeNull();
    expect(Array.from(back.wordSet!)).toEqual(Array.from(print.wordSet!));
    const old = printFromBlob(Buffer.alloc(256, 1));
    expect(old.wordSet).toBeNull();
    expect(old.minhash).not.toBeNull();
  });

  it("never matches a short text, and reads numbers as their digits", () => {
    expect(fingerprintOf("Milk 1.20 Bread 2.10 Total 3.30").minhash).toBeNull();
    expect(numbersOf("Total 1,234.56 on 03/14/2025, page 1")).toEqual(["03142025", "123456"]);
  });
});

describe("the same file kept twice", () => {
  it("is one group, in the filter and on each paper's page, only for those who can open both", async () => {
    const [group] = await groups("mum");
    expect(group.level).toBe("file");
    expect(titles(group)).toEqual(["Bill", "Bill copy"]);
    // The admin also sees the copy in the library mum cannot open.
    expect(titles((await groups("admin"))[0])).toEqual(["Bill", "Bill", "Bill copy"]);

    const facets = ((await as("mum", "POST", "/api/library/documents/catalog", { filters: {} })).json() as { facets: { duplicates: { id: string; count: number }[] } }).facets;
    expect(facets.duplicates).toEqual([{ id: "any", count: 2 }]);
    const filtered = (await as("mum", "POST", "/api/library/documents/catalog", { filters: { duplicates: ["any"] } })).json() as { documents: { title: string }[] };
    expect(filtered.documents.map((document) => document.title).sort()).toEqual(["Bill", "Bill copy"]);

    const detail = (await as("mum", "GET", `/api/library/documents/${idOf("Bill.pdf")}`)).json() as { document: { copies: { title: string; level: string }[] } };
    expect(detail.document.copies).toEqual([expect.objectContaining({ title: "Bill copy", level: "file", libraryName: expect.any(String) })]);
  });

  it("keeps one: the other's tags and note carry over, and it goes to the Bin", async () => {
    const keep = idOf("Bill.pdf");
    const go = idOf("Bill copy.pdf");
    setDocumentTags(go, ["tax 2025"]);
    setDocumentNote(go, "Paid by card");

    const preview = (await as("mum", "POST", "/api/library/documents/duplicates/preview", { keep, go: [go] })).json() as { others: { carried: { tags: string[]; note: boolean } }[] };
    expect(preview.others[0].carried).toMatchObject({ tags: ["tax 2025"], note: true });
    expect((await as("dad", "POST", "/api/library/documents/duplicates/keep", { keep, go: [go] })).statusCode).toBe(403);

    const kept = await as("mum", "POST", "/api/library/documents/duplicates/keep", { keep, go: [go] });
    expect(kept.statusCode).toBe(200);
    expect(documentTags(keep)).toEqual(["tax 2025"]);
    expect(documentNote(keep)).toContain("Paid by card");
    expect(db.prepare("SELECT 1 FROM document_bin WHERE item_id = ?").get(go)).toBeTruthy();
    expect(await groups("mum")).toEqual([]);
  });

  it("refuses to bin a paper that is not a copy of the one kept", async () => {
    const answer = await as("mum", "POST", "/api/library/documents/duplicates/keep", { keep: idOf("Bill.pdf"), go: [idOf("April.pdf")] });
    expect(answer.statusCode).toBe(409);
    expect(db.prepare("SELECT 1 FROM document_bin").get()).toBeUndefined();
  });

  it("keeps one of each in one go, choosing the copy a person named", async () => {
    db.prepare("UPDATE document_items SET title_manual = 1 WHERE item_id = ?").run(idOf("Bill copy.pdf"));
    const answer = (await as("mum", "POST", "/api/library/documents/duplicates/keep-same-files", {})).json() as { groups: number; binned: number };
    expect(answer).toMatchObject({ groups: 1, binned: 1 });
    expect(db.prepare("SELECT 1 FROM document_bin WHERE item_id = ?").get(idOf("Bill copy.pdf"))).toBeUndefined();
  });

  it("is not asked about again after Not duplicates", async () => {
    const ids = [idOf("Bill.pdf"), idOf("Bill copy.pdf")];
    expect((await as("dad", "POST", "/api/library/documents/duplicates/dismiss", { ids })).statusCode).toBe(403);
    expect((await as("mum", "POST", "/api/library/documents/duplicates/dismiss", { ids })).statusCode).toBe(200);
    expect(await groups("mum")).toEqual([]);
  });
});

describe("the same paper scanned twice", () => {
  it("is found by its text and numbers; another month is not", async () => {
    storeDocumentPages(idOf("March.pdf"), [{ page: 1, source: "ocr", text: MARCH }]);
    storeDocumentPages(idOf("March scan.pdf"), [{ page: 1, source: "ocr", text: MARCH_AGAIN }]);
    storeDocumentPages(idOf("April.pdf"), [{ page: 1, source: "ocr", text: APRIL }]);
    const found = (await groups("mum")).filter((group) => group.level !== "file");
    expect(found).toHaveLength(1);
    expect(titles(found[0])).toEqual(["March", "March scan"]);
  });

  it("is found by its numbers when it was photographed twice", async () => {
    storeDocumentPages(idOf("March.pdf"), [{ page: 1, source: "ocr", text: LICENSE }]);
    storeDocumentPages(idOf("March scan.pdf"), [{ page: 1, source: "ocr", text: LICENSE_PHOTO }]);
    storeDocumentPages(idOf("April.pdf"), [{ page: 1, source: "ocr", text: FORM_2023 }]);
    const found = (await groups("mum")).filter((group) => group.level !== "file");
    expect(found.map((group) => [group.level, titles(group)])).toEqual([["maybe", ["March", "March scan"]]]);
  });

  it("is two papers when a person gave them different dates", async () => {
    storeDocumentPages(idOf("March.pdf"), [{ page: 1, source: "ocr", text: MARCH }]);
    storeDocumentPages(idOf("March scan.pdf"), [{ page: 1, source: "ocr", text: MARCH_AGAIN }]);
    db.prepare("UPDATE document_items SET document_date = ? WHERE item_id = ?").run("2025-03-31", idOf("March.pdf"));
    db.prepare("UPDATE document_items SET document_date = ? WHERE item_id = ?").run("2024-03-31", idOf("March scan.pdf"));
    forgetDuplicateCache();
    expect((await groups("mum")).filter((group) => group.level !== "file")).toEqual([]);
  });
});

describe("the daily admin alert", () => {
  it("counts groups an admin can see, and clears when none are left", async () => {
    expect(sweepDuplicateAlerts()).toMatchObject({ groups: 1, fresh: 3 });
    const [alert] = listAlerts();
    expect(alert).toMatchObject({ kind: "duplicatesFound", level: "info", state: "open" });
    expect(duplicateAlertView(alert, { id: "admin", role: "admin" })?.params).toEqual({ groups: 1, papers: 3 });

    for (const name of ["Bill copy.pdf"]) fs.rmSync(path.join(dir, "papers", name));
    fs.rmSync(path.join(dir, "private", "Bill.pdf"));
    for (const library of ["papers", "private"]) {
      enqueueDocumentScan(library);
      await processDocumentScanQueue();
    }
    forgetDuplicateCache();
    expect(sweepDuplicateAlerts()).toMatchObject({ groups: 0 });
    expect(listAlerts()[0].state).toBe("cleared");
  });
});
