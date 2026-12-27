// Drop link routes — docs/photo-inbox-proposal.md, phase 3. Two halves: the
// Inbox's own (create and list, signed in, the reviewer's right) and the public
// pair a guest uses (read the link, upload through it). The public routes carry no
// preHandler — that is what makes them public — and a tight rate limit each, like
// the invite and share pages. Revoking a drop link is the general
// DELETE /api/shares/:id, which every guest link already answers to.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseBody, requestOrigin } from "../../../core/shared.js";
import { createDropLink, dropLinkView, listDropLinks, receiveDrop, receiveDropPiece, startDropPieces } from "./drop-links.js";

const createSchema = z.object({
  label: z.string().trim().max(100).optional(),
  // Longer than a viewing link's 30 days: a box of prints takes a while to scan.
  expiresInDays: z.number().int().min(1).max(90).default(14),
  maxFiles: z.number().int().min(1).max(10000).nullable().optional(),
  maxMB: z.number().int().min(1).max(102400).nullable().optional(),
  oneTime: z.boolean().default(false)
});

// The page reads the link once and again after each batch; uploads are rarer
// and heavier, so they get the tighter of the two.
const DROP_PAGE_LIMIT = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };
const DROP_UPLOAD_LIMIT = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };
// A big video comes in 32 MB pieces, one request each: a gigabyte is 32 of them.
const DROP_PIECE_LIMIT = { config: { rateLimit: { max: 240, timeWindow: "1 minute" } } };

const piecesStartSchema = z.object({ name: z.string().min(1).max(255), size: z.number().int().positive() });
const piecesFileSchema = z.object({ pieces: z.array(z.string()).min(1).max(200) });

export async function galleryDropRoutesPlugin(app: FastifyInstance) {
  app.get("/api/library/gallery/inbox/:id/drop-links", { preHandler: app.authenticate }, async (request, reply) => {
    const libraryId = (request.params as { id: string }).id;
    const links = listDropLinks(request.user!, libraryId);
    if (!links) return reply.code(404).send({ error: "Photo Inbox not found" });
    return { links };
  });

  // Mint a link. The raw token is in the reply and nowhere else — only its hash
  // is stored, so this is the one time the address can be copied.
  app.post("/api/library/gallery/inbox/:id/drop-links", { preHandler: app.authenticate }, async (request, reply) => {
    const libraryId = (request.params as { id: string }).id;
    const parsed = parseBody(createSchema, request.body ?? {});
    if (parsed.error) return reply.code(400).send({ error: "Invalid drop link", details: parsed.error });
    const outcome = createDropLink(request.user!, {
      libraryId,
      label: parsed.data.label || null,
      expiresInDays: parsed.data.expiresInDays ?? 14,
      maxFiles: parsed.data.maxFiles ?? null,
      maxBytes: parsed.data.maxMB == null ? null : parsed.data.maxMB * 1024 * 1024,
      oneTime: parsed.data.oneTime === true
    });
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error });
    return reply.code(201).send({
      link: outcome.link,
      url: `${requestOrigin(request)}/drop/${outcome.token}`
    });
  });

  // ── Public ──────────────────────────────────────────────────────────────

  app.get("/api/drop/:token", DROP_PAGE_LIMIT, async (request, reply) => {
    const token = (request.params as { token: string }).token;
    const view = dropLinkView(token, request);
    if (!view) return reply.code(404).send({ error: "This link isn't valid any more." });
    return view;
  });

  // A batch: multipart, or the ids of files already sent in pieces (below).
  app.post("/api/drop/:token/upload", DROP_UPLOAD_LIMIT, async (request, reply) => {
    const token = (request.params as { token: string }).token;
    let pieceIds: string[] | undefined;
    if (!request.isMultipart()) {
      const parsed = piecesFileSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(415).send({ error: "Expected a multipart upload or the files sent in pieces." });
      pieceIds = parsed.data.pieces;
    }
    const outcome = await receiveDrop(token, request, pieceIds);
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error });
    return reply.code(201).send(outcome);
  });

  // A file too big for one request through a proxy (a Cloudflare tunnel stops at
  // 100 MB): opened with its name and size, then sent in pieces.
  app.post("/api/drop/:token/pieces", DROP_UPLOAD_LIMIT, async (request, reply) => {
    const token = (request.params as { token: string }).token;
    const parsed = piecesStartSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Say the file's name and size." });
    const outcome = startDropPieces(token, request, parsed.data);
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error });
    return reply.code(201).send({ id: outcome.id, pieceBytes: outcome.pieceBytes });
  });

  // One piece, as raw bytes, streamed (a plugin of its own for the parser that
  // leaves the body unread).
  await app.register(async (scope) => {
    scope.addContentTypeParser("application/octet-stream", (_request, _payload, done) => done(null));
    scope.put("/api/drop/:token/pieces/:pieceId", DROP_PIECE_LIMIT, async (request, reply) => {
      try {
        const { token, pieceId } = request.params as { token: string; pieceId: string };
        const offset = Number((request.query as { offset?: string }).offset);
        if (!Number.isSafeInteger(offset) || offset < 0) return reply.code(400).send({ error: "Say where the piece goes." });
        const outcome = await receiveDropPiece(token, request, pieceId, offset, request.raw);
        if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error, received: outcome.received });
        return { received: outcome.received };
      } finally {
        if (!request.raw.readableEnded) request.raw.resume();
      }
    });
  });
}
