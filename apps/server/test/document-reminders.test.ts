// Email reminders about expiring documents (reminders.ts; docs/documents-plan.md,
// L1, "per paper"): set on a paper for chosen people, sent when due, only with a
// mail relay and the server's switch, never with a title, once per paper, person,
// kind and date, and only to people who can still open the paper.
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
  for (const table of ["document_items", "document_pages", "document_text", "document_item_category", "document_item_correspondent", "document_notes", "activity_logs", "item_model_scans", "jobs", "document_lifecycle", "document_reminders", "document_reminders_sent", "document_disposal_notices"]) {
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

describe("email reminders set on a paper", () => {
  // Seed users' ids are their names.
  const forUser = (...names: string[]) => names.map((name) => ({ type: "user", id: name }));
  const remind = (who: string, file: string, reminder: unknown, extra: Record<string, unknown> = {}) => edit(who, file, { ...extra, reminder });
  const detailOf = async (who: string, file: string) =>
    ((await as(who, "GET", `/api/library/documents/${idOf(file)}`)).json() as { document: { reminder: { recipients: { name: string }[] } | null; reminderDelivery: string | null } }).document;

  beforeEach(async () => {
    mail.mockClear();
    db.prepare("DELETE FROM app_settings WHERE key IN ('mail_settings', 'notification_settings')").run();
    db.prepare("DELETE FROM document_reminders").run();
    configureMail();
  });

  it("go only to the people chosen on the paper, naming the library and date, never the paper", async () => {
    expect((await remind("mum", "Passport.pdf", { leadDays: 30, onDay: true, recipients: forUser("mum") }, { expiresOn: day(20) })).statusCode).toBe(200);
    // A date with no reminder tells nobody, though dad can open it.
    await edit("mum", "Tax 2024.pdf", { expiresOn: day(5) });
    expect(sendExpiryReminders()).toBe(1);
    expect(sentTo()).toEqual(["mum@test.local"]);
    const message = mail.mock.calls[0][0] as { subject: string; text: string; html: string };
    expect(message.text).toContain("A document in “papers” expires on");
    for (const word of ["Passport", "Tax", ".pdf"]) expect(`${message.subject} ${message.text} ${message.html}`).not.toContain(word);
  });

  it("wait for the lead time, tell once, and again on the day only when asked", async () => {
    await remind("mum", "Passport.pdf", { leadDays: 7, onDay: false, recipients: forUser("mum", "dad") }, { expiresOn: day(20) });
    expect(sendExpiryReminders()).toBe(0);
    await edit("mum", "Passport.pdf", { expiresOn: day(5) });
    expect(sendExpiryReminders()).toBe(2);
    expect(sendExpiryReminders()).toBe(0);
    // Expiring today with "on the day" off: nothing more.
    await edit("mum", "Passport.pdf", { expiresOn: day(0) });
    expect(sendExpiryReminders()).toBe(0);
    await remind("mum", "Passport.pdf", { leadDays: 7, onDay: true, recipients: forUser("mum") });
    expect(sendExpiryReminders()).toBe(1);
    expect((mail.mock.calls.at(-1)![0] as { text: string }).text).toContain("expires today");
  });

  it("reach a group's members who can open the paper, and nobody who cannot", async () => {
    db.prepare("INSERT INTO user_groups (id, name, created_by) VALUES ('parents', 'Parents', 'admin')").run();
    for (const member of ["mum", "dad", "guest"]) db.prepare("INSERT INTO group_members (group_id, user_id) VALUES ('parents', ?)").run(member);
    await remind("mum", "Passport.pdf", { leadDays: 30, onDay: true, recipients: [{ type: "group", id: "parents" }] }, { expiresOn: day(10) });
    expect(sendExpiryReminders()).toBe(2);
    // guest is in the group but cannot open "papers".
    expect(sentTo()).toEqual(["dad@test.local", "mum@test.local"]);
  });

  it("refuse someone who cannot open the paper, a reminder with no date, and an odd lead time", async () => {
    expect((await remind("mum", "Passport.pdf", { leadDays: 30, onDay: true, recipients: forUser("guest") }, { expiresOn: day(10) })).statusCode).toBe(400);
    expect((await remind("mum", "Tax 2025.pdf", { leadDays: 30, onDay: true, recipients: forUser("mum") })).statusCode).toBe(400);
    expect((await remind("mum", "Passport.pdf", { leadDays: 12, onDay: true, recipients: forUser("mum") }, { expiresOn: day(10) })).statusCode).toBe(400);
  });

  it("are told afresh for a new date, cleared with the date, and shown only to editors", async () => {
    await remind("mum", "Passport.pdf", { leadDays: 30, onDay: true, recipients: forUser("mum") }, { expiresOn: day(10) });
    const toMum = await detailOf("mum", "Passport.pdf");
    expect(toMum.reminder!.recipients.map((recipient) => recipient.name)).toEqual(["mum"]);
    expect(toMum.reminderDelivery).toBe("ok");
    const toDad = await detailOf("dad", "Passport.pdf");
    expect(toDad.reminder).toBeNull();
    expect(toDad.reminderDelivery).toBeNull();

    expect(sendExpiryReminders()).toBe(1);
    await edit("mum", "Passport.pdf", { expiresOn: day(12) });
    expect(sendExpiryReminders()).toBe(1);
    await edit("mum", "Passport.pdf", { expiresOn: null });
    expect(db.prepare("SELECT COUNT(*) AS n FROM docs.document_reminders").get()).toEqual({ n: 0 });
  });

  it("are not sent with the server's switch off or without a mail relay, and the form is told", async () => {
    await remind("mum", "Passport.pdf", { leadDays: 30, onDay: true, recipients: forUser("mum") }, { expiresOn: day(10) });
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('notification_settings', ?)").run(JSON.stringify({ documentReminders: false }));
    expect(sendExpiryReminders()).toBe(0);
    expect((await detailOf("mum", "Passport.pdf")).reminderDelivery).toBe("off");
    db.prepare("DELETE FROM app_settings WHERE key IN ('mail_settings', 'notification_settings')").run();
    expect(sendExpiryReminders()).toBe(0);
    expect((await detailOf("mum", "Passport.pdf")).reminderDelivery).toBe("noMail");
    expect(mail).not.toHaveBeenCalled();
  });

  it("skip archived papers", async () => {
    await remind("mum", "Passport.pdf", { leadDays: 30, onDay: true, recipients: forUser("mum") }, { expiresOn: day(10) });
    await as("mum", "POST", `/api/library/documents/${idOf("Passport.pdf")}/archive`, { archived: true });
    expect(sendExpiryReminders()).toBe(0);
  });

  it("list who may get one: the people and groups who can open the paper, for editors", async () => {
    db.prepare("INSERT INTO user_groups (id, name, created_by) VALUES ('kids', 'Kids', 'admin')").run();
    db.prepare("INSERT INTO group_members (group_id, user_id) VALUES ('kids', 'guest')").run();
    const answer = (await as("mum", "GET", `/api/library/documents/${idOf("Passport.pdf")}/reminder-people`)).json() as { users: { id: string }[]; groups: unknown[] };
    expect(answer.users.map((user) => user.id).sort()).toEqual(["dad", "mum"]);
    expect(answer.groups).toEqual([]);
    expect((await as("dad", "GET", `/api/library/documents/${idOf("Passport.pdf")}/reminder-people`)).statusCode).toBe(403);
  });

  it("are on by default, and the switch can be turned back on only with a relay", async () => {
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('notification_settings', ?)").run(JSON.stringify({ documentReminders: false }));
    db.prepare("DELETE FROM app_settings WHERE key = 'mail_settings'").run();
    const refused = await as("admin", "PUT", "/api/config/notifications", { shareNotifications: false, recommendationNotifications: false, documentReminders: true });
    expect(refused.statusCode).toBe(400);
    db.prepare("DELETE FROM app_settings WHERE key = 'notification_settings'").run();
    configureMail();
    const read = (await as("admin", "GET", "/api/config/notifications")).json() as { notifications: { documentReminders: boolean } };
    expect(read.notifications.documentReminders).toBe(true);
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
