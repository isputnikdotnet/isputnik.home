import { describe, expect, it } from "vitest";
import { DEBUG_STORAGE_KEY, debugWanted, withoutDebugParam } from "../src/app/debugConsole";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k)
  };
}

describe("debugWanted", () => {
  it("is off by default", () => {
    expect(debugWanted("", memoryStore())).toBe(false);
    expect(debugWanted("?q=cats", memoryStore())).toBe(false);
  });

  it("turns on with a bare ?debug and remembers it", () => {
    const store = memoryStore();
    expect(debugWanted("?debug", store)).toBe(true);
    expect(store.data.get(DEBUG_STORAGE_KEY)).toBe("1");
    // A later visit with no parameter, as from the home-screen app.
    expect(debugWanted("", store)).toBe(true);
  });

  it("treats ?debug=1 and other values as on", () => {
    expect(debugWanted("?debug=1", memoryStore())).toBe(true);
    expect(debugWanted("?debug=yes", memoryStore())).toBe(true);
  });

  it("turns off with ?debug=0 and forgets it", () => {
    const store = memoryStore();
    debugWanted("?debug", store);
    for (const off of ["0", "off", "false", "no", "OFF"]) {
      debugWanted("?debug", store);
      expect(debugWanted(`?debug=${off}`, store)).toBe(false);
      expect(store.data.has(DEBUG_STORAGE_KEY)).toBe(false);
      expect(debugWanted("", store)).toBe(false);
    }
  });

  it("still honours the URL when storage is unavailable or throws", () => {
    expect(debugWanted("?debug", null)).toBe(true);
    const throwing = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
      removeItem: () => { throw new Error("denied"); }
    };
    expect(debugWanted("?debug", throwing)).toBe(true);
    expect(debugWanted("", throwing)).toBe(false);
  });
});

describe("withoutDebugParam", () => {
  it("drops only the debug parameter", () => {
    expect(withoutDebugParam("http://x/gallery?debug&q=a#top")).toBe("/gallery?q=a#top");
    expect(withoutDebugParam("http://x/?debug=0")).toBe("/");
  });

  it("returns null when there is nothing to drop", () => {
    expect(withoutDebugParam("http://x/gallery?q=a")).toBeNull();
  });
});
