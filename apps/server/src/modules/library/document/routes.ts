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
import { ignoringLibraryHiders, ignoringNetworkRule, setLibraryNetworkRule } from "../shared/library-network.js";
import { validateLibrarySource, LibrarySourceError } from "../shared/library-source.js";
import { sendDocument, sendDocumentPicture, sendSealedDocument } from "./send.js";
import { forgetDocuments } from "../../../db/documents-database.js";
import {
  DocumentsLockedError, anyLibraryLocked, discardIncoming, documentsLocked, documentsLockEpoch, encryptedFolderProblem, encryptedLibraryIds, encryptionOpen, isEncryptedLibrary,
  makeLibraryEncrypted,
  openSealedDocument, placeIncoming, readSealedCover, uniqueCatalogName
} from "./sealed/library.js";
import { SealedFileError } from "./sealed/format.js";
import { receiveSealedBatch } from "./sealed/upload.js";
import { MoveError, moveDocument } from "./move.js";
import { MOVE_DOCUMENT_LIBRARY_JOB, enqueueLibraryMove, pendingLibraryMove, processLibraryMoveQueue } from "./move-library.js";
import {
  BIN_DAY_CHOICES, BinError, binCount, binDays, binDocument, binnedDocuments, isProtected, protectedInLibrary, purgeDocument,
  restoreDocument, setBinDays, setDocumentProtected
} from "./bin.js";
import { RemoveError } from "./remove.js";
import { heicToJpeg } from "../shared/heic.js";
import {
  CategoryError, createDocumentCategory, deleteDocumentCategory, listDocumentCategories, setDocumentCategoryIcon,
  listDocumentCategoriesWithCounts, orderDocumentCategories, renameDocumentCategory, setDocumentCategory
} from "./categories.js";
import { normalizeText } from "../shared/tagging.js";
import {
  KeywordError, MAX_KEYWORD, addCategoryKeywords, applyKeywordsToUncategorized, deleteCategoryKeyword,
  listCategoryKeywords, updateCategoryKeyword
} from "./keywords.js";
import { addDocumentTags, documentTagCounts, documentTagCountsFor, documentTags, documentTagsByIds, removeDocumentTags, setDocumentTags } from "./tags.js";
import {
  MAX_CORRESPONDENT, MAX_MATCH_WORD, MAX_MATCH_WORDS, MAX_NOTE, cleanCorrespondent, correspondentsToManage, documentCorrespondentCounts, documentNote,
  removeCorrespondent, renameCorrespondent, setCorrespondentWords, setDocumentCorrespondent, setDocumentNote
} from "./details.js";
import { autoFilledFields, clearAutoFilled, documentSuggestions, fillAllFromText, type AutoField } from "./filing.js";
import { checkPendingDocuments, dismissSensitive, sensitiveByIds, sensitiveCheckOn, sensitiveCondition, setSensitiveCheck, type SensitiveView } from "./sensitive.js";
import { SENSITIVE_KINDS, SENSITIVE_PAPERS, builtInPaperTitles } from "../shared/sensitive.js";
import { MAX_PHRASE, MAX_PHRASES, paperPhrases, savePaperPhrases } from "../shared/sensitive-phrases.js";
import { offlineCopiesOn } from "./offline-setting.js";
import { DOCUMENT_STATUSES, NOT_ARCHIVED, documentsDue, setDocumentArchived, setDocumentExpiry, statusCondition, today } from "./lifecycle.js";
import {
  MAX_REMINDER_RECIPIENTS, REMINDER_LEAD_DAYS, documentReminder, namedRecipients, reminderCandidates, reminderDelivery, setDocumentReminder
} from "./reminders.js";
import {
  RetentionError, addPeriod, autoDisposalOn, categoryRetention, previewCategoryRule, retentionPlan, scheduledDisposals,
  setAutoDisposal, setCategoryRetention, setDocumentRetention
} from "./retention.js";
import { normaliseRelativePath, pathIsInside } from "../shared/storage-roots.js";
import { removeThumbnailsForLibrary } from "../shared/thumbnail.js";
import { DOCUMENT_SCAN_JOB, enqueueDocumentScan, ingestDocumentFile, processDocumentScanQueue } from "./scanner.js";
import { DOCUMENT_EXTENSIONS, formatById, verifiedFormat } from "./formats.js";
import { MAX_DOCUMENT_BYTES, documentEngine } from "./text/engine-client.js";
import { OCR_PASS } from "./text/model-id.js";
import { documentTextTotals, enqueueDocumentTextScans, processDocumentTextQueue } from "./text/scanner.js";
import { documentPagesText, forgetDocumentText, searchDocumentText, type TextMatch } from "./text/search.js";
import type { DocumentItemRow, ItemMetadataRow, LibraryItemRow, LibraryRow } from "../../../db/rows.js";
import { copiesOf, duplicateIdsFor, type DuplicateLevel } from "./duplicates/store.js";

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

export type DocumentRow = Pick<LibraryItemRow, "id" | "library_id" | "discovered_at">
  & Pick<DocumentItemRow, "relative_path" | "format" | "size" | "page_count" | "document_date" | "source">
  & {
    title: DocumentItemRow["title"]; cover_storage_key: ItemMetadataRow["cover_storage_key"] | null;
    updated_at: LibraryItemRow["updated_at"]; library_name: LibraryRow["name"];
    category_id: string | null; category_name: string | null; category_icon: string | null;
    correspondent_name: string | null;
    expires_on: string | null; auto_archive: number | null; archived_at: string | null; archived_by: string | null; archived_by_name: string | null;
    /** Set when the document is in an encrypted library. */
    encrypted_library: string | null;
    /** Set when an encrypted document has a picture of its first page. */
    sealed_cover: string | null;
  };

export const DOCUMENT_COLUMNS = `
  library_items.id,
  library_items.library_id,
  library_items.discovered_at,
  document_items.relative_path,
  document_items.format,
  document_items.size,
  document_items.page_count,
  document_items.document_date,
  document_items.source,
  document_items.title,
  item_metadata.cover_storage_key,
  library_items.updated_at,
  libraries.name AS library_name,
  document_categories.id AS category_id,
  document_categories.name AS category_name,
  document_category_icons.icon AS category_icon,
  document_item_correspondent.name AS correspondent_name,
  document_lifecycle.expires_on,
  document_lifecycle.auto_archive,
  document_lifecycle.archived_at,
  document_lifecycle.archived_by,
  archiver.display_name AS archived_by_name,
  document_library_keys.library_id AS encrypted_library,
  document_sealed_covers.item_id AS sealed_cover
`;

export const DOCUMENT_FROM = `
  FROM library_items
  JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
  JOIN libraries ON libraries.id = library_items.library_id AND libraries.type = 'document'
  LEFT JOIN item_metadata ON item_metadata.item_id = library_items.id
  LEFT JOIN document_item_category ON document_item_category.item_id = library_items.id
  LEFT JOIN document_categories ON document_categories.id = document_item_category.category_id
  LEFT JOIN document_category_icons ON document_category_icons.category_id = document_categories.id
  LEFT JOIN document_item_correspondent ON document_item_correspondent.item_id = library_items.id
  LEFT JOIN document_lifecycle ON document_lifecycle.item_id = library_items.id
  LEFT JOIN users AS archiver ON archiver.id = document_lifecycle.archived_by
  LEFT JOIN document_library_keys ON document_library_keys.library_id = library_items.library_id
  LEFT JOIN document_sealed_covers ON document_sealed_covers.item_id = library_items.id
`;

export function publicDocument(row: DocumentRow, match?: TextMatch, tags: string[] = [], sensitive?: SensitiveView) {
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
    // What kind of paper it is (one, from the managed list) and its free-form tags.
    category: row.category_id && row.category_name ? { id: row.category_id, name: row.category_name, icon: row.category_icon } : null,
    tags,
    // Who it is from or to, by name; null when nobody has said.
    correspondent: row.correspondent_name,
    // When it stops being valid (YYYY-MM-DD), and whether it is then archived by itself.
    expiresOn: row.expires_on,
    autoArchive: row.auto_archive === 1,
    // Archived: out of the everyday views, still in its library. archivedBy is
    // null when a rule did it (or the person is gone).
    archivedAt: row.archived_at,
    archivedBy: row.archived_at ? row.archived_by_name : null,
    // Archived by the lifecycle run when it expired, not by a person.
    archivedAutomatically: row.archived_at !== null && row.archived_by === null,
    source: row.source,
    addedAt: row.discovered_at,
    fileUrl: `/api/library/documents/${row.id}/file`,
    /** Kept encrypted on disk, in a library the app stores itself. */
    encrypted: row.encrypted_library !== null,
    // A kind a browser cannot show is shown as a picture made from it, in memory
    // (heic.ts), so an encrypted library's too.
    previewUrl: row.format === "heic" ? `/api/library/documents/${row.id}/preview` : null,
    // A picture of the first page, once the document has been read. An encrypted
    // library keeps it sealed in its own folder and serves it through its own route.
    coverUrl: row.sealed_cover ? `/api/library/documents/${row.id}/cover?v=${encodeURIComponent(row.updated_at)}`
      : row.cover_storage_key ? `/api/library/covers/${row.cover_storage_key}?v=${encodeURIComponent(row.updated_at)}` : null,
    // Where a search found its words in the text: the page, and a few words around them.
    match: match ? { page: match.page, snippet: match.snippet } : null,
    // What kind of sensitive paper it looks like (sensitive.ts), unless someone
    // said it is not; the kinds only, never what matched.
    sensitive: sensitive?.kinds ?? []
  };
}

/** How many papers one upload may carry. */
export const MAX_DOCUMENT_UPLOAD_FILES = 50;
export { uniqueDocumentFileName };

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
  title: "COALESCE(document_items.sort_title, document_items.relative_path) COLLATE NOCASE, library_items.id",
  // Papers with a date first, newest first; the undated ones after, newest added first.
  date: "document_items.document_date IS NULL, document_items.document_date DESC, library_items.discovered_at DESC",
  size: "document_items.size DESC, library_items.id",
  // Soonest valid-until first (the expired ones lead); papers with none after.
  expires: "document_lifecycle.expires_on IS NULL, document_lifecycle.expires_on ASC, library_items.discovered_at DESC"
} as const;

const catalogSchema = z.object({
  q: z.string().trim().max(200).default(""),
  sort: z.enum(["recent", "title", "date", "size", "expires"]).default("recent"),
  limit: z.number().int().min(1).max(200).default(60),
  offset: z.number().int().min(0).default(0),
  filters: z.object({
    libraries: z.array(z.string()).max(100).default([]),
    formats: z.array(z.string()).max(10).default([]),
    years: z.array(z.string().regex(/^\d{4}$|^none$/)).max(60).default([]),
    // Category ids, or "none" for documents in no category.
    categories: z.array(z.string().max(64)).max(100).default([]),
    // Tag names; a document must wear every one of them.
    tags: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
    // Correspondents by name; a document is from any one of them.
    correspondents: z.array(z.string().trim().min(1).max(MAX_CORRESPONDENT)).max(50).default([]),
    // Active, expiring soon, expired, archived; none = the everyday view (not archived).
    status: z.array(z.enum(["active", "expiring", "expired", "archived", "scheduled"])).max(5).default([]),
    // Looks like a sensitive paper and is not kept encrypted: these kinds, or any.
    sensitive: z.array(z.enum([...SENSITIVE_KINDS, "any"])).max(SENSITIVE_KINDS.length + 1).default([]),
    // Possible duplicates: papers found as kept twice (duplicates/).
    duplicates: z.array(z.enum(["any"])).max(1).default([])
  }).default({ libraries: [], formats: [], years: [], categories: [], tags: [], correspondents: [], status: [], sensitive: [], duplicates: [] })
});

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const editSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  // The date on the paper; null clears it.
  documentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  // One of the managed categories; null takes it out of any.
  categoryId: z.string().trim().min(1).max(64).nullable().optional(),
  // The whole set of tags it should wear.
  tags: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  // Who it is from or to; null or blank says nobody.
  correspondent: z.string().max(MAX_CORRESPONDENT).nullable().optional(),
  // A free-text note; null or blank removes it.
  note: z.string().max(MAX_NOTE).nullable().optional(),
  // The date it stops being valid; null clears it (and automatic archiving with it).
  expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  // Archive it by itself once that date has passed.
  autoArchive: z.boolean().optional(),
  // An email reminder before that date (L1, "per paper"); null takes it away.
  reminder: z.object({
    leadDays: z.number().int().refine((days) => (REMINDER_LEAD_DAYS as readonly number[]).includes(days)),
    onDay: z.boolean(),
    recipients: z.array(z.object({ type: z.enum(["user", "group"]), id: z.string().min(1).max(64) })).min(1).max(MAX_REMINDER_RECIPIENTS)
  }).nullable().optional(),
  // What it is kept by (L3): forever, its category's rule, or its own. Needs the
  // right to delete, since a rule ends in deletion.
  retention: z.enum(["keep", "category", "delete"]).optional(),
  retentionFrom: z.enum(["expiry", "archive", "paper", "added", "date"]).optional(),
  retentionMonths: z.number().int().min(0).max(1200).optional(),
  retentionDays: z.number().int().min(0).max(36500).optional(),
  disposeOn: z.string().regex(DATE_ONLY).nullable().optional()
});

const categoryRuleSchema = z.object({
  rule: z.object({
    from: z.enum(["expiry", "archive", "paper", "added"]),
    months: z.number().int().min(0).max(1200),
    days: z.number().int().min(0).max(36500)
  }).nullable()
});

const categoryIconSchema = z.object({ icon: z.string().min(1).max(40).nullable() });

const keywordAddSchema = z.object({
  categoryId: z.string().min(1).max(64),
  keywords: z.array(z.string().max(MAX_KEYWORD * 2)).min(1).max(100),
  priority: z.number().int().min(0).max(100).default(20)
});
const keywordChangeSchema = z.object({
  keyword: z.string().max(MAX_KEYWORD * 2).optional(),
  priority: z.number().int().min(0).max(100).optional()
}).refine((change) => change.keyword !== undefined || change.priority !== undefined, { message: "Nothing to change." });

const archiveSchema = z.object({ archived: z.boolean() });

/** How many events a document's history shows. */
const HISTORY_LIMIT = 200;

const protectSchema = z.object({ protected: z.boolean() });
const binSettingsSchema = z.object({ days: z.number().int().min(1).max(365).optional(), autoDisposal: z.boolean().optional() });

const deleteSchema = z.object({ ids: z.array(z.string().trim().min(1).max(64)).min(1).max(200) });

const tagName = z.string().trim().min(1).max(80);
const bulkTagsSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(64)).min(1).max(200),
  add: z.array(tagName).max(50).default([]),
  remove: z.array(tagName).max(50).default([])
});
const bulkCategorySchema = z.object({
  ids: z.array(z.string().trim().min(1).max(64)).min(1).max(200),
  /** null takes the category off. */
  categoryId: z.string().trim().min(1).max(64).nullable()
});
const currentTagsSchema = z.object({ ids: z.array(z.string().trim().min(1).max(64)).min(1).max(1000) });

const moveAllSchema = z.object({ libraryId: z.string().trim().min(1).max(64) });
const moveSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(64)).min(1).max(200),
  libraryId: z.string().trim().min(1).max(64)
});

const categoryNameSchema = z.object({ name: z.string().trim().min(1).max(80) });
const correspondentKeySchema = z.object({ key: z.string().trim().min(1).max(MAX_CORRESPONDENT * 2) });
const correspondentRenameSchema = correspondentKeySchema.extend({ name: z.string().trim().min(1).max(MAX_CORRESPONDENT) });
const correspondentWordsSchema = correspondentRenameSchema.extend({ words: z.array(z.string().trim().min(1).max(MAX_MATCH_WORD)).max(MAX_MATCH_WORDS) });
const categoryOrderSchema = z.object({ ids: z.array(z.string().trim().min(1).max(64)).max(500) });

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

    // An encrypted library (docs/documents-plan.md, 2.3): the app keeps only
    // sealed files in its folder, so documents must be unlocked to make its key
    // and the folder must start empty.
    const encrypted = (request.body as { encrypted?: unknown } | null)?.encrypted === true;
    if (encrypted) {
      if (!encryptionOpen()) {
        return reply.code(409).send({ error: "Set up document encryption, or unlock documents, before making an encrypted library: Control panel › Applications › Documents › Settings.", code: "documents.locked" });
      }
      let folder: string;
      try {
        folder = validateLibrarySource(parsed.data.sourcePath);
      } catch (err) {
        if (err instanceof LibrarySourceError) return reply.code(422).send({ error: err.message });
        throw err;
      }
      const problem = encryptedFolderProblem(folder);
      if (problem) return reply.code(422).send({ error: problem, code: "documents.folder_not_empty" });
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
    if (encrypted) {
      const made = db.prepare("SELECT source_path FROM libraries WHERE id = ?").get(result.libraryId) as Pick<LibraryRow, "source_path">;
      makeLibraryEncrypted(result.libraryId, made.source_path);
      logActivity({
        event: "library.document.encrypted_created",
        actorUserId: request.user!.id,
        targetType: "library",
        targetId: result.libraryId,
        detail: "Created an encrypted document library.",
        ipAddress: request.ip
      });
    }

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
    const sealed = encryptedLibraryIds();
    const locked = documentsLocked();
    return {
      libraries: visible.map((row) => ({
        ...publicLibrary(row, user.role === "admin", libraryCapabilities(row, user.id, user.role)),
        /** Kept encrypted on disk; `locked` while documents wait for the passphrase. */
        encrypted: sealed.has(row.id),
        // Locked closes every document library, encrypted or not.
        locked
      }))
    };
  });

  app.patch("/api/library/document-libraries/:id", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const parsed = parseBody(coreLibraryUpdateSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid library details", details: parsed.error });
    }
    // An administrator has no role on a private library that was not granted
    // to them, but may change who it belongs to and who may open it — themselves
    // included. That is allowed (a library whose owner has left must not be
    // stranded) and never silent: it is written down as what it is.
    // Asked past the lock's fence: while documents are locked NOBODY has a role
    // on a document library, so asked through it, before and after would both
    // say "no" and a change made while locked would go unrecorded.
    const admin = request.user!;
    const hasRole = () => ignoringLibraryHiders(() => libraryCapabilities({ id }, admin.id, admin.role).role !== null);
    const couldOpen = hasRole();
    const result = updateLibraryRecord({ type: "document", id, data: parsed.data, userId: admin.id, ip: request.ip });
    if ("error" in result) {
      return reply.code(result.status).send({ error: result.error });
    }
    if (!couldOpen && hasRole()) {
      logActivity({
        event: "library.document.access_taken",
        actorUserId: admin.id,
        targetType: "library",
        targetId: id,
        detail: "An administrator changed a document library they could not open so that they can.",
        ipAddress: request.ip
      });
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
    // Locked, the catalogue cannot be reached to be removed with the library;
    // what would be left behind is rows nobody can see or tidy by hand.
    if (documentsLocked()) return reply.code(423).send({ error: "Unlock documents before deleting a document library.", code: "documents.locked" });
    const protectedHere = protectedInLibrary(id);
    if (protectedHere > 0) {
      return reply.code(409).send({ error: `${protectedHere} document${protectedHere === 1 ? " in this library is" : "s in this library are"} protected from deletion. Take the protection off first.`, code: "documents.protected", count: protectedHere });
    }
    const itemIds = (db.prepare("SELECT id FROM library_items WHERE library_id = ?").all(id) as Pick<LibraryItemRow, "id">[]).map((row) => row.id);
    db.transaction(() => {
      // No foreign key reaches the documents database: its rows go by hand.
      forgetDocuments(db, itemIds);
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
    const epoch = documentsLockEpoch();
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

    if (isEncryptedLibrary(library.id)) {
      // Sealed as it arrives: no plain copy of an upload touches this library's disk.
      let sealedFiles;
      try {
        sealedFiles = await receiveSealedBatch(
          request,
          { accept: DOCUMENT_EXTENSIONS, maxBytes: resolveUploadMaxBytes(policy.maxUploadMB) },
          { id: library.id, root },
          MAX_DOCUMENT_UPLOAD_FILES
        );
      } catch (err) {
        const status = err instanceof UploadError ? err.statusCode : 400;
        const code = (err as { code?: unknown }).code;
        return reply.code(status).send({ error: err instanceof Error ? err.message : "Upload failed", ...(typeof code === "string" ? { code } : {}) });
      }
      const created: string[] = [];
      if (documentsLocked() || epoch !== documentsLockEpoch()) {
        for (const file of sealedFiles) discardIncoming(file);
        const err = new DocumentsLockedError();
        return reply.code(err.statusCode).send({ error: err.message, code: err.code });
      }
      try {
        for (const file of sealedFiles) {
          const name = uniqueCatalogName(library.id, file.filename);
          const id = ingestDocumentFile(library.id, { relativePath: name, fileName: name, size: file.size, mtimeMs: Date.now() }, file.format, "upload");
          placeIncoming(root, id, file);
          created.push(id);
        }
      } catch (err) {
        for (const file of sealedFiles) discardIncoming(file);
        return reply.code(500).send({ error: err instanceof Error ? err.message : "Could not store the uploaded files." });
      }
      if (enqueueDocumentTextScans([library.id]).length > 0) void processDocumentTextQueue();
      logActivity({
        event: "library.document.uploaded",
        actorUserId: user.id,
        targetType: "library",
        targetId: library.id,
        detail: `Uploaded ${created.length} document${created.length === 1 ? "" : "s"}.`,
        ipAddress: request.ip
      });
      return reply.code(201).send({ uploaded: created.length, ids: created });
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
      if (documentsLocked() || epoch !== documentsLockEpoch()) {
        const err = new DocumentsLockedError();
        return reply.code(err.statusCode).send({ error: err.message, code: err.code });
      }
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

  // ── Categories ─────────────────────────────────────────────────────────────

  // The list, for whoever files or edits a document. Names only: how many
  // documents are in each comes with the catalogue, counted over what the asker
  // may open.
  app.get("/api/library/document-categories", { preHandler: guarded, config: { previewSafe: true } }, async () => ({
    categories: listDocumentCategories()
  }));

  // Managing the list is an administrator's.
  const categoryFailure = (err: unknown, reply: FastifyReply) => {
    if (err instanceof CategoryError) return reply.code(err.statusCode).send({ error: err.message });
    throw err;
  };
  const managed = () => {
    const rules = categoryRetention();
    return { categories: listDocumentCategoriesWithCounts().map((category) => ({ ...category, retention: rules.get(category.id) ?? null })) };
  };

  // A category's retention rule (L3). Documents follow it only when set to.
  app.put("/api/library/manage/document-categories/:id/retention", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    if (!listDocumentCategories().some((category) => category.id === id)) return reply.code(404).send({ error: "No such category." });
    const parsed = parseBody(categoryRuleSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid rule", details: parsed.error });
    try {
      setCategoryRetention(id, parsed.data.rule);
    } catch (err) {
      if (err instanceof RetentionError) return reply.code(400).send({ error: err.message });
      throw err;
    }
    logActivity({
      event: "library.document.category_retention",
      actorUserId: request.user!.id,
      detail: parsed.data.rule ? "Set a document category's retention rule." : "Removed a document category's retention rule.",
      ipAddress: request.ip
    });
    return reply.send(managed());
  });

  // What a rule would schedule, before it is saved. Locked: nothing is known.
  app.post("/api/library/manage/document-categories/:id/retention/preview", { preHandler: app.requireAdmin }, async (request, reply) => {
    if (documentsLocked()) return reply.code(423).send({ error: "Unlock documents to see what a rule would schedule.", code: "documents.locked" });
    const parsed = parseBody(categoryRuleSchema, request.body);
    if (parsed.error || !parsed.data.rule) return reply.code(400).send({ error: "Give the rule to preview." });
    return reply.send(previewCategoryRule((request.params as { id: string }).id, parsed.data.rule));
  });

  app.get("/api/library/manage/document-categories", { preHandler: app.requireAdmin }, async () => managed());

  app.post("/api/library/manage/document-categories", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(categoryNameSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid category", details: parsed.error });
    try {
      createDocumentCategory(parsed.data.name);
    } catch (err) {
      return categoryFailure(err, reply);
    }
    return reply.code(201).send(managed());
  });

  app.patch("/api/library/manage/document-categories/:id", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(categoryNameSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid category", details: parsed.error });
    try {
      renameDocumentCategory((request.params as { id: string }).id, parsed.data.name);
    } catch (err) {
      return categoryFailure(err, reply);
    }
    return reply.send(managed());
  });

  // A category's icon; null puts the default back.
  app.put("/api/library/manage/document-categories/:id/icon", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(categoryIconSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid icon", details: parsed.error });
    try {
      setDocumentCategoryIcon((request.params as { id: string }).id, parsed.data.icon);
    } catch (err) {
      return categoryFailure(err, reply);
    }
    return reply.send(managed());
  });

  app.put("/api/library/manage/document-categories/order", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(categoryOrderSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid order", details: parsed.error });
    orderDocumentCategories(parsed.data.ids);
    return reply.send(managed());
  });

  // untrustedAllow: taking a label off a list destroys no document.
  app.delete("/api/library/manage/document-categories/:id", { preHandler: app.requireAdmin, config: { untrustedAllow: true } }, async (request, reply) => {
    try {
      deleteDocumentCategory((request.params as { id: string }).id);
    } catch (err) {
      return categoryFailure(err, reply);
    }
    return reply.send(managed());
  });

  // ── Category keywords (administrators) ──────────────────────────────────────
  //
  // Words that put a document with no category into one (keywords.ts). They live
  // in the documents database, so while documents are locked there are none to
  // show or change. Words travel only in bodies; the log says how many.
  const keywordsLocked = (reply: FastifyReply) =>
    reply.code(423).send({ error: "Unlock documents to manage category keywords.", code: "documents.locked" });
  const keywordList = () => ({ keywords: listCategoryKeywords() });

  app.get("/api/library/manage/document-keywords", { preHandler: app.requireAdmin }, async (_request, reply) => {
    if (documentsLocked()) return keywordsLocked(reply);
    return reply.send(keywordList());
  });

  app.post("/api/library/manage/document-keywords", { preHandler: app.requireAdmin }, async (request, reply) => {
    if (documentsLocked()) return keywordsLocked(reply);
    const parsed = parseBody(keywordAddSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid keywords", details: parsed.error });
    try {
      const { added, taken } = addCategoryKeywords(parsed.data.categoryId, parsed.data.keywords, parsed.data.priority);
      if (added.length > 0) {
        logActivity({ event: "library.document.keywords", actorUserId: request.user!.id, detail: `Added ${added.length} document category keyword${added.length === 1 ? "" : "s"}.`, ipAddress: request.ip });
      }
      return reply.code(201).send({ ...keywordList(), added, taken });
    } catch (err) {
      if (err instanceof KeywordError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }
  });

  app.patch("/api/library/manage/document-keywords/:id", { preHandler: app.requireAdmin }, async (request, reply) => {
    if (documentsLocked()) return keywordsLocked(reply);
    const parsed = parseBody(keywordChangeSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid keyword", details: parsed.error });
    try {
      updateCategoryKeyword((request.params as { id: string }).id, parsed.data);
    } catch (err) {
      if (err instanceof KeywordError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }
    return reply.send(keywordList());
  });

  // untrustedAllow: a keyword is a filing hint; removing it touches no document.
  app.delete("/api/library/manage/document-keywords/:id", { preHandler: app.requireAdmin, config: { untrustedAllow: true } }, async (request, reply) => {
    if (documentsLocked()) return keywordsLocked(reply);
    if (!deleteCategoryKeyword((request.params as { id: string }).id)) return reply.code(404).send({ error: "No such keyword." });
    return reply.send(keywordList());
  });

  // Give every document without a category the one its words point to.
  app.post("/api/library/manage/document-keywords/apply", { preHandler: app.requireAdmin }, async (request, reply) => {
    if (documentsLocked()) return keywordsLocked(reply);
    const categorized = applyKeywordsToUncategorized();
    logActivity({ event: "library.document.keywords_applied", actorUserId: request.user!.id, detail: `Category keywords filed ${categorized} document${categorized === 1 ? "" : "s"}.`, ipAddress: request.ip });
    return reply.send({ categorized });
  });

  // Fill in the empty dates, correspondents and categories of every document from
  // what it says (filing.ts): for documents read before filing help existed, or
  // after keywords or correspondents changed. The log says how many, never what.
  app.post("/api/library/manage/documents/fill-from-text", { preHandler: app.requireAdmin }, async (request, reply) => {
    if (documentsLocked()) return reply.code(423).send({ error: "Unlock documents to fill them in from their text.", code: "documents.locked" });
    const filled = fillAllFromText();
    logActivity({
      event: "library.document.filled_from_text",
      actorUserId: request.user!.id,
      detail: `Filled in from the text: ${filled.dates} date${filled.dates === 1 ? "" : "s"}, ${filled.correspondents} correspondent${filled.correspondents === 1 ? "" : "s"}, ${filled.categories} categor${filled.categories === 1 ? "y" : "ies"}.`,
      ipAddress: request.ip
    });
    return reply.send(filled);
  });

  // ── Correspondents (administrators) ────────────────────────────────────────
  //
  // Rename, merge or remove the names documents are from, in one go. Over the
  // document libraries this administrator may edit, from here: a library they
  // cannot open is neither listed nor touched. The names are as private as the
  // documents, so they travel only in request bodies — never in an address, where
  // a proxy or server log would keep them — and the log says how many, not who.

  const correspondentLibraries = (request: FastifyRequest) => {
    const user = request.user!;
    return [...accessibleLibraryIds(user.id, user.role, "document")].filter((id) => canUserWriteLibrary({ id }, user.id, user.role));
  };
  const managedCorrespondents = (request: FastifyRequest) => ({ correspondents: correspondentsToManage(correspondentLibraries(request)) });
  // Locked, there is nothing to list or change: said, not shown as empty.
  const refuseWhileLocked = (reply: FastifyReply) => documentsLocked()
    ? reply.code(423).send({ error: "Unlock documents to manage correspondents.", code: "documents.locked" })
    : null;

  app.get("/api/library/manage/document-correspondents", { preHandler: app.requireAdmin }, async (request, reply) => {
    return refuseWhileLocked(reply) ?? reply.header("Cache-Control", "private, no-store").send(managedCorrespondents(request));
  });

  app.post("/api/library/manage/document-correspondents/rename", { preHandler: app.requireAdmin }, async (request, reply) => {
    if (refuseWhileLocked(reply)) return reply;
    const parsed = parseBody(correspondentRenameSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Give the correspondent and its new name.", details: parsed.error });
    if (!cleanCorrespondent(parsed.data.name)) return reply.code(400).send({ error: "A correspondent needs a name." });
    const changed = renameCorrespondent(parsed.data.key, parsed.data.name, correspondentLibraries(request));
    if (changed === 0) return reply.code(404).send({ error: "No document you can edit has that correspondent." });
    logActivity({
      event: "library.document.correspondent_renamed",
      actorUserId: request.user!.id,
      detail: `Renamed a correspondent on ${changed} document${changed === 1 ? "" : "s"}.`,
      ipAddress: request.ip
    });
    return reply.header("Cache-Control", "private, no-store").send(managedCorrespondents(request));
  });

  // untrustedAllow: taking a name off documents destroys no document.
  app.post("/api/library/manage/document-correspondents/remove", { preHandler: app.requireAdmin, config: { untrustedAllow: true } }, async (request, reply) => {
    if (refuseWhileLocked(reply)) return reply;
    const parsed = parseBody(correspondentKeySchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Say which correspondent.", details: parsed.error });
    const removed = removeCorrespondent(parsed.data.key, correspondentLibraries(request));
    if (removed === 0) return reply.code(404).send({ error: "No document you can edit has that correspondent." });
    logActivity({
      event: "library.document.correspondent_removed",
      actorUserId: request.user!.id,
      detail: `Took a correspondent off ${removed} document${removed === 1 ? "" : "s"}.`,
      ipAddress: request.ip
    });
    return reply.header("Cache-Control", "private, no-store").send(managedCorrespondents(request));
  });

  // Match words: other spellings that mean this correspondent (filing.ts). Like
  // its name, they are kept in the documents database and logged only by count.
  app.post("/api/library/manage/document-correspondents/words", { preHandler: app.requireAdmin }, async (request, reply) => {
    if (refuseWhileLocked(reply)) return reply;
    const parsed = parseBody(correspondentWordsSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Give the correspondent and its match words.", details: parsed.error });
    const managed = correspondentsToManage(correspondentLibraries(request)).find((entry) => entry.key === parsed.data.key);
    if (!managed) return reply.code(404).send({ error: "No document you can edit has that correspondent." });
    const result = setCorrespondentWords(managed.key, managed.name, parsed.data.words);
    logActivity({
      event: "library.document.correspondent_words_set",
      actorUserId: request.user!.id,
      detail: `Set ${result.words.length} match word${result.words.length === 1 ? "" : "s"} for a correspondent.`,
      ipAddress: request.ip
    });
    return reply.header("Cache-Control", "private, no-store").send({ ...managedCorrespondents(request), taken: result.taken });
  });

  // ── The list ───────────────────────────────────────────────────────────────

  app.post("/api/library/documents/catalog", { preHandler: guarded, config: { previewSafe: true } }, async (request, reply) => {
    const parsed = parseBody(catalogSchema, request.body ?? {});
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid catalog query", details: parsed.error });
    }
    const user = request.user!;
    const query = parsed.data;
    const filters = query.filters ?? { libraries: [], formats: [], years: [], categories: [], tags: [], correspondents: [], status: [], sensitive: [], duplicates: [] };
    // Papers found as kept twice, of those this person can see (duplicates/store.ts).
    let copies: string[] | null = null;
    const keptTwice = () => (copies ??= duplicateIdsFor(allowed));
    const allowed = [...accessibleLibraryIds(user.id, user.role, "document")];
    // Encrypted libraries wait for the passphrase and are absent from everything
    // below. Said only inside the house, where a document library answers at all.
    const locked = anyLibraryLocked() && networkClass(request as { ip: string; headers: Record<string, unknown> }) !== "internet";
    // From outside, a home-only library is simply absent. Whoever would have one at
    // home is told so, where "no documents yet" would be untrue (R2). Only ids are
    // compared here; nothing of a library's content is read.
    const outside = networkClass(request as { ip: string; headers: Record<string, unknown> }) === "internet"
      && [...ignoringLibraryHiders(() => ignoringNetworkRule(() => accessibleLibraryIds(user.id, user.role, "document")))]
        .some((id) => !allowed.includes(id));

    // Facets describe everything the person can open, whatever is filtered now.
    const inAllowed = allowed.map(() => "?").join(", ");
    const now = new Date();
    // Sent to the bin by a rule within 30 days (or due now): worked out, not stored.
    let scheduled: Map<string, string> | null = null;
    const scheduledSoon = () => (scheduled ??= scheduledDisposals(allowed, addPeriod(today(now), 0, 30)));
    const facets = allowed.length === 0 ? { libraries: [], formats: [], years: [], categories: [], tags: [], correspondents: [], status: [], sensitive: [], sensitiveTotal: 0, duplicates: [] } : {
      // Papers that may be kept twice: one facet, "any", when there are some.
      duplicates: keptTwice().length > 0 ? [{ id: "any" as const, count: keptTwice().length }] : [],
      // How many are in each status, archived included: the one facet that counts them.
      status: [...DOCUMENT_STATUSES.map((id) => {
        const condition = statusCondition(id, now);
        return {
          id,
          count: (db.prepare(`SELECT COUNT(*) AS n ${DOCUMENT_FROM} WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed}) AND ${condition.sql}`)
            .get(...allowed, ...condition.params) as { n: number }).n
        };
      }), { id: "scheduled" as const, count: scheduledSoon().size }],
      // Papers that look sensitive and are NOT kept encrypted, by kind: what a
      // move would protect. Only kinds with any; none while the check is off.
      sensitive: !sensitiveCheckOn() ? [] : SENSITIVE_KINDS.map((id) => {
        const condition = sensitiveCondition([id]);
        return {
          id,
          count: (db.prepare(`SELECT COUNT(*) AS n ${DOCUMENT_FROM} WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed}) AND ${NOT_ARCHIVED} AND document_library_keys.library_id IS NULL AND ${condition.sql}`)
            .get(...allowed, ...condition.params) as { n: number }).n
        };
      }).filter((facet) => facet.count > 0),
      // …and how many papers that is: a paper of two kinds counts once (the
      // kinds above, added up, counted it twice).
      sensitiveTotal: !sensitiveCheckOn() ? 0 : (() => {
        const condition = sensitiveCondition([]);
        return (db.prepare(`SELECT COUNT(*) AS n ${DOCUMENT_FROM} WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed}) AND ${NOT_ARCHIVED} AND document_library_keys.library_id IS NULL AND ${condition.sql}`)
          .get(...allowed, ...condition.params) as { n: number }).n;
      })(),
      // Every category there is, in the list's order, with how many of this
      // person's documents are in each; "none" last when any are in none.
      categories: [
        ...(db.prepare(`
          SELECT document_categories.id AS id, document_categories.name AS name,
            (SELECT icon FROM document_category_icons WHERE document_category_icons.category_id = document_categories.id) AS icon,
            (SELECT COUNT(*) FROM document_item_category
              JOIN library_items ON library_items.id = document_item_category.item_id AND library_items.deleted_at IS NULL
              JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
              WHERE document_item_category.category_id = document_categories.id AND library_items.library_id IN (${inAllowed}) AND ${NOT_ARCHIVED}) AS count
          FROM document_categories ORDER BY document_categories.sort_order, document_categories.name COLLATE NOCASE
        `).all(...allowed) as { id: string; name: string; icon: string | null; count: number }[]),
        ...((db.prepare(`
          SELECT COUNT(*) AS count ${DOCUMENT_FROM}
          WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed}) AND document_lifecycle.archived_at IS NULL AND document_item_category.item_id IS NULL
        `).get(...allowed) as { count: number }).count > 0 ? [{
          id: "none", name: "",
          count: (db.prepare(`
            SELECT COUNT(*) AS count ${DOCUMENT_FROM}
            WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed}) AND document_lifecycle.archived_at IS NULL AND document_item_category.item_id IS NULL
          `).get(...allowed) as { count: number }).count
        }] : [])
      ],
      tags: documentTagCounts(allowed).map((tag) => ({ name: tag.name, count: tag.count })),
      correspondents: documentCorrespondentCounts(allowed).map((correspondent) => ({ name: correspondent.name, count: correspondent.count })),
      libraries: db.prepare(`
        SELECT libraries.id, libraries.name, COUNT(*) AS count ${DOCUMENT_FROM}
        WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed}) AND document_lifecycle.archived_at IS NULL
        GROUP BY libraries.id ORDER BY libraries.name COLLATE NOCASE
      `).all(...allowed) as { id: string; name: string; count: number }[],
      formats: db.prepare(`
        SELECT document_items.format AS id, COUNT(*) AS count ${DOCUMENT_FROM}
        WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed}) AND document_lifecycle.archived_at IS NULL
        GROUP BY document_items.format ORDER BY count DESC, document_items.format
      `).all(...allowed) as { id: string; count: number }[],
      years: (db.prepare(`
        SELECT COALESCE(substr(document_items.document_date, 1, 4), 'none') AS year, COUNT(*) AS count ${DOCUMENT_FROM}
        WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${inAllowed}) AND document_lifecycle.archived_at IS NULL
        GROUP BY year ORDER BY (year = 'none'), year DESC
      `).all(...allowed) as { year: string; count: number }[]).map((row) => ({ id: row.year, count: row.count }))
    };

    // A library filter can only narrow what the person may open, never widen it.
    const wanted = (filters.libraries ?? []).length > 0 ? allowed.filter((id) => filters.libraries!.includes(id)) : allowed;
    if (wanted.length === 0) {
      return reply.send({ documents: [], total: 0, facets, locked, outside, keepOffline: offlineCopiesOn() });
    }
    const wantedCategories = filters.categories ?? [];
    const wantedTags = [...new Set((filters.tags ?? []).map(normalizeText).filter(Boolean))];
    const wantedCorrespondents = [...new Set((filters.correspondents ?? []).map(normalizeText).filter(Boolean))];

    const where = [`library_items.deleted_at IS NULL`, `library_items.library_id IN (${wanted.map(() => "?").join(", ")})`];
    const params: unknown[] = [...wanted];
    // A search looks at titles and file names, and at what the documents SAY —
    // only in the libraries this person may open from here.
    const inText = query.q ? searchDocumentText(query.q, wanted) : new Map<string, TextMatch>();
    if (query.q) {
      const ids = [...inText.keys()];
      where.push(`(document_items.title LIKE ? ESCAPE '\\' OR document_items.relative_path LIKE ? ESCAPE '\\'${ids.length > 0 ? ` OR library_items.id IN (${ids.map(() => "?").join(", ")})` : ""})`);
      params.push(likePattern(query.q), likePattern(query.q), ...ids);
      // …and at who it is from, and at what someone noted on it.
      const last = where.length - 1;
      where[last] = `(${where[last]} OR document_item_correspondent.name LIKE ? ESCAPE char(92)
        OR EXISTS (SELECT 1 FROM document_notes WHERE document_notes.item_id = library_items.id AND document_notes.body LIKE ? ESCAPE char(92)))`;
      params.push(likePattern(query.q), likePattern(query.q));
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

    if (wantedCategories.length > 0) {
      const ids = wantedCategories.filter((id) => id !== "none");
      const parts: string[] = [];
      if (ids.length > 0) {
        parts.push(`document_item_category.category_id IN (${ids.map(() => "?").join(", ")})`);
        params.push(...ids);
      }
      if (wantedCategories.includes("none")) parts.push("document_item_category.item_id IS NULL");
      where.push(`(${parts.join(" OR ")})`);
    }
    for (const key of wantedTags) {
      where.push("EXISTS (SELECT 1 FROM document_tags WHERE document_tags.item_id = library_items.id AND document_tags.key = ?)");
      params.push(key);
    }

    const statuses = filters.status ?? [];
    if (statuses.length === 0) {
      where.push("document_lifecycle.archived_at IS NULL");
    } else {
      const parts = statuses.map((status) => status === "scheduled"
        ? { sql: `library_items.id IN (${[...scheduledSoon().keys()].map(() => "?").join(", ") || "''"})`, params: [...scheduledSoon().keys()] }
        : statusCondition(status, now));
      where.push(`(${parts.map((part) => part.sql).join(" OR ")})`);
      params.push(...parts.flatMap((part) => part.params));
    }
    const sensitive = filters.sensitive ?? [];
    if (sensitive.length > 0) {
      const condition = sensitiveCondition(sensitive.includes("any") ? [] : sensitive);
      where.push("document_library_keys.library_id IS NULL", sensitiveCheckOn() ? condition.sql : "0");
      params.push(...condition.params);
    }
    if ((filters.duplicates ?? []).length > 0) {
      const ids = keptTwice();
      where.push(ids.length > 0 ? `library_items.id IN (${ids.map(() => "?").join(", ")})` : "0");
      params.push(...ids);
    }
    if (wantedCorrespondents.length > 0) {
      where.push(`document_item_correspondent.key IN (${wantedCorrespondents.map(() => "?").join(", ")})`);
      params.push(...wantedCorrespondents);
    }

    const whereSql = where.join(" AND ");
    const total = (db.prepare(`SELECT COUNT(*) AS n ${DOCUMENT_FROM} WHERE ${whereSql}`).get(...params) as { n: number }).n;
    const rows = db.prepare(`
      SELECT ${DOCUMENT_COLUMNS} ${DOCUMENT_FROM}
      WHERE ${whereSql}
      ORDER BY ${SORTS[query.sort ?? "recent"]}
      LIMIT ? OFFSET ?
    `).all(...params, query.limit ?? 60, query.offset ?? 0) as DocumentRow[];

    const tagsOf = documentTagsByIds(rows.map((row) => row.id));
    const sensitiveOf = sensitiveByIds(rows.map((row) => row.id));
    return reply.send({
      documents: rows.map((row) => publicDocument(row, inText.get(row.id), tagsOf.get(row.id) ?? [], sensitiveOf.get(row.id))),
      total,
      facets,
      // What needs looking at, of what this person may open: worked out now, never stored.
      due: documentsDue(allowed, now),
      // How many of this person's deletable documents wait in the recycle bin.
      binned: binCount(allowed.filter((id) => libraryCapabilities({ id }, user.id, user.role).canDelete)),
      locked,
      outside,
      // Whether a category, tag or selection may be kept on a device (O3).
      keepOffline: offlineCopiesOn()
    });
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

  /** Whether the text reader has read it: "read", "failed", or "waiting". */
  const textState = (id: string): "read" | "failed" | "waiting" => {
    const state = db.prepare(`SELECT status FROM item_model_scans WHERE item_id = ? AND pass = '${OCR_PASS}'`).get(id) as { status: "ok" | "failed" } | undefined;
    return state?.status === "ok" ? "read" : state?.status === "failed" ? "failed" : "waiting";
  };

  /** One document as its own page shows it: everything known, and what this
   *  person may do with it. */
  function documentDetail(request: FastifyRequest, row: DocumentRow) {
    const user = request.user!;
    const caps = libraryCapabilities({ id: row.library_id }, user.id, user.role);
    return {
      ...publicDocument(row, undefined, documentTags(row.id), sensitiveByIds([row.id]).get(row.id)),
      // "Not sensitive": whoever may edit it (owner, 2026-12-12).
      canDismissSensitive: caps.canEdit,
      // Keep a copy on this device (docs/offline-documents-plan.md): a download.
      canKeepOffline: caps.canDownload && offlineCopiesOn(),
      note: documentNote(row.id),
      textState: textState(row.id),
      // Details the app filled in from the text and no one has saved since.
      autoFilled: autoFilledFields(row.id),
      canEdit: caps.canEdit,
      canDownload: caps.canDownload,
      canMove: caps.canDelete,
      canDelete: caps.canDelete,
      // Protected from deletion; whoever may delete may change that.
      protected: isProtected(row.id),
      canProtect: caps.canDelete,
      // What it is kept by and, worked out now, when a rule sends it to the bin.
      retention: retentionPlan(row.id),
      // The email reminder set on it, with names, for those who may see who gets
      // it: whoever may edit it. Whether one would go out at all, beside it.
      reminder: caps.canEdit ? reminderView(row.id) : null,
      reminderDelivery: caps.canEdit ? reminderDelivery() : null,
      // Who opened it is the household's record, kept for administrators.
      canSeeHistory: user.role === "admin",
      // The same paper kept elsewhere too, of what this person can open.
      copies: copiesNamed(copiesOf(row.id, accessibleLibraryIds(user.id, user.role, "document")))
    };
  }

  /** Copies by name and library, in the order given. */
  function copiesNamed(copies: { id: string; level: DuplicateLevel }[]) {
    if (copies.length === 0) return [];
    const rows = db.prepare(`
      SELECT library_items.id AS id, COALESCE(document_items.title, document_items.relative_path) AS title, libraries.name AS libraryName
      FROM library_items JOIN document_items ON document_items.item_id = library_items.id JOIN libraries ON libraries.id = library_items.library_id
      WHERE library_items.id IN (${copies.map(() => "?").join(", ")})
    `).all(...copies.map((copy) => copy.id)) as { id: string; title: string; libraryName: string }[];
    const byId = new Map(rows.map((row) => [row.id, row]));
    return copies.flatMap((copy) => {
      const row = byId.get(copy.id);
      return row ? [{ id: row.id, title: row.title, libraryName: row.libraryName, level: copy.level }] : [];
    });
  }

  function reminderView(itemId: string) {
    const reminder = documentReminder(itemId);
    return reminder ? { ...reminder, recipients: namedRecipients(reminder.recipients) } : null;
  }

  // Who a reminder on this document may be for: the people who can open it, and
  // the groups with one of them. For whoever may edit it.
  app.get("/api/library/documents/:id/reminder-people", { preHandler: guarded }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const user = request.user!;
    if (!canUserWriteLibrary({ id: row.library_id }, user.id, user.role)) {
      return reply.code(403).send({ error: "You can't edit documents in this library." });
    }
    return reply.send(reminderCandidates(row.library_id));
  });

  app.get("/api/library/documents/:id", { preHandler: guarded, config: { previewSafe: true } }, async (request, reply) => {
    const row = readableDocument(request, (request.params as { id: string }).id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    return reply.send({ document: documentDetail(request, row) });
  });

  // "Not sensitive": the document's findings are not shown again, until a newer
  // detector finds a kind it had not. Anyone who may edit it (owner, 2026-12-12).
  app.post("/api/library/documents/:id/not-sensitive", { preHandler: guarded }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const user = request.user!;
    if (!canUserWriteLibrary({ id: row.library_id }, user.id, user.role)) {
      return reply.code(403).send({ error: "You can't edit documents in this library." });
    }
    const dismissed = dismissSensitive(id, user.id);
    // That someone said so; never what kind it looked like.
    if (dismissed) {
      logActivity({ event: "library.document.not_sensitive", actorUserId: user.id, targetType: "document", targetId: id, detail: "Marked a document as not sensitive.", ipAddress: request.ip });
    }
    return reply.send({ document: documentDetail(request, row) });
  });

  // Whether documents are checked for sensitive papers: Applications › Documents › Overview.
  app.get("/api/library/document-sensitive/settings", { preHandler: app.requireAdmin }, async () => ({ on: sensitiveCheckOn() }));
  app.put("/api/library/document-sensitive/settings", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(z.object({ on: z.boolean() }), request.body);
    if (parsed.error) return reply.code(400).send({ error: "Say on or off.", details: parsed.error });
    const wasOn = sensitiveCheckOn();
    setSensitiveCheck(parsed.data.on, request.user!.id);
    // Turned on: what was read while it was off is looked at now, not next week.
    if (parsed.data.on && !wasOn) setImmediate(() => { try { checkPendingDocuments(); } catch (err) { request.log.warn({ err }, "Checking documents for sensitive papers failed"); } });
    logActivity({ event: "library.document.sensitive_settings", actorUserId: request.user!.id, targetType: "settings", targetId: "documents.sensitive", detail: `Turned ${parsed.data.on ? "on" : "off"} the check for sensitive papers.`, ipAddress: request.ip });
    return reply.send({ on: sensitiveCheckOn() });
  });

  // The household's own phrases that name a paper, beside the built-in titles.
  app.get("/api/library/document-sensitive/phrases", { preHandler: app.requireAdmin }, async () => ({ phrases: paperPhrases(), builtIn: builtInPaperTitles() }));
  app.put("/api/library/document-sensitive/phrases", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(z.object({
      phrases: z.array(z.object({ paper: z.enum(SENSITIVE_PAPERS), phrase: z.string().trim().min(3).max(MAX_PHRASE) })).max(MAX_PHRASES)
    }), request.body);
    if (parsed.error) return reply.code(400).send({ error: "A phrase needs 3 to 80 characters and a paper.", details: parsed.error });
    const before = JSON.stringify(paperPhrases());
    const phrases = savePaperPhrases(parsed.data.phrases, request.user!.id);
    if (JSON.stringify(phrases) !== before) {
      // Every document is looked at again with the new phrases, now rather than next week.
      db.prepare("UPDATE document_sensitive_checked SET version = 0").run();
      if (sensitiveCheckOn()) setImmediate(() => { try { checkPendingDocuments(); } catch (err) { request.log.warn({ err }, "Checking documents for sensitive papers failed"); } });
      logActivity({ event: "library.document.sensitive_phrases", actorUserId: request.user!.id, targetType: "settings", targetId: "documents.sensitive_phrases", detail: `Set ${phrases.length} phrase${phrases.length === 1 ? "" : "s"} that name a sensitive paper.`, ipAddress: request.ip });
    }
    return reply.send({ phrases, builtIn: builtInPaperTitles() });
  });

  // What has happened to one document: who opened, downloaded, edited, moved it
  // or had it read again, newest first. Administrators only.
  app.get("/api/library/documents/:id/history", { preHandler: guarded }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row || request.user!.role !== "admin") return reply.code(404).send({ error: "Document not found" });
    const events = db.prepare(`
      SELECT activity_logs.event AS event, activity_logs.created_at AS at, activity_logs.detail AS detail,
        activity_logs.actor_user_id AS actor, users.display_name AS name, users.email AS email
      FROM activity_logs
      LEFT JOIN users ON users.id = activity_logs.actor_user_id
      WHERE activity_logs.target_type = 'document' AND activity_logs.target_id = ?
      ORDER BY activity_logs.created_at DESC
      LIMIT ?
    `).all(id, HISTORY_LIMIT + 1) as { event: string; at: string; detail: string; actor: string | null; name: string | null; email: string | null }[];
    return reply.header("Cache-Control", "private, no-store").send({
      events: events.slice(0, HISTORY_LIMIT).map((event) => ({
        event: event.event.replace(/^library\.document\./, ""),
        at: event.at,
        who: event.name ?? event.email ?? null,
        // An open or download from outside the home network says so in its detail.
        outside: /\(outside\)/.test(event.detail),
        // Done by the app itself (the lifecycle run), not by a person.
        automatic: event.actor === null && event.event === "library.document.archived"
      })),
      more: events.length > HISTORY_LIMIT,
      addedAt: row.discovered_at,
      source: row.source
    });
  });

  // What the document's own words suggest for its date, correspondent and
  // category (filing.ts), worked out now and never stored. For whoever may edit.
  app.get("/api/library/documents/:id/suggestions", { preHandler: guarded }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const user = request.user!;
    if (!canUserWriteLibrary({ id: row.library_id }, user.id, user.role)) {
      return reply.code(403).send({ error: "You can't edit documents in this library." });
    }
    return reply.header("Cache-Control", "private, no-store").send(documentSuggestions(id));
  });

  // Read this one document again, as if it had never been read: after a poor
  // scan was replaced, say. For whoever may edit it.
  app.post("/api/library/documents/:id/read-text", { preHandler: guarded }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const user = request.user!;
    if (!canUserWriteLibrary({ id: row.library_id }, user.id, user.role)) {
      return reply.code(403).send({ error: "You can't edit documents in this library." });
    }
    db.prepare(`DELETE FROM item_model_scans WHERE pass = '${OCR_PASS}' AND item_id = ?`).run(id);
    enqueueDocumentTextScans([row.library_id]);
    void processDocumentTextQueue();
    logActivity({
      event: "library.document.read_again",
      actorUserId: user.id,
      targetType: "document",
      targetId: id,
      detail: "Queued reading a document again.",
      ipAddress: request.ip
    });
    return reply.send({ document: documentDetail(request, row) });
  });

  // Delete documents for good, files included (remove.ts). Needs the right to
  // delete in each document's library; a deletion-protection policy that keeps
  // deleting to trusted networks applies as it does everywhere.
  app.post("/api/library/documents/delete", { preHandler: guarded, config: { destructive: true } }, async (request, reply) => {
    const parsed = parseBody(deleteSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose documents to delete.", details: parsed.error });
    const user = request.user!;
    let binned = 0;
    let forbidden = 0;
    let protectedCount = 0;
    let failed = 0;
    let problem: string | null = null;
    for (const id of [...new Set(parsed.data.ids)]) {
      const row = readableDocument(request, id);
      if (!row) { failed += 1; continue; }
      if (!libraryCapabilities({ id: row.library_id }, user.id, user.role).canDelete) { forbidden += 1; continue; }
      try {
        binDocument(id, user.id, "manual");
      } catch (err) {
        if (!(err instanceof BinError)) throw err;
        if (err.code === "document.protected") protectedCount += 1;
        else { failed += 1; problem ??= err.message; }
        continue;
      }
      binned += 1;
      // That one went to the bin; never what it was called.
      logActivity({
        event: "library.document.binned",
        actorUserId: user.id,
        targetType: "document",
        targetId: id,
        detail: "Moved a document to the recycle bin.",
        ipAddress: request.ip
      });
    }
    return reply.send({ binned, forbidden, protected: protectedCount, failed, days: binDays(), ...(problem ? { problem } : {}) });
  });

  // ── The recycle bin ─────────────────────────────────────────────────────────

  /** The document libraries whose bin this person may see: those they may delete in. */
  const binLibraries = (request: FastifyRequest) => {
    const user = request.user!;
    return [...accessibleLibraryIds(user.id, user.role, "document")].filter((id) => libraryCapabilities({ id }, user.id, user.role).canDelete);
  };
  /** A binned document, if this person may restore or purge it from here. */
  const binnedFor = (request: FastifyRequest, id: string) => binnedDocuments(binLibraries(request)).find((entry) => entry.id === id) ?? null;

  app.get("/api/library/documents/bin", { preHandler: guarded }, async (request, reply) => {
    return reply.header("Cache-Control", "private, no-store").send({ documents: binnedDocuments(binLibraries(request)), days: binDays() });
  });

  app.post("/api/library/documents/bin/restore", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(deleteSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose documents to restore.", details: parsed.error });
    let restored = 0;
    let failed = 0;
    let problem: string | null = null;
    for (const id of [...new Set(parsed.data.ids)]) {
      if (!binnedFor(request, id)) { failed += 1; continue; }
      try {
        restoreDocument(id);
      } catch (err) {
        if (!(err instanceof BinError)) throw err;
        failed += 1;
        problem ??= err.message;
        continue;
      }
      restored += 1;
      logActivity({ event: "library.document.restored", actorUserId: request.user!.id, targetType: "document", targetId: id, detail: "Restored a document from the recycle bin.", ipAddress: request.ip });
    }
    return reply.send({ restored, failed, ...(problem ? { problem } : {}) });
  });

  // For good, file and all: what Delete did before there was a bin.
  app.post("/api/library/documents/bin/purge", { preHandler: guarded, config: { destructive: true } }, async (request, reply) => {
    const parsed = parseBody(deleteSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose documents to delete.", details: parsed.error });
    let deleted = 0;
    let failed = 0;
    let problem: string | null = null;
    for (const id of [...new Set(parsed.data.ids)]) {
      const entry = binnedFor(request, id);
      if (!entry) { failed += 1; continue; }
      try {
        if (!purgeDocument(id)) { failed += 1; continue; }
      } catch (err) {
        if (!(err instanceof RemoveError)) throw err;
        failed += 1;
        problem ??= err.message;
        continue;
      }
      deleted += 1;
      logActivity({
        event: "library.document.deleted_document",
        actorUserId: request.user!.id,
        targetType: "library",
        targetId: entry.libraryId,
        detail: "Deleted a document from the recycle bin for good.",
        ipAddress: request.ip
      });
    }
    return reply.send({ deleted, failed, ...(problem ? { problem } : {}) });
  });

  // How long the bin keeps a document (administrators).
  app.get("/api/library/document-bin/settings", { preHandler: app.requireAdmin }, async () => ({ days: binDays(), choices: BIN_DAY_CHOICES, autoDisposal: autoDisposalOn() }));
  app.put("/api/library/document-bin/settings", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(binSettingsSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose how many days.", details: parsed.error });
    if (parsed.data.days !== undefined) {
      setBinDays(parsed.data.days, request.user!.id);
      logActivity({ event: "library.document.bin_settings", actorUserId: request.user!.id, detail: `The recycle bin keeps documents ${parsed.data.days} days.`, ipAddress: request.ip });
    }
    if (parsed.data.autoDisposal !== undefined && parsed.data.autoDisposal !== autoDisposalOn()) {
      setAutoDisposal(parsed.data.autoDisposal, request.user!.id);
      logActivity({ event: "library.document.auto_disposal", actorUserId: request.user!.id, detail: `Automatic deletion by retention rules turned ${parsed.data.autoDisposal ? "on" : "off"}.`, ipAddress: request.ip });
    }
    return reply.send({ days: binDays(), choices: BIN_DAY_CHOICES, autoDisposal: autoDisposalOn() });
  });

  // Protect a document from deletion, or take the protection off. For whoever
  // may delete in its library: protection is a promise about deleting.
  app.post("/api/library/documents/:id/protect", { preHandler: guarded }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const user = request.user!;
    if (!libraryCapabilities({ id: row.library_id }, user.id, user.role).canDelete) {
      return reply.code(403).send({ error: "You may not delete documents in this library, so you may not protect them either." });
    }
    const parsed = parseBody(protectSchema, request.body ?? {});
    if (parsed.error) return reply.code(400).send({ error: "Say whether to protect it.", details: parsed.error });
    if (isProtected(id) !== parsed.data.protected) {
      setDocumentProtected(id, parsed.data.protected, user.id);
      logActivity({
        event: parsed.data.protected ? "library.document.protected" : "library.document.unprotected",
        actorUserId: user.id,
        targetType: "document",
        targetId: id,
        detail: parsed.data.protected ? "Protected a document from deletion." : "Took a document's deletion protection off.",
        ipAddress: request.ip
      });
    }
    return reply.send({ document: documentDetail(request, readableDocument(request, id)!) });
  });

  // Move documents to another library: into an encrypted one to protect a paper
  // that already exists, or any other way round (move.ts). Taking a document out
  // of a library needs the right to delete there; putting it into one needs the
  // right to add. Both libraries must be open to the asker from here, so a
  // locked library can be neither end.
  // The tags a selection of documents wears, and on how many of them: what the
  // bulk tag editor opens on. Only documents this person may open are counted.
  app.post("/api/library/documents/tags/current", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(currentTagsSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid selection", details: parsed.error });
    const visible = [...new Set(parsed.data.ids)].filter((id) => readableDocument(request, id) !== null);
    return reply.header("Cache-Control", "private, no-store").send(documentTagCountsFor(visible));
  });

  // Add tags to, or take them off, several documents at once. Nothing else about a
  // document's tags changes. Documents this person may not edit are counted, not
  // touched; the log says how many, never which tags.
  app.post("/api/library/documents/tags", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(bulkTagsSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose documents and tags.", details: parsed.error });
    const { add, remove } = parsed.data;
    if (add.length === 0 && remove.length === 0) return reply.code(400).send({ error: "Choose tags to add or remove." });
    const user = request.user!;
    let changed = 0;
    let forbidden = 0;
    let failed = 0;
    db.transaction(() => {
      for (const id of [...new Set(parsed.data.ids)]) {
        const row = readableDocument(request, id);
        if (!row) { failed += 1; continue; }
        if (!canUserWriteLibrary({ id: row.library_id }, user.id, user.role)) { forbidden += 1; continue; }
        // Removed first: a tag both taken off and put on ends up on.
        const removed = removeDocumentTags(id, remove);
        const added = addDocumentTags(id, add);
        if (removed || added) {
          changed += 1;
          db.prepare("UPDATE library_items SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(id);
        }
      }
    })();
    if (changed > 0) {
      logActivity({
        event: "library.document.tags_changed",
        actorUserId: user.id,
        detail: `Changed the tags of ${changed} document${changed === 1 ? "" : "s"}.`,
        ipAddress: request.ip
      });
    }
    return reply.send({ changed, forbidden, failed });
  });

  // Put several documents in one category at once, or take theirs off (null). As
  // with tags, documents this person may not edit are counted, not touched; a
  // category chosen by a person is no longer the app's guess. The log says how
  // many, never which category.
  app.post("/api/library/documents/category", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(bulkCategorySchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose documents and a category.", details: parsed.error });
    const { categoryId } = parsed.data;
    if (categoryId !== null && !listDocumentCategories().some((category) => category.id === categoryId)) {
      return reply.code(400).send({ error: "That category no longer exists." });
    }
    const user = request.user!;
    let changed = 0;
    let forbidden = 0;
    let failed = 0;
    const current = db.prepare("SELECT category_id FROM document_item_category WHERE item_id = ?");
    db.transaction(() => {
      for (const id of [...new Set(parsed.data.ids)]) {
        const row = readableDocument(request, id);
        if (!row) { failed += 1; continue; }
        if (!canUserWriteLibrary({ id: row.library_id }, user.id, user.role)) { forbidden += 1; continue; }
        const had = (current.get(id) as { category_id: string } | undefined)?.category_id ?? null;
        clearAutoFilled(id, ["category"]);
        if (had === categoryId) continue;
        setDocumentCategory(id, categoryId);
        changed += 1;
        db.prepare("UPDATE library_items SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(id);
      }
    })();
    if (changed > 0) {
      logActivity({
        event: "library.document.category_changed",
        actorUserId: user.id,
        detail: `${categoryId ? "Put" : "Took the category off"} ${changed} document${changed === 1 ? "" : "s"}${categoryId ? " in a category" : ""}.`,
        ipAddress: request.ip
      });
    }
    return reply.send({ changed, forbidden, failed });
  });

  // Every document of a library into another, as a background task
  // (move-library.ts): the same rights as moving them one by one — delete where
  // they are, add where they go — over libraries this administrator can open.
  app.post("/api/library/document-libraries/:id/move-all", { preHandler: app.requireAdmin }, async (request, reply) => {
    const fromId = (request.params as { id: string }).id;
    const parsed = parseBody(moveAllSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose the library to move them into.", details: parsed.error });
    if (documentsLocked()) return reply.code(423).send({ error: "Unlock documents before moving them.", code: "documents.locked" });
    const user = request.user!;
    const from = getAccessibleLibrary(fromId, user.id, user.role, "document");
    const to = getAccessibleLibrary(parsed.data.libraryId, user.id, user.role, "document")
      ? db.prepare("SELECT id, policy_json FROM libraries WHERE id = ? AND type = 'document'").get(parsed.data.libraryId) as Pick<LibraryRow, "id" | "policy_json"> | undefined
      : undefined;
    if (!from || !to) return reply.code(404).send({ error: "Document library not found, or not one you can open." });
    if (from.id === to.id) return reply.code(400).send({ error: "Choose another library to move them into." });
    if (!libraryCapabilities({ id: from.id }, user.id, user.role).canDelete) {
      return reply.code(403).send({ error: "You can't take documents out of this library." });
    }
    if (!can(user, { objectType: "library", objectId: to.id, policy: parsePolicy(to.policy_json) }, "upload")) {
      return reply.code(403).send({ error: "You can't add documents to that library." });
    }
    if (pendingLibraryMove(from.id) || pendingLibraryMove(to.id)) {
      return reply.code(409).send({ error: "One of these libraries is already being moved. Wait for that to finish." });
    }
    const jobId = enqueueLibraryMove(from.id, to.id, user.id);
    void processLibraryMoveQueue();
    return reply.code(202).send({ job: { id: jobId, type: MOVE_DOCUMENT_LIBRARY_JOB } });
  });

  app.post("/api/library/documents/move", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(moveSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose documents and a library.", details: parsed.error });
    const user = request.user!;
    const target = getAccessibleLibrary(parsed.data.libraryId, user.id, user.role, "document")
      ? db.prepare("SELECT id, source_path, policy_json FROM libraries WHERE id = ? AND type = 'document'").get(parsed.data.libraryId) as Pick<LibraryRow, "id" | "source_path" | "policy_json"> | undefined
      : undefined;
    if (!target) return reply.code(404).send({ error: "Document library not found" });
    if (!can(user, { objectType: "library", objectId: target.id, policy: parsePolicy(target.policy_json) }, "upload")) {
      return reply.code(403).send({ error: "You can't add documents to that library." });
    }

    let moved = 0;
    let forbidden = 0;
    let failed = 0;
    let problem: string | null = null;
    let encrypted = false;
    for (const id of [...new Set(parsed.data.ids)]) {
      const row = readableDocument(request, id);
      if (!row) { failed += 1; continue; }
      if (row.library_id === target.id) continue;
      if (!libraryCapabilities({ id: row.library_id }, user.id, user.role).canDelete) { forbidden += 1; continue; }
      const fromEncrypted = row.encrypted_library !== null;
      try {
        encrypted = moveDocument(id, target).encrypted;
        moved += 1;
      } catch (err) {
        if (!(err instanceof MoveError) && !(err instanceof DocumentsLockedError)) throw err;
        problem ??= err.message;
        // 207: it moved, and something was left behind. Anything else: it did not.
        if (!(err instanceof MoveError && err.statusCode === 207)) { failed += 1; continue; }
        moved += 1;
      }
      // That one moved, between which kinds of library; never what it was called.
      logActivity({
        event: "library.document.moved",
        actorUserId: user.id,
        targetType: "document",
        targetId: id,
        detail: `Moved a document from ${fromEncrypted ? "an encrypted" : "a standard"} library to ${isEncryptedLibrary(target.id) ? "an encrypted" : "a standard"} one.`,
        ipAddress: request.ip
      });
    }
    return reply.send({ moved, forbidden, failed, encrypted, ...(problem ? { problem } : {}) });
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
    const { title, documentDate, categoryId, tags, correspondent, note, expiresOn, autoArchive, reminder, retention, retentionFrom, retentionMonths, retentionDays, disposeOn } = parsed.data;
    if (reminder) {
      // A reminder is for a date: the one being saved, or the one it has.
      const date = expiresOn !== undefined ? expiresOn : (db.prepare("SELECT expires_on FROM document_lifecycle WHERE item_id = ?").get(id) as { expires_on: string | null } | undefined)?.expires_on ?? null;
      if (!date) return reply.code(400).send({ error: "Set the date it is valid until before a reminder." });
      const candidates = reminderCandidates(row.library_id);
      const allowed = (recipient: { type: "user" | "group"; id: string }) =>
        (recipient.type === "user" ? candidates.users : candidates.groups).some((candidate) => candidate.id === recipient.id);
      if (!reminder.recipients.every(allowed)) {
        return reply.code(400).send({ error: "A reminder can only be for people who can open this document." });
      }
    }
    if (retention !== undefined && !libraryCapabilities({ id: row.library_id }, user.id, user.role).canDelete) {
      return reply.code(403).send({ error: "You may not delete documents in this library, so you may not set when they are deleted." });
    }
    if (disposeOn != null && !isRealDate(disposeOn)) return reply.code(400).send({ error: "That date does not exist." });
    if (retention === "delete" && !retentionFrom) return reply.code(400).send({ error: "Say what the time is counted from." });
    if (expiresOn != null && !isRealDate(expiresOn)) {
      return reply.code(400).send({ error: "That date does not exist." });
    }
    if (documentDate != null && !isRealDate(documentDate)) {
      return reply.code(400).send({ error: "That date does not exist." });
    }
    if (categoryId != null && !listDocumentCategories().some((category) => category.id === categoryId)) {
      return reply.code(400).send({ error: "That category no longer exists." });
    }

    if (retention === "delete" && retentionFrom) {
      if (retentionFrom === "date" ? !disposeOn : (retentionMonths ?? 0) + (retentionDays ?? 0) <= 0) {
        return reply.code(400).send({ error: retentionFrom === "date" ? "Choose the date it is to be deleted." : "Choose how long it is kept." });
      }
    }
    db.transaction(() => {
      if (title !== undefined) {
        // title_manual keeps the next scan from putting the file name back.
        db.prepare("UPDATE document_items SET title = ?, sort_title = ?, title_manual = 1 WHERE item_id = ?").run(title, title.toLowerCase(), id);
      }
      if (documentDate !== undefined) {
        db.prepare("UPDATE document_items SET document_date = ? WHERE item_id = ?").run(documentDate, id);
      }
      if (categoryId !== undefined) setDocumentCategory(id, categoryId);
      // What a person saved is no longer the app's guess.
      const saved: AutoField[] = [];
      if (documentDate !== undefined) saved.push("date");
      if (correspondent !== undefined) saved.push("correspondent");
      if (categoryId !== undefined) saved.push("category");
      clearAutoFilled(id, saved);
      if (tags !== undefined) setDocumentTags(id, tags);
      if (correspondent !== undefined) setDocumentCorrespondent(id, correspondent);
      if (note !== undefined) setDocumentNote(id, note);
      if (expiresOn !== undefined || autoArchive !== undefined) setDocumentExpiry(id, expiresOn, autoArchive);
      // No date, nothing to remind about.
      if (expiresOn === null) setDocumentReminder(id, null, user.id);
      else if (reminder !== undefined) {
        const unique = reminder ? [...new Map(reminder.recipients.map((recipient) => [`${recipient.type}:${recipient.id}`, recipient])).values()] : [];
        setDocumentReminder(id, reminder ? { ...reminder, recipients: unique } : null, user.id);
      }
      if (retention !== undefined) {
        setDocumentRetention(id, retention, retention === "delete" && retentionFrom
          ? { from: retentionFrom, months: retentionMonths ?? 0, days: retentionDays ?? 0, disposeOn: disposeOn ?? null }
          : null);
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
    return reply.send({ document: documentDetail(request, readableDocument(request, id)!) });
  });

  // Archive a document, or bring it back: out of the everyday views, still in its
  // library with its permissions and encryption. For whoever may edit it.
  app.post("/api/library/documents/:id/archive", { preHandler: guarded }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row) return reply.code(404).send({ error: "Document not found" });
    const user = request.user!;
    if (!canUserWriteLibrary({ id: row.library_id }, user.id, user.role)) {
      return reply.code(403).send({ error: "You can't edit documents in this library." });
    }
    const parsed = parseBody(archiveSchema, request.body ?? {});
    if (parsed.error) return reply.code(400).send({ error: "Say whether to archive it.", details: parsed.error });
    const wasArchived = row.archived_at !== null;
    if (wasArchived !== parsed.data.archived) {
      setDocumentArchived(id, parsed.data.archived, user.id);
      logActivity({
        event: parsed.data.archived ? "library.document.archived" : "library.document.unarchived",
        actorUserId: user.id,
        targetType: "document",
        targetId: id,
        detail: parsed.data.archived ? "Archived a document." : "Brought a document back from the archive.",
        ipAddress: request.ip
      });
    }
    return reply.send({ document: documentDetail(request, readableDocument(request, id)!) });
  });

  // A HEIC photo as a JPEG, for the page: browsers cannot show HEIC. Made each
  // time it is asked for, in memory, and never kept — from an encrypted
  // library's sealed file too, with no plain copy on disk. Opening it is
  // recorded like the file.
  app.get("/api/library/documents/:id/preview", { preHandler: guarded, config: { previewSafe: true } }, async (request, reply) => {
    const epoch = documentsLockEpoch();
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row || row.format !== "heic") return reply.code(404).send({ error: "Document not found" });
    const tooLarge = () => reply.code(422).send({ error: "This photo is too large to be converted for showing. Download it instead." });
    let bytes: Buffer;
    if (row.encrypted_library !== null) {
      let file;
      try {
        file = openSealedDocument(row.library_id, row.source_path, id);
      } catch (err) {
        if (err instanceof DocumentsLockedError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
        if (err instanceof SealedFileError || (err as NodeJS.ErrnoException).code === "ENOENT") return reply.code(404).send({ error: "Document not found" });
        throw err;
      }
      try {
        if (file.size > MAX_DOCUMENT_BYTES) return tooLarge();
        bytes = file.readAll();
      } finally {
        file.close();
      }
    } else {
      const filePath = path.join(row.source_path, ...row.relative_path.split("/"));
      if (!pathIsInside(filePath, row.source_path) || !fs.existsSync(filePath)) {
        return reply.code(404).send({ error: "Document not found" });
      }
      if (fs.statSync(filePath).size > MAX_DOCUMENT_BYTES) return tooLarge();
      bytes = await fs.promises.readFile(filePath);
    }
    const jpeg = await heicToJpeg(bytes);
    if (documentsLocked() || epoch !== documentsLockEpoch()) {
      const err = new DocumentsLockedError();
      return reply.code(err.statusCode).send({ error: err.message, code: err.code });
    }
    if (!jpeg) return reply.code(422).send({ error: "This photo could not be converted for showing. Download it instead." });
    logActivity({
      event: "library.document.viewed",
      actorUserId: request.user!.id,
      targetType: "document",
      targetId: id,
      detail: `Opened a document (${networkClass(request as { ip: string; headers: Record<string, unknown> }) === "internet" ? "outside" : "home network"}).`,
      ipAddress: request.ip
    });
    sendDocumentPicture(reply, jpeg);
  });

  // The picture of an encrypted document's first page, from its sealed file.
  // The same door as the document itself; a card's picture is not an "open".
  app.get("/api/library/documents/:id/cover", { preHandler: guarded, config: { previewSafe: true } }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const row = readableDocument(request, id);
    if (!row || row.encrypted_library === null || !row.sealed_cover) return reply.code(404).send({ error: "Document not found" });
    let jpeg: Buffer | null;
    try {
      jpeg = readSealedCover(row.library_id, row.source_path, id);
    } catch (err) {
      if (err instanceof DocumentsLockedError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
      throw err;
    }
    if (!jpeg) return reply.code(404).send({ error: "Document not found" });
    sendDocumentPicture(reply, jpeg);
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
    if (!format) return reply.code(404).send({ error: "Document not found" });
    const fileName = row.relative_path.split("/").pop() ?? "document";
    // Every open is recorded (R7) — once per transfer, and with no title in it.
    const onStart = () => logActivity({
      event: download ? "library.document.downloaded" : "library.document.viewed",
      actorUserId: user.id,
      targetType: "document",
      targetId: id,
      detail: `${download ? "Downloaded" : "Opened"} a document (${networkClass(request as { ip: string; headers: Record<string, unknown> }) === "internet" ? "outside" : "home network"}).`,
      ipAddress: request.ip
    });

    if (row.encrypted_library !== null) {
      let file;
      try {
        file = openSealedDocument(row.library_id, row.source_path, id);
      } catch (err) {
        if (err instanceof DocumentsLockedError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
        // Missing, or not as it was written: neither is told apart to the asker.
        if (err instanceof SealedFileError || (err as NodeJS.ErrnoException).code === "ENOENT") return reply.code(404).send({ error: "Document not found" });
        throw err;
      }
      return sendSealedDocument(request, reply, { file, format, fileName, download, onStart });
    }

    const filePath = path.join(row.source_path, ...row.relative_path.split("/"));
    if (!pathIsInside(filePath, row.source_path) || !fs.existsSync(filePath)) {
      return reply.code(404).send({ error: "Document not found" });
    }

    sendDocument(request, reply, {
      filePath,
      format,
      fileName,
      download,
      onStart: () => logActivity({
        event: download ? "library.document.downloaded" : "library.document.viewed",
        actorUserId: user.id,
        targetType: "document",
        targetId: id,
        detail: `${download ? "Downloaded" : "Opened"} a document (${networkClass(request as { ip: string; headers: Record<string, unknown> }) === "internet" ? "outside" : "home network"}).`,
        ipAddress: request.ip
      })
    });
  });
}
