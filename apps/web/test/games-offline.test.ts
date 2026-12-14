import { afterEach, describe, expect, it, vi } from "vitest";
import { gamesStoredOffline } from "../src/features/games/gamesOffline";

// Home offers the games offline only when the games' own worker has stored them:
// it reads that worker's cache by name (isputnik.games sw/worker.js).
describe("gamesStoredOffline", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is true when a games cache is on the device", async () => {
    vi.stubGlobal("caches", { keys: async () => ["workbox-precache-v2", "isputnik-games-80066fdc859e"] });
    expect(await gamesStoredOffline()).toBe(true);
  });

  it("is false when only home's own caches are there", async () => {
    vi.stubGlobal("caches", { keys: async () => ["workbox-precache-v2"] });
    expect(await gamesStoredOffline()).toBe(false);
  });

  it("is false where the browser has no cache storage, or refuses it", async () => {
    vi.stubGlobal("caches", undefined);
    expect(await gamesStoredOffline()).toBe(false);
    vi.stubGlobal("caches", { keys: async () => { throw new Error("SecurityError"); } });
    expect(await gamesStoredOffline()).toBe(false);
  });
});
