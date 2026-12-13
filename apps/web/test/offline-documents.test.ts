import { beforeEach, describe, expect, it, vi } from "vitest";

// Documents kept on this device (docs/offline-documents-plan.md): what is sealed
// with the PIN and what is not, the PIN's wrong-attempt limit, "until" dates,
// and the copy made from what the server hands over. jsdom has no IndexedDB, so
// the per-person database is a small in-memory stand-in with the calls these
// modules make; Web Crypto is Node's own.

type Row = Record<string, unknown>;
const stores = new Map<string, Map<string, Row>>();
const keyPaths: Record<string, string> = { documentCopies: "id", documentParts: "key", documentPin: "key", documentFollows: "key" };
const store = (name: string) => {
  if (!stores.has(name)) stores.set(name, new Map());
  return stores.get(name)!;
};
const objectStore = (name: string) => ({
  get: async (key: string) => store(name).get(key),
  put: async (value: Row) => { store(name).set(String(value[keyPaths[name]]), { ...value }); },
  delete: async (key: string) => { store(name).delete(key); },
  index: () => ({ getAllKeys: async (id: string) => [...store(name).entries()].filter(([, value]) => value.id === id).map(([key]) => key) })
});
const fakeDb = {
  get: (name: string, key: string) => objectStore(name).get(key),
  put: (name: string, value: Row) => objectStore(name).put(value),
  delete: (name: string, key: string) => objectStore(name).delete(key),
  getAll: async (name: string) => [...store(name).values()],
  transaction: (names: string | string[]) => ({
    objectStore,
    store: objectStore(Array.isArray(names) ? names[0] : names),
    done: Promise.resolve()
  })
};
const dbPromise = Promise.resolve(fakeDb);

vi.mock("../src/offline/downloads", () => ({ openOfflineDb: () => dbPromise, requestPersistentStorage: async () => true }));
vi.mock("../src/api", () => {
  class ApiError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return { ApiError, api: vi.fn() };
});

const { api, ApiError } = await import("../src/api");
const pin = await import("../src/offline/document-pin");
const storeApi = await import("../src/offline/document-store");
const documents = await import("../src/offline/documents");
const mockApi = vi.mocked(api);

const meta = (title: string): import("../src/offline/document-store").DocumentCopyMeta => ({
  title, fileName: `${title}.pdf`, format: "pdf", mime: "application/pdf", image: false, libraryName: "Papers",
  category: "Travel", expiresOn: null, pageCount: 1, pictures: 1, sensitive: []
});
const keepRow = (id: string, sealed: boolean, keepUntil: string | null = null) =>
  ({ id, sealed, keepUntil, savedAt: new Date().toISOString(), updatedAt: "2026-12-01T00:00:00.000Z", changed: false });
const blob = (text: string, type = "application/pdf") => new Blob([text], { type });
const bytesOf = async (value: Blob) => new TextDecoder().decode(await value.arrayBuffer());

beforeEach(() => {
  stores.clear();
  pin.lockNow();
});

describe("sealed and plain copies", () => {
  it("keeps a plain copy readable, and a sealed one unreadable without the PIN's key", async () => {
    const key = await pin.choosePin("2468");
    await storeApi.storeCopy(keepRow("plain", false), meta("Boarding pass"), blob("PLAIN FILE"), [blob("PAGE", "image/jpeg")], null);
    await storeApi.storeCopy(keepRow("sealed", true), meta("Passport"), blob("PASSPORT FILE"), [blob("PAGE", "image/jpeg")], key);

    // What is written for the sealed copy says nothing of what it is.
    const sealedRow = store("documentCopies").get("sealed")!;
    expect(sealedRow.meta).toBeNull();
    expect(JSON.stringify([...store("documentParts").values()].filter((part) => part.id === "sealed").map((part) => part.blob))).toBe("[null,null]");

    const listed = await storeApi.viewCopies(await storeApi.listStoredCopies(), null);
    expect(listed.find((copy) => copy.id === "plain")!.view!.title).toBe("Boarding pass");
    expect(listed.find((copy) => copy.id === "sealed")!.view).toBeNull();
    expect(await storeApi.readCopy("sealed", null)).toBeNull();

    const opened = await storeApi.readCopy("sealed", key);
    expect(opened!.meta.title).toBe("Passport");
    expect(await bytesOf(opened!.file)).toBe("PASSPORT FILE");
    expect(opened!.pages).toHaveLength(1);
    expect(await bytesOf((await storeApi.readCopy("plain", null))!.file)).toBe("PLAIN FILE");
  });

  it("refuses to seal without a key", async () => {
    await expect(storeApi.storeCopy(keepRow("x", true), meta("X"), blob("X"), [], null)).rejects.toThrow("locked");
  });
});

describe("the PIN", () => {
  it("opens with the right PIN, counts wrong ones, and the last wrong one deletes the sealed copies", async () => {
    const key = await pin.choosePin("1357");
    await storeApi.storeCopy(keepRow("sealed", true), meta("Visa"), blob("VISA"), [], key);
    await storeApi.storeCopy(keepRow("plain", false), meta("Ticket"), blob("TICKET"), [], null);
    pin.lockNow();
    expect(pin.unlockedKey()).toBeNull();

    const right = await pin.unlockWithPin("1357", documents.deleteSealedCopies);
    expect("key" in right).toBe(true);
    expect(pin.unlockedKey()).not.toBeNull();
    pin.lockNow();

    for (let left = pin.MAX_PIN_ATTEMPTS - 1; left >= 1; left -= 1) {
      expect(await pin.unlockWithPin("0000", documents.deleteSealedCopies)).toEqual({ wrong: left });
    }
    expect(await pin.unlockWithPin("0000", documents.deleteSealedCopies)).toEqual({ wiped: true });
    expect((await storeApi.listStoredCopies()).map((copy) => copy.id)).toEqual(["plain"]);
    expect(await pin.hasPin()).toBe(false);
  });

  it("starts the count again after a right PIN", async () => {
    await pin.choosePin("1357");
    await pin.unlockWithPin("9999", documents.deleteSealedCopies);
    await pin.unlockWithPin("1357", documents.deleteSealedCopies);
    expect((store("documentPin").get("pin") as { attempts: number }).attempts).toBe(0);
  });

  it("is 4 to 12 digits", () => {
    expect(pin.validPin("123")).toBe(false);
    expect(pin.validPin("1234")).toBe(true);
    expect(pin.validPin("12a4")).toBe(false);
    expect(pin.validPin("1234567890123")).toBe(false);
  });
});

describe("until when", () => {
  it("offers the paper's own date within a year, else two weeks", () => {
    const now = new Date(2026, 11, 13);
    expect(documents.defaultKeepUntil("2027-03-01", now)).toBe("2027-03-01");
    expect(documents.defaultKeepUntil("2030-01-01", now)).toBe("2026-12-27");
    expect(documents.defaultKeepUntil("2026-01-01", now)).toBe("2026-12-27");
    expect(documents.defaultKeepUntil(null, now)).toBe("2026-12-27");
  });

  it("deletes copies the day after their date, and keeps the rest", async () => {
    await storeApi.storeCopy(keepRow("past", false, "2026-12-12"), meta("Old"), blob("A"), [], null);
    await storeApi.storeCopy(keepRow("today", false, "2026-12-13"), meta("Today"), blob("B"), [], null);
    await storeApi.storeCopy(keepRow("ever", false, null), meta("Ever"), blob("C"), [], null);
    expect(await documents.purgeExpiredCopies(new Date(2026, 11, 13, 9))).toBe(1);
    expect((await storeApi.listStoredCopies()).map((copy) => copy.id).sort()).toEqual(["ever", "today"]);
  });
});

describe("keeping a document", () => {
  it("saves the file and the pages the server draws, and seals an encrypted library's copy", async () => {
    const key = await pin.choosePin("2468");
    const jpeg = btoa("JPEG");
    mockApi.mockImplementation(async (path: string) => {
      if (path.endsWith("/offline")) {
        return {
          copy: { id: "d1", title: "Passport", fileName: "passport.pdf", format: "pdf", mime: "application/pdf", image: false, libraryName: "Vault",
            category: "Travel", expiresOn: "2030-01-01", pageCount: 6, sizeBytes: 10, updatedAt: "2026-12-01", encrypted: true, sensitive: ["identity"] },
          pictures: 6,
          fileUrl: "/api/library/documents/d1/file"
        };
      }
      const from = Number(new URL(path, "http://x").searchParams.get("from"));
      const pages = Array.from({ length: Math.min(4, 6 - from + 1) }, (_, i) => ({ page: from + i, jpeg }));
      return { pages: 6, pictures: pages };
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("PDF BYTES", { status: 200 })));
    const stages: string[] = [];
    const copy = await documents.keepDocument("d1", "2026-12-24", key, (stage, done, of) => stages.push(`${stage}:${done}/${of}`));
    expect(copy).toMatchObject({ id: "d1", sealed: true, keepUntil: "2026-12-24", meta: null });
    const opened = await storeApi.readCopy("d1", key);
    expect(opened!.meta).toMatchObject({ title: "Passport", pictures: 6, sensitive: ["identity"] });
    expect(await bytesOf(opened!.file)).toBe("PDF BYTES");
    expect(opened!.pages).toHaveLength(6);
    expect(stages.at(-1)).toBe("pages:6/6");
    vi.unstubAllGlobals();
  });

  it("keeps the file alone when no engine can draw the pages", async () => {
    mockApi.mockImplementation(async (path: string) => {
      if (path.endsWith("/offline")) {
        return {
          copy: { id: "d2", title: "Visa", fileName: "visa.pdf", format: "pdf", mime: "application/pdf", image: false, libraryName: "Papers",
            category: null, expiresOn: null, pageCount: 2, sizeBytes: 10, updatedAt: null, encrypted: false, sensitive: [] },
          pictures: 2,
          fileUrl: "/api/library/documents/d2/file"
        };
      }
      throw new ApiError("no engine", 503);
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("VISA", { status: 200 })));
    const copy = await documents.keepDocument("d2", null, null);
    expect(copy.meta).toMatchObject({ title: "Visa", pictures: 0 });
    vi.unstubAllGlobals();
  });

  it("will not keep an encrypted library's document without the PIN's key", async () => {
    mockApi.mockResolvedValue({
      copy: { id: "d3", title: "X", fileName: "x.pdf", format: "pdf", mime: "application/pdf", image: false, libraryName: "Vault",
        category: null, expiresOn: null, pageCount: 1, sizeBytes: 1, updatedAt: null, encrypted: true, sensitive: [] },
      pictures: 1,
      fileUrl: "/x"
    });
    await expect(documents.keepDocument("d3", null, null)).rejects.toThrow("locked");
    expect(await storeApi.listStoredCopies()).toEqual([]);
  });
});

describe("asking home", () => {
  it("drops copies home says are gone and marks changed ones; does nothing offline", async () => {
    for (const id of ["a", "b", "c"]) await storeApi.storeCopy(keepRow(id, false), meta(id), blob(id), [], null);
    mockApi.mockResolvedValueOnce({ gone: ["a"], changed: ["b"] });
    expect(await documents.checkCopiesWithHome(true)).toEqual({ gone: 1, changed: 1 });
    const left = await storeApi.listStoredCopies();
    expect(left.map((copy) => [copy.id, copy.changed]).sort()).toEqual([["b", true], ["c", false]]);

    mockApi.mockRejectedValueOnce(new Error("offline"));
    expect(await documents.checkCopiesWithHome(true)).toEqual({ gone: 0, changed: 0 });
    expect(await storeApi.listStoredCopies()).toHaveLength(2);
  });

  it("removes everything, PIN too, on sign-out", async () => {
    const key = await pin.choosePin("2468");
    await storeApi.storeCopy(keepRow("s", true), meta("S"), blob("S"), [], key);
    await storeApi.storeCopy(keepRow("p", false), meta("P"), blob("P"), [], null);
    await documents.deleteAllCopies();
    expect(await storeApi.listStoredCopies()).toEqual([]);
    expect(store("documentParts").size).toBe(0);
    expect(await pin.hasPin()).toBe(false);
  });
});

describe("how often home is asked", () => {
  it("at most once in five minutes unless the network came back", async () => {
    await storeApi.storeCopy(keepRow("a", false), meta("a"), blob("a"), [], null);
    mockApi.mockResolvedValue({ gone: [], changed: [] });
    await documents.checkCopiesWithHome(true);
    const before = mockApi.mock.calls.length;
    await documents.checkCopiesWithHome();
    await documents.checkCopiesWithHome();
    expect(mockApi.mock.calls.length).toBe(before);
    await documents.checkCopiesWithHome(true);
    expect(mockApi.mock.calls.length).toBe(before + 1);
  });
});

describe("a category or tag kept on this device", () => {
  // Home's side, as the server answers it: what the category holds now, and each
  // document's copy when asked for.
  let holds: { id: string; updatedAt: string | null; encrypted: boolean }[];
  let keptAsked: string[];
  beforeEach(() => {
    holds = [];
    keptAsked = [];
    mockApi.mockReset();
    mockApi.mockImplementation(async (path: string) => {
      if (path === "/api/library/documents/offline/group") return { name: "Travel", documents: holds, more: false };
      const id = decodeURIComponent(path.split("/")[4]);
      keptAsked.push(id);
      const doc = holds.find((item) => item.id === id)!;
      return {
        copy: { id, title: `Paper ${id}`, fileName: `${id}.txt`, format: "text", mime: "text/plain", image: false, libraryName: "Papers",
          category: "Travel", expiresOn: null, pageCount: null, sizeBytes: 1, updatedAt: doc.updatedAt, encrypted: doc.encrypted, sensitive: [] },
        pictures: 0,
        fileUrl: `/api/library/documents/${id}/file`
      };
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("TEXT", { status: 200 })));
  });

  it("saves what it holds, later what is added, lets go of what left, and leaves a document kept on its own alone", async () => {
    holds = [{ id: "a", updatedAt: "1", encrypted: false }, { id: "b", updatedAt: "1", encrypted: false }];
    const first = await documents.followGroup({ category: "travel" }, "Travel", "2026-12-24", null);
    expect(first).toMatchObject({ saved: 2, removed: 0, waiting: 0, away: false });
    const copies = await storeApi.listStoredCopies();
    expect(copies.map((copy) => [copy.id, copy.follow, copy.keepUntil]).sort()).toEqual([["a", "category:travel", "2026-12-24"], ["b", "category:travel", "2026-12-24"]]);

    // At home: c added, b left, a changed; d was kept on its own and is in it too.
    await storeApi.storeCopy(keepRow("d", false), meta("d"), blob("d"), [], null);
    holds = [{ id: "a", updatedAt: "2", encrypted: false }, { id: "c", updatedAt: "1", encrypted: false }, { id: "d", updatedAt: "9", encrypted: false }];
    keptAsked = [];
    const [follow] = await storeApi.listFollows();
    const again = await documents.syncFollow(follow, null);
    expect(again).toMatchObject({ saved: 2, removed: 1 });
    expect(keptAsked.sort()).toEqual(["a", "c"]);
    expect((await storeApi.listStoredCopies()).map((copy) => copy.id).sort()).toEqual(["a", "c", "d"]);
    vi.unstubAllGlobals();
  });

  it("keeps everything as it is when home cannot be asked", async () => {
    holds = [{ id: "a", updatedAt: "1", encrypted: false }];
    await documents.followGroup({ tag: "Italy" }, "Italy", null, null);
    mockApi.mockRejectedValue(new ApiError("away", 409));
    const [follow] = await storeApi.listFollows();
    expect(await documents.syncFollow(follow, null)).toMatchObject({ away: true, removed: 0 });
    expect(await storeApi.listStoredCopies()).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("leaves encrypted documents waiting for the PIN, and saves them sealed once it is given", async () => {
    holds = [{ id: "plain", updatedAt: "1", encrypted: false }, { id: "vault", updatedAt: "1", encrypted: true }];
    const result = await documents.followGroup({ category: "travel" }, "Travel", null, null);
    expect(result).toMatchObject({ saved: 1, waiting: 1 });
    expect(keptAsked).toEqual(["plain"]);
    expect((await storeApi.listFollows())[0].waiting).toBe(1);

    const key = await pin.choosePin("2468");
    await documents.syncFollows(key);
    const sealed = (await storeApi.listStoredCopies()).find((copy) => copy.id === "vault")!;
    expect(sealed).toMatchObject({ sealed: true, follow: "category:travel", meta: null });
    expect((await storeApi.listFollows())[0].waiting).toBe(0);
    vi.unstubAllGlobals();
  });

  it("goes, with its copies, after its date or when stopped; a selection keeps each on its own", async () => {
    holds = [{ id: "a", updatedAt: "1", encrypted: false }];
    await documents.followGroup({ category: "travel" }, "Travel", "2026-12-12", null);
    expect(await documents.purgeExpiredCopies(new Date(2026, 11, 13))).toBe(0);
    expect(await storeApi.listFollows()).toEqual([]);
    expect(await storeApi.listStoredCopies()).toEqual([]);

    await documents.followGroup({ category: "travel" }, "Travel", null, null);
    await documents.stopFollowing("category:travel");
    expect(await storeApi.listStoredCopies()).toEqual([]);

    holds = [{ id: "x", updatedAt: "1", encrypted: false }, { id: "y", updatedAt: "1", encrypted: true }];
    keptAsked = [];
    const many = await documents.keepMany(holds, "2026-12-24", null);
    expect(many).toMatchObject({ saved: 1, failed: 0, waiting: [{ id: "y", encrypted: true }] });
    // The sealed one was not asked for, so Activity records no copy that was not made.
    expect(keptAsked).toEqual(["x"]);
    expect((await storeApi.listStoredCopies())[0].follow).toBeNull();
    vi.unstubAllGlobals();
  });
});
