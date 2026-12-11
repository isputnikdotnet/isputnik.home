// People-in-photos queries and mutations for the gallery. Phase 1 is manual
// whole-photo tagging: a `gallery_people` row is a named person, and tagging a photo
// inserts a `gallery_faces` row with a NULL box. The optional face-recognition pass
// (Phase 2) reuses the same tables with real boxes + embeddings.
//
// Everything here is scoped to the gallery libraries a user can access — a person is
// global, but their photo list and face counts only ever include accessible,
// non-deleted assets, so a viewer never learns a person appears in a library they
// can't see.
import { nanoid } from "nanoid";
import { db } from "../../../db.js";
import { ASSET_COLUMNS, ASSET_JOINS, mapAsset, type GalleryAssetRow } from "./catalog-asset.js";
import { recomputeClusterCentroid } from "./faces/cluster.js";
import type { GalleryFaceRow, GalleryPersonRow, ItemMetadataRow } from "../../../db/rows.js";
import { galleryScopeSql, scopeIsEmpty } from "./app-files-access.js";
import { deletePersonGrants, movePersonGrants } from "./people-access.js";
import { movePrivatePersonNames, personNameSql, privateNameSql } from "./people-names.js";


export interface GalleryPersonSummary {
  id: string;
  /** The name this viewer sees: their private name, else the family name ('' unnamed). */
  name: string;
  /** The family's name for them ('' while unnamed), and this viewer's own, if any. */
  familyName?: string;
  privateName?: string | null;
  faceCount: number;
  coverUrl: string | null;
}

type PersonListRow = Pick<GalleryPersonRow, "id" | "name"> & {
  family_name: string;
  private_name: string | null;
  cover: ItemMetadataRow["cover_storage_key"] | null;
  cnt: number;
  face_thumb: GalleryFaceRow["thumb_storage_key"] | null;
};

// People with at least one accessible, non-deleted tagged asset. The cover is the
// most recently-taken such asset's thumbnail (window-function pick, mirroring the
// Folder view). Hidden people are omitted unless asked for.
export function listGalleryPeople(libIds: string[], includeHidden = false): GalleryPersonSummary[] {
  if (scopeIsEmpty(libIds)) return [];
  // On a photo shared by person, only the people shared count: a relative's People
  // page lists the people shared with them, not everyone at the party.
  const scope = galleryScopeSql(libIds, "li", { faceAlias: "gf" });
  const rows = db.prepare(`
    -- One row per (person, item): an auto pass can leave several face rows for the
    -- same person in one photo, so DISTINCT collapses them before counting. taken_at
    -- and cover are functionally dependent on item_id, so the row stays unique.
    WITH accessible AS (
      SELECT DISTINCT gf.person_id AS person_id, li.id AS item_id,
        gd.taken_at AS taken_at, im.cover_storage_key AS cover
      FROM gallery_faces gf
      JOIN library_items li ON li.id = gf.item_id AND li.deleted_at IS NULL AND ${scope.sql}
      JOIN gallery_details gd ON gd.item_id = li.id
      LEFT JOIN item_metadata im ON im.item_id = li.id
      WHERE gf.person_id IS NOT NULL AND gf.assignment != 'rejected'
    ),
    -- An explicit cover_item_id (set from the person's own "Set cover photo") beats
    -- everything below it: the most-recent-photo fallback here, and the auto
    -- cover_face_id in bestface. NULL leaves both fully automatic, as before.
    ranked AS (
      SELECT a.person_id, a.cover,
        ROW_NUMBER() OVER (PARTITION BY a.person_id
          ORDER BY (gp1.cover_item_id IS NOT NULL AND a.item_id = gp1.cover_item_id) DESC, a.taken_at DESC) AS rn,
        COUNT(*) OVER (PARTITION BY a.person_id) AS cnt
      FROM accessible a
      JOIN gallery_people gp1 ON gp1.id = a.person_id
    ),
    -- The avatar crop is picked per viewer, from faces on photos THEY can access — the
    -- global cover_face_id may point into a library this viewer can't see, and a face
    -- crop must never leak across library access. Prefer the person's chosen cover face
    -- (recomputeClusterCentroid picks the clearest REPRESENTATIVE face) when it's
    -- accessible; otherwise fall back to best det_score among the faces this viewer can
    -- see. This keeps a sharp but mis-clustered face from becoming the avatar. When an
    -- explicit cover_item_id is set, candidates are restricted to faces on THAT item —
    -- either a crop from it, or (via ranked, above) that item's whole-photo cover; never
    -- a sharper face from some other, un-chosen photo.
    bestface AS (
      SELECT gf.person_id AS person_id, gf.thumb_storage_key AS thumb,
        ROW_NUMBER() OVER (PARTITION BY gf.person_id
          ORDER BY (gf.id = gp2.cover_face_id) DESC, gf.det_score DESC) AS rn
      FROM gallery_faces gf
      JOIN gallery_people gp2 ON gp2.id = gf.person_id
      JOIN library_items li ON li.id = gf.item_id AND li.deleted_at IS NULL AND ${scope.sql}
      WHERE gf.person_id IS NOT NULL AND gf.assignment != 'rejected' AND gf.source = 'scan'
        AND gf.thumb_storage_key IS NOT NULL
        AND (gp2.cover_item_id IS NULL OR gf.item_id = gp2.cover_item_id)
    )
    SELECT gp.id, ${personNameSql("gp")} AS name, gp.name AS family_name, ${privateNameSql("gp")} AS private_name,
      ranked.cover AS cover, ranked.cnt AS cnt,
      bestface.thumb AS face_thumb
    FROM gallery_people gp
    JOIN ranked ON ranked.person_id = gp.id AND ranked.rn = 1
    LEFT JOIN bestface ON bestface.person_id = gp.id AND bestface.rn = 1
    ${includeHidden ? "" : "WHERE gp.hidden = 0"}
    ORDER BY (name = '') ASC, ranked.cnt DESC, name COLLATE NOCASE
  `).all(...scope.params, ...scope.params) as PersonListRow[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    familyName: r.family_name,
    privateName: r.private_name,
    faceCount: r.cnt,
    // Prefer a crop of the person's actual face; fall back to the whole-photo cover.
    // Face crops are content-addressed (the key changes when the representative face
    // changes), so tag them ?v=1 to let the browser cache them immutably — a People
    // grid of thousands of avatars otherwise re-fetches every one on every visit and
    // floods the cover route. The cover fallback is overwritten in place on rotate, so
    // it stays un-versioned (revalidated) to avoid a stale avatar after an edit.
    coverUrl: r.face_thumb
      ? `/api/library/covers/${r.face_thumb}?v=1`
      : r.cover ? `/api/library/covers/${r.cover}` : null
  }));
}

const personNamesStmt = db.prepare(`SELECT ${personNameSql("gp")} AS name, ${privateNameSql("gp")} AS private_name FROM gallery_people gp WHERE gp.id = ?`);

/** A person as the current viewer is shown them: the name they see, and both names. */
export function personViewOf(row: { id: string; name: string; cover_item_id: string | null }) {
  const names = personNamesStmt.get(row.id) as { name: string; private_name: string | null };
  return { id: row.id, name: names.name, familyName: row.name, privateName: names.private_name, coverItemId: row.cover_item_id };
}

export function getGalleryPersonRow(personId: string): { id: string; name: string; hidden: number; cover_item_id: string | null } | null {
  const row = db.prepare("SELECT id, name, hidden, cover_item_id FROM gallery_people WHERE id = ?").get(personId) as Pick<GalleryPersonRow, "id" | "name" | "hidden" | "cover_item_id"> | undefined;
  return row ?? null;
}

// A person's accessible photos, newest-first, paged. Returns null when the person
// doesn't exist — or is hidden and the caller may not see hidden people, so a hidden
// person is a 404 by direct id too, not just omitted from the list. An existing,
// visible person with no accessible photos returns an empty page.
export function getGalleryPersonPhotos(
  userId: string,
  libIds: string[],
  personId: string,
  limit: number,
  offset: number,
  includeHidden = false
) {
  const row = getGalleryPersonRow(personId);
  if (!row) return null;
  if (row.hidden && !includeHidden) return null;
  const person = personViewOf(row);
  if (scopeIsEmpty(libIds)) return { person, assets: [], total: 0 };
  // Photos shared by person count here only when THIS person is one of those shared.
  const scope = galleryScopeSql(libIds, "library_items", { onlyForPerson: personId });
  const itemFilter = `
    library_items.id IN (
      SELECT gf.item_id FROM gallery_faces gf
      WHERE gf.person_id = ? AND gf.assignment != 'rejected'
    )
    AND ${scope.sql} AND library_items.deleted_at IS NULL`;
  const total = (db.prepare(`
    SELECT COUNT(*) AS n FROM library_items
    JOIN gallery_details ON gallery_details.item_id = library_items.id
    WHERE ${itemFilter}
  `).get(personId, ...scope.params) as { n: number }).n;
  const rows = db.prepare(`
    SELECT ${ASSET_COLUMNS} ${ASSET_JOINS}
    WHERE ${itemFilter}
    ORDER BY gallery_details.taken_at DESC, library_items.id DESC
    LIMIT ? OFFSET ?
  `).all(userId, personId, ...scope.params, limit, offset) as GalleryAssetRow[];
  return { person, assets: rows.map(mapAsset), total };
}

// Exported for duplicates/items.ts, which moves face rows onto a kept copy and has to
// recount afterwards (two items collapsing into one changes the distinct-item tally).
export function recomputeFaceCount(personId: string) {
  db.prepare(`
    UPDATE gallery_people SET
      face_count = (
        SELECT COUNT(DISTINCT gf.item_id) FROM gallery_faces gf
        JOIN library_items li ON li.id = gf.item_id AND li.deleted_at IS NULL
        WHERE gf.person_id = ? AND gf.assignment != 'rejected'
      ),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE id = ?
  `).run(personId, personId);
}

export function createGalleryPerson(name: string): GalleryPersonSummary {
  const id = nanoid(16);
  db.prepare("INSERT INTO gallery_people (id, name) VALUES (?, ?)").run(id, name.trim());
  return { id, name: name.trim(), faceCount: 0, coverUrl: null };
}

// Finding a person by a typed name is people-names.ts (findPersonNamedFor,
// resolvePersonByName): a member's private names count too.

export function renameGalleryPerson(personId: string, name: string): boolean {
  const res = db.prepare(
    "UPDATE gallery_people SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
  ).run(name.trim(), personId);
  return res.changes > 0;
}

export function setGalleryPersonHidden(personId: string, hidden: boolean): boolean {
  const res = db.prepare(
    "UPDATE gallery_people SET hidden = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
  ).run(hidden ? 1 : 0, personId);
  return res.changes > 0;
}

// A cover must be a photo this person actually appears in (or null, to fall back to
// automatic) — same rule as gallery_albums/gallery_slideshows' cover_item_id.
export function setGalleryPersonCover(personId: string, itemId: string | null): boolean {
  if (itemId) {
    const member = db.prepare(
      "SELECT 1 FROM gallery_faces WHERE person_id = ? AND item_id = ? AND assignment != 'rejected'"
    ).get(personId, itemId);
    if (!member) return false;
  }
  const res = db.prepare(
    "UPDATE gallery_people SET cover_item_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
  ).run(itemId, personId);
  return res.changes > 0;
}

// Deleting a person removes its manual whole-photo tags (pure links, worthless once
// the person is gone) and unlinks any auto-detected faces (ON DELETE SET NULL keeps
// the box + embedding so they can re-cluster later). Either way no asset is lost.
export function deleteGalleryPerson(personId: string): boolean {
  return db.transaction(() => {
    db.prepare("DELETE FROM gallery_faces WHERE person_id = ? AND box_x IS NULL AND source = 'manual'").run(personId);
    // Whoever this person was shared with no longer sees photos through them.
    deletePersonGrants(personId);
    const res = db.prepare("DELETE FROM gallery_people WHERE id = ?").run(personId);
    return res.changes > 0;
  })();
}

// Merge one person into another: move all of the source's faces (manual tags and
// auto-detected) to the target, delete the source, and recompute the target's
// aggregates. Used to fix a person who got split into two clusters, or to fold an
// auto cluster into an already-named person. Returns false if either id is unknown.
export function mergeGalleryPeople(sourceId: string, targetId: string): boolean {
  if (sourceId === targetId) return false;
  const source = getGalleryPersonRow(sourceId);
  const target = getGalleryPersonRow(targetId);
  if (!source || !target) return false;
  db.transaction(() => {
    db.prepare("UPDATE gallery_faces SET person_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE person_id = ?").run(targetId, sourceId);
    // Carry the source's exclusions over to the target before it's deleted (cascade).
    db.prepare("UPDATE OR IGNORE gallery_face_exclusions SET person_id = ? WHERE person_id = ?").run(targetId, sourceId);
    // Shares of the source now reach the merged person (docs/people-sharing-plan.md).
    movePersonGrants(sourceId, targetId);
    // Members' private names come along; one already on the target wins (decision 10).
    movePrivatePersonNames(sourceId, targetId);
    db.prepare("DELETE FROM gallery_people WHERE id = ?").run(sourceId);
    // A merge is deliberate curation — anchor the target so reclustering re-unions the
    // merged groups instead of re-splitting them on the next scan.
    db.prepare("UPDATE gallery_people SET curated = 1 WHERE id = ?").run(targetId);
    recomputeClusterCentroid(targetId);
  })();
  return true;
}

// Move SOME of a person's photos to another person — the partial merge. A cluster
// that swept in a stranger can't be fixed by merging (that moves everything) or by
// removing (that only says "not this person"): the faces have to land on whoever
// they really are. Per photo, every non-rejected face currently assigned to the
// source moves to the target.
//
// Faces belonging to anyone else in the same photo are untouched — a group photo
// keeps its other people.
//
// The exclusion bookkeeping is what makes the correction stick across a rescan:
// the target's exclusion for that photo is cleared (we've just asserted it IS
// them, overriding any earlier "not this person"), and the source is excluded
// from it. The move is photo-level, not face-level — the UI picks photos — so
// after it the source has no faces left there by construction, and excluding it
// is simply the durable form of what the user just said.
// Returns the number of photos actually changed, or null if either id is unknown.
export function reassignPersonPhotos(sourceId: string, targetId: string, itemIds: string[]): number | null {
  if (sourceId === targetId) return null;
  if (!getGalleryPersonRow(sourceId) || !getGalleryPersonRow(targetId)) return null;
  if (itemIds.length === 0) return 0;

  const moveFaces = db.prepare(`
    UPDATE gallery_faces SET person_id = ?, assignment = 'confirmed',
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE item_id = ? AND person_id = ? AND assignment != 'rejected'
  `);
  const clearTargetExclusion = db.prepare(
    "DELETE FROM gallery_face_exclusions WHERE item_id = ? AND person_id = ?"
  );
  const excludeSource = db.prepare(
    "INSERT OR IGNORE INTO gallery_face_exclusions (item_id, person_id) VALUES (?, ?)"
  );

  const moved = db.transaction(() => {
    let count = 0;
    for (const itemId of itemIds) {
      if (moveFaces.run(targetId, itemId, sourceId).changes === 0) continue;
      count++;
      clearTargetExclusion.run(itemId, targetId);
      excludeSource.run(itemId, sourceId);
    }
    if (count > 0) {
      // Same reasoning as a merge: a hand-moved photo is deliberate curation, so
      // anchor the target against the next reclustering pass.
      db.prepare("UPDATE gallery_people SET curated = 1 WHERE id = ?").run(targetId);
      recomputeClusterCentroid(targetId);
      recomputeClusterCentroid(sourceId);
    }
    return count;
  })();
  return moved;
}

export function getGalleryFaceRow(faceId: string): Pick<GalleryFaceRow, "id" | "item_id" | "person_id" | "assignment" | "source"> | null {
  const row = db.prepare("SELECT id, item_id, person_id, assignment, source FROM gallery_faces WHERE id = ?")
    .get(faceId) as Pick<GalleryFaceRow, "id" | "item_id" | "person_id" | "assignment" | "source"> | undefined;
  return row ?? null;
}

// Whether a person still shows in a photo through some other row than `faceId` —
// a second detected face, or a whole-photo tag. Decides whether taking one face
// away from them may also say "they are not in this photo at all".
function personStillInPhoto(itemId: string, personId: string, faceId: string): boolean {
  return Boolean(db.prepare(
    "SELECT 1 FROM gallery_faces WHERE item_id = ? AND person_id = ? AND id != ? AND assignment != 'rejected'"
  ).get(itemId, personId, faceId));
}

// Say who ONE detected face is. Unlike a photo-level move this touches just the
// face picked on the photo, so a group shot keeps everyone else where they were.
//
// 'confirmed' pins the face: clustering leaves a confirmed face with its person
// (cluster.ts), and a rescan carries it over to the re-detected box (scanner.ts).
// Exclusions follow what was said: the new person is plainly in the photo, and
// the old one is excluded only when this face was their last trace in it.
// Returns false when the face or person is unknown.
export function assignGalleryFace(faceId: string, personId: string): boolean {
  const face = getGalleryFaceRow(faceId);
  if (!face || face.source !== "scan") return false;
  if (!getGalleryPersonRow(personId)) return false;
  const previous = face.assignment !== "rejected" ? face.person_id : null;
  db.transaction(() => {
    db.prepare(`
      UPDATE gallery_faces SET person_id = ?, assignment = 'confirmed',
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ?
    `).run(personId, faceId);
    db.prepare("DELETE FROM gallery_face_exclusions WHERE item_id = ? AND person_id = ?").run(face.item_id, personId);
    // A whole-photo tag for the same person is now said better by the face itself.
    db.prepare(
      "DELETE FROM gallery_faces WHERE item_id = ? AND person_id = ? AND box_x IS NULL AND source = 'manual'"
    ).run(face.item_id, personId);
    if (previous && previous !== personId && !personStillInPhoto(face.item_id, previous, faceId)) {
      db.prepare("INSERT OR IGNORE INTO gallery_face_exclusions (item_id, person_id) VALUES (?, ?)").run(face.item_id, previous);
    }
    // Deliberate curation, as with a merge or a move: anchor the person so the
    // next clustering pass keeps them.
    db.prepare("UPDATE gallery_people SET curated = 1 WHERE id = ?").run(personId);
    recomputeClusterCentroid(personId);
    if (previous && previous !== personId) recomputeClusterCentroid(previous);
  })();
  return true;
}

// "This face is not them": the one face leaves its person and stays on the photo
// as nobody, ready to be named. The person is excluded from the photo only when
// nothing else of them is left in it, so a wrong box in a photo they really are
// in doesn't take them out of it. Returns false when the face is unknown.
export function rejectGalleryFace(faceId: string): boolean {
  const face = getGalleryFaceRow(faceId);
  if (!face || face.source !== "scan") return false;
  const previous = face.assignment !== "rejected" ? face.person_id : null;
  db.transaction(() => {
    db.prepare(
      "UPDATE gallery_faces SET assignment = 'rejected', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
    ).run(faceId);
    if (previous && !personStillInPhoto(face.item_id, previous, faceId)) {
      db.prepare("INSERT OR IGNORE INTO gallery_face_exclusions (item_id, person_id) VALUES (?, ?)").run(face.item_id, previous);
    }
    if (previous) recomputeClusterCentroid(previous);
  })();
  return true;
}

// "Review N" before sharing (docs/people-sharing-plan.md, D6): of a person's photos
// matched only automatically, the right ones become confirmed — and so shared —
// and on the wrong ones each of their faces is said not to be them, exactly as
// rejecting it one by one would. A photo with no automatic face of theirs is left
// alone either way. Returns how many photos each list changed.
export function confirmPersonPhotos(personId: string, confirmIds: string[], rejectIds: string[]): { confirmed: number; rejected: number } | null {
  if (!getGalleryPersonRow(personId)) return null;
  const autoFaces = db.prepare(`
    SELECT id FROM gallery_faces
    WHERE person_id = ? AND item_id = ? AND assignment IN ('auto', 'suggested') AND source = 'scan'
  `);
  const confirm = db.prepare(`
    UPDATE gallery_faces SET assignment = 'confirmed', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE person_id = ? AND item_id = ? AND assignment IN ('auto', 'suggested')
  `);
  let confirmed = 0;
  let rejected = 0;
  db.transaction(() => {
    for (const itemId of new Set(confirmIds)) {
      if (confirm.run(personId, itemId).changes > 0) confirmed += 1;
    }
    for (const itemId of new Set(rejectIds)) {
      const faces = autoFaces.all(personId, itemId) as Pick<GalleryFaceRow, "id">[];
      for (const face of faces) rejectGalleryFace(face.id);
      if (faces.length > 0) rejected += 1;
    }
    // A confirmed face pins the cluster; a rejected one leaves it. Both move the
    // centroid and the count the People page shows.
    recomputeClusterCentroid(personId);
    recomputeFaceCount(personId);
  })();
  return { confirmed, rejected };
}

// Tag one photo with a person (manual, whole-photo). Idempotent: re-tagging the same
// person on the same photo is a no-op. Returns false if the person doesn't exist.
export function tagAssetPerson(itemId: string, personId: string): boolean {
  const person = db.prepare("SELECT id FROM gallery_people WHERE id = ?").get(personId) as Pick<GalleryPersonRow, "id"> | undefined;
  if (!person) return false;
  const existing = db.prepare(
    "SELECT id FROM gallery_faces WHERE item_id = ? AND person_id = ? AND box_x IS NULL AND source = 'manual'"
  ).get(itemId, personId) as Pick<GalleryFaceRow, "id"> | undefined;
  if (!existing) {
    db.prepare(
      "INSERT INTO gallery_faces (id, item_id, person_id, assignment, source) VALUES (?, ?, ?, 'confirmed', 'manual')"
    ).run(nanoid(16), itemId, personId);
    recomputeFaceCount(personId);
  }
  // Re-adding a person clears any prior "not this person" exclusion for this photo.
  db.prepare("DELETE FROM gallery_face_exclusions WHERE item_id = ? AND person_id = ?").run(itemId, personId);
  return true;
}

// Remove a person from a photo — works for both how a person got attached:
//   • manual whole-photo tags are deleted outright;
//   • auto-detected faces are marked 'rejected', so they leave the cluster, stop
//     counting, and are NOT re-clustered back to the same person on the next pass.
// Recomputes the person's aggregates afterwards. This is the single "not this person
// in this photo" action used by both the lightbox chip and the person page.
export function untagAssetPerson(itemId: string, personId: string): void {
  const changed = db.transaction(() => {
    const del = db.prepare(
      "DELETE FROM gallery_faces WHERE item_id = ? AND person_id = ? AND box_x IS NULL AND source = 'manual'"
    ).run(itemId, personId).changes;
    const rejected = db.prepare(
      "UPDATE gallery_faces SET assignment = 'rejected', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE item_id = ? AND person_id = ? AND source = 'scan' AND assignment != 'rejected'"
    ).run(itemId, personId).changes;
    // Record the correction so a future rescan re-applies it (durable for named people).
    db.prepare("INSERT OR IGNORE INTO gallery_face_exclusions (item_id, person_id) VALUES (?, ?)").run(itemId, personId);
    return del + rejected;
  })();
  if (changed > 0) recomputeClusterCentroid(personId);
}
