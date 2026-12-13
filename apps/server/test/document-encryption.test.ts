// Document encryption, phase E1 (docs/documents-plan.md, 2.3): the keys and the
// lock. Set it up, restart, find it locked, open it with the passphrase and with
// the recovery key, fail with a wrong one, let the server remember — and through
// all of it nothing that opens documents is ever stored or logged.
import fs from "node:fs";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentsKeyFilePath } from "../src/config.js";
import { db } from "../src/db.js";
import { newRecoveryKey, randomKey, recoveryWrappingKey, unwrapKey, wrapKey } from "../src/modules/library/document/keys/envelope.js";
import { documentsKey, forgetForRestart, onDocumentsLock, unlockAtStart } from "../src/modules/library/document/keys/lock.js";
import { documentEncryptionRoutesPlugin } from "../src/modules/library/document/keys/routes.js";
import { forgetDocumentsLockAlert, sweepDocumentsLockAlert, watchDocumentsUnlock } from "../src/modules/library/document/keys/lock-alert.js";
import { listAlerts } from "../src/core/alerts.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";
const URL = "/api/library/manage/document-encryption";
const PASSPHRASE = "four unrelated plain words";

let booted: BootedApp;
let app: FastifyInstance;

async function as(who: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown, remoteAddress = HOME) {
  const session = await booted.session(who);
  return app.inject({ method, url, remoteAddress, headers: session.headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
const status = async () => (await as("admin", "GET", URL)).json() as { state: string; mode: string; here: boolean; unlockedAt: string | null };
const setUp = async () => ((await as("admin", "POST", `${URL}/setup`, { passphrase: PASSPHRASE })).json() as { recoveryKey: string }).recoveryKey;
/** What a restart does: the process's memory is gone, then the plugin starts. */
const restart = () => { forgetForRestart(); return unlockAtStart(); };
const events = () => (db.prepare("SELECT event, detail FROM activity_logs WHERE event LIKE 'documents.encryption.%' ORDER BY rowid").all() as { event: string; detail: string }[]);

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  resetDb();
  db.prepare("DELETE FROM app_settings WHERE key = 'documents.encryption'").run();
  db.prepare("DELETE FROM activity_logs").run();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  forgetForRestart();
  makeUser("admin", "admin");
  makeUser("mum");
  booted = await bootApp({ plugins: [documentEncryptionRoutesPlugin] });
  app = booted.app;
});

afterEach(async () => {
  forgetForRestart();
  fs.rmSync(documentsKeyFilePath(), { force: true });
  await app.close();
});

describe("the admin alert while documents are locked", () => {
  it("warns after a restart, clears the moment someone unlocks, and names who locked on purpose", async () => {
    const stop = watchDocumentsUnlock();
    forgetDocumentsLockAlert();
    try {
      await setUp();
      sweepDocumentsLockAlert();
      expect(listAlerts()).toEqual([]);

      expect(restart()).toBe("locked");
      sweepDocumentsLockAlert();
      expect(listAlerts()[0]).toMatchObject({ kind: "documentsLocked", level: "warning", state: "open", params: { reason: "restart" } });

      expect((await as("admin", "POST", `${URL}/unlock`, { passphrase: PASSPHRASE })).statusCode).toBe(200);
      expect(listAlerts()[0].state).toBe("cleared");

      expect((await as("admin", "POST", `${URL}/lock`)).statusCode).toBe(200);
      const name = (db.prepare("SELECT display_name FROM users WHERE id = 'admin'").get() as { display_name: string }).display_name;
      expect(listAlerts()[0]).toMatchObject({ level: "info", state: "open", params: { reason: "byAdmin", by: name } });
      sweepDocumentsLockAlert();
      expect(listAlerts()[0]).toMatchObject({ level: "info", params: { reason: "byAdmin" } });
    } finally {
      stop();
    }
  });
});

describe("wrapping a key", () => {
  it("gives the key back to the right wrapping key and purpose, and to nothing else", () => {
    const wrapping = randomKey();
    const key = randomKey();
    const wrapped = wrapKey(wrapping, key, "purpose/a");
    expect(unwrapKey(wrapping, wrapped, "purpose/a")?.equals(key)).toBe(true);
    expect(unwrapKey(randomKey(), wrapped, "purpose/a")).toBeNull();
    expect(unwrapKey(wrapping, wrapped, "purpose/b")).toBeNull();
    const altered = Buffer.from(wrapped, "base64");
    altered[20] ^= 1;
    expect(unwrapKey(wrapping, altered.toString("base64"), "purpose/a")).toBeNull();
    expect(unwrapKey(wrapping, "short", "purpose/a")).toBeNull();
    // The same key wrapped twice never looks the same.
    expect(wrapKey(wrapping, key, "purpose/a")).not.toBe(wrapped);
  });

  it("reads a recovery key however it was typed, and refuses what is not one", () => {
    const shown = newRecoveryKey();
    expect(shown).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){12}[0-9A-HJKMNP-TV-Z]{4}$/);
    const key = recoveryWrappingKey(shown)!;
    expect(recoveryWrappingKey(shown.toLowerCase().replace(/-/g, " "))?.equals(key)).toBe(true);
    expect(recoveryWrappingKey(shown.replace(/0/g, "O").replace(/1/g, "l"))?.equals(key)).toBe(true);
    expect(recoveryWrappingKey(shown.slice(0, -1))).toBeNull();
    expect(recoveryWrappingKey(`${shown.slice(0, -1)}!`)).toBeNull();
    expect(recoveryWrappingKey(newRecoveryKey())?.equals(key)).toBe(false);
  });
});

describe("setting document encryption up", () => {
  it("is off until someone sets it up, then unlocked, with a recovery key shown once", async () => {
    expect(await status()).toMatchObject({ state: "off", mode: "passphrase", here: true });
    const recoveryKey = await setUp();
    expect(recoveryKey).toMatch(/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
    expect(await status()).toMatchObject({ state: "unlocked", mode: "passphrase" });
    expect(documentsKey()).toHaveLength(32);
    // A second set-up would orphan everything encrypted with the first key.
    expect((await as("admin", "POST", `${URL}/setup`, { passphrase: PASSPHRASE })).statusCode).toBe(409);
  });

  it("stores wrapped keys only: not the passphrase, the recovery key or the key", async () => {
    const recoveryKey = await setUp();
    const key = Buffer.from(documentsKey()!);
    const everything = JSON.stringify(db.prepare("SELECT key, value FROM app_settings").all())
      + JSON.stringify(db.prepare("SELECT event, detail FROM activity_logs").all());
    expect(everything).not.toContain(PASSPHRASE);
    expect(everything).not.toContain(recoveryKey);
    expect(everything).not.toContain(recoveryKey.replace(/-/g, ""));
    expect(everything).not.toContain(key.toString("base64"));
    expect(everything).not.toContain(key.toString("hex"));
    expect(fs.existsSync(documentsKeyFilePath())).toBe(false);
  });

  it("wants a passphrase long enough to be worth having", async () => {
    const short = await as("admin", "POST", `${URL}/setup`, { passphrase: "too short" });
    expect(short.statusCode).toBe(400);
    expect(short.json().error).toMatch(/at least 12/);
    expect((await status()).state).toBe("off");
  });

  it("is for administrators, on the home network", async () => {
    expect((await as("mum", "GET", URL)).statusCode).toBe(403);
    expect((await as("mum", "POST", `${URL}/setup`, { passphrase: PASSPHRASE })).statusCode).toBe(403);
    expect((await as("admin", "POST", `${URL}/setup`, { passphrase: PASSPHRASE }, OUTSIDE)).statusCode).toBe(403);
    expect((await status()).state).toBe("off");
    // From outside an administrator can see how things stand, and that is all.
    expect((await as("admin", "GET", URL, undefined, OUTSIDE)).json()).toMatchObject({ state: "off", here: false });
  });
});

describe("the lock", () => {
  it("is locked after a restart and opens with the passphrase", async () => {
    await setUp();
    const key = Buffer.from(documentsKey()!);
    expect(restart()).toBe("locked");
    expect(await status()).toMatchObject({ state: "locked", unlockedAt: null });
    expect(documentsKey()).toBeNull();

    const opened = await as("admin", "POST", `${URL}/unlock`, { passphrase: PASSPHRASE });
    expect(opened.statusCode).toBe(200);
    expect(opened.json()).toMatchObject({ state: "unlocked" });
    // The same key as before the restart: what was encrypted then opens now.
    expect(documentsKey()?.equals(key)).toBe(true);
  });

  it("opens with the recovery key", async () => {
    const recoveryKey = await setUp();
    const key = Buffer.from(documentsKey()!);
    restart();
    expect((await as("admin", "POST", `${URL}/unlock`, { recoveryKey: recoveryKey.toLowerCase() })).statusCode).toBe(200);
    expect(documentsKey()?.equals(key)).toBe(true);
  });

  it("stays locked for a wrong passphrase or recovery key, and writes that down", async () => {
    await setUp();
    restart();
    const wrong = await as("admin", "POST", `${URL}/unlock`, { passphrase: "four unrelated wrong words" });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json().error).toBe("That is not the passphrase.");
    expect((await as("admin", "POST", `${URL}/unlock`, { recoveryKey: newRecoveryKey() })).statusCode).toBe(403);
    expect((await as("admin", "POST", `${URL}/unlock`, { recoveryKey: "nonsense" })).statusCode).toBe(403);
    expect(documentsKey()).toBeNull();
    expect(events().filter((entry) => entry.event === "documents.encryption.unlock_failed")).toHaveLength(3);
  });

  it("stops listening to guesses after five wrong ones, the right one included", async () => {
    await setUp();
    restart();
    for (let i = 0; i < 5; i += 1) expect((await as("admin", "POST", `${URL}/unlock`, { recoveryKey: newRecoveryKey() })).statusCode).toBe(403);
    const blocked = await as("admin", "POST", `${URL}/unlock`, { passphrase: PASSPHRASE });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error).toMatch(/Too many wrong tries/);
    expect(documentsKey()).toBeNull();
  });

  it("cannot be tried from outside, or by someone who is not an administrator", async () => {
    await setUp();
    restart();
    expect((await as("admin", "POST", `${URL}/unlock`, { passphrase: PASSPHRASE }, OUTSIDE)).statusCode).toBe(403);
    expect((await as("mum", "POST", `${URL}/unlock`, { passphrase: PASSPHRASE })).statusCode).toBe(403);
    expect(documentsKey()).toBeNull();
  });

  it("locks on request, from anywhere, and tells everything that holds documents open", async () => {
    await setUp();
    let told = 0;
    const stop = onDocumentsLock(() => { told += 1; });
    onDocumentsLock(() => { throw new Error("a listener that fails must not keep documents open"); });
    const held = documentsKey()!;

    expect((await as("admin", "POST", `${URL}/lock`, undefined, OUTSIDE)).json()).toMatchObject({ state: "locked" });
    expect(told).toBe(1);
    expect(documentsKey()).toBeNull();
    // The bytes that were the key are gone from the buffer that held them.
    expect(held.equals(Buffer.alloc(32))).toBe(true);
    // Locking what is locked is not an event.
    await as("admin", "POST", `${URL}/lock`);
    expect(told).toBe(1);
    expect(events().filter((entry) => entry.event === "documents.encryption.locked")).toHaveLength(1);
    stop();
  });
});

describe("changing what opens it", () => {
  it("changes the passphrase without changing the key under it", async () => {
    await setUp();
    const key = Buffer.from(documentsKey()!);
    const next = "another set of plain words";
    expect((await as("admin", "PUT", `${URL}/passphrase`, { current: "not the current one!", next })).statusCode).toBe(403);
    expect((await as("admin", "PUT", `${URL}/passphrase`, { current: PASSPHRASE, next: "short" })).statusCode).toBe(400);
    expect((await as("admin", "PUT", `${URL}/passphrase`, { current: PASSPHRASE, next })).statusCode).toBe(200);
    restart();
    expect((await as("admin", "POST", `${URL}/unlock`, { passphrase: PASSPHRASE })).statusCode).toBe(403);
    expect((await as("admin", "POST", `${URL}/unlock`, { passphrase: next })).statusCode).toBe(200);
    expect(documentsKey()?.equals(key)).toBe(true);
  });

  it("sets a new passphrase with the recovery key when the old one is forgotten", async () => {
    const recoveryKey = await setUp();
    const key = Buffer.from(documentsKey()!);
    restart();
    const next = "remembered this time, I hope";
    const changed = await as("admin", "PUT", `${URL}/passphrase`, { recoveryKey, next });
    expect(changed.statusCode).toBe(200);
    // Proving it with the recovery key also opens documents.
    expect(changed.json()).toMatchObject({ state: "unlocked" });
    restart();
    expect((await as("admin", "POST", `${URL}/unlock`, { passphrase: next })).statusCode).toBe(200);
    expect(documentsKey()?.equals(key)).toBe(true);
  });

  it("replaces the recovery key: the old one stops working", async () => {
    const first = await setUp();
    const replaced = await as("admin", "POST", `${URL}/recovery-key`);
    const second = (replaced.json() as { recoveryKey: string }).recoveryKey;
    expect(second).not.toBe(first);
    restart();
    // Only while unlocked: a locked server has not been shown anything.
    expect((await as("admin", "POST", `${URL}/recovery-key`)).statusCode).toBe(409);
    expect((await as("admin", "POST", `${URL}/unlock`, { recoveryKey: first })).statusCode).toBe(403);
    expect((await as("admin", "POST", `${URL}/unlock`, { recoveryKey: second })).statusCode).toBe(200);
  });
});

describe("remember on this server", () => {
  it("unlocks by itself after a restart, from a key kept beside the database", async () => {
    await setUp();
    const key = Buffer.from(documentsKey()!);
    expect((await as("admin", "PUT", `${URL}/mode`, { mode: "remembered" })).json()).toMatchObject({ mode: "remembered" });
    expect(fs.existsSync(documentsKeyFilePath())).toBe(true);
    // What is in the file is not the documents key, and the database alone
    // (which is what a backup carries) cannot open anything.
    expect(fs.readFileSync(documentsKeyFilePath(), "utf8")).not.toContain(key.toString("base64"));
    expect(JSON.stringify(db.prepare("SELECT value FROM app_settings").all())).not.toContain(fs.readFileSync(documentsKeyFilePath(), "utf8").trim());

    expect(restart()).toBe("unlocked");
    expect(documentsKey()?.equals(key)).toBe(true);
  });

  it("stays locked when the remembered key is not there, as on a restored copy", async () => {
    await setUp();
    await as("admin", "PUT", `${URL}/mode`, { mode: "remembered" });
    fs.rmSync(documentsKeyFilePath());
    expect(restart()).toBe("remembered-key-missing");
    expect((await status()).state).toBe("locked");
    // The passphrase still opens it, and remembering is off until asked for again.
    expect((await as("admin", "POST", `${URL}/unlock`, { passphrase: PASSPHRASE })).statusCode).toBe(200);
    expect((await status()).mode).toBe("passphrase");
    expect(restart()).toBe("locked");
  });

  it("goes back to the passphrase and deletes the remembered key", async () => {
    await setUp();
    await as("admin", "PUT", `${URL}/mode`, { mode: "remembered" });
    expect((await as("admin", "PUT", `${URL}/mode`, { mode: "passphrase" })).json()).toMatchObject({ mode: "passphrase" });
    expect(fs.existsSync(documentsKeyFilePath())).toBe(false);
    expect(restart()).toBe("locked");
  });

  it("can only be switched on while unlocked, and not from outside", async () => {
    await setUp();
    expect((await as("admin", "PUT", `${URL}/mode`, { mode: "remembered" }, OUTSIDE)).statusCode).toBe(403);
    restart();
    expect((await as("admin", "PUT", `${URL}/mode`, { mode: "remembered" })).statusCode).toBe(409);
    expect(fs.existsSync(documentsKeyFilePath())).toBe(false);
  });
});

describe("what the activity log says", () => {
  it("records who set up, unlocked, locked and changed things, and never a secret", async () => {
    const recoveryKey = await setUp();
    await as("admin", "POST", `${URL}/lock`);
    await as("admin", "POST", `${URL}/unlock`, { passphrase: PASSPHRASE });
    await as("admin", "PUT", `${URL}/mode`, { mode: "remembered" });
    const seen = events();
    expect(seen.map((entry) => entry.event)).toEqual([
      "documents.encryption.set_up", "documents.encryption.locked", "documents.encryption.unlocked", "documents.encryption.mode_changed"
    ]);
    expect(JSON.stringify(seen)).not.toContain(PASSPHRASE);
    expect(JSON.stringify(seen)).not.toContain(recoveryKey);
  });
});
