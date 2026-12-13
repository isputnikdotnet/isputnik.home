// Documents › Possible duplicates (docs/duplicate-documents-plan.md): the groups
// someone can see, what keeping one copy would carry over, keeping it, and
// "Not duplicates". Every paper named here is in a library the person may open
// from where they are; nothing else is ever named.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, logActivity } from "../../../../db.js";
import { parseBody } from "../../../../core/shared.js";
import { accessibleLibraryIds, getAccessibleLibrary, libraryCapabilities } from "../../shared/library-access.js";
import { DOCUMENT_COLUMNS, DOCUMENT_FROM, publicDocument, type DocumentRow } from "../routes.js";
import { documentTagsByIds } from "../tags.js";
import { documentNote } from "../details.js";
import { documentReminder } from "../reminders.js";
import { isProtected, BinError } from "../bin.js";
import { documentsLocked } from "../sealed/library.js";
import {
  carriedOver, catchUpOnDuplicates, conflictsOf, dismissDuplicates, groupsFor, keepOne, KeepError, pairsAmong,
  type Carried, type DuplicateLevel, type KeepChoices
} from "./store.js";

const idSchema = z.string().trim().min(1).max(64);
const keepSchema = z.object({
  keep: idSchema,
  go: z.array(idSchema).min(1).max(20),
  date: z.enum(["keep", "other"]).optional(),
  expiry: z.enum(["keep", "other"]).optional()
});
const dismissSchema = z.object({ ids: z.array(idSchema).min(2).max(20) });

/** What a pair of copies differ in, for the side-by-side view. */
type Row = DocumentRow & { title_manual: number };

export async function documentDuplicateRoutesPlugin(app: FastifyInstance) {
  const guarded = async (request: FastifyRequest, reply: FastifyReply) => {
    await app.authenticate(request, reply);
    if (reply.sent) return;
    if (request.sessionKind === "device") return reply.code(404).send({ error: "Not found" });
  };

  const allowedOf = (request: FastifyRequest) => {
    const user = request.user!;
    return [...accessibleLibraryIds(user.id, user.role, "document")];
  };

  /** The papers, as the side-by-side view shows them, in this order. */
  function describe(request: FastifyRequest, ids: string[]) {
    if (ids.length === 0) return [];
    const user = request.user!;
    const rows = db.prepare(`
      SELECT ${DOCUMENT_COLUMNS}, document_items.title_manual AS title_manual ${DOCUMENT_FROM}
      WHERE library_items.id IN (${ids.map(() => "?").join(", ")}) AND library_items.deleted_at IS NULL
    `).all(...ids) as Row[];
    const tags = documentTagsByIds(rows.map((row) => row.id));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      if (!row || !getAccessibleLibrary(row.library_id, user.id, user.role, "document")) return [];
      const caps = libraryCapabilities({ id: row.library_id }, user.id, user.role);
      const reminder = documentReminder(row.id);
      return [{
        ...publicDocument(row, undefined, tags.get(row.id) ?? []),
        note: documentNote(row.id),
        named: row.title_manual === 1,
        reminder: reminder ? { leadDays: reminder.leadDays, people: reminder.recipients.length } : null,
        protected: isProtected(row.id),
        canEdit: caps.canEdit,
        canDelete: caps.canDelete
      }];
    });
  }

  // Every group this person can see, surest first.
  app.get("/api/library/documents/duplicates", { preHandler: guarded }, async (request, reply) => {
    if (documentsLocked()) return reply.send({ groups: [], locked: true });
    // Whatever waits to be hashed or fingerprinted catches up now, in the background.
    void catchUpOnDuplicates();
    const groups = groupsFor(allowedOf(request))
      .map((group) => {
        const documents = describe(request, group.ids);
        // How each pair in it was found: a group of three may hold a file pair and a text pair.
        const pairs = pairsAmong(group.ids).map((pair) => ({ a: pair.a, b: pair.b, level: pair.level }));
        return { level: group.level, documents, pairs };
      })
      .filter((group) => group.documents.length >= 2);
    return reply.send({ groups, locked: false });
  });

  /** Both papers, if this person may keep one and send the others to the Bin. */
  function checkKeep(request: FastifyRequest, keep: string, go: string[]): { error: string; status: number } | null {
    const user = request.user!;
    const ids = [keep, ...go];
    if (new Set(ids).size !== ids.length) return { error: "Choose different papers.", status: 400 };
    const rows = db.prepare(`
      SELECT library_items.id AS id, library_items.library_id AS libraryId FROM library_items
      WHERE library_items.id IN (${ids.map(() => "?").join(", ")}) AND library_items.deleted_at IS NULL AND library_items.type = 'document'
    `).all(...ids) as { id: string; libraryId: string }[];
    if (rows.length !== ids.length || rows.some((row) => !getAccessibleLibrary(row.libraryId, user.id, user.role, "document"))) {
      return { error: "Document not found", status: 404 };
    }
    const byId = new Map(rows.map((row) => [row.id, row.libraryId]));
    if (!libraryCapabilities({ id: byId.get(keep)! }, user.id, user.role).canEdit) {
      return { error: "You can't edit the copy you keep, so nothing could be carried over to it.", status: 403 };
    }
    if (go.some((id) => !libraryCapabilities({ id: byId.get(id)! }, user.id, user.role).canDelete)) {
      return { error: "You can't delete the other copy.", status: 403 };
    }
    // Only papers found as kept twice: this is not a way to delete anything else.
    const found = pairsAmong(ids);
    const linked = new Set([keep]);
    for (let grew = true; grew;) {
      grew = false;
      for (const pair of found) {
        if (linked.has(pair.a) !== linked.has(pair.b)) { linked.add(pair.a); linked.add(pair.b); grew = true; }
      }
    }
    if (go.some((id) => !linked.has(id))) return { error: "Those papers are not found as copies of one another.", status: 409 };
    return null;
  }

  // What keeping one would carry over from each of the others, and where both
  // have a different date: for the confirmation, which changes nothing.
  app.post("/api/library/documents/duplicates/preview", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(keepSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose the copy to keep.", details: parsed.error });
    const { keep, go } = parsed.data;
    const problem = checkKeep(request, keep, go);
    if (problem) return reply.code(problem.status).send({ error: problem.error });
    return reply.send({
      others: go.map((id) => ({ id, carried: carriedOver(keep, id, parsed.data), conflicts: conflictsOf(keep, id), protected: isProtected(id) }))
    });
  });

  app.post("/api/library/documents/duplicates/keep", { preHandler: guarded, config: { destructive: true } }, async (request, reply) => {
    const parsed = parseBody(keepSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose the copy to keep.", details: parsed.error });
    const { keep, go } = parsed.data;
    const problem = checkKeep(request, keep, go);
    if (problem) return reply.code(problem.status).send({ error: problem.error });
    const protectedOne = go.find((id) => isProtected(id));
    if (protectedOne) return reply.code(409).send({ error: "The other copy is protected from deletion. Keep that one instead, or take its protection off first.", code: "duplicates.protected" });
    const user = request.user!;
    const choices: KeepChoices = { date: parsed.data.date, expiry: parsed.data.expiry };
    const carried: Carried[] = [];
    for (const id of go) {
      try {
        carried.push(keepOne(keep, id, user.id, choices));
      } catch (err) {
        if (err instanceof KeepError || err instanceof BinError) return reply.code(err instanceof KeepError ? err.status : err.statusCode).send({ error: err.message, carried, binned: carried.length });
        throw err;
      }
      logActivity({
        event: "library.document.duplicate_kept",
        actorUserId: user.id,
        targetType: "document",
        targetId: keep,
        detail: "Kept one copy of a paper kept twice; the other went to the recycle bin.",
        ipAddress: request.ip
      });
    }
    return reply.send({ binned: carried.length, carried });
  });

  // The same file, many times over: keep one copy of each in one go. The copy kept
  // is the one in an encrypted library, then the one a person named, then the
  // oldest. Groups found only by their text are never cleaned up this way.
  app.post("/api/library/documents/duplicates/keep-same-files", { preHandler: guarded, config: { destructive: true } }, async (request, reply) => {
    const user = request.user!;
    let groups = 0;
    let binned = 0;
    let skipped = 0;
    for (const group of groupsFor(allowedOf(request)).filter((entry) => entry.level === "file")) {
      const documents = describe(request, group.ids);
      if (documents.length < 2) continue;
      const order = [...documents].sort((x, y) =>
        Number(y.encrypted) - Number(x.encrypted) || Number(y.named) - Number(x.named) || x.addedAt.localeCompare(y.addedAt));
      const keep = order[0];
      const go = order.slice(1);
      if (!keep.canEdit || go.some((document) => !document.canDelete || document.protected)) { skipped += 1; continue; }
      try {
        for (const document of go) {
          keepOne(keep.id, document.id, user.id);
          binned += 1;
        }
        groups += 1;
      } catch (err) {
        if (!(err instanceof KeepError || err instanceof BinError)) throw err;
        skipped += 1;
      }
    }
    if (binned > 0) {
      logActivity({
        event: "library.document.duplicate_kept",
        actorUserId: user.id,
        targetType: "document",
        targetId: null,
        detail: `Kept one copy of ${groups} paper${groups === 1 ? "" : "s"} kept as the same file more than once; ${binned} went to the recycle bin.`,
        ipAddress: request.ip
      });
    }
    return reply.send({ groups, binned, skipped });
  });

  // "Not duplicates": these papers are different papers. Shared: one person's
  // answer counts for everyone who can see them, and Activity says who.
  app.post("/api/library/documents/duplicates/dismiss", { preHandler: guarded }, async (request, reply) => {
    const parsed = parseBody(dismissSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose the papers.", details: parsed.error });
    const user = request.user!;
    const ids = [...new Set(parsed.data.ids)];
    if (describe(request, ids).length !== ids.length) return reply.code(404).send({ error: "Document not found" });
    if (ids.some((id) => {
      const row = db.prepare("SELECT library_id FROM library_items WHERE id = ?").get(id) as { library_id: string };
      return !libraryCapabilities({ id: row.library_id }, user.id, user.role).canEdit;
    })) return reply.code(403).send({ error: "You can't edit these papers." });
    dismissDuplicates(ids, user.id);
    logActivity({
      event: "library.document.duplicates_dismissed",
      actorUserId: user.id,
      targetType: "document",
      targetId: ids[0],
      detail: `Said ${ids.length} papers found as kept twice are different papers.`,
      ipAddress: request.ip
    });
    return reply.send({ dismissed: true });
  });
}

export type { DuplicateLevel };
