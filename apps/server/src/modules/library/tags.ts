// Global, cross-type tag browse. Tags are polymorphic (taggables.entity_type /
// entity_id), so one tag can span audiobooks, ebooks, gallery photos, and
// family-tree people at once. Both endpoints report every type: the list gives
// per-type counts (so the client can offer an All / Audiobooks / Ebooks /
// Gallery / Family tree filter) and the detail returns each type's matches.
// Lives at the library level like the home feeds and the category browse.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../../db.js";
import { itemTagCounts, normalizeText } from "./shared/tagging.js";
import { parseBody } from "../../core/shared.js";
import { mediaKind } from "./shared/library-types.js";
import { bookLibraryIds, crossTypeBooksByFilter } from "./feed.js";
import { accessibleLibraryIds, canUserAccessBook, getLibraryForBook } from "./shared/library-access.js";
import { ASSET_COLUMNS, ASSET_JOINS, mapAsset, type GalleryAssetRow } from "./gallery/catalog-asset.js";
import { listFamilyPersonsByTag } from "../familytree/persons.js";
import { listStories } from "../stories/list.js";
import { STORY_ENTITY_TYPE } from "../stories/stories.js";
import { listAlbums } from "./gallery/albums.js";
import { listSlideshows } from "./gallery/slideshows.js";
import type { LibraryRow, TagRow, TaggableRow } from "../../db/rows.js";
import { documentTagCounts, documentTagName, documentsWithTag } from "./document/tags.js";

const placeholders = (n: number) => Array(n).fill("?").join(", ");

// Item counts per tag and library type, scoped to what the viewer can see.
type TypeCountRow = TagCountRow & { type: LibraryRow["type"] };

// A tag and how many things of one kind wear it.
type TagCountRow = Pick<TagRow, "id"> & { name: TagRow["display_name"]; count: number };

export function registerTagRoutes(app: FastifyInstance) {
  // Every tag in use across the viewer's accessible libraries and the family
  // tree, with a per-type breakdown. Also feeds the shared metadata editor's tag
  // autocomplete, so `count` stays the plain total it always was.
  app.get("/api/library/tags", { preHandler: app.authenticate }, async (request) => {
    const user = request.user!;
    const libIds = [...accessibleLibraryIds(user.id, user.role)];

    const itemRows = libIds.length === 0 ? [] : db.prepare(`
      SELECT tags.id, tags.display_name AS name, libraries.type AS type, COUNT(*) AS count
      FROM taggables
      JOIN tags ON tags.id = taggables.tag_id
      JOIN library_items ON library_items.id = taggables.entity_id AND taggables.entity_type = 'library_item'
      JOIN libraries ON libraries.id = library_items.library_id
      WHERE library_items.deleted_at IS NULL AND library_items.library_id IN (${placeholders(libIds.length)})
      GROUP BY tags.id, libraries.type
    `).all(...libIds) as TypeCountRow[];

    // The tree is readable by every signed-in user, so family counts need no scoping.
    const familyRows = db.prepare(`
      SELECT tags.id, tags.display_name AS name, COUNT(*) AS count
      FROM taggables
      JOIN tags ON tags.id = taggables.tag_id
      JOIN family_tree_persons ON family_tree_persons.id = taggables.entity_id
      WHERE taggables.entity_type = 'family_tree_person'
      GROUP BY tags.id
    `).all() as TagCountRow[];

    // Published stories, plus the viewer's own drafts — the same visibility rule
    // listStories applies, so a tag never counts a story you can't open.
    const storyRows = db.prepare(`
      SELECT tags.id, tags.display_name AS name, COUNT(*) AS count
      FROM taggables
      JOIN tags ON tags.id = taggables.tag_id
      JOIN stories ON stories.id = taggables.entity_id
      WHERE taggables.entity_type = '${STORY_ENTITY_TYPE}'
        AND (stories.status = 'published' OR stories.created_by = ? OR ? = 'admin')
      GROUP BY tags.id
    `).all(user.id, user.role) as TagCountRow[];

    // Albums and slideshows the viewer can actually reach. listAlbums /
    // listSlideshows own the "zero visible items hides it" rule, so ask them
    // rather than re-deriving it here.
    const galleryScope = [...accessibleLibraryIds(user.id, user.role, "gallery")];
    const reachableSets = new Set([
      ...listAlbums(user, galleryScope).map((album) => album.id),
      ...listSlideshows(user, galleryScope).map((slideshow) => slideshow.id)
    ]);
    const setRows = (db.prepare(`
      SELECT tags.id, tags.display_name AS name, taggables.entity_id AS entity_id
      FROM taggables
      JOIN tags ON tags.id = taggables.tag_id
      WHERE taggables.entity_type IN ('gallery_album', 'gallery_slideshow')
    `).all() as (Pick<TagRow, "id"> & { name: TagRow["display_name"]; entity_id: TaggableRow["entity_id"] })[])
      .filter((row) => reachableSets.has(row.entity_id))
      .reduce((acc, row) => {
        const found = acc.get(row.id) ?? { id: row.id, name: row.name, count: 0 };
        found.count += 1;
        acc.set(row.id, found);
        return acc;
      }, new Map<string, { id: string; name: string; count: number }>());

    const byTag = new Map<string, {
      name: string; count: number;
      audiobookCount: number; ebookCount: number; galleryCount: number;
      familyCount: number; storyCount: number; documentCount: number;
    }>();
    const entry = (id: string, name: string) => {
      const found = byTag.get(id)
        ?? { name, count: 0, audiobookCount: 0, ebookCount: 0, galleryCount: 0, familyCount: 0, storyCount: 0, documentCount: 0 };
      byTag.set(id, found);
      return found;
    };
    for (const row of itemRows) {
      const tag = entry(row.id, row.name);
      tag.count += row.count;
      if (row.type === "audiobook") tag.audiobookCount += row.count;
      else if (row.type === "ebook") tag.ebookCount += row.count;
      else if (row.type === "gallery") tag.galleryCount += row.count;
      // Only ever counted for someone who may open the library from here: a
      // document library is not among libIds from outside or on a linked display.
      else if (row.type === "document") tag.documentCount += row.count;
    }
    // Documents keep their tags in the documents database (document/tags.ts),
    // matched to everything else's by the normalised name. Counted only over the
    // libraries this person may open from here, and none while documents are
    // locked: the stand-in database has no tags in it.
    const documentRows = documentTagCounts([...accessibleLibraryIds(user.id, user.role, "document")]);
    if (documentRows.length > 0) {
      const idByKey = new Map((db.prepare("SELECT id, key FROM tags").all() as Pick<TagRow, "id" | "key">[]).map((row) => [row.key, row.id]));
      for (const row of documentRows) {
        const tag = entry(idByKey.get(row.key) ?? `document:${row.key}`, row.name);
        tag.count += row.count;
        tag.documentCount += row.count;
      }
    }
    for (const row of familyRows) {
      const tag = entry(row.id, row.name);
      tag.count += row.count;
      tag.familyCount += row.count;
    }
    for (const row of storyRows) {
      const tag = entry(row.id, row.name);
      tag.count += row.count;
      tag.storyCount += row.count;
    }
    // Albums and slideshows are gallery things, so they add to the gallery
    // count rather than earning scopes of their own — the tag toggle stays a
    // list of media types, not of container kinds.
    for (const row of setRows.values()) {
      const tag = entry(row.id, row.name);
      tag.count += row.count;
      tag.galleryCount += row.count;
    }

    const tags = [...byTag.values()].sort((a, b) =>
      b.count - a.count || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    return { tags };
  });

  // Everything carrying a given tag: books (audiobooks + ebooks), gallery
  // photos/videos, and family-tree people. The :name param is the tag's display
  // name; it's normalized to match tags.key.
  app.get("/api/library/tags/:name/books", { preHandler: app.authenticate }, async (request, reply) => {
    const name = decodeURIComponent((request.params as { name: string }).name);
    const user = request.user!;
    const key = normalizeText(name);
    const documentIds = [...accessibleLibraryIds(user.id, user.role, "document")];
    const documents = documentsWithTag(key, documentIds);
    // A tag only documents wear has no row in the shared table: it is a tag all
    // the same, to whoever may open one of those documents.
    const tag = db.prepare("SELECT id, display_name FROM tags WHERE key = ?").get(key) as Pick<TagRow, "id" | "display_name"> | undefined
      ?? (documents.length > 0 ? { id: `document:${key}`, display_name: documentTagName(key) ?? name } : undefined);
    if (!tag) {
      return reply.code(404).send({ error: "Tag not found" });
    }

    const books = crossTypeBooksByFilter(
      user.id,
      bookLibraryIds(user),
      "EXISTS (SELECT 1 FROM taggables WHERE taggables.entity_id = library_items.id AND taggables.entity_type = 'library_item' AND taggables.tag_id = ?)",
      [tag.id]
    );

    const galleryIds = [...accessibleLibraryIds(user.id, user.role, "gallery")];
    const photos = galleryIds.length === 0 ? [] : (db.prepare(`
      SELECT ${ASSET_COLUMNS}
      ${ASSET_JOINS}
      JOIN taggables ON taggables.entity_id = library_items.id
        AND taggables.entity_type = 'library_item' AND taggables.tag_id = ?
      WHERE library_items.deleted_at IS NULL
        AND library_items.library_id IN (${placeholders(galleryIds.length)})
      ORDER BY gallery_details.taken_at DESC, library_items.id DESC
    `).all(user.id, tag.id, ...galleryIds) as GalleryAssetRow[]).map(mapAsset);

    const taggedIds = new Set((db.prepare(`
      SELECT entity_id FROM taggables
      WHERE tag_id = ? AND entity_type IN ('gallery_album', 'gallery_slideshow')
    `).all(tag.id) as Pick<TaggableRow, "entity_id">[]).map((row) => row.entity_id));

    return reply.send({
      tag: {
        name: tag.display_name,
        books,
        photos,
        documents,
        people: listFamilyPersonsByTag(tag.id),
        stories: listStories(user, galleryIds, tag.id),
        // Reachability comes from the list functions; this only narrows to the
        // ones wearing the tag.
        albums: listAlbums(user, galleryIds).filter((album) => taggedIds.has(album.id)),
        slideshows: listSlideshows(user, galleryIds).filter((show) => taggedIds.has(show.id))
      }
    });
  });

  // The tags a selection of library items already carries — any type, photos or
  // books — and on how many of them. The shared bulk tag editor (web
  // shared/tags/BulkTagEditor) lists these before anything is added or taken off.
  // Only items the viewer can open are counted.
  const currentSchema = z.object({
    ids: z.array(z.string().trim().min(1).max(64)).min(1).max(1000)
  });

  app.post("/api/library/items/tags/current", { preHandler: app.authenticate, config: { previewSafe: true } }, async (request, reply) => {
    const parsed = parseBody(currentSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid selection", details: parsed.error });
    }
    const user = request.user!;
    const visible = parsed.data.ids.filter((id) => {
      const lib = getLibraryForBook(id);
      return !!lib && canUserAccessBook(id, lib, user.id, user.role, mediaKind(lib.type));
    });
    return reply.send(itemTagCounts(visible));
  });
}
