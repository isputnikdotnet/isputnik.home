import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import {
  listScheduledJobs,
  configureScheduledJob,
  runScheduledJob,
  processDueScheduledJobs,
  seedScheduledJobDefaults
} from "../src/modules/maintenance/scheduler.js";
import { listTasks, withNewTaskIdsAsync } from "../src/modules/maintenance/tasks-view.js";
import { makeUser, makeLibrary } from "./helpers/seed.js";
import "./helpers/media-types.js";

beforeEach(() => {
  db.prepare("DELETE FROM jobs").run();
  db.prepare("DELETE FROM scheduled_jobs").run();
  db.prepare("DELETE FROM trashed_items").run();
  db.prepare("DELETE FROM libraries").run();
  db.prepare("DELETE FROM users").run();
});

// Insert a finished (or active) job whose created_at is `secondsAgo` in the past, so
// ordering by created_at is deterministic.
function insertJob(id: string, status: "completed" | "failed" | "pending" | "running", secondsAgo: number) {
  db.prepare(
    "INSERT INTO jobs (id, type, payload, status, created_at) VALUES (?, 'TEST', '{}', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now', ?))"
  ).run(id, status, `-${secondsAgo} seconds`);
}

describe("scheduled jobs registry", () => {
  it("ships every job enabled by default with its clock-time schedule and a future next run", async () => {
    const jobs = listScheduledJobs();
    expect(jobs.map((j) => j.key).sort()).toEqual([
      "backup_full",
      "backup_minimal",
      "check_photo_sensitive",
      "cleanup_job_logs",
      "convert_unplayable_videos",
      "prune_activity_log",
      "purge_expired_trash",
      "purge_missing_gallery",
      "scan_audiobook_libraries",
      "scan_ebook_libraries",
      "scan_gallery_libraries",
      "scan_new_faces",
      "scan_new_scenes",
      "tidy_thumbnail_store"
    ]);

    const byKey = Object.fromEntries(jobs.map((j) => [j.key, j]));
    expect(byKey.purge_missing_gallery).toMatchObject({ enabled: true, frequency: "weekly", time: "01:15" });
    // Face scan runs LAST, after the randomized 01:00–04:59 library-scan window.
    expect(byKey.scan_new_faces).toMatchObject({ enabled: true, frequency: "daily", time: "05:00" });
    expect(byKey.cleanup_job_logs).toMatchObject({ enabled: true, frequency: "weekly", time: "00:30" });
    expect(byKey.purge_expired_trash).toMatchObject({ enabled: true, frequency: "daily", time: "00:45" });
    expect(byKey.scan_audiobook_libraries).toMatchObject({ enabled: true, frequency: "daily" });
    expect(byKey.scan_ebook_libraries).toMatchObject({ enabled: true, frequency: "daily" });
    expect(byKey.scan_gallery_libraries).toMatchObject({ enabled: true, frequency: "daily" });

    // The backup jobs ship off (a backup folder fills a disk on its own), and so does
    // pruning the activity log (it trades the Dashboard's all-time history for privacy).
    expect(byKey.prune_activity_log).toMatchObject({ enabled: false, frequency: "monthly", time: "00:15", nextRunAt: null });
    expect(byKey.backup_full).toMatchObject({ enabled: false, frequency: "weekly", time: "03:30", nextRunAt: null });
    expect(byKey.backup_minimal).toMatchObject({ enabled: false, frequency: "daily", time: "03:00", nextRunAt: null });

    for (const job of jobs) {
      if (job.key.startsWith("backup_") || job.key === "prune_activity_log") continue;
      expect(job.nextRunAt).not.toBeNull();
      expect(new Date(job.nextRunAt!).getTime()).toBeGreaterThan(Date.now());
      expect(job.lastRunAt).toBeNull();
    }
  });

  it("prunes activity and sign-in history older than the retention window, and nothing newer", async () => {
    db.prepare("DELETE FROM activity_logs").run();
    db.prepare("DELETE FROM login_attempts").run();
    const old = new Date(Date.now() - 400 * 86_400_000).toISOString();
    const recent = new Date(Date.now() - 30 * 86_400_000).toISOString();
    for (const [id, at] of [["old", old], ["recent", recent]]) {
      db.prepare("INSERT INTO activity_logs (id, event, detail, ip_address, created_at) VALUES (?, 'auth.login', 'x', '203.0.113.9', ?)").run(id, at);
      db.prepare("INSERT INTO login_attempts (id, email, ip_address, created_at) VALUES (?, 'a@b.c', '203.0.113.9', ?)").run(id, at);
    }
    const job = await runScheduledJob("prune_activity_log", null);
    expect(job).not.toBeNull();
    expect((db.prepare("SELECT id FROM activity_logs WHERE id IN ('old','recent')").all() as { id: string }[]).map((r) => r.id)).toEqual(["recent"]);
    expect((db.prepare("SELECT id FROM login_attempts").all() as { id: string }[]).map((r) => r.id)).toEqual(["recent"]);
  });

  it("returns null for an unknown key", async () => {
    expect(configureScheduledJob("nope", true, { frequency: "daily" }, null)).toBeNull();
    expect(await runScheduledJob("nope", null)).toBeNull();
  });

  // The admin page lists them in this order, so the library scans sit together
  // rather than being scattered among the housekeeping jobs.
  it("lists jobs grouped by category, then by name", async () => {
    const jobs = listScheduledJobs();
    expect(jobs.map((j) => j.category)).toEqual([
      "audiobooks", "ebooks", "gallery", "gallery", "gallery", "gallery", "gallery", "gallery", "system", "system", "system", "system", "system", "system"
    ]);
    expect(jobs.filter((j) => j.category === "gallery").map((j) => j.label)).toEqual([
      "Check photos for sensitive papers",
      "Convert unplayable videos",
      "Describe new photos for search",
      "Purge missing photos",
      "Scan new photos for faces",
      "Scan photo & video libraries"
    ]);
  });

  // The page groups and colour-codes the list by this, so every job needs one.
  it("gives every job a category", async () => {
    const byKey = Object.fromEntries(listScheduledJobs().map((j) => [j.key, j.category]));
    expect(byKey).toEqual({
      backup_full: "system",
      backup_minimal: "system",
      check_photo_sensitive: "gallery",
      cleanup_job_logs: "system",
      convert_unplayable_videos: "gallery",
      prune_activity_log: "system",
      purge_expired_trash: "system",
      purge_missing_gallery: "gallery",
      scan_audiobook_libraries: "audiobooks",
      scan_ebook_libraries: "ebooks",
      scan_gallery_libraries: "gallery",
      scan_new_faces: "gallery",
      scan_new_scenes: "gallery",
      tidy_thumbnail_store: "system"
    });
  });

  it("seeding writes default rows the worker can see, without overriding admin choices", async () => {
    // Admin has already turned one job off; the others were never configured.
    configureScheduledJob("purge_expired_trash", false, { frequency: "weekly" }, null);
    seedScheduledJobDefaults();

    const rows = db.prepare("SELECT key, enabled FROM scheduled_jobs ORDER BY key").all() as { key: string; enabled: number }[];
    expect(rows.map((r) => r.key)).toEqual([
      "backup_full",
      "backup_minimal",
      "check_photo_sensitive",
      "cleanup_job_logs",
      "convert_unplayable_videos",
      "prune_activity_log",
      "purge_expired_trash",
      "purge_missing_gallery",
      "scan_audiobook_libraries",
      "scan_ebook_libraries",
      "scan_gallery_libraries",
      "scan_new_faces",
      "scan_new_scenes",
      "tidy_thumbnail_store"
    ]);
    // Never-configured jobs seed enabled; the admin-disabled one is left off.
    expect(rows.find((r) => r.key === "scan_new_faces")!.enabled).toBe(1);
    expect(rows.find((r) => r.key === "cleanup_job_logs")!.enabled).toBe(1);
    expect(rows.find((r) => r.key === "purge_expired_trash")!.enabled).toBe(0);
  });

  it("seeding gives nightly library scans a persisted random quiet-hours time", async () => {
    seedScheduledJobDefaults();

    const scanKeys = ["scan_audiobook_libraries", "scan_ebook_libraries", "scan_gallery_libraries"];
    const byKey = Object.fromEntries(listScheduledJobs().map((j) => [j.key, j]));
    for (const key of scanKeys) {
      const stored = db.prepare("SELECT run_time FROM scheduled_jobs WHERE key = ?").get(key) as { run_time: string | null };
      // Inside the 01:00–04:59 window, and the view reflects the stored choice.
      expect(stored.run_time).toMatch(/^0[1-4]:[0-5]\d$/);
      expect(byKey[key].time).toBe(stored.run_time);
    }
    // Fixed-time jobs keep NULL (= built-in default).
    const fixed = db.prepare("SELECT run_time FROM scheduled_jobs WHERE key = 'cleanup_job_logs'").get() as { run_time: string | null };
    expect(fixed.run_time).toBeNull();
  });
});

describe("configuring a scheduled job", () => {
  it("enabling sets a future next run; disabling clears it", async () => {
    const enabled = configureScheduledJob("cleanup_job_logs", true, { frequency: "weekly" }, null);
    expect(enabled?.enabled).toBe(true);
    expect(enabled?.frequency).toBe("weekly");
    expect(enabled?.nextRunAt).not.toBeNull();
    expect(new Date(enabled!.nextRunAt!).getTime()).toBeGreaterThan(Date.now());

    const disabled = configureScheduledJob("cleanup_job_logs", false, { frequency: "weekly" }, null);
    expect(disabled?.enabled).toBe(false);
    expect(disabled?.nextRunAt).toBeNull();
  });

  it("stores a chosen day and time, and omitted fields keep their current value", async () => {
    const job = configureScheduledJob(
      "cleanup_job_logs",
      true,
      { frequency: "weekly", dayOfWeek: 3, time: "06:15" },
      null
    );
    expect(job).toMatchObject({ frequency: "weekly", dayOfWeek: 3, time: "06:15" });

    // A later save without time/day keeps the admin's choices.
    const again = configureScheduledJob("cleanup_job_logs", true, { frequency: "weekly" }, null);
    expect(again).toMatchObject({ dayOfWeek: 3, time: "06:15" });
  });

  it("a weekly job's next run lands on the chosen weekday at the chosen time", async () => {
    const job = configureScheduledJob(
      "cleanup_job_logs",
      true,
      { frequency: "weekly", dayOfWeek: 2, time: "04:30" },
      null
    );
    const next = new Date(job!.nextRunAt!);
    expect(next.getTime()).toBeGreaterThan(Date.now());
    expect(next.getDay()).toBe(2);
    expect(next.getHours()).toBe(4);
    expect(next.getMinutes()).toBe(30);
    // Within the next 7 days — the nearest Tuesday, not an arbitrary later one.
    expect(next.getTime() - Date.now()).toBeLessThanOrEqual(7 * 24 * 3600 * 1000);
  });

  it("a monthly job's next run lands on the chosen day of month", async () => {
    const job = configureScheduledJob(
      "purge_expired_trash",
      true,
      { frequency: "monthly", dayOfMonth: 15, time: "02:00" },
      null
    );
    const next = new Date(job!.nextRunAt!);
    expect(next.getTime()).toBeGreaterThan(Date.now());
    expect(next.getDate()).toBe(15);
    expect(next.getHours()).toBe(2);
  });

  it("a daily job's next run is within 24 hours at the chosen time", async () => {
    const job = configureScheduledJob(
      "scan_new_faces",
      true,
      { frequency: "daily", time: "23:59" },
      null
    );
    const next = new Date(job!.nextRunAt!);
    expect(next.getTime()).toBeGreaterThan(Date.now());
    expect(next.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3600 * 1000);
    expect(next.getHours()).toBe(23);
    expect(next.getMinutes()).toBe(59);
  });
});

describe("clean task history", () => {
  it("keeps the newest 100 and deletes older terminal records, never active ones", async () => {
    // 120 completed jobs, newest first (j0 is most recent).
    for (let i = 0; i < 120; i++) insertJob(`j${i}`, i % 2 === 0 ? "completed" : "failed", i + 10);
    // Two active jobs that are older than everything — must survive regardless.
    insertJob("run-old", "running", 5000);
    insertJob("pend-old", "pending", 6000);

    const result = await runScheduledJob("cleanup_job_logs", null);
    expect(result?.lastStatus).toBe("success");

    const remaining = db.prepare("SELECT id, status FROM jobs").all() as { id: string; status: string }[];
    // 100 newest terminal + 2 active = 102 rows.
    expect(remaining).toHaveLength(102);
    expect(remaining.some((r) => r.id === "run-old")).toBe(true);
    expect(remaining.some((r) => r.id === "pend-old")).toBe(true);
    // The 20 oldest terminal jobs (j100..j119) are gone.
    expect(remaining.some((r) => r.id === "j119")).toBe(false);
    expect(remaining.some((r) => r.id === "j0")).toBe(true);
  });

  it("records the count in the run message", async () => {
    for (let i = 0; i < 105; i++) insertJob(`c${i}`, "completed", i + 1);
    const result = await runScheduledJob("cleanup_job_logs", null);
    expect(result?.lastMessage).toContain("Removed 5 old job records");
  });
});

// The job this replaced emptied the bin outright on a cadence, which made the retention
// window beside it meaningless. Whatever else changes here, it must never take an item
// that still has time left on the clock it was given.
describe("purge expired recycle bin items", () => {
  // `shift` is a SQLite date modifier ('-1 day'), or null for keep-for-ever.
  function trashRow(id: string, shift: string | null) {
    const expiry = shift === null ? "NULL" : "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)";
    const statement = db.prepare(
      `INSERT INTO trashed_items (id, library_id, library_type, library_name, source_path, title, origin_path, trash_path, expires_at)
       VALUES (?, 'lib', 'audiobook', 'Lib', ?, ?, ?, '.trash/tok', ${expiry})`
    );
    const args = [id, `/nope/${id}`, `Item ${id}`, `/nope/${id}/item`];
    if (shift === null) statement.run(...args);
    else statement.run(...args, shift);
  }

  it("leaves items that are still inside their retention window", async () => {
    trashRow("a", "+10 days");
    trashRow("b", null); // keep for ever

    const result = await runScheduledJob("purge_expired_trash", null);
    expect(result?.lastStatus).toBe("success");
    expect(result?.lastMessage).toContain("Nothing in the recycle bin has outlived");
    expect((db.prepare("SELECT COUNT(*) AS n FROM trashed_items").get() as { n: number }).n).toBe(2);
  });

  it("reports the ones it could not reach rather than dropping their rows", async () => {
    // The source volume in these rows does not exist, which is how an offline disk
    // looks — the files must not be orphaned, so the rows stay and are retried.
    trashRow("a", "-1 day");
    trashRow("b", "+10 days");

    const result = await runScheduledJob("purge_expired_trash", null);
    expect(result?.lastStatus).toBe("success");
    expect(result?.lastMessage).toContain("Purged 0 of 1 expired item");
    expect((db.prepare("SELECT COUNT(*) AS n FROM trashed_items").get() as { n: number }).n).toBe(2);
  });
});

// What the admin page's "Run now" follows: most jobs only queue the real work, so
// the run has to report the tasks it created for the page to know when it's done.
describe("tasks created by a manual run", () => {
  it("names the queue entries a scan job created", async () => {
    makeUser("admin", "admin");
    makeLibrary("ab1", { createdBy: "admin", type: "audiobook" });
    makeLibrary("ab2", { createdBy: "admin", type: "audiobook" });

    const { result, taskIds } = await withNewTaskIdsAsync(() => runScheduledJob("scan_audiobook_libraries", null));
    expect(result?.lastStatus).toBe("success");

    const queued = (db.prepare("SELECT id FROM jobs").all() as { id: string }[]).map((row) => row.id);
    expect(taskIds.sort()).toEqual(queued.sort());
    expect(taskIds).toHaveLength(2);
  });

  it("reports none for a job that does its work inline", async () => {
    db.prepare(
      "INSERT INTO trashed_items (id, library_id, library_type, library_name, source_path, title, origin_path, trash_path) VALUES ('t1', 'lib', 'audiobook', 'Lib', '/nope/src', 'Item', '/nope/src/item', '.trash/tok')"
    ).run();
    const { result, taskIds } = await withNewTaskIdsAsync(() => runScheduledJob("purge_expired_trash", null));
    expect(result?.lastStatus).toBe("success");
    expect(taskIds).toEqual([]);
  });

  it("ignores task rows that already existed", async () => {
    insertJob("older", "completed", 60);
    makeUser("admin", "admin");
    makeLibrary("ab1", { createdBy: "admin", type: "audiobook" });

    const { taskIds } = await withNewTaskIdsAsync(() => runScheduledJob("scan_audiobook_libraries", null));
    expect(taskIds).toHaveLength(1);
    expect(taskIds).not.toContain("older");
  });
});

describe("nightly library scans", () => {
  it("reports nothing to scan when no libraries of the type exist", async () => {
    const result = await runScheduledJob("scan_audiobook_libraries", null);
    expect(result?.lastStatus).toBe("success");
    expect(result?.lastMessage).toContain("No audiobook libraries exist");
    expect((db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number }).n).toBe(0);
  });

  it("queues a scan for every idle library of its type, skipping ones mid-scan", async () => {
    makeUser("admin", "admin");
    makeLibrary("ab1", { createdBy: "admin", type: "audiobook" });
    makeLibrary("ab2", { createdBy: "admin", type: "audiobook" });
    makeLibrary("eb1", { createdBy: "admin", type: "ebook" });
    db.prepare("UPDATE libraries SET scan_status = 'scanning' WHERE id = 'ab2'").run();

    const result = await runScheduledJob("scan_audiobook_libraries", null);
    expect(result?.lastStatus).toBe("success");
    expect(result?.lastMessage).toContain("Queued a scan for 1 library");
    expect(result?.lastMessage).toContain("1 already scanning");

    // Only the idle audiobook library got a queue entry; the ebook one is untouched.
    const queued = db.prepare("SELECT type, payload FROM jobs").all() as { type: string; payload: string }[];
    expect(queued).toHaveLength(1);
    expect(queued[0].type).toBe("SCAN_AUDIOBOOK_LIBRARY");
    expect(JSON.parse(queued[0].payload).libraryId).toBe("ab1");
  });

  it("each media type's job queues its own scanner's jobs", async () => {
    makeUser("admin", "admin");
    makeLibrary("eb", { createdBy: "admin", type: "ebook" });
    makeLibrary("ph", { createdBy: "admin", type: "gallery" });

    expect((await runScheduledJob("scan_ebook_libraries", null))?.lastStatus).toBe("success");
    expect((await runScheduledJob("scan_gallery_libraries", null))?.lastStatus).toBe("success");

    const types = (db.prepare("SELECT type FROM jobs ORDER BY type").all() as { type: string }[]).map((r) => r.type);
    expect(types).toEqual(["SCAN_EBOOK_LIBRARY", "SCAN_GALLERY_LIBRARY"]);
  });

  it("skips scheduled scans while a library or face task is already running", async () => {
    makeUser("admin", "admin");
    makeLibrary("ab1", { createdBy: "admin", type: "audiobook" });
    // A running library/face job holds the one-at-a-time lock (libraryJobRunning());
    // both the library-scan and face-scan schedules must skip rather than pile on.
    db.prepare("INSERT INTO jobs (id, type, payload, status) VALUES ('busy', 'SCAN_GALLERY_FACES', '{}', 'running')").run();

    const lib = await runScheduledJob("scan_audiobook_libraries", null);
    expect(lib?.lastStatus).toBe("success");
    expect(lib?.lastMessage).toContain("Skipped");
    const faces = await runScheduledJob("scan_new_faces", null);
    expect(faces?.lastMessage).toContain("Skipped");

    // Nothing new was queued — only the pre-existing running job remains.
    expect((db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number }).n).toBe(1);
  });
});

describe("tasks view", () => {
  function insertTask(id: string, type: string, status: string, payload: object, secondsAgo: number) {
    db.prepare(
      "INSERT INTO jobs (id, type, payload, status, created_at) VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now', ?))"
    ).run(id, type, JSON.stringify(payload), status, `-${secondsAgo} seconds`);
  }

  it("exposes startedAt (when the job began running), distinct from createdAt", async () => {
    db.prepare(`
      INSERT INTO jobs (id, type, payload, status, created_at, started_at, completed_at)
      VALUES ('j', 'SCAN_EBOOK_LIBRARY', '{}', 'completed',
        strftime('%Y-%m-%dT%H:%M:%fZ','now','-100 seconds'),
        strftime('%Y-%m-%dT%H:%M:%fZ','now','-40 seconds'),
        strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    `).run();
    const task = listTasks().jobs.find((t) => t.id === "j")!;
    expect(task.startedAt).not.toBeNull();
    // Started 60s after it was queued — the UI measures duration from here, so the
    // wait-in-queue time isn't counted as work.
    expect(new Date(task.startedAt!).getTime()).toBeGreaterThan(new Date(task.createdAt).getTime());
  });

  // Control panel v2: "Gallery tasks" — its job types, or any job on a gallery
  // library — applies to the tasks in flight as well as the history.
  it("narrows to one application by job type or library type, active tasks too", async () => {
    makeUser("boss", "admin");
    makeLibrary("photos", { createdBy: "boss", type: "gallery" });
    makeLibrary("books", { createdBy: "boss", type: "ebook" });
    insertTask("faces", "SCAN_GALLERY_FACES", "running", {}, 50);
    insertTask("ebook-run", "SCAN_EBOOK_LIBRARY", "running", { libraryId: "books" }, 40);
    insertTask("scan-photos", "SCAN_GALLERY_LIBRARY", "completed", { libraryId: "photos" }, 30);
    insertTask("other-on-photos", "MOVE_STORAGE", "failed", { libraryId: "photos" }, 20);
    insertTask("ebook-done", "SCAN_EBOOK_LIBRARY", "completed", { libraryId: "books" }, 10);

    const gallery = listTasks(1, 25, { scope: { types: ["SCAN_GALLERY_FACES"], libraryType: "gallery" } });
    expect(gallery.jobs.map((t) => t.id).sort()).toEqual(["faces", "other-on-photos", "scan-photos"]);
    expect(gallery.total).toBe(2);

    // ANDs with the other filters.
    const failed = listTasks(1, 25, { status: "failed", scope: { types: [], libraryType: "gallery" } });
    expect(failed.jobs.filter((t) => t.status === "failed").map((t) => t.id)).toEqual(["other-on-photos"]);

    // A malformed type or library type is ignored rather than sent to SQL.
    const junk = listTasks(1, 25, { scope: { types: ["x'; DROP"], libraryType: "Gallery!" } });
    expect(junk.jobs).toHaveLength(5);
  });

  it("lists active tasks first (oldest first), then finished ones newest first", async () => {
    insertTask("done-old", "SCAN_EBOOK_LIBRARY", "completed", { result: { books: 3 } }, 300);
    insertTask("done-new", "SCAN_EBOOK_LIBRARY", "completed", { result: { books: 7 } }, 100);
    insertTask("run-1", "SCAN_AUDIOBOOK_LIBRARY", "running", {}, 200);
    insertTask("pend-1", "SCAN_GALLERY_FACES", "pending", {}, 50);

    const ids = listTasks().jobs.map((t) => t.id);
    expect(ids).toEqual(["run-1", "pend-1", "done-new", "done-old"]);
  });

  it("pages the finished history while always returning every active task", async () => {
    for (let i = 0; i < 5; i++) insertTask(`done-${i}`, "SCAN_EBOOK_LIBRARY", "completed", {}, 100 + i);
    insertTask("run-1", "SCAN_AUDIOBOOK_LIBRARY", "running", {}, 500);

    const first = listTasks(1, 2);
    expect(first).toMatchObject({ page: 1, pageSize: 2, total: 5, totalPages: 3 });
    expect(first.jobs.map((t) => t.id)).toEqual(["run-1", "done-0", "done-1"]);

    const last = listTasks(3, 2);
    expect(last.jobs.map((t) => t.id)).toEqual(["run-1", "done-4"]);

    // Out-of-range pages clamp instead of returning nothing.
    expect(listTasks(99, 2).page).toBe(3);
  });

  it("narrows the finished history by outcome, kind and library, never the active rows", async () => {
    const owner = makeUser('owner', 'admin');
    makeLibrary('lib-a', { createdBy: owner, type: 'ebook' });
    makeLibrary('lib-b', { createdBy: owner, type: 'ebook' });
    insertTask("ok-a", "SCAN_EBOOK_LIBRARY", "completed", { libraryId: "lib-a" }, 300);
    insertTask("bad-a", "SCAN_EBOOK_LIBRARY", "failed", { libraryId: "lib-a" }, 200);
    insertTask("bad-b", "SCAN_GALLERY_LIBRARY", "failed", { libraryId: "lib-b" }, 100);
    insertTask("run-1", "SCAN_AUDIOBOOK_LIBRARY", "running", {}, 50);

    const failed = listTasks(1, 25, { status: "failed" });
    expect(failed.total).toBe(2);
    // The running task is still listed: "what is running" is never filtered away.
    expect(failed.jobs.map((t) => t.id)).toEqual(["run-1", "bad-b", "bad-a"]);

    const galleryOnly = listTasks(1, 25, { type: "SCAN_GALLERY_LIBRARY" });
    expect(galleryOnly.jobs.filter((t) => t.status !== "running").map((t) => t.id)).toEqual(["bad-b"]);

    const shelfA = listTasks(1, 25, { libraryId: "lib-a", status: "completed" });
    expect(shelfA.jobs.filter((t) => t.status !== "running").map((t) => t.id)).toEqual(["ok-a"]);

    // The filter menus are fed from the whole history, and the cards from the live state.
    const all = listTasks();
    expect(all.facets.types).toEqual(["SCAN_AUDIOBOOK_LIBRARY", "SCAN_EBOOK_LIBRARY", "SCAN_GALLERY_LIBRARY"]);
    expect(all.facets.libraries.map((l) => l.id)).toEqual(["lib-a", "lib-b"]);
    expect(all.summary).toMatchObject({ running: 1, queued: 0, failedWeek: 2 });
    expect(all.summary.lastFinished?.id).toBe("ok-a");
  });

  it("normalizes each job type's progress shape into processed/total with a unit and ETA", async () => {
    const startedAt = new Date(Date.now() - 60_000).toISOString();
    insertTask("ab", "SCAN_AUDIOBOOK_LIBRARY", "running", { progress: { booksProcessed: 3, booksTotal: 12 } }, 10);
    insertTask("ab2", "SCAN_AUDIOBOOK_LIBRARY", "running", { progress: { booksProcessed: 12, booksTotal: 12, authorsProcessed: 1, authorsTotal: 4 } }, 9);
    insertTask("faces", "SCAN_GALLERY_FACES", "running", { progress: { processed: 40, total: 200, startedAt } }, 8);
    insertTask("eb", "SCAN_EBOOK_LIBRARY", "running", { progress: { processed: 2, total: 9, startedAt } }, 7);
    insertTask("ph", "SCAN_GALLERY_LIBRARY", "running", { progress: { processed: 15, total: 80, startedAt } }, 6);
    insertTask("bare", "SCAN_AUDIOBOOK_LIBRARY", "running", {}, 5);
    // Writers that report their own recent-window ETA: taken verbatim, including null.
    insertTask("own-eta", "SCAN_GALLERY_LIBRARY", "running", { progress: { processed: 10, total: 100, startedAt, etaSeconds: 777 } }, 4);
    insertTask("warmup", "SCAN_GALLERY_LIBRARY", "running", { progress: { processed: 1, total: 100, startedAt, etaSeconds: null } }, 3);

    const byId = Object.fromEntries(listTasks().jobs.map((t) => [t.id, t]));
    expect(byId.ab.progress).toMatchObject({ processed: 3, total: 12, unit: "books" });
    expect(byId.ab2.progress).toMatchObject({ processed: 1, total: 4, unit: "authors" });
    expect(byId.eb.progress).toMatchObject({ processed: 2, total: 9, unit: "books" });
    expect(byId.ph.progress).toMatchObject({ processed: 15, total: 80, unit: "items" });
    expect(byId.bare.progress).toBeNull();
    expect(byId["own-eta"].progress).toMatchObject({ etaSeconds: 777 });
    expect(byId.warmup.progress!.etaSeconds).toBeNull();

    // 40 photos in ~60s → 160 remaining at 1.5s each ≈ 240s left.
    expect(byId.faces.progress).toMatchObject({ processed: 40, total: 200, unit: "photos" });
    expect(byId.faces.progress!.etaSeconds).toBeGreaterThanOrEqual(230);
    expect(byId.faces.progress!.etaSeconds).toBeLessThanOrEqual(250);

    // No startedAt in the payload → falls back to created_at (10s ago), still yields an ETA.
    expect(byId.ab.progress!.etaSeconds).toBeGreaterThan(0);
  });

  it("exposes batch numbering for pre-queued batch groups, hiding it for single jobs", async () => {
    insertTask("b2", "SCAN_GALLERY_FACES", "pending", { libraryId: "L", batch: 2, batches: 5 }, 10);
    insertTask("solo", "SCAN_GALLERY_FACES", "pending", { libraryId: "L", batch: 1, batches: 1 }, 9);
    insertTask("plain", "SCAN_EBOOK_LIBRARY", "pending", { libraryId: "L" }, 8);

    const byId = Object.fromEntries(listTasks().jobs.map((t) => [t.id, t]));
    expect(byId.b2.batch).toEqual({ index: 2, total: 5 });
    expect(byId.solo.batch).toBeNull();
    expect(byId.plain.batch).toBeNull();
  });

  it("summarizes each job type's result shape, exposing skipped-book details", async () => {
    insertTask("ab", "SCAN_AUDIOBOOK_LIBRARY", "completed", { result: { discoveredBooks: 5, discoveredFiles: 60, bookErrors: ["a", "b"] } }, 10);
    insertTask("eb", "SCAN_EBOOK_LIBRARY", "completed", { result: { books: 1 } }, 9);
    insertTask("ph", "SCAN_GALLERY_LIBRARY", "completed", { result: { assets: 42 } }, 8);
    insertTask("faces", "SCAN_GALLERY_FACES", "completed", { result: { items: 5, faces: 9 } }, 7);
    insertTask("regroup", "SCAN_GALLERY_FACES", "completed", { result: { reclustered: 4, thumbnails: 0 } }, 6);
    insertTask("paused", "SCAN_GALLERY_FACES", "completed", { result: { items: 4000, faces: 900, remaining: 1200, timeLimited: true } }, 5);
    insertTask("batched", "SCAN_GALLERY_FACES", "completed", { result: { items: 1000, faces: 230, remaining: 4200 } }, 4);
    insertTask("boom", "SCAN_EBOOK_LIBRARY", "failed", {}, 3);

    const byId = Object.fromEntries(listTasks().jobs.map((t) => [t.id, t]));
    expect(byId.ab.summary).toBe("5 books, 60 files · 2 skipped");
    expect(byId.ab.bookErrors).toEqual(["a", "b"]);
    expect(byId.eb.summary).toBe("1 book");
    expect(byId.ph.summary).toBe("42 items");
    expect(byId.faces.summary).toBe("5 photos, 9 faces");
    expect(byId.regroup.summary).toBe("Re-grouped faces into 4 groups");
    expect(byId.paused.summary).toBe("4000 photos, 900 faces · paused at the 3-hour limit, 1200 photos continue next run");
    expect(byId.batched.summary).toBe("1000 photos, 230 faces · 4200 more continue in the next batch");
    expect(byId.boom.summary).toBeNull();
  });
});

describe("due-job worker", () => {
  it("runs an enabled job once due and rolls the next run forward", async () => {
    configureScheduledJob("cleanup_job_logs", true, { frequency: "weekly" }, null);
    // Force it due.
    db.prepare("UPDATE scheduled_jobs SET next_run_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour') WHERE key = 'cleanup_job_logs'").run();

    await processDueScheduledJobs();

    const [job] = listScheduledJobs().filter((j) => j.key === "cleanup_job_logs");
    expect(job.lastRunAt).not.toBeNull();
    expect(job.lastStatus).toBe("success");
    expect(new Date(job.nextRunAt!).getTime()).toBeGreaterThan(Date.now());
  });

  it("leaves disabled jobs untouched", async () => {
    configureScheduledJob("purge_expired_trash", false, { frequency: "weekly" }, null);
    await processDueScheduledJobs();
    const [job] = listScheduledJobs().filter((j) => j.key === "purge_expired_trash");
    expect(job.lastRunAt).toBeNull();
  });
});

// A running task and a wedged one used to render identically — the only difference
// was a start time nobody squints at. The server now decides, per job type, when a
// silence is long enough to say out loud, and names what is holding the one-at-a-time
// library lock so a queue that isn't moving doesn't read as a dead worker.
describe("tasks view flags stuck work and explains a held queue", () => {
  function insertTask(id: string, type: string, status: string, payload: object, secondsAgo: number) {
    db.prepare(
      "INSERT INTO jobs (id, type, payload, status, created_at) VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now', ?))"
    ).run(id, type, JSON.stringify(payload), status, `-${secondsAgo} seconds`);
  }

  function runningTask(id: string, type: string, opts: { startedSecondsAgo: number; progressSecondsAgo?: number }) {
    const progress = opts.progressSecondsAgo === undefined
      ? {}
      : { progress: { processed: 5, total: 100, updatedAt: new Date(Date.now() - opts.progressSecondsAgo * 1000).toISOString() } };
    db.prepare(`
      INSERT INTO jobs (id, type, payload, status, created_at, started_at, locked_at)
      VALUES (?, ?, ?, 'running',
        strftime('%Y-%m-%dT%H:%M:%fZ','now', ?), strftime('%Y-%m-%dT%H:%M:%fZ','now', ?), strftime('%Y-%m-%dT%H:%M:%fZ','now', ?))
    `).run(id, type, JSON.stringify({ libraryId: "lib-a", ...progress }),
      `-${opts.startedSecondsAgo} seconds`, `-${opts.startedSecondsAgo} seconds`, `-${opts.startedSecondsAgo} seconds`);
  }

  const taskById = (id: string) => listTasks().jobs.find((task) => task.id === id)!;

  it("leaves a task that is reporting progress alone, however long it has run", async () => {
    runningTask("busy", "SCAN_GALLERY_LIBRARY", { startedSecondsAgo: 4 * 3600, progressSecondsAgo: 3 });
    expect(taskById("busy").stalledSeconds).toBeNull();
  });

  it("flags a running task whose progress stopped moving", async () => {
    runningTask("wedged", "SCAN_GALLERY_LIBRARY", { startedSecondsAgo: 3 * 3600, progressSecondsAgo: 40 * 60 });
    expect(taskById("wedged").stalledSeconds).toBeGreaterThan(39 * 60);
  });

  it("judges a task that never reported progress by when it was claimed", async () => {
    runningTask("silent", "SCAN_GALLERY_LIBRARY", { startedSecondsAgo: 40 * 60 });
    expect(taskById("silent").stalledSeconds).toBeGreaterThan(39 * 60);
    // Freshly claimed and still quiet is normal, not stuck.
    runningTask("young", "SCAN_GALLERY_LIBRARY", { startedSecondsAgo: 20 });
    expect(taskById("young").stalledSeconds).toBeNull();
  });

  it("gives ffmpeg work a wider window than a catalog scan", async () => {
    // One long video can hold the encoder well past the scan threshold without
    // anything being wrong, so the same silence means different things per type.
    runningTask("scan", "SCAN_GALLERY_LIBRARY", { startedSecondsAgo: 3600, progressSecondsAgo: 20 * 60 });
    runningTask("encode", "TRANSCODE_GALLERY_VIDEO", { startedSecondsAgo: 3600, progressSecondsAgo: 20 * 60 });
    expect(taskById("scan").stalledSeconds).toBeGreaterThan(0);
    expect(taskById("encode").stalledSeconds).toBeNull();
  });

  it("never flags a task that is not running", async () => {
    insertTask("queued", "SCAN_GALLERY_LIBRARY", "pending", {}, 10 * 3600);
    insertTask("old-news", "SCAN_GALLERY_LIBRARY", "completed", {}, 10 * 3600);
    expect(taskById("queued").stalledSeconds).toBeNull();
    expect(taskById("old-news").stalledSeconds).toBeNull();
  });

  it("names the job holding the library queue and counts what waits behind it", async () => {
    runningTask("holder", "SCAN_GALLERY_LIBRARY", { startedSecondsAgo: 60, progressSecondsAgo: 2 });
    insertTask("wait-1", "SCAN_AUDIOBOOK_LIBRARY", "pending", {}, 30);
    insertTask("wait-2", "SCAN_GALLERY_FACES", "pending", {}, 20);
    // Not a library job: it runs on its own worker and doesn't queue behind the lock.
    insertTask("render", "gallery-slideshow-render", "pending", {}, 10);

    const { queue } = listTasks();
    expect(queue.holder?.id).toBe("holder");
    expect(queue.waiting).toBe(2);
  });

  it("reports no holder when the queue is free", async () => {
    insertTask("wait-1", "SCAN_GALLERY_LIBRARY", "pending", {}, 30);
    const { queue } = listTasks();
    expect(queue.holder).toBeNull();
    expect(queue.waiting).toBe(1);
  });
});
