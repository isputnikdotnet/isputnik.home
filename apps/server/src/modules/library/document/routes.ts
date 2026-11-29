// Documents (docs/documents-plan.md, phase D1): libraries of papers, a list to
// browse them, and a way to open one.
//
// Every route here is behind `guarded`: a signed-in person on their own device. A
// linked display (a TV in a room) never sees a document, whatever its account may
// open (R4). Access itself is the library's — getAccessibleLibrary and
// accessibleLibraryIds — which is also where the home-network rule lives, so a
// request from outside finds no library, no list and no file (R2).
import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../../../db.js";
import { nanoid } from "nanoid";
import { parseBody, parseQuery } from "../../../core/shared.js";
import { can, parsePolicy } from "../../../core/permissions.js";
import { receiveUploadBatch, UploadError } from "../../uploads/index.js";
import { networkClass } from "../../../core/security.js";
import {
  accessibleLibraryIds,
  canUserAccessLibrary,
  canUserWriteLibrary,
  deleteLibraryAccess,
  getAccessibleLibrary,
  libraryCapabilities
} from "../shared/library-access.js";
import { coreLibraryCreateSchema, coreLibraryUpdateSchema, createLibraryRecord, resolveUploadMaxBytes, updateLibraryRecord } from "../shared/library-crud.js";
import { publicLibrary } from "../shared/library-serializer.js";
import { setLibraryNetworkRule } from "../shared/library-network.js";
import { validateLibrarySource, LibrarySourceError } from "../shared/library-source.js";
import { negotiateFileRequest, pipeFileToReply } from "../shared/document-stream.js";
import { normaliseRelativePath, pathIsInside } from "../shared/storage-roots.js";
import { removeThumbnailsForLibrary } from "../shared/thumbnail.js";
import { applyItemAlphaIndex } from "../shared/alphabet-index.js";
import { DOCUMENT_SCAN_JOB, enqueueDocumentScan, ingestDocumentFile, processDocumentScanQueue } from "./scanner.js";
import { DOCUMENT_EXTENSIONS, formatById, verifiedFormat } from "./formats.js";
import { documentEngine } from "./text/engine-client.js";
import { OCR_PASS } from "./text/model-id.js";
import { documentTextTotals, enqueueDocumentTextScans, processDocumentTextQueue } from "./text/scanner.js";
import { documentPagesText, forgetDocumentText, searchDocumentText, type TextMatch } from "./text/search.js";
import type { DocumentItemRow, ItemMetadataRow, LibraryItemRow, LibraryRow } from "../../../db/rows.js";

type DocumentLibraryRow = LibraryRow & { book_count: number; file_count: number; total_size_bytes: number };

const LIBRARY_LIST_SQL = `
  SELECT
    libraries.*,
    COUNT(document_items.item_id) AS book_count,
    COUNT(document_items.item_id) AS file_count,
    COALESCE(SUM(document_items.size), 0) AS total_size_bytes
  FROM libraries
  LEFT JOIN library_items ON library_items.library_id = libraries.id AND library_items.deleted_at IS NULL
  LEFT JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
  WHERE libraries.type = 'document' %WHERE%
  GROUP BY libraries.id
  ORDER BY libraries.name COLLATE NOCASE
`;

type DocumentRow = Pick<LibraryItemRow, "id" | "library_id" | "discovered_at">
  & Pick<DocumentItemRow, "relative_path" | "format" | "size" | "page_count" | "document_date" | "source">
  & { title: ItemMetadataRow["title"]; cover_storage_key: ItemMetadataRow["cover_storage_key"] | null; updated_at: LibraryItemRow["updated_at"]; library_name: LibraryRow["name"] };

const DOCUMENT_COLUMNS = `
  library_items.id,
  library_items.library_id,
  library_items.discovered_at,
  document_items.relative_path,
  document_items.format,
  document_items.size,
  document_items.page_count,
  document_items.document_date,
  document_items.source,
  item_metadata.title,
  item_metadata.cover_storage_key,
  library_items.updated_at,
  libraries.name AS library_name
`;

const DOCUMENT_FROM = `
  FROM library_items
  JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
  JOIN libraries ON libraries.id = library_items.library_id AND libraries.type = 'document'
  LEFT JOIN item_metadata ON item_metadata.item_id = library_items.id
`;

function publicDocument(row: DocumentRow, match?: TextMatch) {
  const fileName = row.relative_path.split("/").pop() ?? row.relative_path;
  const folder = row.relative_path.includes("/") ? row.relative_path.slice(0, row.relative_path.lastIndexOf("/")) : "";
  return {
    id: row.id,
    libraryId: row.library_id,
    libraryName: row.library_name,
    title: row.title ?? fileName,
    fileName,
    folder,
    format: row.format,
    image: formatById(row.format)?.image ?? false,
    sizeBytes: row.size,
    pageCount: row.page_count,
    documentDate: row.document_date,
    source: row.source,
    addedAt: row.discovered_at,
    fileUrl: `/api/library/documents/${row.id}/file`,
    // A picture of the first page, once the document has been read.
    coverUrl: row.cover_storage_key ? `/api/library/covers/${row.cover_storage_key}?v=${encodeURIComponent(row.updated_at)}` : null,
    // Where a search found its words in the text: the page, and a few words around them.
    match: match ? { page: match.page, snippet: match.snippet } : null
  };
}

/** How many papers one upload may carry. */
export const MAX_DOCUMENT_UPLOAD_FILES = 50;

// A safe, unused file name in `dir` for a client's file: no path, no control
// characters, no leading dot (dot-entries are the app's own and are not scanned),
// and " (2)", " (3)" … when the name is taken. Null when nothing usable is left.
function uniqueDocumentFileName(dir: string, filename: string): string | null {
  const ext = path.extname(filename).toLowerCase();
  const stem = Array.from(path.basename(filename, path.extname(filename)))
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join("")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 150)
    .replace(/[\s.]+$/g, "");
  if (!stem) return null;
  let candidate = `${stem}${ext}`;
  for (let counter = 2; fs.existsSync(path.join(dir, candidate)); counter += 1) {
    candidate = `${stem} (${counter})${ext}`;
  }
  return candidate;
}

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;

const SORTS = {
  recent: "library_items.discovered_at DESC, library_items.id",
  title: "COALESCE(item_metadata.sort_key, item_metadata.sort_title, document_items.relative_path) COLLATE NOCASE, library_items.id",
  // Papers with a date first, newest first; the undated ones after, newest added first.
  date: "document_items.document_date IS NULL, document_items.document_date DESC, library_items.discovered_at DESC",
  size: "document_items.size DESC, library_items.id"
} as const;

const catalogSchema = z.object({
  q: z.string().trim().max(200).default(""),
  sort: z.enum(["recent", "title", "date", "size"]).default("recent"),
  limit: z.number().int().min(1).max(200).default(60),
  offset: z.number().int().min(0).default(0),
  filters: z.object({
    libraries: z.array(z.string()).max(100).default([]),
    formats: z.array(z.string()).max(10).default([]),
    years: z.array(z.string().regex(/^\d{4}$|^none$/)).max(60).default([])
  }).default({ libraries: [], formats: [], years: [] })
});

const editSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  // The date on the paper; null clears it.
  documentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()
});

const isRealDate = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export async function documentRoutesPlugin(app: FastifyInstance) {
  // A person on their own device. requireAdmin already refuses a linked display.
  const guarded = async (request: FastifyRequest, reply: FastifyReply) => {
    await app.authenticate(request, reply);
    if (reply.sent) return;
    if (request.sessionKind === "device") {
      return reply.code(404).send({ error: "Not found" });
    }
  };

  // ── Libraries ──────────────────────────────────────────────────────────────

  app.post("/api/library/document-libraries", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(coreLibraryCreateSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid document library details", details: parsed.error });
    }

    // Unlike every other library, a document library starts PRIVATE (the people
    // named on it, nobody else) unless the request says otherwise. Whoever makes
    // it owns it unless an owner is named: a private library with no owner would
    // be one that nobody, its maker included, could open.
    const result = createLibraryRecord({
      type: "document",
      // Read from the body itself: the schema fills in "public" when it is absent.
      data: {
        ...parsed.data,
        visibility: (request.body as { visibility?: unknown } | null)?.visibility === "public" ? "public" : "private",
        ...(parsed.data.ownerId ? {} : { ownerId: request.user!.id, ownerType: "user" as const })
      },
      userId: request.user!.id,
      ip: request.ip
    });
    if ("error" in result) {
      return reply.code(result.status).send({ error: result.error });
    }
    // …and answers only on the home network (R2). There is no way to open one to
    // the outside until that phase is built, on purpose.
    setLibraryNetworkRule(result.libraryId, "home");

    const jobId = enqueueDocumentScan(result.libraryId);
    void processDocumentScanQueue();
    return reply.code(201).send({ library: { id: result.libraryId }, job: { id: jobId, type: DOCUMENT_SCAN_JOB } });
  });

  // `manage` is a presence flag: any value, even empty, asks for every library.
  const libraryListQuerySchema = z.object({ manage: z.string().optional() });

  app.get("/api/library/document-libraries", { preHandler: guarded }, async (request, reply) => {
    const user = request.user!;
    const parsed = parseQuery(libraryListQuerySchema, request.query);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid query", details: parsed.error });
    }
    const rows = db.prepare(LIBRARY_LIST_SQL.replace("%WHERE%", "")).all() as DocumentLibraryRow[];
    // The manage view shows an admin every library they could administer, but only
    // from where a document library answers at all: from outside it lists none.
    const inside = networkClass(request as { ip: string; headers: Record<string, unknown> }) !== "internet";
    const manageAll = parsed.data.manage != null && user.role === "admin" && inside;
    const visible = manageAll
      ? rows.filter((row) => !row.personal_user_id || canUserAccessLibrary(row, user.id, user.role))
      : rows.filter((row) => canUserAccessLibrary(row, user.id, user.role));
    return { libraries: visible.map((row) => publicLibrary(row, user.role === "admin", libraryCapabilities(row, user.id, user.role))) };
  });

  app.patch("/api/library/document-libraries/:id", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const parsed = parseBody(coreLibraryUpdateSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid library details", details: parsed.error });
    }
    const result = updateLibraryRecord({ type: "document", id, data: parsed.data, userId: request.user!.id, ip: request.ip });
    if ("error" in result) {
      return reply.code(result.status).send({ error: result.error });
    }
    const updated = db.prepare(LIBRARY_LIST_SQL.replace("%WHERE%", "AND libraries.id = ?")).get(id) as DocumentLibraryRow;
    return reply.send({ library: publicLibrary(updated, true, libraryCapabilities(updated, request.user!.id, request.user!.role)) });
  });

  app.post("/api/library/document-libraries/:id/rescan", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const library = db.prepare("SELECT id, source_path FROM libraries WHERE id = ? AND type = 'document'")
      .get(id) as Pick<LibraryRow, "id" | "source_path"> | undefined;
    if (!library) {
      return reply.code(404).send({ error: "Document library not found" });
    }
    try {
      validateLibrarySource(library.source_path);
    } catch (err) {
      if (err instanceof LibrarySourceError) return reply.code(422).send({ error: err.message });
      throw err;
    }
    const jobId = enqueueDocumentScan(id);
    void processDocumentScanQueue();
    logActivity({
      event: "library.document.rescan",
      actorUserId: request.user!.id,
      targetType: "library",
      targetId: id,
      detail: "Queued a document library rescan.",
      ipAddress: request.ip
    });
    return reply.send({ job: { id: jobId, type: DOCUMENT_SCAN_JOB } });
  });

  app.delete("/api/library/document-libraries/:id", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const library = db.prepare("SELECT id, name FROM libraries WHERE id = ? AND type = 'document'")
      .get(id) as Pick<LibraryRow, "id" | "name"> | undefined;
    if (!library) {
      return reply.code(404).send({ error: "Document library not found" });
    }
    db.transaction(() => {
      db.prepare("DELETE FROM taggables WHERE entity_type = 'library_item' AND entity_id IN (SELECT id FROM library_items WHERE library_id = ?)").run(id);
      // The text index has no foreign key to cascade through.
      forgetDocumentText(id);
      deleteLibraryAccess(id);
      db.prepare("DELETE FROM libraries WHERE id = ?").run(id);
    })();
    removeThumbnailsForLibrary(id);
    logActivity({
      event: "library.document.deleted",
      actorUserId: request.user!.id,
      targetType: "library",
      targetId: id,
      detail: `Deleted document library "${library.name}". The files on disk were not removed.`,
      ipAddress: request.ip
    });
    return reply.send({ deleted: true });
  });

  // ── Upload ─────────────────────────────────────────────────────────────────
  //
  // Papers from the browser (docs/documents-plan.md, phase D3). Each file is a
  // document of its own. Files stream into a hidden staging folder inside the
  // library; every one is then checked by its CONTENT against what its name says
  // (R5) before any of them is given a place. One file that is not what it claims
  // refuses the whole upload: half a batch is harder to put right than none.
  app.post("/api/library/document-libraries/:id/upload", { preHandler: guarded }, async (request, reply) => {
    const libraryId = (request.params as { id: string }).id;
    const user = request.user!;
    const library = db.prepare(
      "SELECT id, name, source_path, policy_json, type, owner_id, owner_type FROM libraries WHERE id = ? AND type = 'document'"
    ).get(libraryId) as Pick<LibraryRow, "id" | "name" | "source_path" | "policy_json" | "type" | "owner_id" | "owner_type"> | undefined;
    if (!library || !canUserAccessLibrary(library, user.id, user.role)) {
      return reply.code(404).send({ error: "Document library not found" });
    }
    const policy = parsePolicy(library.policy_json);
    if (!can(user, { objectType: "library", objectId: library.id, policy }, "upload")) {
      return reply.code(403).send({ error: "Uploading is not allowed in this library." });
    }

    let root: string;
    try {
      root = validateLibrarySource(library.source_path);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : "Library source folder is unavailable." });
    }

    const stagingDir = path.join(root, `.upload-${nanoid(10)}`);
    let received;
    try {
      received = await receiveUploadBatch(
        request,
        { accept: DOCUMENT_EXTENSIONS, maxBytes: resolveUploadMaxBytes(policy.maxUploadMB) },
        stagingDir,
        MAX_DOCUMENT_UPLOAD_FILES
      );
    } catch (err) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      const status = err instanceof UploadError ? err.statusCode : 400;
      return reply.code(status).send({ error: err instanceof Error ? err.message : "Upload failed" });
    }

    try {
      // Content first, for every file, before anything moves.
      const checked = received.map((file) => ({ file, format: verifiedFormat(file.tmpPath, file.extension) }));
      const wrong = checked.find((entry) => !entry.format);
      if (wrong) {
        return reply.code(415).send({
          error: `"${wrong.file.filename}" is not what its name says: its content is not a .${wrong.file.extension} file. Nothing was uploaded.`,
          code: "document.content_mismatch"
        });
      }

      const created: string[] = [];
      let queueText = false;
      for (const { file, format } of checked) {
        const finalName = uniqueDocumentFileName(root, file.filename);
        if (!finalName || !format) continue;
        const finalPath = path.join(root, finalName);
        fs.renameSync(file.tmpPath, finalPath);
        const stat = fs.statSync(finalPath);
        created.push(ingestDocumentFile(library.id, {
          relativePath: normaliseRelativePath(path.relative(root, finalPath)),
          fileName: finalName,
          size: stat.size,
          mtimeMs: Math.floor(stat.mtimeMs)
        }, format, "upload"));
      }
      if (created.length === 0) {
        return reply.code(400).send({ error: "No documents were added from the upload." });
      }
      // Read what was just added, without waiting for the night.
      queueText = enqueueDocumentTextScans([library.id]).length > 0;
      if (queueText) void processDocumentTextQueue();

      // How many, never which (R6).
      logActivity({
        event: "library.document.uploaded",
        actorUserId: user.id,
        targetType: "library",
        targetId: library.id,
        detail: `Uploaded ${created.length} document${created.length === 1 ? "" : "s"}.`,
        ipAddress: request.ip
      });
      return reply.code(201).send({ uploaded: created.length, ids: created });
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : "Could not store the uploaded files." });
    } finally {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }
  });

  // ── The list ───────────────────────────────────────────────────────────────

  app.post("/api/library/documents/catalog", { preHandler: guarded, config: { previewSafe: true } }, async (request, reply) => {
    const parsed = parseBody(catalogSchema, request.body ?? {});
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid catalog query", details: parsed.error });
    }
    const user = request.user!;
    const query = parsed.data;
    const filters = query.filters ?? { libraries: [], formats: [], years: [] };
    const allowed = [...accessibleLibraryIds(user.id, user.role, "document")];

    // Facets describe everything the person can open, whatever is filtered now.
    const inAllowed = allowed.map(() => "?").join(", ");
    const facets = allowed.length === 0 ? { libraries: [], formats: [], years: [] } : {
      libraries: db.prepare(`
        SELECT libraries.id, libraries.name, COUNT(*) AS count ${DOCUMENT_FROM}
        WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed})
        GROUP BY libraries.id ORDER BY libraries.name COLLATE NOCASE
      `).all(...allowed) as { id: string; name: string; count: number }[],
      formats: db.prepare(`
        SELECT document_items.format AS id, COUNT(*) AS count ${DOCUMENT_FROM}
        WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed})
        GROUP BY document_items.format ORDER BY count DESC, document_items.format
      `).all(...allowed) as { id: string; count: number }[],
      years: (db.prepare(`
        SELECT COALESCE(substr(document_items.document_date, 1, 4), 'none') AS year, COUNT(*) AS count ${DOCUMENT_FROM}
        WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed})
        GROUP BY year ORDER BY (year = 'none'), year DESC
      `).all(...allowed) as { year: string; count: number }[]).map((row) => ({ id: row.year, count: row.count }))
    };

    // A library filter can only narrow what the person may open, never widen it.
    const wanted = (filters.libraries ?? []).length > 0 ? allowed.filter((id) => filters.libraries!.includes(id)) : allowed;
    if (wanted.length === 0) {
      return reply.send({ documents: [], total: 0, facets });
    }

    const where = [`library_items.deleted_at IS NULL`, `library_items.library_id IN (${wanted.map(() => "?").join(", ")})`];
    const params: unknown[] = [...wanted];
    // A search looks at titles and file names, and at what the documents SAY —
    // only in the libraries this person may open from here.
    const inText = query.q ? searchDocumentText(query.q, wanted) : new Map<string, TextMatch>();
    if (query.q) {
      const ids = [...inText.keys()];
      where.push(`(item_metadata.title LIKE ? ESCAPE '\\' OR document_items.relative_path LIKE ? ESCAPE '\\'${ids.length > 0 ? ` OR library_items.id IN (${ids.map(() => "?").join(", ")})` : ""})`);
      params.push(likePattern(query.q), likePattern(query.q), ...ids);
    }
    const formats = (filters.formats ?? []).filter((id) => formatById(id));
    if (formats.length > 0) {
      where.push(`document_items.format IN (${formats.map(() => "?").join(", ")})`);
      params.push(...formats);
    }
    const years = filters.years ?? [];
    if (years.length > 0) {
      const dated = years.filter((year) => year !== "none");
      const parts: string[] = [];
      if (dated.length > 0) {
        parts.push(`substr(document_items.document_date, 1, 4) IN (${dated.map(() => "?").join(", ")})`);
        params.push(...dated);
      }
      if (years.includes("none")) parts.push("document_items.document_date IS NULL");
      where.push(`(${parts.join(" OR ")})`);
    }

    const whereSql = where.join(" AND ");
    const total = (db.prepare(`SELECT COUNT(*) AS n ${DOCUMENT_FROM} WHERE ${whereSql}`).get(...params) as { n: number }).n;
    const rows = db.prepare(`
      SELECT ${DOCUMENT_COLUMNS} ${DOCUMENT_FROM}
      WHERE ${whereSql}
      ORDER BY ${SORTS[query.sort ?? "recent"]}
      LIMIT ? OFFSET ?
    `).all(...params, query.limit ?? 60, query.offset ?? 0) as DocumentRow[];

    return reply.send({ documents: rows.map((row) => publicDocument(row, inText.get(row.id))), total, facets });
  });

  // ── One document ───────────────────────────────────────────────────────────

  /** The document, if this person may open it from here; otherwise null. */
  function readableDocument(request: FastifyRequest, id: string): (DocumentRow & { source_path: string }) | null {
    const row = db.prepare(`
      SELECT ${DOCUMENT_COLUMNS}, libraries.source_path ${DOCUMENT_FROM}
      WHERE library_items.id = ? AND library_items.deleted_at IS NULL
    `).get(id) as (DocumentRow & { source_path: string }) | undefined;
    if (!row) return null;
    const user = request.user!;
    return getAccessibleLibrary(row.library_id, user.id, user.role, "document") ? row : null;
  }

  app.get("/api/library/documents/:id", { preHandler: guarded, config: { previewSafe: true } }, async (request, reply) => {
    const row = readableDocument(request, (request.params as { id: string }).id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const user = request.user!;
    const caps = libraryCapabilities({ id: row.library_id }, user.id, user.role);
    return reply.send({ document: { ...publicDocument(row), canEdit: caps.canEdit, canDownload: caps.canDownload } });
  });

  app.patch("/api/library/documents/:id", { preHandler: guarded }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const user = request.user!;
    if (!canUserWriteLibrary({ id: row.library_id }, user.id, user.role)) {
      return reply.code(403).send({ error: "You can't edit documents in this library." });
    }
    const parsed = parseBody(editSchema, request.body ?? {});
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid document details", details: parsed.error });
    }
    const { title, documentDate } = parsed.data;
    if (documentDate != null && !isRealDate(documentDate)) {
      return reply.code(400).send({ error: "That date does not exist." });
    }

    db.transaction(() => {
      if (title !== undefined) {
        // 'manual' keeps the next scan from putting the file name back.
        db.prepare(`
          INSERT INTO item_metadata (item_id, source, title, sort_title) VALUES (?, 'manual', ?, ?)
          ON CONFLICT(item_id) DO UPDATE SET source = 'manual', title = excluded.title, sort_title = excluded.sort_title,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
        `).run(id, title, title.toLowerCase());
        applyItemAlphaIndex(id);
      }
      if (documentDate !== undefined) {
        db.prepare("UPDATE document_items SET document_date = ? WHERE item_id = ?").run(documentDate, id);
      }
      db.prepare("UPDATE library_items SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(id);
    })();

    // What changed, never what it says (R6).
    logActivity({
      event: "library.document.edited",
      actorUserId: user.id,
      targetType: "document",
      targetId: id,
      detail: "Edited a document's details.",
      ipAddress: request.ip
    });
    const fresh = readableDocument(request, id)!;
    const caps = libraryCapabilities({ id: fresh.library_id }, user.id, user.role);
    return reply.send({ document: { ...publicDocument(fresh), canEdit: caps.canEdit, canDownload: caps.canDownload } });
  });

  // What the document says, page by page, for whoever may open it.
  app.get("/api/library/documents/:id/text", { preHandler: guarded, config: { previewSafe: true } }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const state = db.prepare(`SELECT status FROM item_model_scans WHERE item_id = ? AND pass = '${OCR_PASS}'`).get(id) as { status: "ok" | "failed" } | undefined;
    return reply.header("Cache-Control", "private, no-store").send({
      // "waiting": not read yet. "failed": the reader could not open it.
      state: state?.status === "ok" ? "read" : state?.status === "failed" ? "failed" : "waiting",
      pages: state?.status === "ok" ? documentPagesText(id) : []
    });
  });

  // How far the reading has got, and whether there is anything to read with.
  app.get("/api/library/document-text/status", { preHandler: app.requireAdmin }, async () => {
    const engine = await documentEngine().status();
    return { ...documentTextTotals(), engine: { available: engine.available, version: engine.version, reason: engine.reason } };
  });

  // Read again: everything in one library, as if nothing had been read.
  app.post("/api/library/document-libraries/:id/read-text", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const library = db.prepare("SELECT id FROM libraries WHERE id = ? AND type = 'document'").get(id) as Pick<LibraryRow, "id"> | undefined;
    if (!library) return reply.code(404).send({ error: "Document library not found" });
    db.prepare(`DELETE FROM item_model_scans WHERE pass = '${OCR_PASS}' AND item_id IN (SELECT id FROM library_items WHERE library_id = ?)`).run(id);
    const jobs = enqueueDocumentTextScans([id]);
    void processDocumentTextQueue();
    logActivity({
      event: "library.document.read_again",
      actorUserId: request.user!.id,
      targetType: "library",
      targetId: id,
      detail: "Queued reading every document in a library again.",
      ipAddress: request.ip
    });
    return reply.send({ queued: jobs.length });
  });

  // The file itself. `?download=1` sends it as an attachment and needs the
  // library's download right; without it the file is shown in the page.
  const fileQuerySchema = z.object({ download: z.string().optional() });

  app.get("/api/library/documents/:id/file", { preHandler: guarded, config: { previewSafe: true } }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const parsedQuery = parseQuery(fileQuerySchema, request.query);
    const download = !parsedQuery.error && parsedQuery.data.download != null;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });

    const user = request.user!;
    if (download && !libraryCapabilities({ id: row.library_id }, user.id, user.role).canDownload) {
      return reply.code(403).send({ error: "You don't have permission to download from this library." });
    }

    const format = formatById(row.format);
    const filePath = path.join(row.source_path, ...row.relative_path.split("/"));
    if (!format || !pathIsInside(filePath, row.source_path) || !fs.existsSync(filePath)) {
      return reply.code(404).send({ error: "Document not found" });
    }

    const stat = fs.statSync(filePath);
    // Nothing of a document stays in a browser cache (R6).
    const negotiated = negotiateFileRequest(request, reply, stat, "private, no-store");
    if (!negotiated) return;
    const { range, validators } = negotiated;

    // Every open is recorded (R7) — once at the start of a transfer, so a viewer
    // fetching a PDF in ranges writes one line, and with no title in it.
    if (!range || range.start === 0) {
      logActivity({
        event: download ? "library.document.downloaded" : "library.document.viewed",
        actorUserId: user.id,
        targetType: "document",
        targetId: id,
        detail: `${download ? "Downloaded" : "Opened"} a document (${networkClass(request as { ip: string; headers: Record<string, unknown> }) === "internet" ? "outside" : "home network"}).`,
        ipAddress: request.ip
      });
    }

    const fileName = row.relative_path.split("/").pop() ?? "document";
    const asciiName = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
    reply.hijack();
    const headers: Record<string, string | number> = {
      // The type is ours, from the format the scan verified — never the file's
      // or the client's — and the browser is told not to second-guess it.
      "Content-Type": format.mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      // Shown only inside this app's own pages. An image gets the full sandbox;
      // a PDF cannot (a sandboxed frame has no PDF viewer), so it gets everything
      // short of it: no script, no network, no forms, no framing elsewhere.
      "Content-Security-Policy": format.image
        ? "sandbox; default-src 'none'; frame-ancestors 'self'"
        : "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; form-action 'none'",
      ...validators
    };
    if (range) {
      reply.raw.writeHead(206, { ...headers, "Content-Range": `bytes ${range.start}-${range.end}/${stat.size}`, "Content-Length": range.size });
      pipeFileToReply(reply, filePath, { start: range.start, end: range.end });
    } else {
      reply.raw.writeHead(200, { ...headers, "Content-Length": stat.size });
      pipeFileToReply(reply, filePath);
    }
  });
}
