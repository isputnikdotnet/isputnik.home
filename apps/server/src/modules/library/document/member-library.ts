// A document library for a member, in one step (docs/documents-plan.md, "A library
// for a member"). What the Add library wizard can already do in four — a folder,
// a private library, the member as its owner, encrypted — done at once from the
// Documents workspace, so a member's own papers have somewhere to go.
//
// Not a personal library in Gallery's sense (personal_user_id): on a home server
// the administrator holds the household key and the machine, so "the admin cannot
// open it" would hold only in the app's screens. A private library the member owns
// gives the administrator no role; taking one is possible only openly, recorded as
// library.document.access_taken. Real privacy from the administrator is the
// per-person vault (plan, 2.3 "The vault, later").
import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../../../db.js";
import { parseBody } from "../../../core/shared.js";
import { createLibraryRecord } from "../shared/library-crud.js";
import { setLibraryNetworkRule } from "../shared/library-network.js";
import { pathIsInside } from "../shared/storage-roots.js";
import { encryptionOpen, makeLibraryEncrypted } from "./sealed/library.js";
import { DOCUMENT_SCAN_JOB, enqueueDocumentScan, processDocumentScanQueue } from "./scanner.js";
import type { StorageRootRow, UserRow } from "../../../db/rows.js";

/** Where the last one was made: the window starts there next time. */
const PLACE_KEY = "documents.member_library_place";
export const DEFAULT_MEMBER_FOLDER = "Documents";

export class MemberLibraryError extends Error {
  constructor(message: string, readonly statusCode = 409, readonly code = "refused") {
    super(message);
  }
}

const schema = z.object({
  userId: z.string().trim().min(1).max(64),
  name: z.string().trim().min(2).max(120).optional(),
  storageRootId: z.string().trim().min(1).max(64),
  /** A folder inside the container, relative; the member's own folder goes in it. */
  folder: z.string().trim().max(200).default(DEFAULT_MEMBER_FOLDER),
  encrypted: z.boolean()
});

export interface MemberLibraryPlace { storageRootId: string | null; folder: string }

export function memberLibraryPlace(): MemberLibraryPlace {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(PLACE_KEY) as { value: string } | undefined;
  try {
    const value = row ? JSON.parse(row.value) as Partial<MemberLibraryPlace> : {};
    return { storageRootId: typeof value.storageRootId === "string" ? value.storageRootId : null, folder: typeof value.folder === "string" ? value.folder : DEFAULT_MEMBER_FOLDER };
  } catch {
    return { storageRootId: null, folder: DEFAULT_MEMBER_FOLDER };
  }
}

/** A relative folder the window accepts: no `..`, no hidden or empty part, no
 *  drive. Returns its parts, or null. "" is the container itself. */
export function cleanRelativeFolder(value: string): string[] | null {
  if (path.isAbsolute(value) || /^[a-zA-Z]:/.test(value)) return null;
  const parts = value.split(String.fromCharCode(92)).join("/").split("/").map((part) => part.trim()).filter(Boolean);
  if (parts.some((part) => part === "." || part === ".." || part.startsWith(".") || /[<>:"|?*]/.test(part) || [...part].some((ch) => ch.charCodeAt(0) < 32))) return null;
  return parts;
}

/** A folder name from a person's name: nothing a file system refuses, never empty. */
export function folderNameFor(name: string): string {
  const cleaned = [...name].map((ch) => (ch.charCodeAt(0) < 32 ? " " : ch)).join("")
    .replace(/[<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim();
  return cleaned || "Member";
}

function freshFolder(parent: string, base: string): string {
  let candidate = path.join(parent, base);
  for (let n = 2; fs.existsSync(candidate); n += 1) candidate = path.join(parent, `${base} (${n})`);
  return candidate;
}

/** Make the library. Returns its id and name. */
export function makeMemberLibrary(input: z.infer<typeof schema>, actorId: string, ip: string): { id: string; name: string; folder: string } {
  const member = db.prepare("SELECT id, display_name, is_active, deleted_at FROM users WHERE id = ?")
    .get(input.userId) as Pick<UserRow, "id" | "display_name" | "is_active" | "deleted_at"> | undefined;
  if (!member || member.deleted_at || !member.is_active) throw new MemberLibraryError("Member not found.", 404, "no_member");
  const root = db.prepare("SELECT path FROM storage_roots WHERE id = ?").get(input.storageRootId) as Pick<StorageRootRow, "path"> | undefined;
  if (!root) throw new MemberLibraryError("That storage container no longer exists.", 404, "no_container");
  const parts = cleanRelativeFolder(input.folder);
  if (!parts) throw new MemberLibraryError("Use a folder inside the container, such as Documents.", 400, "bad_folder");
  if (input.encrypted && !encryptionOpen()) {
    throw new MemberLibraryError("Set up document encryption, or unlock documents, before making an encrypted library.", 409, "documents.locked");
  }

  const name = input.name ?? `${member.display_name}'s papers`.slice(0, 120);
  let folder: string;
  try {
    const parent = path.join(root.path, ...parts);
    fs.mkdirSync(parent, { recursive: true });
    if (!pathIsInside(fs.realpathSync(parent), fs.realpathSync(root.path))) throw new Error("outside");
    // Always a new, empty folder: an encrypted library must start empty, and a
    // member's papers must not be mixed with anything already there.
    folder = freshFolder(fs.realpathSync(parent), folderNameFor(member.display_name));
    fs.mkdirSync(folder);
  } catch {
    throw new MemberLibraryError("The folder could not be made in that container.", 409, "folder_unwritable");
  }

  // Private, and the member's: the administrator who makes it gets no role on it.
  const created = createLibraryRecord({
    type: "document",
    data: {
      name, sourcePath: folder, defaultLanguage: "en", visibility: "private", publicRole: "member", mode: "managed",
      ownerId: member.id, ownerType: "user"
    },
    userId: actorId,
    ip
  });
  if ("error" in created) {
    try { fs.rmdirSync(folder); } catch { /* left for the admin */ }
    throw new MemberLibraryError(created.error, created.status, "create_failed");
  }
  setLibraryNetworkRule(created.libraryId, "home");
  const made = db.prepare("SELECT source_path FROM libraries WHERE id = ?").get(created.libraryId) as { source_path: string };
  if (input.encrypted) makeLibraryEncrypted(created.libraryId, made.source_path);

  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)")
    .run(PLACE_KEY, JSON.stringify({ storageRootId: input.storageRootId, folder: parts.join("/") }));
  // Which member is the target, never the library's name.
  logActivity({
    event: "library.document.member_library_created",
    actorUserId: actorId,
    targetType: "library",
    targetId: created.libraryId,
    detail: `Made ${input.encrypted ? "an encrypted" : "a standard"} private document library for a member.`,
    ipAddress: ip
  });
  return { id: created.libraryId, name, folder: made.source_path };
}

export async function memberLibraryRoutesPlugin(app: FastifyInstance) {
  // Where the window starts: the last place used.
  app.get("/api/library/document-libraries/for-member", { preHandler: app.requireAdmin }, async (_request, reply) =>
    reply.send({ place: memberLibraryPlace(), encryption: encryptionOpen() }));

  app.post("/api/library/document-libraries/for-member", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(schema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose a member and where to keep their papers.", details: parsed.error });
    try {
      const library = makeMemberLibrary(parsed.data, request.user!.id, request.ip);
      const jobId = enqueueDocumentScan(library.id);
      void processDocumentScanQueue();
      return reply.code(201).send({ library, job: { id: jobId, type: DOCUMENT_SCAN_JOB } });
    } catch (err) {
      if (!(err instanceof MemberLibraryError)) throw err;
      return reply.code(err.statusCode).send({ error: err.message, code: err.code });
    }
  });
}
