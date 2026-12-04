// A tag renamed or merged on Control panel › Tags is a tag of the shared table;
// documents keep theirs apart, in the documents database, matched by key
// (document/tags.ts). The rename must reach them too — at once while documents
// are open, and at the next unlock when it was made while they were locked.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import { categoriesAdminPlugin } from "../src/modules/library/audiobook/categories-routes.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { forgetForRestart, lockDocuments, setUpEncryption, unlockDocuments } from "../src/modules/library/document/keys/lock.js";
import { documentTags, setDocumentTags } from "../src/modules/library/document/tags.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const PASSPHRASE = "four unrelated plain words";
const PENDING = "documents.tag_renames_pending";

let root: string;
let booted: BootedApp;
let app: FastifyInstance;

function sharedTag(id: string, key: string, name: string): void {
  db.prepare("INSERT INTO tags (id, key, display_name) VALUES (?, ?, ?)").run(id, key, name);
}
async function rename(id: string, displayName: string) {
  const session = await booted.session("admin");
  return app.inject({ method: "PATCH", url: `/api/library/manage/tags/${id}`, remoteAddress: HOME, headers: session.headers, payload: { displayName } });
}
const pending = () => db.prepare("SELECT value FROM app_settings WHERE key = ?").get(PENDING) as { value: string } | undefined;
const sharedKeys = () => (db.prepare("SELECT key FROM tags ORDER BY key").all() as { key: string }[]).map((row) => row.key);

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-tags-")));
  forgetForRestart();
  resetDb();
  for (const table of ["document_library_keys", "taggables", "tags"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.encryption', ?)").run(PENDING);
  fs.rmSync(documentsKeyFilePath(), { force: true });
  forgetForRestart();
  makeUser("admin", "admin");
  // Real documents, as far as the main database knows them: a tag on a
  // document that does not exist is swept away when the database is opened.
  makeLibrary("papers", { createdBy: "admin", type: "document" });
  for (const id of ["doc1", "doc2", "both", "old", "new"]) {
    db.prepare("INSERT INTO library_items (id, library_id, type, folder_path) VALUES (?, 'papers', 'document', ?)").run(id, id);
  }
  booted = await bootApp({ plugins: [documentPlugin, categoriesAdminPlugin] });
  app = booted.app;
});

afterEach(async () => {
  await app.close();
  forgetForRestart();
  resetDb();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("a tag renamed on the admin page", () => {
  it("is renamed on the documents that wear it", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Tax", "House"]);
    setDocumentTags("doc2", ["tax"]);

    const response = await rename("t1", "Taxes");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ merged: false });

    expect(documentTags("doc1")).toEqual(["House", "Taxes"]);
    expect(documentTags("doc2")).toEqual(["Taxes"]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_tags WHERE key = 'tax'").get()).toEqual({ n: 0 });
    expect(pending()).toBeUndefined();
  });

  it("gives documents the new spelling when only the spelling changed", async () => {
    sharedTag("t1", "tax", "tax");
    setDocumentTags("doc1", ["tax"]);

    await rename("t1", "TAX");

    expect(documentTags("doc1")).toEqual(["TAX"]);
    expect(db.prepare("SELECT key FROM document_tags WHERE item_id = 'doc1'").get()).toEqual({ key: "tax" });
  });

  it("leaves other tags on documents alone", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Passport"]);

    await rename("t1", "Taxes");

    expect(documentTags("doc1")).toEqual(["Passport"]);
  });
});

describe("a tag merged into another on the admin page", () => {
  it("merges on documents too, and a document that wore both wears one", async () => {
    sharedTag("t1", "tax", "Tax");
    sharedTag("t2", "taxes", "taxes");
    setDocumentTags("both", ["Tax", "taxes"]);
    setDocumentTags("old", ["Tax"]);
    setDocumentTags("new", ["taxes"]);

    const response = await rename("t1", "Taxes");
    expect(response.json()).toMatchObject({ merged: true });

    expect(sharedKeys()).toEqual(["taxes"]);
    for (const id of ["both", "old", "new"]) expect(documentTags(id)).toEqual(["Taxes"]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_tags").get()).toEqual({ n: 3 });
  });

  it("takes in a tag only documents wore under the new name", async () => {
    // No shared row for "taxes": until now it was a documents-only tag.
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("old", ["Tax"]);
    setDocumentTags("new", ["taxes"]);

    await rename("t1", "Taxes");

    expect(documentTags("old")).toEqual(["Taxes"]);
    expect(documentTags("new")).toEqual(["Taxes"]);
  });
});

async function remove(id: string) {
  const session = await booted.session("admin");
  return app.inject({ method: "DELETE", url: `/api/library/manage/tags/${id}`, remoteAddress: HOME, headers: session.headers });
}

describe("a tag deleted on the admin page", () => {
  it("is taken off the documents that wear it, and only that tag", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Tax", "House"]);
    setDocumentTags("doc2", ["tax"]);

    expect((await remove("t1")).statusCode).toBe(200);

    expect(sharedKeys()).toEqual([]);
    expect(documentTags("doc1")).toEqual(["House"]);
    expect(documentTags("doc2")).toEqual([]);
    expect(pending()).toBeUndefined();
  });

  it("deleted while locked, is taken off at the next unlock", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Tax", "House"]);
    await setUpEncryption(PASSPHRASE, "admin");

    lockDocuments();
    expect((await remove("t1")).statusCode).toBe(200);
    expect(JSON.parse(pending()!.value)).toEqual([{ deleted: "tax" }]);

    await unlockDocuments({ passphrase: PASSPHRASE });
    expect(documentTags("doc1")).toEqual(["House"]);
    expect(pending()).toBeUndefined();
  });

  it("locked, a rename then a delete are applied in that order", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Tax", "House"]);
    await setUpEncryption(PASSPHRASE, "admin");

    lockDocuments();
    await rename("t1", "Taxes");
    await remove("t1");
    expect(JSON.parse(pending()!.value)).toEqual([{ from: "tax", to: "taxes", name: "Taxes" }, { deleted: "taxes" }]);

    await unlockDocuments({ passphrase: PASSPHRASE });
    expect(documentTags("doc1")).toEqual(["House"]);
  });
});

async function prune() {
  const session = await booted.session("admin");
  return app.inject({ method: "POST", url: "/api/library/manage/tags/prune", remoteAddress: HOME, headers: session.headers, payload: {} });
}

describe("removing unused tags on the admin page", () => {
  it("keeps a tag a document wears, says how many it kept, and removes the rest", async () => {
    sharedTag("t1", "tax", "Tax");
    sharedTag("t2", "spare", "Spare");
    setDocumentTags("doc1", ["Tax"]);

    const response = await prune();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ pruned: 1, kept: 1 });

    expect(sharedKeys()).toEqual(["tax"]);
    expect(documentTags("doc1")).toEqual(["Tax"]);
  });

  it("says nothing in its reply about which tag was kept, or where", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Tax"]);

    const body = (await prune()).body;
    expect(body).not.toContain("tax");
    expect(body).not.toContain("Tax");
    expect(body).not.toContain("doc1");
    expect(body).not.toContain("papers");
  });

  it("waits for an unlock while documents are locked, and removes nothing", async () => {
    sharedTag("t1", "tax", "Tax");
    sharedTag("t2", "spare", "Spare");
    setDocumentTags("doc1", ["Tax"]);
    await setUpEncryption(PASSPHRASE, "admin");

    lockDocuments();
    const response = await prune();
    expect(response.statusCode).toBe(423);
    expect(response.json()).toMatchObject({ code: "documents.locked_prune" });
    expect(sharedKeys()).toEqual(["spare", "tax"]);

    await unlockDocuments({ passphrase: PASSPHRASE });
    expect((await prune()).json()).toEqual({ pruned: 1, kept: 1 });
    expect(sharedKeys()).toEqual(["tax"]);
  });
});

describe("renamed while documents are locked", () => {
  it("waits, and reaches the documents at the next unlock", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Tax"]);
    await setUpEncryption(PASSPHRASE, "admin");
    expect(documentTags("doc1")).toEqual(["Tax"]);

    lockDocuments();
    expect((await rename("t1", "Taxes")).statusCode).toBe(200);
    expect(sharedKeys()).toEqual(["taxes"]);
    expect(JSON.parse(pending()!.value)).toEqual([{ from: "tax", to: "taxes", name: "Taxes" }]);

    expect(await unlockDocuments({ passphrase: PASSPHRASE })).toBe(true);
    expect(documentTags("doc1")).toEqual(["Taxes"]);
    expect(pending()).toBeUndefined();
  });

  it("applies several in the order they were made", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Tax"]);
    await setUpEncryption(PASSPHRASE, "admin");

    lockDocuments();
    await rename("t1", "Taxes");
    await rename("t1", "Tax returns");
    expect(JSON.parse(pending()!.value)).toHaveLength(2);

    await unlockDocuments({ passphrase: PASSPHRASE });
    expect(documentTags("doc1")).toEqual(["Tax returns"]);
  });

  it("writes down nothing about documents: only the shared tag's own names", async () => {
    sharedTag("t1", "tax", "Tax");
    setDocumentTags("doc1", ["Tax", "Passport of Anna"]);
    await setUpEncryption(PASSPHRASE, "admin");

    lockDocuments();
    await rename("t1", "Taxes");

    expect(pending()!.value).not.toContain("Passport");
    expect(pending()!.value).not.toContain("doc1");
  });
});

// The admin page lists document tags too (tag-manage-list.ts): counted only over
// the document libraries this administrator may open, and none while locked. A
// tag only documents wear is listed as document:<key> and can be renamed or
// deleted from there.
interface ListedTag { id: string; name: string; uses: Record<string, number> }
async function listed(): Promise<{ tags: ListedTag[]; documentsLocked: boolean }> {
  const session = await booted.session("admin");
  const response = await app.inject({ method: "GET", url: "/api/library/manage/tags", remoteAddress: HOME, headers: session.headers });
  expect(response.statusCode).toBe(200);
  return response.json();
}
function paper(id: string, libraryId = "papers"): void {
  db.prepare("INSERT OR IGNORE INTO library_items (id, library_id, type, folder_path) VALUES (?, ?, 'document', ?)").run(id, libraryId, id);
  db.prepare("INSERT OR IGNORE INTO document_items (item_id, relative_path, format) VALUES (?, ?, 'pdf')").run(id, `${id}.pdf`);
}

describe("document tags on the admin page", () => {
  // The administrator may open "papers"; libraries give no one a role by themselves.
  beforeEach(() => grant("user", "admin", "papers", "viewer"));

  it("counts documents per tag, and lists a tag only documents wear", async () => {
    sharedTag("t1", "tax", "Tax");
    paper("doc1");
    paper("doc2");
    setDocumentTags("doc1", ["Tax", "Passport"]);
    setDocumentTags("doc2", ["tax"]);

    const { tags, documentsLocked } = await listed();
    expect(documentsLocked).toBe(false);
    expect(tags.find((tag) => tag.id === "t1")?.uses.documents).toBe(2);
    expect(tags.find((tag) => tag.id === "document:passport")).toMatchObject({ name: "Passport", uses: { documents: 1 } });
  });

  it("leaves out documents in a library this administrator may not open", async () => {
    makeUser("mum");
    makeLibrary("mums", { createdBy: "mum", type: "document", ownerId: "mum", ownerType: "user" });
    paper("secret", "mums");
    setDocumentTags("secret", ["Diagnosis"]);

    const { tags } = await listed();
    expect(tags.some((tag) => tag.name === "Diagnosis")).toBe(false);
    const session = await booted.session("admin");
    const response = await app.inject({ method: "DELETE", url: "/api/library/manage/tags/document:diagnosis", remoteAddress: HOME, headers: session.headers });
    expect(response.statusCode).toBe(404);
    expect(documentTags("secret")).toEqual(["Diagnosis"]);
  });

  it("renames and deletes a tag only documents wear", async () => {
    paper("doc1");
    setDocumentTags("doc1", ["Pasport", "House"]);

    const renamed = await rename("document:pasport", "Passport");
    expect(renamed.statusCode).toBe(200);
    expect(documentTags("doc1")).toEqual(["House", "Passport"]);

    expect((await remove("document:passport")).statusCode).toBe(200);
    expect(documentTags("doc1")).toEqual(["House"]);
  });

  it("shows no document counts while locked, and says so", async () => {
    sharedTag("t1", "tax", "Tax");
    paper("doc1");
    setDocumentTags("doc1", ["Tax", "Passport"]);
    await setUpEncryption(PASSPHRASE, "admin");
    lockDocuments();

    const { tags, documentsLocked } = await listed();
    expect(documentsLocked).toBe(true);
    expect(tags.find((tag) => tag.id === "t1")?.uses.documents).toBe(0);
    expect(tags.some((tag) => tag.id.startsWith("document:"))).toBe(false);
    expect((await rename("document:passport", "Passports")).statusCode).toBe(423);
  });
});
