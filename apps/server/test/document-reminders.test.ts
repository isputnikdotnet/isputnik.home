// Email reminders about expiring documents (reminders.ts): off until an
// administrator turns them on, only with a mail relay, never with a title, once
// per document, person and date, and only to people who may open the document.
import { vi } from "vitest";

// Only the transport is faked; the switch and "is mail set up" stay real.
vi.mock("../src/core/mail.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/core/mail.js")>();
  return { ...actual, sendMail: vi.fn(async () => {}) };
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sendMail } from "../src/core/mail.js";
import { sendDisposalNotices, sendExpiryReminders } from "../src/modules/library/document/reminders.js";
import { setAutoDisposal } from "../src/modules/library/document/retention.js";
import { db } from "../src/db.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { homePlugin } from "../src/modules/home/index.js";
import { notificationsPlugin } from "../src/core/notification-routes.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "../src/modules/library/document/scanner.js";
import { NoDocumentEngineError, setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");

let dir: string;
let thumbs: string;
let booted: BootedApp;
let app: FastifyInstance;


const idOf = (relativePath: string) =>
  (db.prepare("SELECT library_items.id FROM library_items JOIN document_items ON document_items.item_id = library_items.id WHERE document_items.relative_path = ? AND library_items.deleted_at IS NULL").get(relativePath) as { id: string }).id;

async function as(who: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, opts: { remoteAddress?: string; kind?: "device" } = {}) {
  const session = await booted.session(who, opts.kind ? { kind: opts.kind } : {});
  return app.inject({ method, url, remoteAddress: opts.remoteAddress ?? HOME, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-reminders-")));
  thumbs = fs.mkdtempSync(path.join(os.tmpdir(), "documents-reminders-thumbs-"));
  resetDb();
  for (const table of ["document_items", "document_pages", "document_text", "document_item_category", "document_item_correspondent", "document_notes", "activity_logs", "item_model_scans", "jobs", "document_lifecycle", "document_reminders_sent", "document_disposal_notices"]) {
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
  booted = await bootApp({ plugins: [documentPlugin, homePlugin, notificationsPlugin] });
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

const day = (offset: number) => {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const edit = (who: string, relativePath: string, body: Record<string, unknown>) =>
  as(who, "PATCH", `/api/library/documents/${idOf(relativePath)}`, body);
const mail = vi.mocked(sendMail);
const configureMail = () => db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('mail_settings', ?)").run(JSON.stringify({
  host: "smtp.test", port: 587, secure: false, username: "", password: "", fromAddress: "home@test.local", fromName: "Home"
}));
const switchOn = () => db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('notification_settings', ?)").run(JSON.stringify({ documentReminders: true }));
const sentTo = () => mail.mock.calls.map(([message]) => (message as { to: string }).to).sort();

describe("email reminders about expiring documents", () => {
  beforeEach(async () => {
    mail.mockClear();
    db.prepare("DELETE FROM app_settings WHERE key IN ('mail_settings', 'notification_settings')").run();
    await edit("mum", "Passport.pdf", { expiresOn: day(20) });
    await edit("mum", "Tax 2024.pdf", { expiresOn: day(-2) });
    await edit("guest", "Secret.pdf", { expiresOn: day(5) });
  });

  it("are not sent until switched on, and not without a mail relay", () => {
    configureMail();
    expect(sendExpiryReminders()).toBe(0);
    db.prepare("DELETE FROM app_settings WHERE key = 'mail_settings'").run();
    switchOn();
    expect(sendExpiryReminders()).toBe(0);
    expect(mail).not.toHaveBeenCalled();
  });

  it("go to each person who may open the papers, counted, with no title in them", () => {
    configureMail();
    switchOn();
    expect(sendExpiryReminders()).toBe(3);
    // mum and dad open "papers"; guest opens "other"; admin opens neither here.
    const users = (db.prepare("SELECT id, email FROM users").all() as { id: string; email: string }[]);
    const email = (id: string) => users.find((user) => user.id === id)!.email;
    expect(sentTo()).toEqual([email("dad"), email("guest"), email("mum")].sort());
    const toMum = mail.mock.calls.find(([message]) => (message as { to: string }).to === email("mum"))![0] as { subject: string; text: string; html: string };
    expect(toMum.text).toContain("1 document expires within the next 60 days.");
    expect(toMum.text).toContain("1 document has expired.");
    for (const word of ["Passport", "Tax 2024", "Secret", ".pdf"]) {
      expect(`${toMum.subject} ${toMum.text} ${toMum.html}`).not.toContain(word);
    }
  });

  it("are sent once per document and date, and again for a new date", async () => {
    configureMail();
    switchOn();
    sendExpiryReminders();
    mail.mockClear();
    expect(sendExpiryReminders()).toBe(0);
    await edit("mum", "Passport.pdf", { expiresOn: day(25) });
    expect(sendExpiryReminders()).toBe(2);
    // What was told is kept in the documents database.
    expect((db.prepare("SELECT COUNT(*) AS n FROM docs.document_reminders_sent").get() as { n: number }).n).toBeGreaterThan(0);
  });

  it("skip archived documents", async () => {
    configureMail();
    switchOn();
    for (const file of ["Passport.pdf", "Tax 2024.pdf"]) {
      await as("mum", "POST", `/api/library/documents/${idOf(file)}/archive`, { archived: true });
    }
    expect(sendExpiryReminders()).toBe(1);
  });

  it("can be switched on from the Notifications settings only with a relay", async () => {
    const off = await as("admin", "PUT", "/api/config/notifications", { shareNotifications: false, recommendationNotifications: false, documentReminders: true });
    expect(off.statusCode).toBe(400);
    configureMail();
    const on = await as("admin", "PUT", "/api/config/notifications", { shareNotifications: false, recommendationNotifications: false, documentReminders: true });
    expect(on.statusCode).toBe(200);
    expect((on.json() as { notifications: { documentReminders: boolean } }).notifications.documentReminders).toBe(true);
  });
});

describe("notice before a retention rule deletes", () => {
  beforeEach(async () => {
    mail.mockClear();
    db.prepare("DELETE FROM app_settings WHERE key IN ('mail_settings', 'notification_settings', 'documents.auto_disposal')").run();
    // A rule ends in deletion, so setting one, or keeping a paper, needs the right to delete.
    db.prepare("UPDATE assignments SET role = 'manager' WHERE subject_id IN ('mum', 'guest')").run();
    await edit("mum", "Passport.pdf", { retention: "delete", retentionFrom: "date", disposeOn: day(10) });
    await edit("mum", "Tax 2024.pdf", { retention: "delete", retentionFrom: "date", disposeOn: day(40) });
    await edit("guest", "Secret.pdf", { retention: "delete", retentionFrom: "date", disposeOn: day(3) });
    configureMail();
    switchOn();
  });

  it("is sent only while automatic deletion is on", () => {
    expect(sendDisposalNotices()).toBe(0);
  });

  it("tells those who could keep them, two weeks ahead, once, without a title", () => {
    setAutoDisposal(true, "admin");
    // mum and guest may delete where their papers are; dad only views.
    expect(sendDisposalNotices()).toBe(2);
    expect(sentTo()).toEqual(["guest@test.local", "mum@test.local"].sort());
    const toMum = mail.mock.calls.map(([message]) => message as { to: string; text: string }).find((message) => message.to.startsWith("mum"))!;
    expect(toMum.text).toContain("1 document is due to go to the recycle bin by its retention rule");
    expect(toMum.text).not.toContain("Passport");
    // Told once; a new date is told afresh.
    expect(sendDisposalNotices()).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_disposal_notices").get()).toEqual({ n: 2 });
  });
});
