// The Dashboard's "Finish setting up" card keeps one thing on the server: which of
// its items the admin dismissed (core/setup.ts). The items themselves are worked out
// from real settings in the browser and never stored.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setupPlugin } from "../src/core/setup.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { makeUser, resetDb } from "./helpers/seed.js";

let booted: BootedApp;
const json = { "content-type": "application/json" };

beforeEach(async () => {
  resetDb();
  makeUser("admin", "admin");
  makeUser("mum", "member");
  booted = await bootApp({ plugins: [setupPlugin] });
});

afterEach(async () => {
  await booted.app.close();
});

describe("setup reminders", () => {
  it("start with nothing dismissed, and remember each dismissal once", async () => {
    const cookie = await booted.signIn("admin");
    const read = async () => (await booted.app.inject({ method: "GET", url: "/api/setup/reminders", headers: { cookie } })).json();
    expect(await read()).toEqual({ dismissed: [] });

    const dismiss = (key: string) => booted.app.inject({ method: "POST", url: "/api/setup/reminders/dismiss", headers: { cookie, ...json }, body: { key } });
    expect((await dismiss("backups")).json()).toEqual({ dismissed: ["backups"] });
    await dismiss("app:gallery");
    await dismiss("backups");
    expect(await read()).toEqual({ dismissed: ["backups", "app:gallery"] });
  });

  it("are the admin's alone, and refuse a key that is not a plain name", async () => {
    const member = await booted.signIn("mum");
    expect((await booted.app.inject({ method: "GET", url: "/api/setup/reminders", headers: { cookie: member } })).statusCode).toBe(403);
    const admin = await booted.signIn("admin");
    const bad = await booted.app.inject({ method: "POST", url: "/api/setup/reminders/dismiss", headers: { cookie: admin, ...json }, body: { key: "<script>" } });
    expect(bad.statusCode).toBe(400);
  });
});
