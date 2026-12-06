// Relatives who wrote books (authors.ts): the links between a tree person and the
// authors they are. Linking is an administrator's, as the Gallery face link is;
// seeing the link follows the tree's own access.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { logActivity } from "../../db.js";
import { parseBody } from "../../core/shared.js";
import { getFamilyPerson } from "./persons.js";
import { decoratePersons } from "./access.js";
import { canSeeTree } from "./tree-access.js";
import { authorByName, authorsOfTreePerson, linkAuthor, treePersonOfAuthor, unlinkAuthor } from "./authors.js";

const linkSchema = z.object({ authorName: z.string().trim().min(1).max(500) });
const byNameSchema = z.object({ name: z.string().trim().min(1).max(500) });

export function registerAuthorRoutes(app: FastifyInstance) {
  app.post("/api/family-tree/persons/:id/authors", { preHandler: app.requireAdmin }, async (request, reply) => {
    const personId = (request.params as { id: string }).id;
    const parsed = parseBody(linkSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid author", details: parsed.error });
    const person = getFamilyPerson(personId);
    if (!person) return reply.code(404).send({ error: "Person not found" });
    const author = authorByName(parsed.data.authorName);
    if (!author) return reply.code(404).send({ error: "No book credits that author." });
    linkAuthor(personId, author.id, request.user!.id);
    logActivity({
      event: "familytree.author.linked",
      actorUserId: request.user!.id,
      targetType: "family_person",
      targetId: personId,
      detail: `${person.name} is the author ${author.name}.`,
      ipAddress: request.ip
    });
    return reply.send({ authors: authorsOfTreePerson(personId) });
  });

  app.delete("/api/family-tree/persons/:id/authors/:authorId", { preHandler: app.requireAdmin }, async (request, reply) => {
    const { id: personId, authorId } = request.params as { id: string; authorId: string };
    const person = getFamilyPerson(personId);
    if (!person) return reply.code(404).send({ error: "Person not found" });
    if (!unlinkAuthor(personId, authorId)) return reply.code(404).send({ error: "That author isn't linked to this person." });
    logActivity({
      event: "familytree.author.unlinked",
      actorUserId: request.user!.id,
      targetType: "family_person",
      targetId: personId,
      detail: `${person.name} is no longer linked to an author.`,
      ipAddress: request.ip
    });
    return reply.send({ authors: authorsOfTreePerson(personId) });
  });

  // For the author page: who in the tree this author is. Asked by every reader of
  // an author, so it answers null (not 403) to someone the tree is not shared with.
  app.get("/api/family-tree/authors/by-name", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = byNameSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid name" });
    const user = request.user!;
    if (!canSeeTree(user)) return reply.send({ person: null, canLink: false });
    const found = treePersonOfAuthor(parsed.data.name);
    const person = found ? decoratePersons(user, [found])[0] : null;
    return reply.send({
      person: person ? { id: person.id, name: person.name, restricted: person.restricted } : null,
      canLink: user.role === "admin" && authorByName(parsed.data.name) != null
    });
  });
}
