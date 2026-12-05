import http from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../src/config.js";
import { db } from "../src/db.js";
import { createDocumentEngine, NoDocumentEngineError } from "../src/modules/library/document/text/engine-client.js";
import { OCR_MODEL } from "../src/modules/library/document/text/model-id.js";
import * as textScanner from "../src/modules/library/document/text/scanner.js";
import { documentHttpTrusted, setDocumentHttpTrust } from "../src/modules/library/document/text/transport.js";
import { documentTransportRoutesPlugin } from "../src/modules/library/document/text/transport-routes.js";
import { bootApp, type BootedApp } from "./helpers/boot.js";
import { makeUser, resetDb } from "./helpers/seed.js";

const URL = "/api/library/manage/document-ocr-connection";
const HTTP = "http://192.168.2.133:8000";
const HTTPS = "https://ocr.example.test";
const SECRET = "test-engine-secret-with-at-least-32-characters";
const originalUrl = config.facesUrl;
const originalSecret = config.facesGatewaySecret;
let booted: BootedApp;
const read = (engine: ReturnType<typeof createDocumentEngine>) => engine.read(Buffer.from("private document"), "application/pdf", { from: 1, count: 1 });

beforeEach(async () => {
  resetDb();
  db.prepare("DELETE FROM app_settings WHERE key = 'documents.ocr_trusted_http'").run();
  makeUser("admin", "admin");
  makeUser("reader");
  config.facesUrl = HTTP;
  config.facesGatewaySecret = SECRET;
  booted = await bootApp({ plugins: [documentTransportRoutesPlugin], csrf: true });
});
afterEach(async () => {
  await booted.app.close();
  config.facesUrl = originalUrl;
  config.facesGatewaySecret = originalSecret;
  vi.restoreAllMocks();
});

async function request(who: string, method: "GET" | "PUT", payload?: Record<string, unknown>, remoteAddress = "192.168.1.20") {
  const session = await booted.session(who);
  return booted.app.inject({ method, url: URL, remoteAddress, headers: session.headers, payload });
}

function engineAt(initial: string) {
  let upstream = initial;
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => Response.json(init?.method === "POST"
    ? { model: OCR_MODEL, pages: 1, results: [{ page: 1, source: "ocr", text: "read" }] }
    : { ok: true, ocr: { model: OCR_MODEL, modelsPresent: true } }));
  const engine = createDocumentEngine({ target: () => ({ upstream, secret: SECRET }), fetch: fetcher });
  return { engine, fetcher, changeAddress: (next: string) => { upstream = next; } };
}

describe("document OCR transport", () => {
  it("refuses HTTP by default, including a same-host LAN or loopback address, before any fetch", async () => {
    for (const address of [HTTP, "http://127.0.0.1:8000", "http://localhost:8000"]) {
      const { engine, fetcher } = engineAt(address);
      expect(await engine.status()).toMatchObject({ available: false, reason: expect.stringContaining("OCR connection") });
      await expect(engine.ensure()).rejects.toBeInstanceOf(NoDocumentEngineError);
      await expect(read(engine)).rejects.toBeInstanceOf(NoDocumentEngineError);
      expect(fetcher).not.toHaveBeenCalled();
    }
  });

  it("accepts HTTPS and refuses redirects for health and document requests", async () => {
    const { engine, fetcher } = engineAt(HTTPS);
    expect(await engine.status()).toMatchObject({ available: true });
    expect(await read(engine)).toMatchObject({ pages: 1 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const [, init] of fetcher.mock.calls) expect(init?.redirect).toBe("error");
  });

  it("allows the trusted address, then blocks an address change or revocation between pages", async () => {
    const { engine, fetcher, changeAddress } = engineAt(HTTP);
    setDocumentHttpTrust(HTTP, "admin");
    await engine.ensure();
    await read(engine);
    fetcher.mockClear();
    changeAddress("http://192.168.2.134:8000");
    await expect(read(engine)).rejects.toBeInstanceOf(NoDocumentEngineError);
    changeAddress(HTTP);
    setDocumentHttpTrust(null, "admin");
    await expect(read(engine)).rejects.toBeInstanceOf(NoDocumentEngineError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("never follows a real redirect with document bytes or identity headers", async () => {
    let redirectedRequests = 0;
    const server = http.createServer((req, res) => {
      req.resume();
      if (req.url === "/untrusted") { redirectedRequests++; res.end("unexpected"); return; }
      res.writeHead(307, { Location: "/untrusted" });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const upstream = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      setDocumentHttpTrust(upstream, "admin");
      const engine = createDocumentEngine({ target: () => ({ upstream, secret: SECRET }) });
      expect(await engine.status()).toMatchObject({ available: false });
      await expect(read(engine)).rejects.toMatchObject({ kind: "unavailable" });
      expect(redirectedRequests).toBe(0);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    }
  });

  it("refuses malformed addresses and embedded credentials even when a stored setting matches", async () => {
    for (const address of ["file:///tmp/engine", "https://user:password@ocr.example.test", `${HTTP}?to=elsewhere`, `${HTTP}#ignored`]) {
      setDocumentHttpTrust(address, "admin");
      const { engine, fetcher } = engineAt(address);
      await expect(read(engine)).rejects.toBeInstanceOf(NoDocumentEngineError);
      expect(fetcher).not.toHaveBeenCalled();
    }
  });

  it("does not mark a transport failure as an unreadable document", async () => {
    const { engine, fetcher } = engineAt(HTTPS);
    fetcher.mockRejectedValue(new TypeError("fetch failed"));
    await expect(read(engine)).rejects.toMatchObject({ kind: "unavailable" });
  });
});

describe("OCR connection settings", () => {
  it("requires an administrator on the home network to grant or revoke permission", async () => {
    expect((await request("reader", "GET")).statusCode).toBe(403);
    expect((await request("reader", "PUT", { upstream: HTTP, allowHttp: true })).statusCode).toBe(403);
    expect((await request("admin", "PUT", { upstream: HTTP, allowHttp: true }, "203.0.113.9")).statusCode).toBe(403);
    expect(documentHttpTrusted(HTTP)).toBe(false);
    expect((await request("admin", "GET")).json()).toMatchObject({ upstream: HTTP, allowHttp: false, here: true });
    expect((await request("admin", "PUT", { upstream: HTTP, allowHttp: true })).json()).toMatchObject({ allowHttp: true });
    expect(documentHttpTrusted(HTTP)).toBe(true);
    expect((await request("admin", "PUT", { upstream: HTTP, allowHttp: false })).json()).toMatchObject({ allowHttp: false });
    const events = db.prepare("SELECT detail FROM activity_logs WHERE event = 'documents.ocr.connection_changed'").all();
    expect(events).toHaveLength(2);
    expect(JSON.stringify(events)).not.toContain(SECRET);
  });

  it("goes back to reading what waited as soon as HTTP is trusted, and not when it is refused", async () => {
    const enqueue = vi.spyOn(textScanner, "enqueueDocumentTextScans").mockReturnValue(["job1"]);
    const process = vi.spyOn(textScanner, "processDocumentTextQueue").mockResolvedValue();
    await request("admin", "PUT", { upstream: HTTP, allowHttp: false });
    expect(enqueue).not.toHaveBeenCalled();
    await request("admin", "PUT", { upstream: HTTP, allowHttp: true });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(process).toHaveBeenCalledTimes(1);
  });

  it("rejects stale address approval and invalid settings", async () => {
    expect((await request("admin", "PUT", { upstream: "http://old-engine", allowHttp: true })).statusCode).toBe(409);
    expect((await request("admin", "PUT", { upstream: HTTP, allowHttp: "true" })).statusCode).toBe(400);
    expect(documentHttpTrusted(HTTP)).toBe(false);
  });
});
