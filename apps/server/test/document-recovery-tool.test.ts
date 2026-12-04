// The recovery tool (scripts/recover-documents.mjs), phase E4: an encrypted
// library is recovered from a copy of its folder and the passphrase or the
// recovery key, by a program that shares no code with the app. That is also what
// makes it a check on the file format: a second, independent reader.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import { snapshotDocumentsDatabase } from "../src/db/documents-database.js";
import { documentPlugin } from "../src/modules/library/document/index.js";
import { changePassphrase, forgetForRestart, setUpEncryption } from "../src/modules/library/document/keys/lock.js";
import { setDocumentEngine } from "../src/modules/library/document/text/engine-client.js";
import { processDocumentTextQueue } from "../src/modules/library/document/text/scanner.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { multipart as body, type Part } from "./helpers/multipart.js";
import { makeUser, resetDb } from "./helpers/seed.js";

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../scripts/recover-documents.mjs");
const HOME = "192.168.1.20";
const PASSPHRASE = "four unrelated plain words";
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n% the deed\n", "latin1"), Buffer.alloc(200_000, 0x41), Buffer.from("\n%%EOF\n", "latin1")]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3000, 2)]);
const COVER = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 3)]);

let root: string;
let booted: BootedApp;
let app: FastifyInstance;
let recoveryKey: string;
const vault = () => path.join(root, "vault");
const out = () => path.join(root, "recovered");

async function upload(parts: Part[], libraryId: string) {
  const session = await booted.session("admin");
  const form = body(parts);
  return app.inject({ method: "POST", url: `/api/library/document-libraries/${libraryId}/upload`, remoteAddress: HOME, headers: { ...session.headers, ...form.headers }, payload: form.payload });
}
/** Runs the tool as a person would, with nothing of the app around it. */
const recover = (env: Record<string, string>, ...flags: string[]) =>
  spawnSync(process.execPath, [TOOL, path.join(root, "copy"), out(), ...flags], { env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8", cwd: root });

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "documents-recover-")));
  fs.mkdirSync(vault());
  fs.mkdirSync(path.join(root, "thumbs"));
  forgetForRestart();
  resetDb();
  for (const table of ["document_library_keys", "jobs"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("DELETE FROM app_settings WHERE key IN ('documents.encryption', 'documents.tray', 'documents.categories_seeded')").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  makeUser("admin", "admin");
  db.prepare("DELETE FROM storage_roots").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('library.thumbnail_path', ?)").run(path.join(root, "thumbs"));
  db.prepare("INSERT INTO storage_roots (id, name, path, created_by) VALUES ('root1', 'Root', ?, 'admin')").run(root);
  setDocumentEngine({
    status: async () => ({ available: true, version: "test", reason: null, pagesPerRequest: 4 }),
    ensure: async () => ({ pagesPerRequest: 4 }),
    read: async () => ({ pages: 1, results: [{ page: 1, source: "ocr", text: "words" }], thumbnail: COVER })
  });
  booted = await bootApp({ plugins: [[multipart, { limits: { files: 1, fields: 10, fieldSize: 100 * 1024 } }], documentPlugin] });
  app = booted.app;
  ({ recoveryKey } = await setUpEncryption(PASSPHRASE, "admin"));

  const session = await booted.session("admin");
  const made = await app.inject({ method: "POST", url: "/api/library/document-libraries", remoteAddress: HOME, headers: session.headers, payload: { name: "Vault", sourcePath: vault(), encrypted: true } });
  const libraryId = (made.json() as { library: { id: string } }).library.id;
  expect((await upload([{ filename: "Deed for Linden street.pdf", data: PDF }, { filename: "Справка.png", data: PNG }], libraryId)).statusCode).toBe(201);
  expect((await upload([{ filename: "Deed for Linden street.pdf", data: PDF }], libraryId)).statusCode).toBe(201);
  for (let i = 0; i < 50; i += 1) {
    await processDocumentTextQueue();
    if ((db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('pending', 'running')").get() as { n: number }).n === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  // What someone would have: a copy of the folder, taken by whatever backs up the server.
  fs.cpSync(vault(), path.join(root, "copy"), { recursive: true });
});

afterEach(async () => {
  setDocumentEngine(null);
  await app.close();
  forgetForRestart();
  resetDb();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("recovering an encrypted library without the app", () => {
  it("recovers complete files even when the output disk accepts short writes", () => {
    const shim = path.join(root, "short-writes.cjs");
    fs.writeFileSync(shim, `const fs = require('node:fs');
const write = fs.writeSync;
fs.writeSync = (fd, bytes, offset = 0, length = bytes.length - offset, position = null) =>
  write(fd, bytes, offset, Math.min(length, 127), position);
`);
    const run = recover({ ISPUTNIK_PASSPHRASE: PASSPHRASE, NODE_OPTIONS: `--require="${shim.replace(/\\/g, "/")}"` });
    expect(run.status, run.stderr).toBe(0);
    expect(fs.readFileSync(path.join(out(), "Deed for Linden street.pdf"))).toEqual(PDF);
    expect(fs.readFileSync(path.join(out(), "Справка.png"))).toEqual(PNG);
  });

  it("gives every document back, whole and under its own name, with the passphrase", () => {
    const run = recover({ ISPUTNIK_PASSPHRASE: PASSPHRASE });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("Recovered 3 documents");
    // Two papers had the same name: neither is lost.
    expect(fs.readdirSync(out()).sort()).toEqual(["Deed for Linden street (2).pdf", "Deed for Linden street.pdf", "Справка.png"]);
    expect(fs.readFileSync(path.join(out(), "Deed for Linden street.pdf")).equals(PDF)).toBe(true);
    expect(fs.readFileSync(path.join(out(), "Deed for Linden street (2).pdf")).equals(PDF)).toBe(true);
    expect(fs.readFileSync(path.join(out(), "Справка.png")).equals(PNG)).toBe(true);
    // The copy it read from is as it was.
    expect(fs.readdirSync(path.join(root, "copy")).sort()).toEqual(fs.readdirSync(vault()).sort());
  });

  it("works with the recovery key, typed the way a person reads it off paper", () => {
    const run = recover({ ISPUTNIK_RECOVERY_KEY: recoveryKey.toLowerCase().replace(/-/g, " ") }, "--pictures");
    expect(run.status).toBe(0);
    expect(fs.readFileSync(path.join(out(), "Справка.png")).equals(PNG)).toBe(true);
    const pictures = fs.readdirSync(path.join(out(), "first pages"));
    expect(pictures).toHaveLength(3);
    expect(fs.readFileSync(path.join(out(), "first pages", pictures[0])).equals(COVER)).toBe(true);
  });

  it("opens nothing with a wrong passphrase or recovery key, and writes nothing", () => {
    for (const env of [{ ISPUTNIK_PASSPHRASE: "four unrelated wrong words" }, { ISPUTNIK_RECOVERY_KEY: "0000-0000-0000-0000-0000-0000-0000-0000-0000-0000-0000-0000-0000" }]) {
      const run = recover(env);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("not the passphrase or the recovery key");
      expect(fs.existsSync(out())).toBe(false);
    }
  });

  it("recovers the rest and names what it could not when a file was damaged", () => {
    const sealed = fs.readdirSync(path.join(root, "copy"), { recursive: true }).map(String).filter((name) => name.endsWith(".isdoc") && !name.endsWith(".cover.isdoc"));
    const broken = path.join(root, "copy", sealed[0]);
    const bytes = fs.readFileSync(broken);
    bytes[bytes.length - 500] ^= 1;
    fs.writeFileSync(broken, bytes);

    const run = recover({ ISPUTNIK_PASSPHRASE: PASSPHRASE });
    expect(run.status).toBe(2);
    expect(run.stdout).toContain("Recovered 2 documents");
    expect(run.stdout).toContain("damaged or altered");
    // Nothing half-written is left under a document's name.
    expect(fs.readdirSync(out())).toHaveLength(2);
  });

  it("still works with a copy taken before the passphrase was changed, by the passphrase of that time", async () => {
    expect(await changePassphrase({ passphrase: PASSPHRASE }, "another set of plain words", "admin")).toBe(true);
    // The old copy opens with the old passphrase…
    expect(recover({ ISPUTNIK_PASSPHRASE: PASSPHRASE }).status).toBe(0);
    // …and a new copy with the new one, the library's key file having been written again.
    fs.rmSync(out(), { recursive: true });
    fs.rmSync(path.join(root, "copy"), { recursive: true });
    fs.cpSync(vault(), path.join(root, "copy"), { recursive: true });
    expect(recover({ ISPUTNIK_PASSPHRASE: PASSPHRASE }).status).toBe(1);
    expect(recover({ ISPUTNIK_PASSPHRASE: "another set of plain words" }).status).toBe(0);
  });

  it("prints the database's key only when asked", () => {
    expect(recover({ ISPUTNIK_PASSPHRASE: PASSPHRASE }).stdout).not.toMatch(/x'[0-9a-f]{64}'/);
    fs.rmSync(out(), { recursive: true });
    expect(recover({ ISPUTNIK_PASSPHRASE: PASSPHRASE }, "--database-key").stdout).toMatch(/x'[0-9a-f]{64}'/);
  });

  it("is one file that needs nothing but Node", () => {
    const source = fs.readFileSync(TOOL, "utf8");
    const imports = [...source.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.every((name) => name.startsWith("node:"))).toBe(true);
    expect(execFileSync(process.execPath, [TOOL, "--help"], { encoding: "utf8" })).toContain("Usage:");
  });
});

// docs/documents-encryption-format.md promises that a SQLCipher 4 tool opens a
// copy of documents.sqlite given the raw key the recovery tool prints. This
// holds it with the real `sqlcipher` command: a reader that shares nothing with
// the app or its driver (better-sqlite3-multiple-ciphers). Skipped where the
// command is missing (Windows has no standard build); the CI test job installs
// Ubuntu's package and sets REQUIRE_SQLCIPHER=1, so there a missing command fails
// instead of passing quietly.
const SQLCIPHER = (() => {
  const probe = spawnSync("sqlcipher", ["-version"], { encoding: "utf8" });
  return probe.status === 0 ? probe.stdout.trim() : null;
})();

describe("the documents database, opened with a standard SQLCipher tool", () => {
  it("is required where REQUIRE_SQLCIPHER is set", () => {
    if (process.env.REQUIRE_SQLCIPHER === "1") expect(SQLCIPHER, "sqlcipher is not installed").not.toBeNull();
  });

  it.skipIf(!SQLCIPHER)("opens with the key the recovery tool prints, and with no other", () => {
    // A copy, as a backup carries it.
    const copy = path.join(root, "documents-copy.sqlite");
    expect(snapshotDocumentsDatabase(db, copy)).toBe("encrypted");
    const printed = recover({ ISPUTNIK_PASSPHRASE: PASSPHRASE }, "--database-key").stdout.match(/x'[0-9a-f]{64}'/);
    expect(printed).not.toBeNull();

    const ask = (key: string, sql: string) => spawnSync("sqlcipher", [copy], {
      input: [`PRAGMA key = "${key}";`, sql, ""].join("\n"), encoding: "utf8", cwd: root
    });
    const titles = ask(printed![0], "SELECT relative_path FROM document_items ORDER BY relative_path;");
    expect(titles.stderr).toBe("");
    expect(titles.stdout).toContain("Deed for Linden street.pdf");
    expect(titles.stdout).toContain("Справка.png");
    // The text and its index too, as read by the app.
    const found = ask(printed![0], "SELECT COUNT(*) FROM document_text WHERE document_text MATCH 'words';");
    expect(found.stdout.trim().split(/\r?\n/).pop()).toBe("3");

    const wrong = ask(`x'${"0".repeat(64)}'`, "SELECT COUNT(*) FROM document_items;");
    expect(wrong.stdout).not.toContain("Deed");
    expect(wrong.stderr).toMatch(/not a database/i);
  });
});
