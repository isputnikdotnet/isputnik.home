// The "To file" tray's routes (tray.ts says what the tray is and who sees it).
//
// Every route but the settings asks trayOpenTo(): a filer, on their own device,
// on the home network. To anyone else the tray answers as if there were none —
// an empty list, a 404 — so nothing says that papers are waiting.
import fs from "node:fs";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../../../db.js";
import { parseBody } from "../../../core/shared.js";
import { accessibleLibraryIds } from "../shared/library-access.js";
import { formatById, verifiedFormat } from "./formats.js";
import { setDocumentCategory } from "./categories.js";
import { setDocumentTags } from "./tags.js";
import { MAX_CORRESPONDENT, MAX_NOTE, setDocumentCorrespondent, setDocumentNote } from "./details.js";
import { setDocumentExpiry } from "./lifecycle.js";
import { fillFromText } from "./filing.js";
import { checkDocumentSensitive } from "./sensitive.js";
import { sendDocument, sendDocumentPicture } from "./send.js";
import { heicToJpeg } from "../shared/heic.js";
import { MAX_DOCUMENT_BYTES } from "./text/engine-client.js";
import { DocumentsLockedError, documentsLocked } from "./sealed/library.js";
import { enqueueDocumentTextScans, processDocumentTextQueue } from "./text/scanner.js";
import { alreadyFiled, hashOfWaitingFile } from "./duplicates/store.js";
import {
  TRAY_LIST_LIMIT, TrayError, addTrayFiler, listTray, publicTrayItem, removeTrayFiler,
  setTrayFolder, trayFilersView, trayFolder, trayItem, trayOpenTo
} from "./tray.js";
import { FileIntoError, documentTargetsFor, storePaper } from "./file-into.js";
import { MAX_PHOTOS_PER_SEND, SendError, sendPhotosToDocuments, sendPlacesFor } from "./from-gallery.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isRealDate = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const fileIntoSchema = z.object({
  libraryId: z.string().trim().min(1).max(64),
  /** What to call it; the file's own name when left out. */
  title: z.string().trim().min(1).max(300).optional(),
  /** What kind of paper it is, from the managed list. */
  categoryId: z.string().trim().min(1).max(64).optional(),
  // The rest of a document's details, so a paper is filed complete in one step
  // (the same fields, and limits, as editing a document).
  documentDate: z.string().regex(DATE).optional(),
  expiresOn: z.string().regex(DATE).optional(),
  autoArchive: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  correspondent: z.string().max(MAX_CORRESPONDENT).optional(),
  note: z.string().max(MAX_NOTE).optional()
});

const settingsSchema = z.object({
  /** The folder on the server; null turns the tray off. */
  path: z.string().trim().min(1).max(1000).nullable()
});

const fromGallerySchema = z.object({
  itemIds: z.array(z.string().trim().min(1).max(64)).min(1).max(MAX_PHOTOS_PER_SEND),
  /** One PDF with a page per photo; otherwise a paper per photo. */
  together: z.boolean(),
  title: z.string().trim().min(1).max(150).optional(),
  categoryId: z.string().trim().min(1).max(64).optional(),
  /** Where to: a document library, or the To file tray. Exactly one. */
  libraryId: z.string().trim().min(1).max(64).optional(),
  toTray: z.boolean().optional()
});

const filerSchema = z.object({
  subjectType: z.enum(["user", "group"]),
  subjectId: z.string().trim().min(1).max(64)
});

export async function documentTrayRoutesPlugin(app: FastifyInstance) {
  /** The document libraries this person may file into, from here. */
  const targets = (user: { id: string; role: string }) =>
    documentTargetsFor(user).map(({ id, name }) => ({ id, name }));

  // What is waiting. Always 200: "not for you" and "nothing set up" look the same.
  app.get("/api/library/document-tray", { preHandler: app.authenticate, config: { previewSafe: true } }, async (request) => {
    if (!trayOpenTo(request)) return { available: false, items: [], libraries: [], more: false };
    const waiting = listTray();
    if (waiting === null) return { available: false, items: [], libraries: [], more: false };
    // A paper already filed, the same file, in a library this person may open:
    // said beside it, so it can be discarded instead of filed twice.
    const user = request.user!;
    const allowed = [...accessibleLibraryIds(user.id, user.role, "document")];
    const filed = new Map<string, { id: string; title: string; libraryName: string }[]>();
    if (!documentsLocked() && allowed.length > 0) {
      for (const item of waiting) {
        if (!item.format) continue;
        const hash = await hashOfWaitingFile(item.absolutePath, `${item.sizeBytes}:${item.arrivedAt}`);
        const where = hash ? alreadyFiled(hash, allowed) : [];
        if (where.length > 0) filed.set(item.id, where);
      }
    }
    return {
      available: true,
      items: waiting.map((item) => ({ ...publicTrayItem(item), alreadyFiled: filed.get(item.id) ?? [] })),
      libraries: targets(request.user!),
      more: waiting.length >= TRAY_LIST_LIMIT
    };
  });

  app.get("/api/library/document-tray/:id/file", { preHandler: app.authenticate, config: { previewSafe: true } }, async (request, reply) => {
    const item = trayOpenTo(request) ? trayItem((request.params as { id: string }).id) : null;
    const format = item?.format ? formatById(item.format) : null;
    // A file that is not what its name says is never sent to a browser.
    if (!item || !format) return reply.code(404).send({ error: "Not found" });
    sendDocument(request, reply, { filePath: item.absolutePath, format, fileName: item.fileName, download: false });
  });

  // A HEIC waiting in the tray as a JPEG, for the page: browsers cannot show
  // HEIC. Made from the file's bytes each time, in memory, and never kept, as
  // a library's preview is. The same door as the file itself.
  app.get("/api/library/document-tray/:id/preview", { preHandler: app.authenticate, config: { previewSafe: true } }, async (request, reply) => {
    const item = trayOpenTo(request) ? trayItem((request.params as { id: string }).id) : null;
    if (!item || item.format !== "heic") return reply.code(404).send({ error: "Not found" });
    if (item.sizeBytes > MAX_DOCUMENT_BYTES) {
      return reply.code(422).send({ error: "This photo is too large to be converted for showing. File it, or download it instead." });
    }
    let bytes: Buffer;
    try {
      bytes = await fs.promises.readFile(item.absolutePath);
    } catch {
      return reply.code(404).send({ error: "Not found" });
    }
    const jpeg = await heicToJpeg(bytes);
    if (!jpeg) return reply.code(422).send({ error: "This photo could not be converted for showing." });
    sendDocumentPicture(reply, jpeg);
  });

  // File one paper: move it into a document library and catalogue it there.
  app.post("/api/library/document-tray/:id/file-into", { preHandler: app.authenticate }, async (request, reply) => {
    if (!trayOpenTo(request)) return reply.code(404).send({ error: "Not found" });
    const parsed = parseBody(fileIntoSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid filing details", details: parsed.error });
    const user = request.user!;
    const item = trayItem((request.params as { id: string }).id);
    if (!item) return reply.code(404).send({ error: "That paper is no longer in the tray." });

    for (const value of [parsed.data.documentDate, parsed.data.expiresOn]) {
      if (value !== undefined && !isRealDate(value)) return reply.code(400).send({ error: "That date does not exist." });
    }
    const library = targets(user).find((entry) => entry.id === parsed.data.libraryId);
    if (!library) return reply.code(403).send({ error: "You can't add documents to that library." });
    // Content again, at the moment of filing: the file may have been replaced
    // since the list was drawn.
    const format = verifiedFormat(item.absolutePath, item.extension);
    if (!format) {
      return reply.code(415).send({ error: `"${item.fileName}" is not what its name says and cannot be filed. Discard it.`, code: "document.content_mismatch" });
    }

    // Moved in from the scanner's folder; an encrypted library seals it and the
    // plain file there goes (file-into.ts).
    let id: string;
    try {
      id = storePaper(library.id, { fileName: item.fileName, format, path: item.absolutePath }, { move: true, source: "drop" });
    } catch (err) {
      if (err instanceof DocumentsLockedError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
      if (err instanceof FileIntoError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }
    if (parsed.data.title) {
      // A name a person gave: the next scan leaves it alone.
      db.prepare("UPDATE document_items SET title = ?, sort_title = ?, title_manual = 1 WHERE item_id = ?")
        .run(parsed.data.title, parsed.data.title.toLowerCase(), id);
    }
    if (parsed.data.categoryId) {
      // A category removed while the dialog was open files the paper without one.
      try { setDocumentCategory(id, parsed.data.categoryId); } catch { /* left in none */ }
    }
    const { documentDate, expiresOn, autoArchive, tags, correspondent, note } = parsed.data;
    db.transaction(() => {
      if (documentDate) db.prepare("UPDATE document_items SET document_date = ? WHERE item_id = ?").run(documentDate, id);
      if (tags && tags.length > 0) setDocumentTags(id, tags);
      if (correspondent) setDocumentCorrespondent(id, correspondent);
      if (note) setDocumentNote(id, note);
      if (expiresOn) setDocumentExpiry(id, expiresOn, autoArchive ?? false);
      // What the filer left empty: from its file name, title and correspondent
      // now, from its text once that is read (filing.ts, text/scanner.ts).
      fillFromText(id);
      // Its title may already say what it is; its text is checked once read.
      checkDocumentSensitive(id);
    })();
    if (enqueueDocumentTextScans([library.id]).length > 0) void processDocumentTextQueue();

    // That one was filed, and where; never what it was called.
    logActivity({
      event: "library.document.filed",
      actorUserId: user.id,
      targetType: "document",
      targetId: id,
      detail: "Filed a paper from the To file tray.",
      ipAddress: request.ip
    });
    return reply.code(201).send({ id, libraryId: library.id });
  });

  // Discard one paper: the file is removed from the scanner's folder for good.
  app.delete("/api/library/document-tray/:id", { preHandler: app.authenticate }, async (request, reply) => {
    if (!trayOpenTo(request)) return reply.code(404).send({ error: "Not found" });
    const item = trayItem((request.params as { id: string }).id);
    if (!item) return reply.code(404).send({ error: "That paper is no longer in the tray." });
    try {
      fs.rmSync(item.absolutePath);
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : "Could not remove the file." });
    }
    logActivity({
      event: "library.document.tray_discarded",
      actorUserId: request.user!.id,
      targetType: "document_tray",
      targetId: null,
      detail: "Discarded a paper from the To file tray.",
      ipAddress: request.ip
    });
    return reply.send({ discarded: true });
  });

  // ── From Gallery (from-gallery.ts) ─────────────────────────────────────────

  // Where Gallery may send this person's photos of paper: their document libraries,
  // and the To file tray when it is theirs and set up. Asked once by the Gallery
  // page, which offers "Documents" only when there is somewhere to send to. Not to
  // a linked display, as documents never are.
  app.get("/api/library/document-tray/from-gallery", { preHandler: app.authenticate, config: { previewSafe: true } }, async (request) => {
    if (request.sessionKind === "device" || documentsLocked()) return { available: false, libraries: [], tray: false };
    const places = sendPlacesFor({ id: request.user!.id, role: request.user!.role }, trayOpenTo(request));
    return { available: places.libraries.length > 0 || places.tray, ...places };
  });

  // Photos of paper into a library (or the tray): one PDF, or a paper each; then out
  // of Gallery through its Recycle Bin. destructive: the photos are deleted there.
  app.post("/api/library/document-tray/from-gallery", { preHandler: app.authenticate, config: { destructive: true } }, async (request, reply) => {
    if (request.sessionKind === "device") return reply.code(404).send({ error: "Not found" });
    const parsed = parseBody(fromGallerySchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid request", details: parsed.error });
    const { itemIds, together, title, categoryId, libraryId, toTray } = parsed.data;
    if ((libraryId ? 1 : 0) + (toTray ? 1 : 0) !== 1) return reply.code(400).send({ error: "Choose a library, or To file." });
    const user = request.user!;
    try {
      const result = await sendPhotosToDocuments({ id: user.id, role: user.role }, itemIds, {
        together,
        destination: libraryId ? { libraryId } : { tray: true },
        title,
        categoryId
      }, trayOpenTo(request));
      const papers = result.libraryId ? result.documentIds.length : result.files.length;
      logActivity({
        event: result.libraryId ? "library.document.from_gallery" : "library.document.tray_from_gallery",
        actorUserId: user.id,
        targetType: result.libraryId ? "library" : "document_tray",
        targetId: result.libraryId,
        // How many, never which (R6).
        detail: `Sent ${itemIds.length} photo${itemIds.length === 1 ? "" : "s"} from Gallery to ${result.libraryId ? "a document library" : "the To file tray"} as ${papers} paper${papers === 1 ? "" : "s"}; ${result.moved} moved to Gallery's Recycle Bin, ${result.kept} kept in Gallery.`,
        ipAddress: request.ip
      });
      return reply.code(201).send(result);
    } catch (err) {
      if (err instanceof SendError || err instanceof FileIntoError) return reply.code(err.statusCode).send({ error: err.message });
      if (err instanceof DocumentsLockedError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
      request.log.warn({ err }, "Sending photos to Documents failed");
      return reply.code(500).send({ error: "The photos could not be sent." });
    }
  });

  // ── Setting it up (administrators) ─────────────────────────────────────────

  const settings = () => {
    const folder = trayFolder();
    let reachable = false;
    try { reachable = folder !== null && fs.statSync(folder).isDirectory(); } catch { reachable = false; }
    return { path: folder, reachable, waiting: reachable ? listTray()?.length ?? 0 : 0, ...trayFilersView() };
  };

  app.get("/api/library/document-tray/settings", { preHandler: app.requireAdmin }, async () => settings());

  app.put("/api/library/document-tray/settings", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(settingsSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid folder", details: parsed.error });
    try {
      setTrayFolder(parsed.data.path, request.user!.id);
    } catch (err) {
      if (err instanceof TrayError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }
    logActivity({
      event: "library.document.tray_folder",
      actorUserId: request.user!.id,
      targetType: "document_tray",
      targetId: null,
      detail: parsed.data.path === null ? "Turned the To file tray off." : "Set the folder of the To file tray.",
      ipAddress: request.ip
    });
    return reply.send(settings());
  });

  app.post("/api/library/document-tray/filers", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(filerSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid member", details: parsed.error });
    try {
      addTrayFiler(parsed.data.subjectType, parsed.data.subjectId, request.user!.id);
    } catch (err) {
      if (err instanceof TrayError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }
    logActivity({
      event: "library.document.tray_filer_added",
      actorUserId: request.user!.id,
      targetType: parsed.data.subjectType,
      targetId: parsed.data.subjectId,
      detail: "Named someone to file papers from the To file tray.",
      ipAddress: request.ip
    });
    return reply.send(settings());
  });

  // untrustedAllow: taking someone OFF a list protects; it destroys nothing.
  app.delete("/api/library/document-tray/filers/:subjectType/:subjectId", { preHandler: app.requireAdmin, config: { untrustedAllow: true } }, async (request, reply) => {
    const params = filerSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid member" });
    removeTrayFiler(params.data.subjectType, params.data.subjectId);
    logActivity({
      event: "library.document.tray_filer_removed",
      actorUserId: request.user!.id,
      targetType: params.data.subjectType,
      targetId: params.data.subjectId,
      detail: "Took someone off the To file tray.",
      ipAddress: request.ip
    });
    return reply.send(settings());
  });
}
