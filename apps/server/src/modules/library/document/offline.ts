// Documents kept on a phone (docs/offline-documents-plan.md, O1 + O2 + O3).
//
// A document library answers only on the home network (R2). A copy taken here,
// by someone who may download the document, is the one way to have it abroad:
// the owner allowed that on 2026-12-13. The server's part is small: it says
// whether copies may be made, hands over the file (through the usual /file door)
// and pictures of its pages, records each copy in Activity, and tells a phone
// which of its copies it may no longer keep. Everything else, the PIN that seals
// an encrypted library's copies included, happens on the phone.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../../../db.js";
import { parseBody, parseQuery } from "../../../core/shared.js";
import { networkClass } from "../../../core/security.js";
import { accessibleLibraryIds, getAccessibleLibrary, libraryCapabilities } from "../shared/library-access.js";
import { ignoringLibraryHiders, ignoringNetworkRule } from "../shared/library-network.js";
import { pathIsInside } from "../shared/storage-roots.js";
import { renderInTurn } from "../shared/thumbnail.js";
import { heicToJpeg } from "../shared/heic.js";
import { DOCUMENT_COLUMNS, DOCUMENT_FROM, type DocumentRow } from "./routes.js";
import { DocumentsLockedError, documentsLocked, openSealedDocument } from "./sealed/library.js";
import { SealedFileError } from "./sealed/format.js";
import { formatById } from "./formats.js";
import { sensitiveByIds } from "./sensitive.js";
import { NOT_ARCHIVED } from "./lifecycle.js";
import { documentTagName } from "./tags.js";
import { normalizeText } from "../shared/tagging.js";
import { OFFLINE_SETTING, offlineCopiesOn, setOfflineCopies } from "./offline-setting.js";
import { DocumentEngineError, MAX_DOCUMENT_BYTES, NoDocumentEngineError, PICTURE_PAGES_PER_REQUEST, documentEngine } from "./text/engine-client.js";

/** Pages drawn for a phone; a longer document keeps its file, and these. */
export const MAX_OFFLINE_PAGES = 30;
/** The long side of a page's picture: a passport's small print still reads. */
const PICTURE_SIDE = 2000;
/** Copies a phone may ask about in one go. */
const MAX_CHECK = 500;
/** Documents one followed category or tag keeps on a phone (O3). */
export const MAX_GROUP_DOCUMENTS = 100;

type Row = DocumentRow & { source_path: string };

class NotFound extends Error {}
class TooLarge extends Error {}

/** The document's bytes, opened as /file opens them: a sealed file in memory only. */
async function documentBytes(row: Row): Promise<Buffer> {
  if (row.encrypted_library !== null) {
    let file;
    try {
      file = openSealedDocument(row.library_id, row.source_path, row.id);
    } catch (err) {
      if (err instanceof SealedFileError || (err as NodeJS.ErrnoException).code === "ENOENT") throw new NotFound();
      throw err;
    }
    try {
      if (file.size > MAX_DOCUMENT_BYTES) throw new TooLarge();
      return file.readAll();
    } finally {
      file.close();
    }
  }
  const filePath = path.join(row.source_path, ...row.relative_path.split("/"));
  if (!pathIsInside(filePath, row.source_path) || !fs.existsSync(filePath)) throw new NotFound();
  if (fs.statSync(filePath).size > MAX_DOCUMENT_BYTES) throw new TooLarge();
  return fs.promises.readFile(filePath);
}

/** A picture document, made fit for a phone: turned upright, at most PICTURE_SIDE. */
async function phonePicture(bytes: Buffer, format: string): Promise<Buffer> {
  const source = format === "heic" ? await heicToJpeg(bytes) : bytes;
  if (!source) throw new NotFound();
  let out: Buffer | null = null;
  // One render at a time, whole process (CLAUDE.md: never two images at once).
  await renderInTurn([async () => {
    out = await sharp(source, { failOn: "none" }).rotate().flatten({ background: "#ffffff" })
      .resize(PICTURE_SIDE, PICTURE_SIDE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  }]);
  if (!out) throw new NotFound();
  return out;
}

/** How many pictures a copy will have: none for text, one for a picture, the
 *  PDF's pages up to the cap (unknown page count: the cap, the engine says). */
function expectedPictures(row: Row): number {
  if (row.format === "text") return 0;
  if (formatById(row.format)?.image) return 1;
  return Math.min(row.page_count ?? MAX_OFFLINE_PAGES, MAX_OFFLINE_PAGES);
}

const keepSchema = z.object({
  /** YYYY-MM-DD, or null for "until I remove it". Only for the Activity line. */
  keepUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null)
});
const picturesQuery = z.object({ from: z.coerce.number().int().min(1).max(MAX_OFFLINE_PAGES).default(1) });
const groupSchema = z.union([
  z.object({ category: z.string().trim().min(1).max(64) }).strict(),
  z.object({ tag: z.string().trim().min(1).max(100) }).strict()
]);
const checkSchema = z.object({
  copies: z.array(z.object({ id: z.string().min(1).max(64), updatedAt: z.string().max(40).nullable() })).max(MAX_CHECK)
});

export async function documentOfflineRoutesPlugin(app: FastifyInstance) {
  // A person on their own device, as everywhere in Documents.
  const guarded = async (request: FastifyRequest, reply: FastifyReply) => {
    await app.authenticate(request, reply);
    if (reply.sent) return;
    if (request.sessionKind === "device") return reply.code(404).send({ error: "Not found" });
  };

  const where = (request: FastifyRequest) =>
    networkClass(request as { ip: string; headers: Record<string, unknown> }) === "internet" ? "outside" : "home network";

  /** A document this person may open now, and download: what a copy needs. */
  function copyable(request: FastifyRequest, reply: FastifyReply, id: string): Row | null {
    if (!offlineCopiesOn()) {
      void reply.code(403).send({ error: "Keeping documents on phones is turned off.", code: "documents.offline_off" });
      return null;
    }
    const row = db.prepare(`SELECT ${DOCUMENT_COLUMNS}, libraries.source_path ${DOCUMENT_FROM} WHERE library_items.id = ? AND library_items.deleted_at IS NULL`).get(id) as Row | undefined;
    const user = request.user!;
    if (!row || !getAccessibleLibrary(row.library_id, user.id, user.role, "document")) {
      void reply.code(404).send({ error: "Document not found" });
      return null;
    }
    if (!libraryCapabilities({ id: row.library_id }, user.id, user.role).canDownload) {
      void reply.code(403).send({ error: "You don't have permission to download from this library." });
      return null;
    }
    if (row.encrypted_library !== null && documentsLocked()) {
      const err = new DocumentsLockedError();
      void reply.code(err.statusCode).send({ error: err.message, code: err.code });
      return null;
    }
    return row;
  }

  // Applications › Documents › Overview.
  app.get("/api/library/document-offline/settings", { preHandler: app.requireAdmin }, async () => ({ on: offlineCopiesOn() }));
  app.put("/api/library/document-offline/settings", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(z.object({ on: z.boolean() }), request.body);
    if (parsed.error) return reply.code(400).send({ error: "Say on or off.", details: parsed.error });
    setOfflineCopies(parsed.data.on, request.user!.id);
    logActivity({
      event: "library.document.offline_settings", actorUserId: request.user!.id, targetType: "settings", targetId: OFFLINE_SETTING,
      detail: `Turned ${parsed.data.on ? "on" : "off"} keeping documents on phones.`, ipAddress: request.ip
    });
    return reply.send({ on: offlineCopiesOn() });
  });

  // A copy is about to be made: what to keep with it, and a line in Activity.
  // The file itself comes through /file, the pictures through /offline/pictures.
  app.post("/api/library/documents/:id/offline", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(keepSchema, request.body ?? {});
    if (parsed.error) return reply.code(400).send({ error: "Say until when.", details: parsed.error });
    const row = copyable(request, reply, (request.params as { id: string }).id);
    if (!row) return reply;
    const fileName = row.relative_path.split("/").pop() ?? "document";
    logActivity({
      event: "library.document.kept_offline", actorUserId: request.user!.id, targetType: "document", targetId: row.id,
      // Who, when and until when; never the title.
      detail: `Kept a document on a phone (${where(request)}), ${parsed.data.keepUntil ? `until ${parsed.data.keepUntil}` : "until removed"}.`,
      ipAddress: request.ip
    });
    return reply.header("Cache-Control", "private, no-store").send({
      copy: {
        id: row.id,
        title: row.title ?? fileName,
        fileName,
        format: row.format,
        mime: formatById(row.format)?.mime ?? "application/octet-stream",
        image: formatById(row.format)?.image ?? false,
        libraryName: row.library_name,
        category: row.category_name,
        expiresOn: row.expires_on,
        pageCount: row.page_count,
        sizeBytes: row.size,
        updatedAt: row.updated_at,
        encrypted: row.encrypted_library !== null,
        sensitive: (sensitiveByIds([row.id]).get(row.id)?.kinds ?? []).map((finding) => finding.kind)
      },
      pictures: expectedPictures(row),
      fileUrl: `/api/library/documents/${encodeURIComponent(row.id)}/file`
    });
  });

  // Pictures of a document's pages for a phone, a few at a time, from `from`.
  // A picture document is its own one page; a PDF's are drawn by isputnik.faces.
  app.get("/api/library/documents/:id/offline/pictures", { preHandler: guarded }, async (request, reply) => {
    const query = parseQuery(picturesQuery, request.query);
    if (query.error) return reply.code(400).send({ error: "Say which page.", details: query.error });
    const row = copyable(request, reply, (request.params as { id: string }).id);
    if (!row) return reply;
    reply.header("Cache-Control", "private, no-store");
    const from = query.data.from;
    try {
      if (row.format === "text") return reply.send({ pages: 0, pictures: [] });
      const bytes = await documentBytes(row);
      if (formatById(row.format)?.image) {
        if (from > 1) return reply.send({ pages: 1, pictures: [] });
        return reply.send({ pages: 1, pictures: [{ page: 1, jpeg: (await phonePicture(bytes, row.format)).toString("base64") }] });
      }
      const engine = documentEngine();
      if (!engine.pictures) return reply.code(503).send({ error: "Pages cannot be drawn here.", code: "documents.no_pictures" });
      const answer = await engine.pictures(bytes, { from, count: Math.min(PICTURE_PAGES_PER_REQUEST, MAX_OFFLINE_PAGES - from + 1) });
      return reply.send({
        pages: Math.min(answer.pages, MAX_OFFLINE_PAGES),
        pictures: answer.pictures.filter((picture) => picture.page <= MAX_OFFLINE_PAGES).map((picture) => ({ page: picture.page, jpeg: picture.jpeg.toString("base64") }))
      });
    } catch (err) {
      if (err instanceof NotFound) return reply.code(404).send({ error: "Document not found" });
      if (err instanceof TooLarge) return reply.code(422).send({ error: "This document is too large to keep on a phone." });
      if (err instanceof DocumentsLockedError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
      // No engine, or one too old: the phone keeps the file without pictures.
      if (err instanceof NoDocumentEngineError || (err instanceof DocumentEngineError && err.kind === "unavailable")) {
        return reply.code(503).send({ error: err.message, code: "documents.no_pictures" });
      }
      if (err instanceof DocumentEngineError) return reply.code(422).send({ error: err.message });
      throw err;
    }
  });

  // What a category or tag kept on a phone holds now (O3): the phone saves what
  // it lacks, one document at a time through the door above, and lets go of what
  // has left. Asked only at home, where a document library answers: from outside
  // the answer would be empty and the phone would let go of everything. Lists
  // ids and dates only, and with encrypted libraries locked too, so a locked
  // library's documents are not mistaken for gone.
  app.post("/api/library/documents/offline/group", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(groupSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Send a category or a tag.", details: parsed.error });
    if (!offlineCopiesOn()) return reply.code(403).send({ error: "Keeping documents on phones is turned off.", code: "documents.offline_off" });
    if (where(request) === "outside") return reply.code(409).send({ error: "Documents answer only on the home network.", code: "documents.away" });
    const user = request.user!;
    const allowed = [...ignoringLibraryHiders(() => accessibleLibraryIds(user.id, user.role, "document"))]
      .filter((libraryId) => ignoringLibraryHiders(() => libraryCapabilities({ id: libraryId }, user.id, user.role).canDownload));
    let name: string | null;
    let match: string;
    let value: string;
    if ("category" in parsed.data) {
      value = parsed.data.category;
      name = (db.prepare("SELECT name FROM document_categories WHERE id = ?").get(value) as { name: string } | undefined)?.name ?? null;
      match = "EXISTS (SELECT 1 FROM document_item_category WHERE document_item_category.item_id = library_items.id AND document_item_category.category_id = ?)";
    } else {
      value = normalizeText(parsed.data.tag);
      name = documentTagName(value) ?? parsed.data.tag;
      match = "EXISTS (SELECT 1 FROM document_tags WHERE document_tags.item_id = library_items.id AND document_tags.key = ?)";
    }
    if (name === null) return reply.code(404).send({ error: "Category not found" });
    if (allowed.length === 0) return reply.send({ name, documents: [], more: false });
    const rows = db.prepare(`
      SELECT library_items.id, library_items.updated_at, document_library_keys.library_id AS encrypted_library
      FROM library_items
      JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
      LEFT JOIN document_library_keys ON document_library_keys.library_id = library_items.library_id
      WHERE library_items.deleted_at IS NULL AND ${NOT_ARCHIVED}
        AND library_items.library_id IN (SELECT value FROM json_each(?)) AND ${match}
      ORDER BY COALESCE(document_items.document_date, library_items.discovered_at) DESC, library_items.id
      LIMIT ?
    `).all(JSON.stringify(allowed), value, MAX_GROUP_DOCUMENTS + 1) as { id: string; updated_at: string | null; encrypted_library: string | null }[];
    return reply.send({
      name,
      documents: rows.slice(0, MAX_GROUP_DOCUMENTS).map((row) => ({ id: row.id, updatedAt: row.updated_at, encrypted: row.encrypted_library !== null })),
      more: rows.length > MAX_GROUP_DOCUMENTS
    });
  });

  // Which of a phone's copies it may still keep. Asked from anywhere and while
  // Documents is locked, so it compares ids and dates only, never content: a
  // copy is gone when its document is deleted, or this person may no longer
  // download it. Turning the feature off makes no new copies and takes none away.
  app.post("/api/library/documents/offline/check", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(checkSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Send the copies to check.", details: parsed.error });
    const user = request.user!;
    const ids = parsed.data.copies.map((copy) => copy.id);
    if (ids.length === 0) return reply.send({ gone: [], changed: [] });
    const allowed = ignoringLibraryHiders(() => ignoringNetworkRule(() => accessibleLibraryIds(user.id, user.role, "document")));
    const rows = db.prepare(`
      SELECT library_items.id, library_items.library_id, library_items.updated_at
      FROM library_items JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
      WHERE library_items.id IN (SELECT value FROM json_each(?)) AND library_items.deleted_at IS NULL
    `).all(JSON.stringify(ids)) as { id: string; library_id: string; updated_at: string | null }[];
    const downloads = new Map<string, boolean>();
    const mayKeep = (libraryId: string) => {
      if (!allowed.has(libraryId)) return false;
      if (!downloads.has(libraryId)) {
        downloads.set(libraryId, ignoringLibraryHiders(() => ignoringNetworkRule(() => libraryCapabilities({ id: libraryId }, user.id, user.role).canDownload)));
      }
      return downloads.get(libraryId)!;
    };
    const byId = new Map(rows.map((row) => [row.id, row]));
    const gone: string[] = [];
    const changed: string[] = [];
    for (const copy of parsed.data.copies) {
      const row = byId.get(copy.id);
      if (!row || !mayKeep(row.library_id)) gone.push(copy.id);
      else if (copy.updatedAt !== null && row.updated_at !== copy.updatedAt) changed.push(copy.id);
    }
    return reply.send({ gone, changed });
  });
}
