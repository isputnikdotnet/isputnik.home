// "Forget everything about faces in this library" — removes all face-recognition data
// for one gallery library: detected faces, their per-photo scan markers, and exclusions
// (manual whole-photo tags included). Orphaned face-crop thumbnails are deleted
// best-effort. Re-clusters afterwards so people built only from this library's faces are
// pruned (unnamed) or have their centroids recomputed. The library's photos and any
// named global people that also appear elsewhere are left intact.
//
// Kept separate from scanner.ts so callers (and tests) don't pull in the native
// onnxruntime detector just to clear data.
import { db } from "../../../../db.js";
import { clusterGalleryFaces } from "./cluster.js";
import { removeFaceCropFiles } from "./crop-files.js";
import type { GalleryFaceRow } from "../../../../db/rows.js";

export async function clearLibraryFaceData(
  libraryId: string,
  options: { keepHandTags?: boolean } = {}
): Promise<{ faces: number; photos: number }> {
  const itemFilter = "item_id IN (SELECT id FROM library_items WHERE library_id = ?)";
  // keepHandTags: only what the scan found goes — the owner of a personal library turning
  // faces off keeps the people they tagged by hand, and the "not this person" marks
  // that go with them (docs/personal-faces-plan.md, decision 3).
  const faceFilter = options.keepHandTags ? `${itemFilter} AND source = 'scan'` : itemFilter;

  const faces = (db.prepare(
    `SELECT COUNT(*) AS n FROM gallery_faces WHERE ${faceFilter}`
  ).get(libraryId) as { n: number }).n;
  const photos = (db.prepare(
    `SELECT COUNT(*) AS n FROM gallery_face_scans WHERE ${itemFilter}`
  ).get(libraryId) as { n: number }).n;
  const thumbKeys = db.prepare(
    `SELECT thumb_storage_key AS k FROM gallery_faces WHERE thumb_storage_key IS NOT NULL AND ${faceFilter}`
  ).all(libraryId) as { k: NonNullable<GalleryFaceRow["thumb_storage_key"]> }[];

  db.transaction(() => {
    db.prepare(`DELETE FROM gallery_faces WHERE ${faceFilter}`).run(libraryId);
    db.prepare(`DELETE FROM gallery_face_scans WHERE ${itemFilter}`).run(libraryId);
    if (!options.keepHandTags) db.prepare(`DELETE FROM gallery_face_exclusions WHERE ${itemFilter}`).run(libraryId);
  })();

  // Re-cluster the surviving faces (other libraries) and prune now-empty unnamed people.
  await clusterGalleryFaces();

  removeFaceCropFiles(thumbKeys.map((r) => r.k));

  return { faces, photos };
}
