import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../../../db.js";
import { parseBody, parseQuery } from "../../../core/shared.js";
import { canUserWriteAsset, canUserWriteLibrary, getLibraryForBook } from "../shared/library-access.js";
import { resolveGalleryScopeLibraryIds, parseLibraryIds, resolveGalleryBrowseLibraryIds } from "./catalog-scope.js";
import { getGalleryAsset, getGalleryAssetUnscoped } from "./catalog-asset.js";
import { NoDetectorError, faceDetector } from "./faces/detector.js";
import { placeLanguage } from "./places.js";
import {
  listGalleryPeople,
  getGalleryPersonPhotos,
  createGalleryPerson,
  renameGalleryPerson,
  setGalleryPersonHidden,
  setGalleryPersonCover,
  deleteGalleryPerson,
  mergeGalleryPeople,
  reassignPersonPhotos,
  tagAssetPerson,
  untagAssetPerson,
  getGalleryPersonRow,
  getGalleryFaceRow,
  assignGalleryFace,
  rejectGalleryFace,
  personViewOf
} from "./people.js";
import { findPersonNamedFor, personNameFor, resolvePersonByName, setPrivatePersonName } from "./people-names.js";
import { isLivePersonal, personalMarkerOf } from "./personal/personal-libraries.js";
import {
  faceRecognitionEnabledForLibrary, setFaceRecognitionEnabledForLibrary, enabledFaceLibraryIds,
  faceThreshold, setFaceThreshold, faceGroupingK, setFaceGroupingK
} from "./faces/settings.js";
import { enqueueFaceScanBatches, enqueueFaceRecompute, resetLibraryFaceScanMarkers, processFaceScanQueue, activeFaceScan } from "./faces/scanner.js";
import { clearLibraryFaceData } from "./faces/clear.js";
import { turnOnFaceRecognition } from "./faces/turn-on.js";
import { computeClusterHealth } from "./faces/health.js";
import { FACE_EMBEDDING_MODEL } from "./faces/model-id.js";
import { MAX_FACE_SCAN_ATTEMPTS } from "./faces/queue.js";
import type { LibraryRow } from "../../../db/rows.js";

// People are global, so person management (create/rename/hide/delete/merge) is gated
// on the user being able to write SOME photo library — anyone who curates photos can
// curate the people in them. The system libraries don't count: writing in the Photo
// Inbox (a reviewer adding what they know) or App files is not curating the family's
// photos, and a relative who reviews the Inbox must not rename or delete the people
// shared with them. Tagging a specific photo is gated on write access to that
// photo's library instead (checked per-request), so a reviewer still names people
// on the Inbox photos in front of them.
function canWriteAnyGallery(user: { id: string; role: string }): boolean {
  if (user.role === "admin") return true;
  // Nor does a personal library (docs/photo-sync-plan.md): its owner tags people on
  // their own photos, but renaming the family's people is for whoever curates a
  // family library.
  const rows = db.prepare("SELECT * FROM libraries WHERE type = 'gallery' AND role IS NULL AND personal_user_id IS NULL").all() as LibraryRow[];
  return rows.some((row) => canUserWriteLibrary(row, user.id, user.role));
}

export async function galleryPeopleRoutesPlugin(app: FastifyInstance) {
  // ── Browse people ──

  // libraryIds is comma-separated (see parseLibraryIds), so one key, not a repeat.
  // Only includeHidden=1 counts, as it always has.
  const peopleQuerySchema = z.object({ libraryIds: z.string().optional(), includeHidden: z.string().optional() });

  app.get("/api/library/gallery/people", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = parseQuery(peopleQuerySchema, request.query);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid query", details: parsed.error });
    }
    const qp = parsed.data;
    const libIds = resolveGalleryBrowseLibraryIds(request.user!, parseLibraryIds(qp.libraryIds));
    const includeHidden = qp.includeHidden === "1" && request.user!.role === "admin";
    return { people: listGalleryPeople(libIds, includeHidden) };
  });

  // Strings, not numbers: junk falls back to the defaults below.
  const pageQuerySchema = z.object({ libraryIds: z.string().optional(), limit: z.string().optional(), offset: z.string().optional() });

  app.get("/api/library/gallery/people/:id", { preHandler: app.authenticate }, async (request, reply) => {
    const personId = (request.params as { id: string }).id;
    const parsed = parseQuery(pageQuerySchema, request.query);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid query", details: parsed.error });
    }
    const qp = parsed.data;
    const limit = Math.min(Math.max(Number.parseInt(qp.limit ?? "80", 10) || 80, 1), 200);
    const offset = Math.max(Number.parseInt(qp.offset ?? "0", 10) || 0, 0);
    const libIds = resolveGalleryBrowseLibraryIds(request.user!, parseLibraryIds(qp.libraryIds));
    // Hidden people 404 for non-admins, mirroring the list's includeHidden gate.
    const result = getGalleryPersonPhotos(request.user!.id, libIds, personId, limit, offset, request.user!.role === "admin");
    if (!result) {
      return reply.code(404).send({ error: "Person not found" });
    }
    return reply.send(result);
  });

  // ── Manage people ──

  const createSchema = z.object({ name: z.string().trim().min(1).max(120) });

  app.post("/api/library/gallery/people", { preHandler: app.authenticate }, async (request, reply) => {
    if (!canWriteAnyGallery(request.user!)) {
      return reply.code(403).send({ error: "Write access to a gallery library is required." });
    }
    const parsed = parseBody(createSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid person name", details: parsed.error });
    }
    const person = createGalleryPerson(parsed.data.name);
    logActivity({
      event: "library.gallery.person.created",
      actorUserId: request.user!.id,
      targetType: "gallery_person",
      targetId: person.id,
      detail: `Created person "${person.name}".`,
      ipAddress: request.ip
    });
    return reply.code(201).send({ person });
  });

  const updateSchema = z.object({
    /** The family name: everyone who can see the person sees it. */
    name: z.string().trim().min(1).max(120).optional(),
    /** This member's own name for them, seen by nobody else; null or "" removes it
     *  (docs/personal-faces-plan.md, decision 7). */
    privateName: z.string().trim().max(120).nullable().optional(),
    hidden: z.boolean().optional(),
    coverItemId: z.string().trim().min(1).max(64).nullable().optional()
  });

  app.patch("/api/library/gallery/people/:id", { preHandler: app.authenticate }, async (request, reply) => {
    const personId = (request.params as { id: string }).id;
    const parsed = parseBody(updateSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid changes", details: parsed.error });
    }
    // A private name needs only that the person is one this member can see; anything
    // that changes the person for everyone needs the People edit rule.
    const shared = parsed.data.name != null || parsed.data.hidden != null || parsed.data.coverItemId !== undefined;
    if (shared && !canWriteAnyGallery(request.user!)) {
      return reply.code(403).send({ error: "Write access to a gallery library is required." });
    }
    if (!getGalleryPersonRow(personId)) {
      return reply.code(404).send({ error: "Person not found" });
    }
    if (parsed.data.privateName !== undefined) {
      const libIds = resolveGalleryBrowseLibraryIds(request.user!, undefined);
      if (!getGalleryPersonPhotos(request.user!.id, libIds, personId, 1, 0, request.user!.role === "admin")?.total) {
        return reply.code(404).send({ error: "Person not found" });
      }
      setPrivatePersonName(request.user!.id, personId, parsed.data.privateName);
    }
    if (parsed.data.name != null) renameGalleryPerson(personId, parsed.data.name);
    if (parsed.data.hidden != null) setGalleryPersonHidden(personId, parsed.data.hidden);
    if (parsed.data.coverItemId !== undefined && !setGalleryPersonCover(personId, parsed.data.coverItemId)) {
      return reply.code(400).send({ error: "That photo isn't of this person." });
    }
    const updated = getGalleryPersonRow(personId)!;
    return reply.send({ person: { ...personViewOf(updated), hidden: Boolean(updated.hidden) } });
  });

  app.delete("/api/library/gallery/people/:id", { preHandler: app.authenticate }, async (request, reply) => {
    if (!canWriteAnyGallery(request.user!)) {
      return reply.code(403).send({ error: "Write access to a gallery library is required." });
    }
    const personId = (request.params as { id: string }).id;
    const person = getGalleryPersonRow(personId);
    if (!person) {
      return reply.code(404).send({ error: "Person not found" });
    }
    deleteGalleryPerson(personId);
    logActivity({
      event: "library.gallery.person.deleted",
      actorUserId: request.user!.id,
      targetType: "gallery_person",
      targetId: personId,
      detail: `Deleted person "${person.name}". Tagged photos were kept (untagged).`,
      ipAddress: request.ip
    });
    return reply.send({ deleted: true });
  });

  // ── Tag / untag a photo ──

  // Tag accepts an existing personId OR a new name (create-then-tag), so the lightbox
  // can offer "pick a person or type a new one" in a single call.
  const tagSchema = z.object({
    personId: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).max(120).optional()
  }).refine((v) => v.personId || v.name, { message: "Provide a personId or a name." });

  // The library's edit right, or an album sent to this person with "Ask for
  // notes" (canUserWriteAsset) — naming who is in a photo is part of answering.
  // Naming someone from a photo in your own personal library gives them your private
  // name, not a family one (docs/personal-faces-plan.md, "My name for this person").
  function inOwnPersonalLibrary(userId: string, assetId: string): boolean {
    const lib = getLibraryForBook(assetId);
    const marker = lib ? personalMarkerOf(lib.id) : null;
    return marker != null && isLivePersonal(marker, userId);
  }

  function requireAssetWrite(request: { user?: { id: string; role: string } }, assetId: string) {
    const lib = getLibraryForBook(assetId);
    if (!lib || lib.type !== "gallery") return null;
    if (!canUserWriteAsset(assetId, lib, request.user!.id, request.user!.role)) return null;
    return lib;
  }

  app.post("/api/library/gallery/assets/:id/people", { preHandler: app.authenticate }, async (request, reply) => {
    const assetId = (request.params as { id: string }).id;
    const lib = requireAssetWrite(request, assetId);
    if (!lib) {
      return reply.code(403).send({ error: "Write access required to tag people in this item." });
    }
    const parsed = parseBody(tagSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid tag", details: parsed.error });
    }

    // Tagging by name links to someone this member already calls that (case-insensitive)
    // and only creates one when there is none, so the same name never spawns duplicates.
    let personId = parsed.data.personId ?? null;
    let created = false;
    if (!personId && parsed.data.name) {
      ({ id: personId, created } = resolvePersonByName(request.user!, parsed.data.name, inOwnPersonalLibrary(request.user!.id, assetId)));
    }
    if (!personId || !tagAssetPerson(assetId, personId)) {
      return reply.code(404).send({ error: "Person not found" });
    }

    logActivity({
      event: "library.gallery.person.tagged",
      actorUserId: request.user!.id,
      targetType: "library_item",
      targetId: assetId,
      // Never a private name: the log is read by others.
      detail: created ? "Tagged a new person." : "Tagged a person.",
      ipAddress: request.ip
    });

    // The default scope leaves a Photo Inbox out, and the write above was already
    // authorised against the photo's own library, so fall back to the unscoped
    // read rather than answering a successful tag with a null asset (Review mode
    // tags Inbox photos before they are kept).
    const libIds = resolveGalleryScopeLibraryIds(request.user!);
    return reply.send({ asset: getGalleryAsset(request.user!.id, libIds, assetId, placeLanguage(request)) ?? getGalleryAssetUnscoped(request.user!.id, assetId, placeLanguage(request)) });
  });

  // Tag a whole selection with one person from the multi-select bar — the batch
  // just uploaded from a birthday, all of it Grandma. The single route's body
  // (an existing personId, or a name that finds or creates one) over many ids;
  // the person is resolved ONCE, so a new name becomes one person rather than
  // one per photo. Permission is checked per item the way the single route
  // does it, and items the user can't write are counted, not fatal — the
  // shape every bulk route answers with.
  const bulkTagSchema = z.object({
    ids: z.array(z.string().trim().min(1).max(64)).min(1).max(200),
    personId: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).max(120).optional()
  }).refine((v) => v.personId || v.name, { message: "Provide a personId or a name." });

  app.post("/api/library/gallery/assets/bulk-people", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = parseBody(bulkTagSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid tag", details: parsed.error });
    }
    const user = request.user!;

    const allowed: string[] = [];
    let forbidden = 0;
    for (const id of parsed.data.ids) {
      if (requireAssetWrite(request, id)) allowed.push(id);
      else forbidden += 1;
    }
    // Nothing writable means nothing to tag — and no person to create for it.
    if (allowed.length === 0) {
      return reply.send({ updated: 0, forbidden, person: null });
    }

    let person = parsed.data.personId ? getGalleryPersonRow(parsed.data.personId) : null;
    let created = false;
    if (!person && parsed.data.name) {
      // Private only when every photo is in the member's own personal library.
      const privately = allowed.every((id) => inOwnPersonalLibrary(user.id, id));
      const resolved = resolvePersonByName(user, parsed.data.name, privately);
      created = resolved.created;
      person = getGalleryPersonRow(resolved.id);
    }
    if (!person) {
      return reply.code(404).send({ error: "Person not found" });
    }
    const personId = person.id;

    const updated = db.transaction(() => {
      let count = 0;
      for (const id of allowed) {
        if (tagAssetPerson(id, personId)) count += 1;
      }
      return count;
    })();

    logActivity({
      event: "library.gallery.person.tagged",
      actorUserId: user.id,
      targetType: "library_item",
      targetId: allowed[0],
      detail: created
        ? `Tagged a new person in ${updated} photo${updated === 1 ? "" : "s"}.`
        : `Tagged ${person.name ? `"${person.name}"` : "a person"} in ${updated} photo${updated === 1 ? "" : "s"}.`,
      ipAddress: request.ip
    });

    return reply.send({ updated, forbidden, person: { id: person.id, name: personNameFor(person.id) ?? "" } });
  });

  app.delete("/api/library/gallery/assets/:id/people/:personId", { preHandler: app.authenticate }, async (request, reply) => {
    const { id: assetId, personId } = request.params as { id: string; personId: string };
    const lib = requireAssetWrite(request, assetId);
    if (!lib) {
      return reply.code(403).send({ error: "Write access required to tag people in this item." });
    }
    untagAssetPerson(assetId, personId);
    // The default scope leaves a Photo Inbox out, and the write above was already
    // authorised against the photo's own library, so fall back to the unscoped
    // read rather than answering a successful tag with a null asset (Review mode
    // tags Inbox photos before they are kept).
    const libIds = resolveGalleryScopeLibraryIds(request.user!);
    return reply.send({ asset: getGalleryAsset(request.user!.id, libIds, assetId, placeLanguage(request)) ?? getGalleryAssetUnscoped(request.user!.id, assetId, placeLanguage(request)) });
  });

  // ── One face on a photo ──

  // Say who one detected face is: an existing person or a name (same create-or-link
  // rule as tagging). `wholeGroup` also names the unnamed group the face was in —
  // a rename when the name is new, a merge into the person when it isn't — since
  // "that's Mum" on one photo usually means the other forty of her too.
  const faceAssignSchema = z.object({
    personId: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    wholeGroup: z.boolean().optional()
  }).refine((v) => v.personId || v.name, { message: "Provide a personId or a name." });

  const assetAfterFaceChange = (request: FastifyRequest, assetId: string) => {
    const libIds = resolveGalleryScopeLibraryIds(request.user!);
    return getGalleryAsset(request.user!.id, libIds, assetId, placeLanguage(request))
      ?? getGalleryAssetUnscoped(request.user!.id, assetId, placeLanguage(request));
  };

  app.put("/api/library/gallery/faces/:faceId/person", { preHandler: app.authenticate }, async (request, reply) => {
    const { faceId } = request.params as { faceId: string };
    const face = getGalleryFaceRow(faceId);
    if (!face || face.source !== "scan") {
      return reply.code(404).send({ error: "Face not found" });
    }
    if (!requireAssetWrite(request, face.item_id)) {
      return reply.code(403).send({ error: "Write access required to tag people in this item." });
    }
    const parsed = parseBody(faceAssignSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid tag", details: parsed.error });
    }

    const group = face.person_id && face.assignment !== "rejected" ? getGalleryPersonRow(face.person_id) : null;
    const nameGroup = parsed.data.wholeGroup === true && group != null && group.name === "";
    if (nameGroup && !canWriteAnyGallery(request.user!)) {
      return reply.code(403).send({ error: "Write access to a gallery library is required." });
    }

    const privately = inOwnPersonalLibrary(request.user!.id, face.item_id);
    let personId = parsed.data.personId ?? null;
    let created = false;
    if (!personId && parsed.data.name) {
      const existing = findPersonNamedFor(request.user!, parsed.data.name);
      if (existing) {
        personId = existing.id;
      } else if (nameGroup) {
        // The group itself becomes the new person: no empty person to create first —
        // named for the family, or, from your own personal library, by your name only.
        if (privately) setPrivatePersonName(request.user!.id, group.id, parsed.data.name);
        else renameGalleryPerson(group.id, parsed.data.name);
        personId = group.id;
        created = true;
      } else {
        ({ id: personId, created } = resolvePersonByName(request.user!, parsed.data.name, privately));
      }
    }
    if (!personId || !getGalleryPersonRow(personId)) {
      return reply.code(404).send({ error: "Person not found" });
    }
    if (nameGroup && group.id !== personId) mergeGalleryPeople(group.id, personId);
    assignGalleryFace(faceId, personId);

    logActivity({
      event: "library.gallery.person.tagged",
      actorUserId: request.user!.id,
      targetType: "library_item",
      targetId: face.item_id,
      detail: created
        ? `Named a face as a new person${nameGroup ? " with its group" : ""}.`
        : `Named a face${nameGroup ? " and its group" : ""}.`,
      ipAddress: request.ip
    });
    return reply.send({ asset: assetAfterFaceChange(request, face.item_id) });
  });

  // "Not this person" for one face — the face stays on the photo as nobody.
  app.delete("/api/library/gallery/faces/:faceId/person", { preHandler: app.authenticate }, async (request, reply) => {
    const { faceId } = request.params as { faceId: string };
    const face = getGalleryFaceRow(faceId);
    if (!face || face.source !== "scan") {
      return reply.code(404).send({ error: "Face not found" });
    }
    if (!requireAssetWrite(request, face.item_id)) {
      return reply.code(403).send({ error: "Write access required to tag people in this item." });
    }
    rejectGalleryFace(faceId);
    return reply.send({ asset: assetAfterFaceChange(request, face.item_id) });
  });

  // Merge person :id into :intoId (move faces, delete the source). Used to fold two
  // clusters of the same person together.
  const mergeSchema = z.object({ intoId: z.string().trim().min(1) });

  // destructive: merge permanently deletes the merged-from gallery_people row —
  // refused from untrusted networks under the deletions-only policy.
  app.post("/api/library/gallery/people/:id/merge", { preHandler: app.authenticate, config: { destructive: true } }, async (request, reply) => {
    if (!canWriteAnyGallery(request.user!)) {
      return reply.code(403).send({ error: "Write access to a gallery library is required." });
    }
    const sourceId = (request.params as { id: string }).id;
    const parsed = parseBody(mergeSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid merge", details: parsed.error });
    }
    if (!mergeGalleryPeople(sourceId, parsed.data.intoId)) {
      return reply.code(404).send({ error: "Person not found" });
    }
    return reply.send({ merged: true });
  });

  // Move SOME of :id's photos to another person — the fix for a cluster that swept
  // in a stranger, where a whole-cluster merge would be wrong. The target is either
  // an existing person or a name to create (same create-or-link rule as tagging).
  const reassignSchema = z.object({
    itemIds: z.array(z.string().trim().min(1)).min(1).max(500),
    intoId: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).max(120).optional()
  }).refine((v) => v.intoId || v.name, { message: "Provide an intoId or a name." });

  app.post("/api/library/gallery/people/:id/reassign", { preHandler: app.authenticate }, async (request, reply) => {
    if (!canWriteAnyGallery(request.user!)) {
      return reply.code(403).send({ error: "Write access to a gallery library is required." });
    }
    const sourceId = (request.params as { id: string }).id;
    const parsed = parseBody(reassignSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid move", details: parsed.error });
    }
    // Each photo is re-tagged individually, so each needs write access to its own
    // library — a viewer must not curate people in a library they can only read.
    const denied = parsed.data.itemIds.find((itemId) => !requireAssetWrite(request, itemId));
    if (denied) {
      return reply.code(403).send({ error: "Write access is required for every photo being moved." });
    }

    let targetId = parsed.data.intoId ?? null;
    let created = false;
    if (!targetId && parsed.data.name) {
      const privately = parsed.data.itemIds.every((itemId) => inOwnPersonalLibrary(request.user!.id, itemId));
      ({ id: targetId, created } = resolvePersonByName(request.user!, parsed.data.name, privately));
    }
    if (!targetId) {
      return reply.code(404).send({ error: "Person not found" });
    }

    const moved = reassignPersonPhotos(sourceId, targetId, parsed.data.itemIds);
    if (moved == null) {
      return reply.code(404).send({ error: "Person not found" });
    }

    logActivity({
      event: "library.gallery.person.reassigned",
      actorUserId: request.user!.id,
      targetType: "gallery_person",
      targetId: sourceId,
      detail: `Moved ${moved} ${moved === 1 ? "photo" : "photos"} to ${created ? "a new person" : "another person"}.`,
      ipAddress: request.ip
    });

    return reply.send({ moved, targetId });
  });

  // ── Face recognition (admin): per-library enablement + the detection pass ──

  // One row per gallery library: its on/off state plus how much has been scanned, so
  // the settings popup can show "scanned X of Y photos". `scanned` counts only photos
  // successfully scanned with the CURRENT embedding model, so after a model change it
  // correctly drops to "0 of Y" and climbs as the rescan re-embeds — real progress, not
  // a stale total. `unreadable` counts photos that failed every retry and are now
  // skipped (corrupt/unsupported files) — visible instead of silently retried forever.
  type FaceLibraryRow = Pick<LibraryRow, "id" | "name" | "personal_user_id"> & { owner_name: string | null; photos: number; scanned: number; unreadable: number };

  function faceLibraryStatus() {
    const rows = db.prepare(`
      SELECT
        libraries.id AS id,
        libraries.name AS name,
        libraries.personal_user_id AS personal_user_id,
        users.display_name AS owner_name,
        COUNT(CASE WHEN gallery_details.kind = 'photo' THEN 1 END) AS photos,
        COUNT(DISTINCT CASE WHEN gallery_face_scans.status = 'ok' THEN gallery_face_scans.item_id END) AS scanned,
        COUNT(DISTINCT CASE WHEN gallery_face_scans.status = 'failed' AND gallery_face_scans.attempts >= ${MAX_FACE_SCAN_ATTEMPTS}
          THEN gallery_face_scans.item_id END) AS unreadable
      FROM libraries
      LEFT JOIN users ON users.id = libraries.personal_user_id
      LEFT JOIN library_items ON library_items.library_id = libraries.id AND library_items.deleted_at IS NULL
      LEFT JOIN gallery_details ON gallery_details.item_id = library_items.id
      LEFT JOIN gallery_face_scans ON gallery_face_scans.item_id = library_items.id AND gallery_face_scans.model = ?
      -- A personal library is one line, whose and how far its scan got, never what it
      -- holds; only its owner switches it (docs/personal-faces-plan.md, decision 4).
      WHERE libraries.type = 'gallery'
      GROUP BY libraries.id, libraries.name
      ORDER BY libraries.personal_user_id IS NOT NULL, libraries.name COLLATE NOCASE
    `).all(FACE_EMBEDDING_MODEL) as FaceLibraryRow[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      enabled: faceRecognitionEnabledForLibrary(r.id),
      /** Set for a personal library: its owner's name. The admin cannot switch it. */
      personalOwner: r.personal_user_id ? (r.owner_name ?? "") : null,
      photos: r.photos,
      scanned: r.scanned,
      unreadable: r.unreadable
    }));
  }

  app.get("/api/library/gallery/faces/settings", { preHandler: app.requireAdmin }, async () => ({
    threshold: faceThreshold(),
    groupingStrength: faceGroupingK(),
    libraries: faceLibraryStatus(),
    scan: activeFaceScan()
  }));

  const faceSettingsSchema = z.object({
    libraryId: z.string().trim().min(1).optional(),
    enabled: z.boolean().optional(),
    threshold: z.number().min(0.2).max(0.95).optional(),
    groupingStrength: z.number().int().min(2).max(8).optional()
  }).refine((v) => v.threshold != null || v.groupingStrength != null || (v.libraryId != null && v.enabled != null), {
    message: "Provide { libraryId, enabled }, { threshold } and/or { groupingStrength }."
  });

  app.patch("/api/library/gallery/faces/settings", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(faceSettingsSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid settings", details: parsed.error });
    }
    if (parsed.data.threshold != null) setFaceThreshold(parsed.data.threshold, request.user!.id);
    if (parsed.data.groupingStrength != null) setFaceGroupingK(parsed.data.groupingStrength, request.user!.id);

    if (parsed.data.libraryId != null && parsed.data.enabled != null) {
      const lib = db.prepare("SELECT id, name FROM libraries WHERE id = ? AND type = 'gallery' AND personal_user_id IS NULL")
        .get(parsed.data.libraryId) as Pick<LibraryRow, "id" | "name"> | undefined;
      if (!lib) {
        return reply.code(404).send({ error: "Gallery library not found" });
      }
      // On: the shared path (faces/turn-on.ts) — 503 when nothing can find faces.
      // Off always works, and keeps what was found.
      if (parsed.data.enabled) {
        try {
          await turnOnFaceRecognition(lib.id, request.user!.id);
        } catch (err) {
          if (err instanceof NoDetectorError) return reply.code(503).send({ error: err.message });
          throw err;
        }
      } else {
        setFaceRecognitionEnabledForLibrary(lib.id, false, request.user!.id);
      }
      logActivity({
        event: "library.gallery.faces.settings",
        actorUserId: request.user!.id,
        targetType: "library",
        targetId: lib.id,
        detail: `Face recognition ${parsed.data.enabled ? "enabled" : "disabled"} for "${lib.name}".`,
        ipAddress: request.ip
      });
    }

    return reply.send({ threshold: faceThreshold(), groupingStrength: faceGroupingK(), libraries: faceLibraryStatus() });
  });

  // Clustering-health diagnostic (admin): how many people are probably the same person
  // split across clusters, plus the strongest merge suggestions. Read-only; O(people²)
  // over stored centroids, so it yields to the event loop and never blocks the server.
  app.get("/api/library/gallery/faces/cluster-health", { preHandler: app.requireAdmin }, async (request) => {
    const libIds = resolveGalleryScopeLibraryIds(request.user!);
    return computeClusterHealth(libIds);
  });

  // Re-cluster existing faces with the current grouping settings — no re-detection.
  // This is the fast "apply my tuning" action; it does not re-read any photos.
  app.post("/api/library/gallery/faces/recompute", { preHandler: app.requireAdmin }, async (request, reply) => {
    const jobId = enqueueFaceRecompute();
    void processFaceScanQueue();
    logActivity({
      event: "library.gallery.faces.recompute",
      actorUserId: request.user!.id,
      targetType: "setting",
      targetId: "face_recognition",
      detail: "Queued a face re-clustering.",
      ipAddress: request.ip
    });
    return reply.send({ job: jobId });
  });

  // Queue a face scan. With a libraryId, scans just that library (must be enabled);
  // without one, scans every enabled gallery library. `force` reprocesses every photo
  // from scratch — the "completely rescan" action.
  const scanSchema = z.object({
    libraryId: z.string().trim().min(1).optional(),
    force: z.boolean().optional()
  });

  app.post("/api/library/gallery/faces/scan", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(scanSchema, request.body ?? {});
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid scan request", details: parsed.error });
    }
    if (parsed.data.libraryId) {
      if (!faceRecognitionEnabledForLibrary(parsed.data.libraryId)) {
        return reply.code(409).send({ error: "Enable face recognition for this library before scanning." });
      }
    } else if (enabledFaceLibraryIds().length === 0) {
      return reply.code(409).send({ error: "Enable face recognition for a library before scanning." });
    }
    // One face scan at a time: if a scan is already running or queued, don't stack a
    // second (its batches would just wait behind the first and confuse the Tasks view).
    const running = activeFaceScan();
    if (running) {
      return reply.code(409).send({ error: "A face scan is already in progress. Wait for it to finish before starting another.", scan: running });
    }
    // Nothing to find faces with (no container paired, no runtime here): say so
    // now, not as a failed job on the Tasks page.
    try {
      await faceDetector().ensure();
    } catch (err) {
      if (err instanceof NoDetectorError) return reply.code(503).send({ error: err.message });
      throw err;
    }
    const ids = parsed.data.libraryId ? [parsed.data.libraryId] : enabledFaceLibraryIds();
    // Both paths pre-queue numbered batches. A forced rescan first drops the scan
    // markers so every photo re-embeds (the incremental pipeline then batches them);
    // an incremental scan only picks up new/stale-model photos.
    const jobs = ids.flatMap((id) => {
      if (parsed.data.force) resetLibraryFaceScanMarkers(id);
      return enqueueFaceScanBatches(id);
    });
    void processFaceScanQueue();
    logActivity({
      event: "library.gallery.faces.scan",
      actorUserId: request.user!.id,
      targetType: "library",
      targetId: parsed.data.libraryId ?? "all",
      detail: `Queued a${parsed.data.force ? " full" : "n incremental"} face scan for ${ids.length} gallery librar${ids.length === 1 ? "y" : "ies"}.`,
      ipAddress: request.ip
    });
    return reply.send({ jobs: jobs.length, scan: activeFaceScan() });
  });

  // Wipe all face-recognition data for one gallery library (faces, scan markers,
  // exclusions). Leaves the library's photos and any named global people intact.
  const clearSchema = z.object({ libraryId: z.string().trim().min(1) });

  app.delete("/api/library/gallery/faces/data", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(clearSchema, request.body ?? {});
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid request", details: parsed.error });
    }
    // Not a personal library: only its owner turns its faces off, which clears them
    // (docs/personal-faces-plan.md, decision 4 — nothing inside it is the admin's).
    const lib = db.prepare("SELECT id, name FROM libraries WHERE id = ? AND type = 'gallery' AND personal_user_id IS NULL")
      .get(parsed.data.libraryId) as Pick<LibraryRow, "id" | "name"> | undefined;
    if (!lib) {
      return reply.code(404).send({ error: "Gallery library not found" });
    }
    const removed = await clearLibraryFaceData(lib.id);
    logActivity({
      event: "library.gallery.faces.cleared",
      actorUserId: request.user!.id,
      targetType: "library",
      targetId: lib.id,
      detail: `Removed face data for "${lib.name}" (${removed.faces} faces across ${removed.photos} photos).`,
      ipAddress: request.ip
    });
    return reply.send({ ...removed, threshold: faceThreshold(), groupingStrength: faceGroupingK(), libraries: faceLibraryStatus() });
  });
}
