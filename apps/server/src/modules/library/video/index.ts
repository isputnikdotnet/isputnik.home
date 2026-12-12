// Video — TV shows and movies, kept by the video engine (isputnik.video) and
// managed here (docs/video-architecture.md). Home owns the screens, the library
// list and who may see what; the engine scans, describes and (later) plays.
//
//   - the gateway to /video (modules/apps/gateway.ts), telling the engine which
//     of its libraries the person may see in X-Isputnik-Libraries;
//   - video libraries as rows here, created, changed and deleted through the
//     same calls on the engine (libraries.ts, engine.ts);
//   - the engine's folders for Add library's picker;
//   - a sync now and then, so a library deleted here while the engine was down
//     is detached there (kept 30 days) rather than left as if it still existed.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { getSections } from "../../../core/sections.js";
import { logActivity } from "../../../db.js";
import { parseBody, parseQuery } from "../../../core/shared.js";
import { appRole } from "../../apps/access.js";
import { onAppRestored } from "../../apps/backup.js";
import { registerAppGateway } from "../../apps/gateway.js";
import { resolveAppSecret } from "../../apps/pairing.js";
import { appConfigured, appDefinition } from "../../apps/registry.js";
import { currentProfileOf, getProfile, onProfileDeleted, visibleVideoLibraryIds, type ViewingProfile } from "../../profiles/store.js";
import { sessionLocked } from "../../profiles/fence.js";
import { EngineError, engineClient, type EngineTarget } from "./engine.js";
import { getHouseholdLayout, getProfileLayout, getVideoLayout, resetVideoLayout, saveProfileRows, saveVideoLayout, videoLayoutSchema } from "./home-layout.js";
import { canReadCollectionRow, registerVideoListRoutes } from "./lists.js";
import { registerCopyNotices } from "./copy-notices.js";
import { registerVideoScheduledJobs } from "./scheduled-jobs.js";
import { VIDEO_ENTITY_TYPES, forgetVideoLibrary, refreshVideoRefs } from "./refs.js";
import { setSubjectPreparer } from "../../social/subjects.js";
import { notePlaybackFailed, notePlayResponse } from "./play-log.js";
import {
  VideoLibraryError,
  deleteVideoLibraryRow,
  engineBody,
  getVideoLibrary,
  insertVideoLibrary,
  listVideoLibraries,
  noteVideoLibrary,
  publicVideoLibrary,
  restoreVideoLibrary,
  updateVideoLibrary,
  videoLibraryCreateSchema,
  videoLibraryUpdateSchema,
  type EngineLibrary
} from "./libraries.js";

const VIDEO = appDefinition("video");

/** Often enough that a library deleted here while the engine was down is
 *  detached there the same day; rarely enough to cost nothing. */
const SYNC_EVERY_MS = 6 * 60 * 60 * 1000;

const listQuerySchema = z.object({ manage: z.string().optional() });
/** Whose rows: the page's (left out), the person's own, or the household's. */
const layoutScopeSchema = z.object({
  scope: z.enum(["mine", "everyone", "profile"]).optional(),
  /** With scope "profile": which of the person's viewing profiles. */
  profile: z.string().min(1).max(64).optional()
});
const foldersQuerySchema = z.object({ path: z.string().max(1000).default("") });

export interface VideoPluginOptions {
  /** Overrides for tests, which run without VIDEO_URL and point at a stand-in. */
  upstream?: string;
  secret?: string;
}

export async function videoPlugin(app: FastifyInstance, opts: VideoPluginOptions = {}) {
  const target = (): EngineTarget => ({
    upstream: opts.upstream ?? resolveAppSecret("video").upstream,
    secret: opts.secret ?? resolveAppSecret("video").secret
  });
  const configured = () => appConfigured(VIDEO, target().upstream, target().secret).enabled;
  // Switched off by the admin = not there, as for the games.
  const available = () => configured() && getSections().video;
  const engine = engineClient(target);
  // A deleted viewing profile's watch history goes too. Best effort: an engine that is
  // down, or older than 0.30, keeps rows nobody can reach any more.
  onProfileDeleted((id) => {
    if (!configured()) return;
    void engine.call("DELETE", `/admin/history/profiles/${encodeURIComponent(id)}`).catch(() => undefined);
  });

  // Infrastructure › Scheduled jobs: Scan video libraries and Tidy the video app.
  registerVideoScheduledJobs(engine, configured);

  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof EngineError || err instanceof VideoLibraryError) return reply.code(err.status).send({ error: err.message });
    throw err;
  };

  /** Home's video libraries, so the engine detaches any it still has that are gone here. */
  const sync = async () => {
    if (!configured()) return;
    try {
      // sweepByHome: the engine's daily tidy runs on Scheduled jobs › Tidy the video
      // app (engine 0.43+; an older one ignores it and keeps its own timer).
      await engine.call("POST", "/admin/libraries/sync", { body: { ids: listVideoLibraries().map((row) => row.id), sweepByHome: true } });
    } catch (err) {
      app.log.warn({ err }, "Video: could not sync the library list with the video app");
    }
  };

  // A restored catalog is the engine's as it was then, and the library list is
  // Home's as it is now: one made since is put back (the engine scans it), one
  // deleted since is detached.
  onAppRestored("video", async () => {
    for (const row of listVideoLibraries()) {
      try {
        await engine.call("PUT", `/admin/libraries/${row.id}`, { body: engineBody(row) });
      } catch (err) {
        app.log.warn({ err, library: row.id }, "Video: could not hand a library back to the video app after a restore");
      }
    }
    await sync();
  });

  // The menu asks this once: the engine set up, the Video section on, and this
  // person let in by Security › App access.
  app.get("/api/video/status", { preHandler: app.authenticate }, async (request) => ({
    enabled: available() && appRole("video", request.user!) !== null
  }));

  // The video page's rows (home-layout.ts): the household's, set by an admin,
  // and anyone's own copy. Each row's titles are asked of the engine by the
  // screen, as the viewer. `editable` is whether this person may change the
  // household's; their own they always may.
  //
  // A viewing profile (modules/profiles) is a third layer: a session wearing one gets
  // its page, and an admin edits it with scope "profile".
  const pageLayout = (user: { id: string; role: string }) => ({ ...getVideoLayout(user.id), editable: user.role === "admin" });
  const profileLayout = (profile: ViewingProfile, user: { id: string; role: string }) =>
    ({ ...getProfileLayout(profile), profileId: profile.id, editable: user.role === "admin" });
  const videoGate = (request: FastifyRequest, reply: FastifyReply) =>
    !available() || appRole("video", request.user!) === null ? reply.code(404).send({ error: "Video is not available" }) : null;
  /** The profile a change names (scope "profile"): the household's, so an admin's to
   *  change, from a keyboard and not from inside a locked profile. */
  const namedProfile = (request: FastifyRequest, reply: FastifyReply, id: string | undefined) => {
    if (request.user!.role !== "admin" || request.sessionKind === "device" || sessionLocked(request)) {
      reply.code(403).send({ error: "Only an admin changes a profile's rows" });
      return null;
    }
    const profile = id ? getProfile(id) : null;
    if (!profile) {
      reply.code(404).send({ error: "Profile not found" });
      return null;
    }
    return profile;
  };

  // The player gave up on a title this browser can't decode (play-log.ts).
  const playbackFailedSchema = z.object({
    itemId: z.string().trim().min(1).max(64),
    error: z.string().trim().min(1).transform((value) => value.slice(0, 500)),
    mode: z.enum(["direct", "remux", "transcode"]).nullish(),
    at: z.number().min(0).max(1_000_000).nullish()
  });
  app.post("/api/video/playback-failed", { preHandler: app.authenticate }, async (request, reply) => {
    const refused = videoGate(request, reply);
    if (refused) return refused;
    const parsed = parseBody(playbackFailedSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid playback report", details: parsed.error });
    notePlaybackFailed(request, parsed.data);
    return reply.code(204).send();
  });

  app.get("/api/video/home", { preHandler: app.authenticate }, async (request, reply) => {
    const refused = videoGate(request, reply);
    if (refused) return refused;
    const { scope, profile: profileId } = layoutScopeSchema.parse(request.query ?? {});
    if (scope === "everyone") return { ...getHouseholdLayout(), mine: false, editable: request.user!.role === "admin" };
    if (scope === "profile") {
      // Anyone may read a household profile's page; the screens narrow it to them.
      const profile = profileId ? getProfile(profileId) : null;
      if (!profile) return reply.code(404).send({ error: "Profile not found" });
      return profileLayout(profile, request.user!);
    }
    if (scope === "mine") return pageLayout(request.user!);
    // The page as this session sees it: the profile it wears, else the person's.
    const worn = currentProfileOf(request);
    return worn ? profileLayout(worn, request.user!) : pageLayout(request.user!);
  });

  app.put("/api/video/home", { preHandler: app.authenticate }, async (request, reply) => {
    const refused = videoGate(request, reply);
    if (refused) return refused;
    const parsed = parseBody(videoLayoutSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid video rows", details: parsed.error });
    const { rows, scope, profileId } = parsed.data;
    if (scope === "everyone" && request.user!.role !== "admin") return reply.code(403).send({ error: "Only an admin changes everyone's rows" });
    // A Collection row shows a collection of the person saving it (or one already
    // on everyone's page): never a way into someone else's.
    const foreign = rows.find((row) => row.type === "collection" && !canReadCollectionRow(row.collectionId, request.user!.id));
    if (foreign) return reply.code(400).send({ error: "A row shows a collection that is not yours" });
    if (scope === "profile") {
      const profile = namedProfile(request, reply, profileId);
      if (!profile) return reply;
      saveProfileRows(profile.id, rows);
      logActivity({ event: "library.video.rows_saved", actorUserId: request.user!.id, targetType: "viewing_profile", targetId: profile.id, detail: `Saved the video page's rows for the profile "${profile.name}" (${rows.length}).`, ipAddress: request.ip });
      return profileLayout(getProfile(profile.id)!, request.user!);
    }
    saveVideoLayout(scope, rows, request.user!.id);
    if (scope === "everyone") {
      logActivity({ event: "library.video.rows_saved", actorUserId: request.user!.id, targetType: "video", targetId: "home", detail: `Saved the video page's rows for everyone (${rows.length}).`, ipAddress: request.ip });
    }
    return pageLayout(request.user!);
  });

  app.delete("/api/video/home", { preHandler: app.authenticate }, async (request, reply) => {
    const refused = videoGate(request, reply);
    if (refused) return refused;
    const query = layoutScopeSchema.parse(request.query ?? {});
    const scope = query.scope ?? "everyone";
    if (scope === "everyone" && request.user!.role !== "admin") return reply.code(403).send({ error: "Only an admin changes everyone's rows" });
    if (scope === "profile") {
      // Back to following its owner's page.
      const profile = namedProfile(request, reply, query.profile);
      if (!profile) return reply;
      saveProfileRows(profile.id, null);
      return profileLayout(getProfile(profile.id)!, request.user!);
    }
    resetVideoLayout(scope, request.user!.id);
    if (scope === "everyone") {
      logActivity({ event: "library.video.rows_reset", actorUserId: request.user!.id, targetType: "video", targetId: "home", detail: "Put the video page's rows back to the default.", ipAddress: request.ip });
    }
    return pageLayout(request.user!);
  });

  // My list and Collection rows (lists.ts); Collections learn films and shows
  // from the engine as they are added (refs.ts).
  registerVideoListRoutes(app, engine, videoGate);
  // "Email me when it's ready", for a film being prepared for download.
  registerCopyNotices(app, engine, videoGate);
  for (const [kind, entityType] of Object.entries(VIDEO_ENTITY_TYPES) as ["movies" | "shows", string][]) {
    setSubjectPreparer(entityType, (ids) => (configured() ? refreshVideoRefs(engine, kind, ids) : Promise.resolve()));
  }

  // ── Add library → Video: the engine's own folders ───────────────────────
  app.get("/api/library/video-folders", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseQuery(foldersQuerySchema, request.query);
    if (parsed.error) return reply.code(400).send({ error: "Invalid folder", details: parsed.error });
    try {
      return await engine.call("GET", `/admin/folders?path=${encodeURIComponent(parsed.data.path ?? "")}`, { actor: request.user, requestId: String(request.id) });
    } catch (err) {
      return fail(reply, err);
    }
  });

  // ── The libraries ───────────────────────────────────────────────────────

  /** The engine's counts by library id; null when it did not answer. */
  const engineCounts = async (request: FastifyRequest): Promise<Map<string, EngineLibrary> | null> => {
    if (!configured()) return null;
    try {
      const answer = await engine.call<{ libraries: EngineLibrary[] }>("GET", "/admin/libraries", { requestId: String(request.id) });
      return new Map(answer.libraries.map((library) => [library.id, library]));
    } catch {
      return null;
    }
  };

  app.get("/api/library/video-libraries", { preHandler: app.authenticate }, async (request, reply) => {
    const user = request.user!;
    const parsed = parseQuery(listQuerySchema, request.query);
    if (parsed.error) return reply.code(400).send({ error: "Invalid query", details: parsed.error });
    const manage = parsed.data.manage != null && user.role === "admin";
    const visible = manage ? null : visibleVideoLibraryIds(user, request);
    const rows = listVideoLibraries().filter((row) => visible === null || visible.has(row.id));
    // The counts are the engine's; a member's list needs none.
    const counts = manage && rows.length > 0 ? await engineCounts(request) : undefined;
    return {
      libraries: rows.map((row) => publicVideoLibrary(row, user, counts === undefined ? undefined : counts?.get(row.id) ?? null, manage)),
      engineOnline: counts === undefined ? null : counts !== null
    };
  });

  app.post("/api/library/video-libraries", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(videoLibraryCreateSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid video library details", details: parsed.error });
    const data = videoLibraryCreateSchema.parse(parsed.data);
    let row;
    try {
      row = insertVideoLibrary(data, request.user!.id);
    } catch (err) {
      return fail(reply, err);
    }
    try {
      await engine.call("PUT", `/admin/libraries/${row.id}`, { body: engineBody(row), actor: request.user, requestId: String(request.id) });
    } catch (err) {
      // The engine refused it (no such folder, engine down): it is not a library.
      deleteVideoLibraryRow(row.id);
      return fail(reply, err);
    }
    noteVideoLibrary("created", row, request.user!.id, request.ip, `Created video library "${row.name}" (${data.kind}) on the video app's "${data.folder}"; it is being scanned there.`);
    return reply.code(201).send({ library: publicVideoLibrary(row, request.user!, undefined, true) });
  });

  app.patch("/api/library/video-libraries/:id", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const parsed = parseBody(videoLibraryUpdateSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid video library details", details: parsed.error });
    const data = videoLibraryUpdateSchema.parse(parsed.data);
    let change;
    try {
      change = updateVideoLibrary(id, data, request.user!.id);
    } catch (err) {
      return fail(reply, err);
    }
    try {
      await engine.call("PUT", `/admin/libraries/${id}`, { body: engineBody(change.after), actor: request.user, requestId: String(request.id) });
    } catch (err) {
      restoreVideoLibrary(change.before);
      return fail(reply, err);
    }
    noteVideoLibrary("updated", change.after, request.user!.id, request.ip, `Updated video library "${change.after.name}".`);
    return { library: publicVideoLibrary(change.after, request.user!, undefined, true) };
  });

  app.delete("/api/library/video-libraries/:id", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = getVideoLibrary(id);
    if (!row) return reply.code(404).send({ error: "Video library not found" });
    deleteVideoLibraryRow(id);
    forgetVideoLibrary(id);
    // The engine drops its catalog too. If it is down now, the next sync
    // detaches the library there, and it goes after 30 days.
    let engineNote = "the video app removed its catalog";
    try {
      await engine.call("DELETE", `/admin/libraries/${id}`, { actor: request.user, requestId: String(request.id) });
    } catch (err) {
      engineNote = err instanceof EngineError && err.status === 404
        ? "the video app had no catalog for it"
        : "the video app did not answer; it will let the library go on its next sync";
    }
    noteVideoLibrary("deleted", row, request.user!.id, request.ip, `Deleted video library "${row.name}"; ${engineNote}. The video files were not touched.`);
    return { deleted: true };
  });

  app.post("/api/library/video-libraries/:id/rescan", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = getVideoLibrary(id);
    if (!row) return reply.code(404).send({ error: "Video library not found" });
    try {
      await engine.call("POST", `/admin/libraries/${id}/scan`, { actor: request.user, requestId: String(request.id) });
    } catch (err) {
      return fail(reply, err);
    }
    noteVideoLibrary("rescan", row, request.user!.id, request.ip, `Asked the video app to rescan "${row.name}".`);
    return reply.code(202).send({ queued: true });
  });

  // ── The gateway to the engine ───────────────────────────────────────────
  // Registered always, as the games' is: an address saved or a secret paired on
  // Settings › Apps works without a restart; `available` keeps it at 404 till then.
  await registerAppGateway(app, {
    app: VIDEO,
    upstream: () => target().upstream,
    secret: () => target().secret,
    available,
    // An engine has no pages: a signed-out page load gets this server's 401.
    hasPages: false,
    hooks: {
      // The only permission model the engine has: which of its libraries this
      // person may see, worked out from each library's own access.
      extraHeaders: (request) => {
        const profile = currentProfileOf(request);
        return {
          // Narrowed by the viewing profile the session wears (modules/profiles).
          "x-isputnik-libraries": [...visibleVideoLibraryIds(request.user!, request)].join(","),
          // ...and its watch history is the profile's, whoever is signed in (engine 0.30+;
          // an older engine ignores it and keeps the person's own).
          ...(profile ? { "x-isputnik-profile-id": profile.id } : {})
        };
      },
      // A title started: the line Overview › Activity counts as "Watched".
      onResponse: (request, statusCode) => notePlayResponse(VIDEO.prefix, request, statusCode)
    }
  });
  if (configured()) app.log.info(`Video: proxying /video to ${target().upstream}`);
  // sync() does nothing while the engine is not set up, so these cost nothing
  // on an install without one.
  const timer = setInterval(() => void sync(), SYNC_EVERY_MS);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));
  app.addHook("onReady", async () => {
    void sync();
  });
}
