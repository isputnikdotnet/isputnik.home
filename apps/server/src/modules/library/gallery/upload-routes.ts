import fs from "node:fs";
import path from "node:path";
import { HOUSE_FOLDERS } from "./house-library.js";
import { canEditTree } from "../../familytree/access.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { nanoid } from "nanoid";
import { db, logActivity } from "../../../db.js";
import { parseQuery } from "../../../core/shared.js";
import { can, parsePolicy } from "../../../core/permissions.js";
import { canUserAccessLibrary } from "../shared/library-access.js";
import { resolveUploadMaxBytes } from "../shared/library-crud.js";
import { validateLibrarySource } from "../shared/library-source.js";
import { normaliseRelativePath } from "../shared/storage-roots.js";
import { normalizeLibrarySettings, uploadAcceptExtensions } from "../shared/library-settings.js";
import { receiveUploadBatch, UploadError, type ReceivedUpload } from "../../uploads/index.js";
import { appendPiece, dropPieces, PIECE_BYTES, PieceOffsetError, startPieces, takePieces } from "../../uploads/pieces.js";
import { scanSingleGalleryFile } from "./scanner.js";
import { kindForExtension, readAssetMetadata } from "./media.js";
import { dateFolderForCapture } from "./date-folder.js";
import { friendlyStorageError, placeBackSideBeside, uniqueGalleryFileName, pairUploadedBackSides } from "./files.js";
import { backRuleOf } from "./back-sides.js";
import { personalQuota } from "./personal/service.js";
import type { LibraryRow } from "../../../db/rows.js";

// Each uploaded file becomes its own asset (one photo/video = one item), so this
// also bounds assets-per-upload — galleries are dropped in large batches.
const MAX_GALLERY_UPLOAD_FILES = 200;

const uploadQuerySchema = z.object({ folder: z.string().optional() });

// Probe a staged upload for its capture date (EXIF for photos, container metadata for
// videos) and turn it into its dated subfolder. Falls back to the upload time when the
// file has no embedded date — the multipart stream doesn't carry the original's mtime.
async function uploadDateFolder(tmpPath: string, extension: string): Promise<string> {
  const kind = kindForExtension(`.${extension}`);
  let takenAt: string | null = null;
  if (kind) {
    try { takenAt = (await readAssetMetadata(kind, tmpPath)).takenAt; } catch { /* no date → fallback */ }
  }
  return dateFolderForCapture(takenAt, new Date());
}

/** Who a gallery upload's pieces belong to (modules/uploads/pieces.ts). */
const pieceOwner = (userId: string) => `user:${userId}`;

const piecesStartSchema = z.object({ name: z.string().min(1).max(255), size: z.number().int().positive() });
const piecesFileSchema = z.object({ pieces: z.array(z.string()).min(1).max(MAX_GALLERY_UPLOAD_FILES) });

interface UploadTarget {
  library: Pick<LibraryRow, "id" | "name" | "source_path" | "settings_json" | "policy_json" | "role">;
  root: string;
  uploadFolder: string;
  settings: ReturnType<typeof normalizeLibrarySettings>;
  maxBytes: number;
  quota: ReturnType<typeof personalQuota>;
}

/** Every check an upload into this library passes, the same for a multipart batch,
 *  a file opened to come in pieces, and each piece. Null once a refusal is sent. */
function uploadTarget(request: FastifyRequest, reply: FastifyReply): UploadTarget | null {
  const libraryId = (request.params as { id: string }).id;
  const user = request.user!;

  const library = db.prepare(
    "SELECT id, name, source_path, settings_json, policy_json, role FROM libraries WHERE id = ? AND type = 'gallery'"
  ).get(libraryId) as UploadTarget["library"] | undefined;
  // App files has no library access (phase 4): an upload there is the family
  // tree's, checked below against the folder and the right to edit the tree.
  const appFilesUpload = library?.role === "app-files" && user.role !== "admin";
  if (!library || (!appFilesUpload && !canUserAccessLibrary(library, user.id, user.role))) {
    reply.code(404).send({ error: "Gallery library not found" });
    return null;
  }

  const policy = parsePolicy(library.policy_json);
  if (!appFilesUpload && !can(user, { objectType: "library", objectId: library.id, policy }, "upload")) {
    reply.code(403).send({ error: "Uploading is not allowed in this library." });
    return null;
  }

  let root: string;
  try {
    root = validateLibrarySource(library.source_path);
  } catch (err) {
    reply.code(400).send({ error: err instanceof Error ? err.message : "Library source folder is unavailable." });
    return null;
  }

  // An optional folder the dated layout files under — the family tree sends
  // its house-library folder ("Family tree/2024/2024-05-01"). A plain relative
  // path: no absolute, no `..`, no hidden segment.
  const uploadQuery = parseQuery(uploadQuerySchema, request.query);
  if (uploadQuery.error) {
    reply.code(400).send({ error: "Invalid upload folder.", details: uploadQuery.error });
    return null;
  }
  const folderParam = (uploadQuery.data.folder ?? "").trim();
  const uploadFolder = folderParam ? normaliseRelativePath(folderParam) : "";
  if (folderParam && (!uploadFolder || uploadFolder.length > 300 || uploadFolder.split("/").some((seg) => seg === ".." || seg.startsWith(".")))) {
    reply.code(400).send({ error: "Invalid upload folder." });
    return null;
  }
  if (appFilesUpload) {
    const familyFolder = uploadFolder === HOUSE_FOLDERS.familyTree || uploadFolder.startsWith(`${HOUSE_FOLDERS.familyTree}/`);
    if (!familyFolder || !canEditTree(user)) {
      reply.code(403).send({ error: "Uploading is not allowed in this library." });
      return null;
    }
  }

  // A personal library's size limit (docs/photo-sync-plan.md, decision 4): refused
  // before anything is received when it is already reached, and after receiving
  // when this batch would pass it.
  const quota = personalQuota(library.id);
  if (quota && quota.usedBytes >= quota.limitBytes) {
    reply.code(507).send({ error: "Your personal library has reached its size limit.", code: "size_limit" });
    return null;
  }

  return {
    library,
    root,
    uploadFolder,
    settings: normalizeLibrarySettings("gallery", library.settings_json),
    maxBytes: resolveUploadMaxBytes(policy.maxUploadMB),
    quota
  };
}

/** Lets an unread body go, so the client hears the answer rather than a reset. */
function drain(request: FastifyRequest): void {
  if (!request.raw.readableEnded) request.raw.resume();
}

export function registerGalleryUploadRoutes(app: FastifyInstance) {
  // Upload photos/videos: every file of the batch becomes its OWN asset (one file =
  // one item). The batch comes as one multipart request — files stream into a
  // hidden ".upload-*" staging folder under the library root — or, when it is too
  // big for a proxy in front of the app, as files already sent in pieces (below),
  // named here by their ids. Either way each is then moved into the root under a
  // safe, unique name and cataloged immediately via scanSingleGalleryFile (reads
  // EXIF + builds thumbnails).
  app.post("/api/library/gallery-libraries/:id/assets/upload", { preHandler: app.authenticate }, async (request, reply) => {
    const user = request.user!;
    const target = uploadTarget(request, reply);
    if (!target) return reply;
    const { library, root, uploadFolder, settings, maxBytes, quota } = target;

    let received: ReceivedUpload[];
    let cleanup: () => void;
    if (request.isMultipart()) {
      const stagingDir = path.join(root, `.upload-${nanoid(10)}`);
      cleanup = () => fs.rmSync(stagingDir, { recursive: true, force: true });
      try {
        received = await receiveUploadBatch(
          request,
          { accept: uploadAcceptExtensions(settings), maxBytes },
          stagingDir,
          MAX_GALLERY_UPLOAD_FILES
        );
      } catch (err) {
        cleanup();
        const status = err instanceof UploadError ? err.statusCode : 400;
        return reply.code(status).send({ error: friendlyStorageError(err, "Upload failed") });
      }
    } else {
      const parsed = piecesFileSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(415).send({ error: "Expected a multipart upload or the files sent in pieces." });
      const ids = parsed.data.pieces;
      try {
        received = takePieces(root, pieceOwner(user.id), ids);
      } catch (err) {
        return reply.code(err instanceof UploadError ? err.statusCode : 400).send({ error: err instanceof Error ? err.message : "Upload failed" });
      }
      cleanup = () => dropPieces(root, ids);
    }
    if (quota && quota.usedBytes + received.reduce((sum, file) => sum + file.sizeBytes, 0) > quota.limitBytes) {
      cleanup();
      return reply.code(507).send({ error: "These files would take your personal library past its size limit.", code: "size_limit" });
    }

    // Each file moves into a dated subfolder (YYYY/YYYY-MM-DD by capture date) under the
    // library root, then is cataloged on its own. Files already in place stay even if a
    // later one fails.
    const createdIds: string[] = [];
    let totalBytes = 0;
    // Backs of scanned prints in the batch follow their fronts (same folder, the
    // front's final name) instead of being filed by their own date, which a back
    // never carries (docs/back-sides-proposal.md).
    const rule = backRuleOf(settings.back_sides);
    const pairs = pairUploadedBackSides(received, rule);
    try {
      for (const file of received) {
        if (pairs.backs.has(file)) continue;
        const dated = await uploadDateFolder(file.tmpPath, file.extension);
        const targetDir = path.join(root, ...(uploadFolder ? `${uploadFolder}/${dated}` : dated).split("/"));
        fs.mkdirSync(targetDir, { recursive: true });
        const finalName = uniqueGalleryFileName(targetDir, file.filename);
        if (!finalName) { fs.rmSync(file.tmpPath, { force: true }); continue; }
        const finalPath = path.join(targetDir, finalName);
        fs.renameSync(file.tmpPath, finalPath);
        const back = pairs.backOf.get(file);
        if (back) {
          placeBackSideBeside(finalPath, back, rule);
          totalBytes += back.sizeBytes;
        }
        const relativePath = normaliseRelativePath(path.relative(root, finalPath));
        const assetId = await scanSingleGalleryFile(library.id, relativePath);
        if (assetId) { createdIds.push(assetId); totalBytes += file.sizeBytes; }
      }
    } catch (err) {
      return reply.code(500).send({ error: friendlyStorageError(err, "Could not store the uploaded files.") });
    } finally {
      cleanup();
    }

    if (createdIds.length === 0) {
      return reply.code(400).send({ error: "No photos or videos were added from the upload." });
    }

    logActivity({
      event: "library.gallery.uploaded",
      actorUserId: user.id,
      targetType: "library",
      targetId: library.id,
      detail: `Uploaded ${createdIds.length} item${createdIds.length === 1 ? "" : "s"} (${totalBytes} bytes) to gallery "${library.name}".`,
      ipAddress: request.ip
    });

    // A delivery into a Photo Inbox queues its duplicate check (proposal, decision
    // 9); an admin's upload owns the check, anyone else's falls to the library's
    // creator. Lazy import, as in the scanner: the duplicates module imports back.
    if (library.role === "inbox") {
      void import("./duplicates/inbox-check.js")
        .then((mod) => mod.queueInboxCheck(library.id, user.role === "admin" ? user.id : undefined))
        .catch(() => { /* started by hand from the Inbox page */ });
    }

    // `itemIds` lets a caller act on what it just uploaded — the family tree
    // attaches them to a person or event straight after the upload.
    return reply.code(201).send({ uploaded: createdIds.length, itemIds: createdIds });
  });

  // A file too big for one request through a proxy (a Cloudflare tunnel stops at
  // 100 MB), opened here with its name and size and then sent in pieces. The
  // library's checks run on opening and on every piece; the batch is filed by the
  // upload route above, given the files' ids.
  app.post("/api/library/gallery-libraries/:id/assets/upload/pieces", { preHandler: app.authenticate }, async (request, reply) => {
    const target = uploadTarget(request, reply);
    if (!target) return reply;
    const parsed = piecesStartSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Say the file's name and size." });
    const { quota } = target;
    if (quota && quota.usedBytes + parsed.data.size > quota.limitBytes) {
      return reply.code(507).send({ error: "This file would take your personal library past its size limit.", code: "size_limit" });
    }
    try {
      const { id } = startPieces(
        target.root,
        pieceOwner(request.user!.id),
        parsed.data,
        { accept: uploadAcceptExtensions(target.settings), maxBytes: target.maxBytes }
      );
      return reply.code(201).send({ id, pieceBytes: PIECE_BYTES });
    } catch (err) {
      return reply.code(err instanceof UploadError ? err.statusCode : 400).send({ error: friendlyStorageError(err, "Upload failed") });
    }
  });

  // One piece, as raw bytes. A plugin of its own for the octet-stream parser, which
  // leaves the body unread for the handler to stream (never buffered).
  void app.register(async (scope) => {
    scope.addContentTypeParser("application/octet-stream", (_request, _payload, done) => done(null));
    scope.put("/api/library/gallery-libraries/:id/assets/upload/pieces/:pieceId", { preHandler: app.authenticate }, async (request, reply) => {
      try {
        const target = uploadTarget(request, reply);
        if (!target) return reply;
        const offset = Number((request.query as { offset?: string }).offset);
        if (!Number.isSafeInteger(offset) || offset < 0) return reply.code(400).send({ error: "Say where the piece goes." });
        const pieceId = (request.params as { pieceId: string }).pieceId;
        const received = await appendPiece(target.root, pieceOwner(request.user!.id), pieceId, offset, request.raw);
        return { received };
      } catch (err) {
        if (err instanceof PieceOffsetError) return reply.code(409).send({ error: err.message, received: err.received });
        return reply.code(err instanceof UploadError ? err.statusCode : 400).send({ error: friendlyStorageError(err, "Upload failed") });
      } finally {
        drain(request);
      }
    });
  });
}
