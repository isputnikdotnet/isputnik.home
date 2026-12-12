// Videos' rows on Infrastructure › Scheduled jobs (modules/library/video/scheduled-jobs.ts):
// Scan video libraries asks the engine to scan each one, Tidy the video app asks it to
// run its daily sweep, and the library sync tells the engine its own timer may stand down.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";

const { videoPlugin } = await import("../src/modules/library/video/index.js");
const { maintenancePlugin } = await import("../src/modules/maintenance/index.js");
const { listScheduledJobs, runScheduledJob } = await import("../src/modules/maintenance/scheduler.js");
const { bootApp } = await import("./helpers/boot.js");
const { makeLibrary, makeUser, resetDb } = await import("./helpers/seed.js");
type BootedApp = Awaited<ReturnType<typeof bootApp>>;

const SECRET = "video-gateway-secret-0123456789abcdef";

let engine: FastifyInstance;
let booted: BootedApp;
/** What the stand-in engine was asked. */
let scanned: string[];
let refuse: Set<string>;
let syncBodies: unknown[];
let sweeps: number;
/** An engine before 0.43 has no sweep endpoint. */
let oldEngine: boolean;

beforeEach(async () => {
  resetDb();
  makeUser("admin", "admin");
  scanned = [];
  refuse = new Set();
  syncBodies = [];
  sweeps = 0;
  oldEngine = false;
  engine = Fastify();
  engine.post("/video/api/admin/libraries/sync", async (request) => {
    syncBodies.push(request.body);
    return { detached: [], reattached: [] };
  });
  engine.post("/video/api/admin/libraries/:id/scan", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (refuse.has(id)) return reply.code(404).send({ error: "No such library" });
    scanned.push(id);
    return reply.code(202).send({ library: { id } });
  });
  engine.post("/video/api/admin/maintenance/sweep", async (_request, reply) => {
    if (oldEngine) return reply.code(404).send({ error: "Not found" });
    sweeps += 1;
    return { events: 3, libraries: 1, orphans: 0, kept: 2 };
  });
  await engine.listen({ host: "127.0.0.1", port: 0 });
  const address = engine.server.address();
  const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  // Maintenance first, as in the server: the video jobs are seeded when it is ready.
  booted = await bootApp({ plugins: [maintenancePlugin, [videoPlugin, { upstream: url, secret: SECRET }]] });
  await booted.app.ready();
});

afterEach(async () => {
  await booted.app.close();
  await engine.close();
});

describe("Videos on Scheduled jobs", () => {
  it("lists both jobs under Videos, on and daily, the tidy at 04:15", () => {
    const byKey = Object.fromEntries(listScheduledJobs().map((job) => [job.key, job]));
    expect(byKey.scan_video_libraries).toMatchObject({ category: "videos", enabled: true, frequency: "daily" });
    expect(byKey.scan_video_libraries.nextRunAt).not.toBeNull();
    expect(byKey.tidy_video_app).toMatchObject({ category: "videos", enabled: true, frequency: "daily", time: "04:15" });
  });

  it("asks the engine to scan every video library, and no other kind", async () => {
    makeLibrary("vid_films", { createdBy: "admin", type: "video" });
    makeLibrary("vid_shows", { createdBy: "admin", type: "video" });
    makeLibrary("ab1", { createdBy: "admin", type: "audiobook" });
    const job = await runScheduledJob("scan_video_libraries", null);
    expect(job?.lastStatus).toBe("success");
    expect(job?.lastMessage).toBe("Asked the video app to scan 2 libraries.");
    expect(scanned.sort()).toEqual(["vid_films", "vid_shows"]);
  });

  it("names a library the engine refused, and fails only when it refused them all", async () => {
    makeLibrary("vid_films", { createdBy: "admin", type: "video" });
    makeLibrary("vid_gone", { createdBy: "admin", type: "video" });
    refuse.add("vid_gone");
    const partly = await runScheduledJob("scan_video_libraries", null);
    expect(partly?.lastStatus).toBe("success");
    expect(partly?.lastMessage).toMatch(/scan 1 library\. It refused vid_gone/);
    refuse.add("vid_films");
    const none = await runScheduledJob("scan_video_libraries", null);
    expect(none?.lastStatus).toBe("error");
    expect(none?.lastMessage).toMatch(/could not scan any library/);
  });

  it("has nothing to scan without video libraries", async () => {
    const job = await runScheduledJob("scan_video_libraries", null);
    expect(job?.lastMessage).toBe("There are no video libraries to scan.");
    expect(scanned).toEqual([]);
  });

  it("runs the engine's sweep and says what it took", async () => {
    const job = await runScheduledJob("tidy_video_app", null);
    expect(job?.lastStatus).toBe("success");
    expect(job?.lastMessage).toBe("Removed 3 old events, 1 detached library, 0 records of missing files and 2 kept videos.");
    expect(sweeps).toBe(1);
  });

  it("tells the admin to update an engine too old to sweep on this schedule", async () => {
    oldEngine = true;
    const job = await runScheduledJob("tidy_video_app", null);
    expect(job?.lastStatus).toBe("error");
    expect(job?.lastMessage).toMatch(/older than 0\.43\.0/);
  });

  it("tells the engine with each library sync that home schedules the sweep", async () => {
    // The first sync goes out when the server is ready, without being awaited.
    await vi.waitFor(() => expect(syncBodies.length).toBeGreaterThan(0));
    expect(syncBodies[0]).toMatchObject({ sweepByHome: true });
  });
});
