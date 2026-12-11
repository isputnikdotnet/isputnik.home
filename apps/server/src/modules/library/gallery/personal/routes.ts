// Personal libraries — the member's Profile › My library, and the admin's card on
// Library › Storage (docs/photo-sync-plan.md, phase 1; open question 6).
//
// Deleting an orphaned one goes through the ordinary confirmed library delete
// (DELETE /api/library/gallery-libraries/:id), which the route guard lets an admin
// reach for an orphaned personal library only.
import path from "node:path";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../../../../db.js";
import { parseBody } from "../../../../core/shared.js";
import { pathIsInside } from "../../shared/storage-roots.js";
import {
  getPersonalSettings, normalisePersonalFolder, personalParentFolder, personalSettingsSchema, savePersonalSettings
} from "./settings.js";
import {
  adoptPersonalLibrary, handOverPersonalLibrary, myLibraryView, personalLibrariesForAdmin,
  PersonalLibraryError, pausePersonalLibraryOf, releasePersonalLibrary, turnOnPersonalLibraryFor
} from "./service.js";
import { myLibraryFaces, setMyLibraryFaces, withdrawPersonalFaces } from "./faces.js";
import { personalLibrariesWithFacesOn } from "../faces/settings.js";
import { NoDetectorError } from "../faces/detector.js";
import type { LibraryRow, StorageRootRow } from "../../../../db/rows.js";

function sendError(reply: FastifyReply, err: unknown) {
  if (err instanceof PersonalLibraryError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
  throw err;
}

function adminView() {
  const settings = getPersonalSettings();
  return {
    settings,
    parentFolder: personalParentFolder(settings),
    libraries: personalLibrariesForAdmin(),
    /** Personal libraries with faces on: what withdrawing "allow" would clear. */
    facesOn: personalLibrariesWithFacesOn().length
  };
}

/** My library, with the face switch beside it (personal/faces.ts). */
function myView(user: { id: string }) {
  const view = myLibraryView(user);
  return { ...view, faces: view.library ? myLibraryFaces(view.library.id) : null };
}

const switchSchema = z.object({ on: z.boolean() });
const adoptSchema = z.object({ libraryId: z.string().trim().min(1).max(64), userId: z.string().trim().min(1).max(64) });
const handOverSchema = z.object({ userId: z.string().trim().min(1).max(64) });
const releaseSchema = z.object({ visibility: z.enum(["public", "private"]) });
const facesSchema = z.object({ enabled: z.boolean() });

export async function personalLibraryRoutesPlugin(app: FastifyInstance) {
  // ── The member ──
  app.get("/api/profile/personal-library", { preHandler: app.authenticate }, async (request) => myView(request.user!));

  // The owner's face switch (docs/personal-faces-plan.md, F1). Only the owner: the admin
  // allows it for everyone, never turns it on for someone.
  app.put("/api/profile/personal-library/faces", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = parseBody(facesSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid request", details: parsed.error });
    try {
      await setMyLibraryFaces(request.user!.id, parsed.data.enabled, request.ip);
    } catch (err) {
      if (err instanceof NoDetectorError) return reply.code(503).send({ error: err.message, code: "no_detector" });
      return sendError(reply, err);
    }
    return myView(request.user!);
  });

  // The owner makes their personal library an ordinary private one (service.ts,
  // releasePersonalLibrary). Only the owner: an admin may never make someone's private
  // library one they can see.
  app.post("/api/profile/personal-library/release", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = parseBody(releaseSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid request", details: parsed.error });
    try {
      return releasePersonalLibrary(request.user!.id, parsed.data.visibility, request.ip);
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // Owner, 2026-12-10: an admin turns personal libraries on, never the member. Kept as a
  // route so an older app that still offers the button is told why.
  app.post("/api/profile/personal-library", { preHandler: app.authenticate }, async (_request, reply) =>
    reply.code(403).send({ error: "Ask an administrator to turn on your personal library.", code: "ask_admin" }));

  // ── The admin ──
  // A member's page › Overview: turn their personal library on (new, or back from
  // paused) or pause it.
  app.put("/api/storage/personal-libraries/members/:userId", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(switchSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid request", details: parsed.error });
    // "me": the admin's own (the Device Sync wizard ends on the admin's own phone).
    const param = (request.params as { userId: string }).userId;
    const userId = param === "me" ? request.user!.id : param;
    try {
      if (parsed.data.on) turnOnPersonalLibraryFor(userId, request.user!.id, request.ip);
      else pausePersonalLibraryOf(userId, request.user!.id, request.ip);
    } catch (err) {
      return sendError(reply, err);
    }
    return { ok: true };
  });

  app.get("/api/storage/personal-libraries", { preHandler: app.requireAdmin }, async () => adminView());

  app.put("/api/storage/personal-libraries/settings", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(personalSettingsSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid settings", details: parsed.error });
    const folder = normalisePersonalFolder(parsed.data.folder);
    if (!folder) return reply.code(400).send({ error: "Use a folder name inside the storage container, without '..'.", code: "bad_folder" });
    // Faces not sent (an older client): keep what is stored, never switch it off.
    const before = getPersonalSettings();
    const settings = { ...parsed.data, folder, faces: parsed.data.faces ?? before.faces ?? false };

    if (settings.storageRootId) {
      const root = db.prepare("SELECT id, path FROM storage_roots WHERE id = ?").get(settings.storageRootId) as Pick<StorageRootRow, "id" | "path"> | undefined;
      if (!root) return reply.code(400).send({ error: "Storage container not found.", code: "no_root" });
      // A personal library may not sit inside another library's folder: the other
      // library's scan would catalogue its photos for whoever can open that one.
      const parent = path.join(root.path, ...folder.split("/"));
      const libraries = db.prepare("SELECT name, source_path FROM libraries WHERE personal_user_id IS NULL").all() as Pick<LibraryRow, "name" | "source_path">[];
      const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
      const inside = libraries.find((library) => pathIsInside(norm(parent), norm(library.source_path)));
      if (inside) {
        return reply.code(409).send({ error: `That folder is inside the library "${inside.name}". Choose a folder no library uses.`, code: "inside_library" });
      }
    }
    if (settings.enabled && !settings.storageRootId) {
      return reply.code(400).send({ error: "Choose the storage container personal libraries are created in.", code: "no_root" });
    }

    savePersonalSettings(settings, request.user!.id);
    logActivity({
      event: "library.personal.settings",
      actorUserId: request.user!.id,
      targetType: "setting",
      targetId: "personal_libraries",
      detail: `Personal libraries ${settings.enabled ? "allowed" : "not allowed"}.`,
      ipAddress: request.ip
    });
    // Withdrawing face recognition clears it from every personal library that had it on
    // (docs/personal-faces-plan.md, decision 3); the web asks first, saying how many.
    if (before.faces === true && !settings.faces) {
      const cleared = await withdrawPersonalFaces(request.user!.id);
      logActivity({
        event: "library.personal.faces",
        actorUserId: request.user!.id,
        targetType: "setting",
        targetId: "personal_libraries",
        detail: `Face recognition no longer allowed in personal libraries; cleared it from ${cleared}.`,
        ipAddress: request.ip
      });
    } else if (before.faces !== true && settings.faces) {
      logActivity({
        event: "library.personal.faces",
        actorUserId: request.user!.id,
        targetType: "setting",
        targetId: "personal_libraries",
        detail: "Face recognition allowed in personal libraries.",
        ipAddress: request.ip
      });
    }
    return reply.send(adminView());
  });

  app.post("/api/storage/personal-libraries/adopt", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(adoptSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid request", details: parsed.error });
    try {
      adoptPersonalLibrary(parsed.data.libraryId, parsed.data.userId, request.user!.id, request.ip);
    } catch (err) {
      return sendError(reply, err);
    }
    return reply.send(adminView());
  });

  app.post("/api/storage/personal-libraries/:id/hand-over", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const parsed = parseBody(handOverSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid request", details: parsed.error });
    try {
      handOverPersonalLibrary(id, parsed.data.userId, request.user!.id, request.ip);
    } catch (err) {
      return sendError(reply, err);
    }
    return reply.send(adminView());
  });
}
