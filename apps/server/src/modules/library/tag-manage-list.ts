// The admin Tags page's list: every tag with how many things in each
// application wear it, so the page can filter by "Used in" and an
// application's workspace can open it on its own tags.
//
// Documents keep their tags in the documents database (document/tags.ts),
// matched to everything else's by key. They are counted here only over the
// document libraries the viewing administrator may open, and only while
// documents are unlocked — the stand-in database has none. A tag only documents
// wear has no row in `tags`; it is listed as `document:<key>` and can be renamed
// or deleted from the page like any other (categories-routes.ts).
import { db } from "../../db.js";
import type { TagRow } from "../../db/rows.js";
import { accessibleLibraryIds } from "./shared/library-access.js";
import { documentTagCounts } from "./document/tags.js";
import { documentsLocked } from "./document/sealed/library.js";
import { STORY_ENTITY_TYPE } from "../stories/stories.js";
import { STORY_AUDIO_ENTITY_TYPE } from "../stories/audio.js";
import { QUOTE_ENTITY_TYPE } from "./quotes.js";

export const DOCUMENT_TAG_PREFIX = "document:";

/** The applications a tag's uses are counted under. */
export type TagApp = "gallery" | "ebooks" | "audiobooks" | "videos" | "documents" | "stories" | "quotes" | "familyTree" | "other";

export interface ManagedTag {
  id: string;
  name: string;
  /** Uses per application. Documents: only libraries this administrator may open. */
  uses: Record<TagApp, number>;
}

const LIBRARY_APP: Record<string, TagApp> = {
  gallery: "gallery",
  ebook: "ebooks",
  audiobook: "audiobooks",
  video: "videos",
  document: "documents"
};

const ENTITY_APP: Record<string, TagApp> = {
  gallery_album: "gallery",
  gallery_slideshow: "gallery",
  [STORY_ENTITY_TYPE]: "stories",
  [STORY_AUDIO_ENTITY_TYPE]: "stories",
  [QUOTE_ENTITY_TYPE]: "quotes",
  family_tree_person: "familyTree"
};

function emptyUses(): Record<TagApp, number> {
  return { gallery: 0, ebooks: 0, audiobooks: 0, videos: 0, documents: 0, stories: 0, quotes: 0, familyTree: 0, other: 0 };
}

export function listManagedTags(user: { id: string; role: string }): { tags: ManagedTag[]; documentsLocked: boolean } {
  const tags = db.prepare("SELECT id, key, display_name FROM tags").all() as Pick<TagRow, "id" | "key" | "display_name">[];
  const byId = new Map<string, ManagedTag>();
  const idByKey = new Map<string, string>();
  for (const tag of tags) {
    byId.set(tag.id, { id: tag.id, name: tag.display_name, uses: emptyUses() });
    idByKey.set(tag.key, tag.id);
  }

  const itemRows = db.prepare(`
    SELECT taggables.tag_id AS tagId, libraries.type AS type, COUNT(*) AS count
    FROM taggables
    JOIN library_items ON library_items.id = taggables.entity_id AND library_items.deleted_at IS NULL
    JOIN libraries ON libraries.id = library_items.library_id
    WHERE taggables.entity_type = 'library_item'
    GROUP BY taggables.tag_id, libraries.type
  `).all() as { tagId: string; type: string; count: number }[];
  for (const row of itemRows) {
    const tag = byId.get(row.tagId);
    if (tag) tag.uses[LIBRARY_APP[row.type] ?? "other"] += row.count;
  }

  const otherRows = db.prepare(`
    SELECT tag_id AS tagId, entity_type AS entityType, COUNT(*) AS count
    FROM taggables
    WHERE entity_type != 'library_item'
    GROUP BY tag_id, entity_type
  `).all() as { tagId: string; entityType: string; count: number }[];
  for (const row of otherRows) {
    const tag = byId.get(row.tagId);
    if (tag) tag.uses[ENTITY_APP[row.entityType] ?? "other"] += row.count;
  }

  const locked = documentsLocked();
  if (!locked) {
    for (const row of documentTagCounts([...accessibleLibraryIds(user.id, user.role, "document")])) {
      const id = idByKey.get(row.key) ?? `${DOCUMENT_TAG_PREFIX}${row.key}`;
      const tag = byId.get(id) ?? { id, name: row.name, uses: emptyUses() };
      tag.uses.documents += row.count;
      byId.set(id, tag);
    }
  }

  const list = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return { tags: list, documentsLocked: locked && db.prepare("SELECT 1 FROM libraries WHERE type = 'document' LIMIT 1").get() != null };
}

/** The key of a document-only tag this administrator may see, or null. */
export function visibleDocumentTagKey(id: string, user: { id: string; role: string }): string | null {
  if (!id.startsWith(DOCUMENT_TAG_PREFIX)) return null;
  const key = id.slice(DOCUMENT_TAG_PREFIX.length);
  if (!key || documentsLocked()) return null;
  const visible = documentTagCounts([...accessibleLibraryIds(user.id, user.role, "document")]);
  return visible.some((row) => row.key === key) ? key : null;
}
