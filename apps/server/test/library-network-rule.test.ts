// The groundwork under the documents library (docs/documents-plan.md, phase D0):
// a library that answers only on the home network, the type allowlists that keep a
// new library type out of shares and book file routes, the second factor a session
// carries, and the rule on where a backup may be downloaded to.
//
// This is the start of the plan's R8 matrix: every way into a library, asked from
// inside and from outside. A document library joins it in D1; a new non-session
// route into library content belongs here too.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { sessionHasSecondFactor, markSessionSecondFactor } from "../src/auth.js";
import { EVERYONE_GROUP_ID } from "../src/core/permissions.js";
import { backupDownloadBlocked, getSecurityPolicy, networkClass, setSecurityPolicy } from "../src/core/security.js";
import {
  accessibleLibraryIds,
  canUserAccessBook,
  canUserAccessLibrary,
  canUserDownloadBook,
  getReadableDocument
} from "../src/modules/library/shared/library-access.js";
import { setLibraryNetworkRule, libraryNetworkRule } from "../src/modules/library/shared/library-network.js";
import { mediaKind } from "../src/modules/library/shared/library-types.js";
import { resolveSendableDocument } from "../src/modules/library/shared/send-to-ereader.js";
import { getShareableBook } from "../src/modules/library/shared/shares/grants.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeShare, makeUser, resetDb } from "./helpers/seed.js";

const HOME = "192.168.1.20";
const OUTSIDE = "203.0.113.9";

let booted: BootedApp;
let app: FastifyInstance;

function seedBook(libraryId: string, itemId: string, type = "ebook"): string {
  db.prepare("INSERT INTO library_items (id, library_id, type, folder_path, status) VALUES (?, ?, ?, ?, 'ready')").run(itemId, libraryId, type, `path/${itemId}`);
  db.prepare("INSERT INTO item_metadata (item_id, source, title) VALUES (?, 'scan', ?)").run(itemId, itemId);
  const docId = `${itemId}-doc`;
  db.prepare("INSERT INTO document_files (id, item_id, role, relative_path, format, mime_type, size, status) VALUES (?, ?, 'content', ?, 'pdf', 'application/pdf', 1000, 'available')")
    .run(docId, itemId, `${itemId}.pdf`);
  return docId;
}

/** What the signed-in person can open, as a route handler sees it. */
async function probe(cookie: string, remoteAddress: string, headers: Record<string, string> = {}) {
  const res = await app.inject({ method: "GET", url: "/probe", remoteAddress, headers: { cookie, ...headers } });
  expect(res.statusCode).toBe(200);
  return res.json() as { libraries: string[]; home: boolean; book: boolean; download: boolean; factor: boolean; fresh: boolean };
}

beforeEach(async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
  resetDb();
  makeUser("admin", "admin");
  makeUser("mum");
  makeUser("guest");
  makeLibrary("open", { createdBy: "admin", type: "ebook" });
  makeLibrary("papers", { createdBy: "admin", type: "ebook" });
  grant("group", EVERYONE_GROUP_ID, "open", "member");
  grant("user", "mum", "papers", "member");
  grant("user", "admin", "papers", "manager");
  setLibraryNetworkRule("papers", "home");
  seedBook("papers", "will");
  // A share of one book to someone with no role on the library.
  makeShare({ module: "ebook", resourceId: "will", userId: "guest", createdBy: "admin" });

  booted = await bootApp({
    afterRegister: (instance) => {
      instance.get("/probe", { preHandler: instance.authenticate }, async (request) => {
        const user = request.user!;
        return {
          libraries: [...accessibleLibraryIds(user.id, user.role)].sort(),
          home: canUserAccessLibrary({ id: "papers" }, user.id, user.role),
          book: canUserAccessBook("will", { id: "papers" }, user.id, user.role, "ebook"),
          download: canUserDownloadBook("will", { id: "papers" }, user.id, user.role, "ebook"),
          factor: sessionHasSecondFactor(request),
          fresh: sessionHasSecondFactor(request, 15)
        };
      });
      instance.post("/step-up", { preHandler: instance.authenticate }, async (request) => {
        markSessionSecondFactor(request);
        return { fresh: sessionHasSecondFactor(request, 15) };
      });
    }
  });
  app = booted.app;
});

afterEach(async () => {
  await app.close();
});

afterAll(() => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY_HOPS;
});

describe("a home-network-only library", () => {
  it("stores its rule, and every other library stays open to anywhere", () => {
    expect(libraryNetworkRule("papers")).toBe("home");
    expect(libraryNetworkRule("open")).toBe("anywhere");
  });

  it("is there for its members on the home network", async () => {
    const seen = await probe(await booted.signIn("mum"), HOME);
    expect(seen.libraries).toEqual(["open", "papers"]);
    expect(seen).toMatchObject({ home: true, book: true, download: true });
  });

  it("is not there from outside, for a member or an admin", async () => {
    for (const who of ["mum", "admin"]) {
      const seen = await probe(await booted.signIn(who), OUTSIDE);
      expect(seen.libraries).toEqual(["open"]);
      expect(seen).toMatchObject({ home: false, book: false, download: false });
    }
  });

  it("gives nothing through an item share from outside, and the share works at home", async () => {
    const cookie = await booted.signIn("guest");
    expect(await probe(cookie, HOME)).toMatchObject({ home: false, book: true, download: true });
    expect(await probe(cookie, OUTSIDE)).toMatchObject({ home: false, book: false, download: false });
  });

  it("counts a request as outside when a proxy is in front and its trust is not configured", async () => {
    // request.ip is the proxy's private address here; it proves nothing about the client.
    const seen = await probe(await booted.signIn("mum"), HOME, { "x-forwarded-for": "10.0.0.5" });
    expect(seen.libraries).toEqual(["open"]);
    expect(seen.home).toBe(false);
  });

  it("is never fenced for code with no request: scans and scheduled jobs", () => {
    expect(canUserAccessLibrary({ id: "papers" }, "mum", "member")).toBe(true);
    expect([...accessibleLibraryIds("mum", "member")].sort()).toEqual(["open", "papers"]);
  });
});

describe("networkClass", () => {
  it("tells a trusted zone, the house and the internet apart", () => {
    db.prepare("INSERT INTO trusted_networks (id, cidr, label) VALUES ('t1', '10.8.0.0/24', 'vpn')").run();
    expect(networkClass({ ip: "10.8.0.7", headers: {} })).toBe("trusted");
    expect(networkClass({ ip: HOME, headers: {} })).toBe("home");
    expect(networkClass({ ip: OUTSIDE, headers: {} })).toBe("internet");
    expect(networkClass({ ip: null, headers: {} })).toBe("internet");
  });

  it("believes a forwarded address only once proxy trust is configured", () => {
    expect(networkClass({ ip: HOME, headers: { "x-forwarded-for": "1.2.3.4" } })).toBe("internet");
    process.env.TRUST_PROXY_HOPS = "1";
    expect(networkClass({ ip: HOME, headers: { "x-forwarded-for": "1.2.3.4" } })).toBe("home");
  });
});

describe("a library type that joined nothing", () => {
  beforeEach(() => {
    makeLibrary("docs", { createdBy: "admin", type: "document" });
    grant("user", "mum", "docs", "manager");
    seedBook("docs", "passport", "document");
  });

  it("has no share namespace, where it used to become an audiobook", () => {
    expect(mediaKind("document")).toBeNull();
    expect(mediaKind("")).toBeNull();
    expect(mediaKind(null)).toBeNull();
    expect(mediaKind("ebook")).toBe("ebook");
    expect(mediaKind("gallery")).toBe("gallery");
    expect(mediaKind("audiobook")).toBe("audiobook");
  });

  it("cannot be shared, even by its manager", () => {
    expect(getShareableBook("passport", "mum", "member")).toBe("not_found");
    expect(typeof getShareableBook("will", "admin", "admin")).toBe("object");
  });

  it("is opened by its library role and by nothing else", () => {
    makeShare({ module: "audiobook", resourceId: "passport", userId: "guest", createdBy: "mum" });
    expect(canUserAccessBook("passport", { id: "docs" }, "mum", "member", mediaKind("document"))).toBe(true);
    expect(canUserAccessBook("passport", { id: "docs" }, "guest", "member", mediaKind("document"))).toBe(false);
    expect(canUserDownloadBook("passport", { id: "docs" }, "guest", "member", mediaKind("document"))).toBe(false);
  });

  it("is not served by the book file routes: reader, OPDS, send to e-reader", () => {
    // Real files, so that a null below is the type filter and not a missing file.
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "network-rule-"));
    for (const [library, file] of [["papers", "will.pdf"], ["docs", "passport.pdf"]]) {
      fs.mkdirSync(path.join(root, library));
      fs.writeFileSync(path.join(root, library, file), "%PDF-1.4");
      db.prepare("UPDATE libraries SET source_path = ? WHERE id = ?").run(path.join(root, library), library);
    }
    // The same rows in an ebook library ARE served — the filter is the type.
    expect(getReadableDocument("will", "will-doc", { id: "mum", role: "member" })).not.toBeNull();
    expect(resolveSendableDocument("will")).not.toBeNull();
    expect(getReadableDocument("passport", "passport-doc", { id: "mum", role: "member" })).toBeNull();
    expect(resolveSendableDocument("passport")).toBeNull();
  });
});

describe("the second factor a session carries", () => {
  it("is absent on a password-only sign-in and present after a code or a passkey", async () => {
    expect(await probe(await booted.signIn("mum"), HOME)).toMatchObject({ factor: false, fresh: false });
    expect(await probe(await booted.signIn("mum", { secondFactor: true }), HOME)).toMatchObject({ factor: true, fresh: true });
  });

  it("is never carried by a linked device", async () => {
    const cookie = await booted.signIn("mum", { kind: "device", secondFactor: true });
    expect(await probe(cookie, HOME)).toMatchObject({ factor: false, fresh: false });
    expect(db.prepare("SELECT mfa_at FROM sessions WHERE kind = 'device'").get()).toEqual({ mfa_at: null });
  });

  it("goes stale for a step-up window, and a fresh check renews it", async () => {
    const session = await booted.session("mum", { secondFactor: true });
    db.prepare("UPDATE sessions SET mfa_at = ? WHERE id = ?").run(new Date(Date.now() - 16 * 60_000).toISOString(), session.id);
    expect(await probe(session.cookie, HOME)).toMatchObject({ factor: true, fresh: false });

    const res = await app.inject({ method: "POST", url: "/step-up", remoteAddress: HOME, headers: session.headers });
    expect(res.json()).toEqual({ fresh: true });
    expect(await probe(session.cookie, HOME)).toMatchObject({ factor: true, fresh: true });
  });
});

describe("where a backup may be downloaded to", () => {
  it("is the home network by default", () => {
    expect(getSecurityPolicy().backupDownloadHomeOnly).toBe(true);
    expect(backupDownloadBlocked({ ip: HOME, headers: {} })).toBe(false);
    expect(backupDownloadBlocked({ ip: OUTSIDE, headers: {} })).toBe(true);
    expect(backupDownloadBlocked({ ip: HOME, headers: { "x-forwarded-for": "1.2.3.4" } })).toBe(true);
  });

  it("is anywhere once an admin turns the policy off", () => {
    setSecurityPolicy({ ...getSecurityPolicy(), backupDownloadHomeOnly: false }, "admin");
    expect(backupDownloadBlocked({ ip: OUTSIDE, headers: {} })).toBe(false);
  });
});
