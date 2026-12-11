# Gallery library (photos + videos)

The gallery is a media type for photos and videos, modelled on Google Photos /
Immich rather than the book-like types. Its defining choice:

> **One asset = one item.** Every photo and every video is its own
> `library_items` row (`type = 'gallery'`), unlike audiobooks (a folder of tracks)
> or ebooks (a basename group of formats). This is what lets the same set of assets
> be browsed two ways.

## Three views over one asset set

- **Timeline** (default) — assets newest-first by `gallery_details.taken_at`
  (EXIF date, then a date in the filename, then file mtime — see [Scan
  pipeline](#when-was-it-taken)), grouped into month headers in the UI.
- **Folder** — a file-explorer over the on-disk directory structure, for libraries
  that keep their own folder layout (the common case for a read-only source).
- **Map** — geotagged assets plotted on a Leaflet/OpenStreetMap map with clustered
  thumbnail pins; clicking a pin opens the asset in the lightbox. The tab only
  appears when the scope has geotagged assets (`galleryFacets().withGps > 0`).

All are queries over the same rows (`modules/library/gallery/catalog.ts`); the
view toggle is pure UI. Source files are never modified — the same safety rule as
every other library type.

## Search & advanced filters

The Timeline is the searchable/filterable view (searching or filtering from the
Folder view pulls you into it, like the audiobook catalog):

- **Text search** (`q`) matches the title, description/caption, any folder or
  file-name segment, and tagged people's names.
- **Advanced filters** (the Filter button, same UI as audiobooks — the shared
  `web/src/shared/FacetFilter.tsx` panel + chips): **People** (named
  `gallery_people`), **Years**, **Date taken** (inclusive From/To range),
  **Tags**, **Cameras** (one display string per make/model, deduplicated when the
  model embeds the make), **File size** (fixed buckets: <1 MB, 1–5 MB, 5–25 MB,
  25 MB+), and **Location** (has / has no GPS). Lists are OR within a facet, AND
  across facets. The media-type filter (photos/videos) stays in the header dropdown.
- Option lists come from `GET /api/library/gallery/facets` (people/tags/cameras/
  years, scoped to accessible libraries); filter arrays go in the
  `POST /api/library/gallery/timeline` body as `filters`.

## Memories ("On this day")

`GET /api/library/gallery/memories` returns past-year assets whose `taken_at`
matches today's month/day, grouped by year (newest first) with per-year counts.
The match widens until it finds something — exact day → ±3 days → same month —
and reports which tier matched as `precision` (`day` / `near` / `month`) so the
UI can label the row honestly. The current year is excluded, and undated assets
never match. `date` is the **client's** local calendar date (the server may sit
in another timezone); `perYear` caps items per year group.

Three surfaces consume it (`queryGalleryMemories` in `catalog-memories.ts`):

- a **Memories view** (`/gallery/memories`, also a gallery tab that appears
  whenever memories exist) — one section per year with a date heading
  ("July 6, 2014 · 12 years ago"), photo grids feeding the lightbox over the
  **flattened** cross-year list, so Next flows from one year into the next.
- a **Memories strip** above the gallery Timeline — one large card per year
  ("2019 · 12 photos"); tapping opens the Memories view anchored at that year.
  Hidden while searching, filtering, or selecting.
- an **"On this day" Home row** (the gallery's first Home presence) — one tile
  per year, linking to `/gallery/memories`. Desktop only, hidden when there is
  nothing day-precise to show (the month-wide fallback stays off the dashboard).

## Scan pipeline

`modules/library/gallery/scanner.ts` walks the configured photo/video extensions
(symlink-safe, dot-folders skipped). For each file:

1. **Skip unchanged** — if size + mtime match the stored `gallery_details` row and a
   preview already exists, the file is left untouched (a rescan only does new/changed
   work). Two cheap backfills still run on that path, for rows cataloged before the
   feature existed: the perceptual hash, and a filename date (see below).
2. **Metadata** (`media.ts`, when *File metadata* is enabled):
   - photos — dimensions/orientation via `sharp`; date / GPS / camera via `exifr`.
   - videos — dimensions / duration / creation time via `ffprobe`.
3. **Thumbnails** (`media.ts`) — a grid cover (~400px) + a lightbox preview (~1600px),
   both WebP via `sharp`. For videos the source is an `ffmpeg` poster frame.
4. **Upsert** — `library_items` + `gallery_details` + a minimal `item_metadata`
   row (title = filename, `cover_storage_key` = the grid thumbnail).

Every probe degrades gracefully: if `ffmpeg`/`ffprobe` are missing or a file can't
be decoded, the asset is still indexed (just without dimensions/thumbnail). The scan
runs on the shared job queue (`SCAN_GALLERY_LIBRARY`), mirroring the ebook worker.

### When was it taken?

`taken_at` is resolved in three steps: **EXIF → filename → mtime.**

The middle step (`filename-date.ts`) exists because mtime is a lie on any photo that
has been copied, synced or restored — a 2012 photo through OneDrive arrives with a
2025 timestamp — while metadata-stripped exports (phone, WhatsApp, Takeout,
screenshots) usually carry the real date in the name. It reads the delimited form
(`2012-12-02T16-38-20`, `2012-12-02 16.38.20`) and the compact ones (`IMG_20121202_163820`,
`PXL_20121202_163820123`, `IMG-20121202-WA0001`), and treats the result as local wall
time, matching how `exifr` hands back EXIF's naive timestamps.

A wrong guess here would date a photo confidently and wrongly, so matching is strict:
the digits must not sit inside a longer number, the calendar date must exist (30
February is rejected, not rolled forward), and the year must be between 1900 and next
year. An invalid *time* degrades to midnight rather than voiding the date. Anything
short of that returns null and mtime takes over.

Existing rows are repaired without a forced rescan: on the skip-unchanged path, a row
whose `taken_at` equals its `modified_at` — the fingerprint of the mtime fallback —
gets the filename date if there is one. `taken_at_source = 'manual'` is never touched.
The source column stays `scan`, since a filename date *is* scanner-derived; splitting
it out would mean rewriting a CHECK constraint for no behavioural gain.

Two edge cases the pipeline handles explicitly:

- **Formats sharp can't read** (BMP is the common one — the prebuilt libvips has no
  BMP loader): the photo is re-decoded to JPEG via the bundled `ffmpeg` and the
  thumbnail/metadata/face-detection paths retry from that buffer
  (`media.ts decodePhotoToJpeg`). Dimensions come from `ffprobe` in that case.
- **Zero-byte files** (failed copies, placeholders, copies still in flight) are
  skipped entirely — nothing can render them; a later scan picks them up if they
  gain content, and an already-indexed empty file is reconciled away.

**External dependencies:** `exifr` (npm) for EXIF; `ffmpeg`/`ffprobe` (system
binaries, installed in the Docker image) for video. Range *streaming* of the
original video uses plain `fs` + the shared `parseRangeHeader` — ffmpeg is only for
poster extraction.

## Serving

- Thumbnails + previews are served by the existing `/api/library/covers/*` route
  (keyed by storage key) — no gallery-specific image route.
- The original photo/video streams from `GET /api/library/gallery/assets/:id/file`
  with HTTP range support (`stream.ts`), so `<video>` can seek.

## Schema

`gallery_details` (1:1 with `library_items`): `kind` (`photo`|`video`),
`relative_path`, `mime_type`, `size`, `width`, `height`, `orientation`,
`duration_seconds`, `taken_at`, `modified_at`, `gps_lat`/`gps_lng`,
`camera_make`/`camera_model`, `preview_storage_key`. Indexed on `taken_at` for the
Timeline. See `db/schema.sql` and migration 5.

## Cross-type systems

Gallery is **not** a `BOOK_LIBRARY_TYPES` member — it stays out of the genre
Categories taxonomy and the book-only Home feeds. It does join the polymorphic,
item-keyed systems:

- **Tags**, **Likes** (`item_saves`), **Recycle Bin** — work per asset
  unchanged (the asset's `folder_path` is a single file, so trash moves that file).
- **Collections** — gallery assets are collectable (`collections/hydrators.ts`,
  `entityType = "library_item"`, `libraries.type = 'gallery'`), so a Collection
  works as a photo set. Surfaced via **Add to collection** in the lightbox and
  the multi-select bar (batch: `POST /api/collections/:id/items/batch`).
- **Multi-select bar** (Timeline + Folders) — Select mode is open to every
  member: **Like** (`POST /api/library/books/bulk-save`, one request per
  selection), **Add to collection**, **Share** (curators), and **Delete**
  (delete rights only). Day headers select whole days.
- **Shares** — the `libraries.type → module` map (`mediaKind`) resolves `'gallery'`,
  so both user-to-user item shares and anonymous **guest links** are namespaced
  correctly. A guest link opens a self-contained viewer (photo inline / `<video>`
  with range seeking) plus a single-file download — see `shares/guest-routes.ts` (the
  `module === "gallery"` branches) and `SharePage`'s `GalleryShareView`.
- **Quick links (multi-photo guest shares)** — the bulk bar's Share creates one
  guest link over a snapshot of the selection (`share_link_items`, module
  `'gallery_set'`; only items the sharer can curate are included). The public
  page renders a grid + keyboard-navigable viewer with per-item downloads; all
  member media routes are token-scoped (`/api/share/:token/items/:itemId/…`)
  and set membership is the authorization. Create via `POST /api/shares/set`,
  list via `GET /api/shares/sets`, revoke via the shared `DELETE /api/shares/:id`.
  Design notes: [gallery-memories-albums-proposal.md](gallery-memories-albums-proposal.md)
  (Phase 2.5).

## Albums & slideshows

- **Albums** organize: hand-curated photo sets spanning every gallery library,
  viewable by all members and editable by creator + admins, with their own live
  guest/user shares (see [sharing.md](sharing.md)).
- **Slideshows** present: an ordered set with transitions, per-photo timing, music,
  a full-screen player, and an **MP4 movie export** (title card, save-to-library,
  Tasks-page progress). Suggested slideshows cluster moments from time/GPS/people
  and skip near-duplicate shots via a perceptual fingerprint
  (`gallery_details.phash`). Full behavior:
  [gallery-slideshows.md](gallery-slideshows.md).

## API

| Method | Path | Purpose |
|---|---|---|
| POST/GET/PATCH/DELETE | `/api/library/gallery-libraries[/:id]` | Library CRUD (admin) |
| POST | `/api/library/gallery-libraries/:id/rescan` | Queue a rescan |
| POST | `/api/library/gallery-libraries/:id/assets/upload` | Upload photos/videos (multipart batch; upload permission) |
| POST | `/api/library/gallery/timeline` | Paged date timeline (scope, kinds, q, `filters`: people/tags/years/taken/cameras/sizes/location) |
| GET | `/api/library/gallery/memories` | "On this day": past-year assets matching today's month/day, grouped by year (`date` = client's local day, `perYear` cap, `precision` tier) |
| GET | `/api/library/gallery/folders` | Folder listing (subfolders + assets) |
| GET | `/api/library/gallery/facets` | Filter options (people/tags/cameras/years) + kind counts + geotagged count (`withGps`) |
| GET | `/api/library/gallery/map` | Geotagged assets as lightweight markers (scope/kind, capped at 5000) |
| GET | `/api/library/gallery/assets/:id` | Single asset detail |
| PATCH | `/api/library/gallery/assets/:id` | Edit title/caption, description, date taken, tags (write access) |
| GET | `/api/library/gallery/assets/:id/file` | Original photo/video (range) |

**Editing.** The lightbox's side panel (`GalleryLightboxPanel.tsx`, three tabs —
see `lightbox-panel.md`) edits description, **date taken** (drives the Timeline),
place, tags, people and the pin (write access required). Edits
set `item_metadata.source = 'manual'` and `gallery_details.taken_at_source =
'manual'`, so a later rescan refreshes the thumbnail/technical fields but never
clobbers the hand-edited values. The name and the technical fields (dimensions,
size, camera) stay read-only, on the File tab.

## Uploads

Managed galleries accept uploads via `POST …/assets/upload` (gated by the library's
`upload` permission, refused on external/read-only libraries). It reuses the shared
streaming uploader (`receiveUploadBatch`) and the multi-file / whole-folder
`FileUpload` dropzone: every file becomes its own asset, streamed into a hidden
`.upload-*` staging folder, moved into the library root under a unique name, then
cataloged immediately with `scanSingleGalleryFile` (EXIF + thumbnails). Folders
flatten into the filename, like the other library uploaders. Uploaded files land in
the library root; on-disk subfolder organization is a future nicety.

## Map view

`GalleryMap.tsx` is plain Leaflet (no react-leaflet) driven via a ref + effects, with
`leaflet.markercluster` for clustering. It's **lazy-loaded** (`React.lazy`), so the
~140 KB of Leaflet only ships when a user opens the Map tab — it stays off the
initial bundle that Timeline/Folder browsing uses. Base tiles come from
OpenStreetMap; markers are divIcon thumbnail pins, and clicking one fetches the full
asset (`getGalleryAsset`) to open the lightbox. The lightbox panel's **Map** tab
embeds a small one-marker location map (`GalleryMiniMap.tsx`, likewise lazy-loaded
and sharing the Leaflet chunk) for any geotagged asset, above the plain-coordinate
OpenStreetMap link.

**CSP exception.** OSM raster tiles are the *only* external resource the app loads.
Leaflet requests them as `<img>`, so `imgSrc` in the server's helmet config allows
`https://tile.openstreetmap.org` and `https://*.tile.openstreetmap.org` (nothing uses
`connect-src` for tiles). This does mean a browser viewing the Map reveals the
approximate locations of geotagged photos to the OSM tile host — an accepted
trade-off for the slippy-map UX. A future option is an admin-configurable tile URL so
a privacy-conscious deployment can self-host tiles.

## Face recognition

On-device face detection + grouping, nothing leaves the machine. Code lives under
`modules/library/gallery/faces/`. Since 4.65 the detection itself (decode →
detect → embed → crop) runs in the **isputnik.faces** container
(`docs/face-engine-plan.md`): `detector.ts` picks the container when one is
paired on Settings › Apps, else the in-process path below — which exists only in
a source checkout since 4.65.1, when `onnxruntime-node` became a dev dependency
and the image stopped carrying the models. The scanner asks it one photo at a
time and gets faces with their crops back. The model id is the same either way,
so nothing is re-embedded when an install switches.

**Pipeline** (`arcface.ts`): InsightFace SCRFD-500MF detector → 5-point similarity-warp
alignment to 112×112 → ArcFace **ResNet50** recogniser (`w600k_r50`) → 512-d L2-normalised
embedding (cosine = dot product). Runs on `onnxruntime-node` (CPU by default; set
`FACE_ORT_PROVIDERS=cuda,cpu` / `dml,cpu` to try an accelerator). CPU fallback is
automatic at both model **load** and — because DirectML can accept a model and still
reject an op mid-run — at **execution** time: the first runtime failure rebuilds the
engine CPU-only, retries the photo, and stays on CPU until restart. Both models load from
`apps/server/models/face/`. The 2.5 MB detector (`det_500m.onnx`) is in the repo; the
167 MB recogniser (`w600k_r50.onnx`) is **not** — it comes from a GitHub release asset via
`npm run fetch:face-model` (the Docker build runs the same script, see
`scripts/fetch-face-model.mjs`). It lived in git-LFS until the LFS budget ran out and took
every image build down with it at checkout. Face scanning is the only feature that needs
it; without it the rest of the app runs fine. The engine loads
lazily on first detection and disables sharp's cache for the duration (a scan sees only
unique images). Faces of one photo are recognised in a single batched `rec.run` on CPU;
on a GPU provider they run one at a time instead (DirectML rejects the dynamic batch dim
at execution time — the model is exported as `[1,3,112,112]`).

**CPU budget / responsiveness.** Left unbounded, onnxruntime's CPU provider runs the
ResNet50 with `intraOpNumThreads` = every core and sharp's decode pool piles on, so a
scan pegs all cores and starves Node's event loop — the web UI goes unresponsive for the
whole run. Both are therefore capped to `faceScanThreadBudget()` — `cores − 1` by default,
leaving a core for the server (and sqlite, which is synchronous). Override with
`FACE_ORT_THREADS=<n>` (e.g. `1` to throttle hardest on a small box, or a higher number to
finish faster at the cost of responsiveness). The cap is set on the onnxruntime session
options and via `sharp.concurrency()`.

**Module layout:**
- `detector.ts` — which finds faces: the container (`engine-client.ts`) or `arcface.ts`; one shape back.
- `engine-client.ts` — the calls to isputnik.faces (`POST /faces/api/detect`, health).
- `gateway-plugin.ts` — the container's gateway (admin window only) and the status route.
- `arcface.ts` — detection + embedding engine (native ORT), the in-process path.
- `queue.ts` — job-enqueue helpers + payload types; dependency-light (db + nanoid only) so
  callers like the maintenance scheduler don't pull in the ML import chain.
- `scanner.ts` — the scan worker (own `SCAN_GALLERY_FACES` queue, 2s poller, single-flight
  guard) + `activeFaceScan()` progress reader. Incremental scans run in **batches of
  1,000 photos**, pre-queued up front as numbered jobs (`batch 2/5`, shared `groupId`)
  so the Tasks page shows the whole backlog; correctness comes from the scan markers —
  a stale batch is just a fast no-op. Clustering is global and O(n²), so it runs **once
  when the queue drains**, and only if a batch actually changed face rows (or a crash
  left unassigned faces behind) — a no-op nightly pass never pays for it. The group's
  first batch stamps `chainStartedAt` onto its siblings; once **3 hours** pass, the
  running batch stops and the group's queued remainder is dropped (the next nightly run
  re-queues what's left). Forced full rescans are exempt from both limits and run as
  one uncapped job. Photos that fail to decode/detect get a `failed` marker and are
  retried on later scans — **after** every fresh photo, and at most
  `MAX_FACE_SCAN_ATTEMPTS` (3) times — then skipped, so corrupt/unsupported files can't
  clog or starve the backlog; a force rescan (or a model change) retries them, and the
  settings window shows them as "unreadable".
- `cluster.ts` — two-stage grouping: global mutual-kNN (resists hub-chaining) followed by
  a **centroid-merge pass** (clusters whose centroids agree ≥ 0.58 cosine re-unite —
  undoes k-NN fragmentation from burst/near-duplicate photos). Rebuilt groups reconcile
  with anchored people (named, linked, or **curated** — a user merge target), and ALL
  groups whose faces belonged to the same anchored person re-union into it, which makes
  manual merges durable across reclustering. Leftover 1–2-face groups join an anchored
  person at ≥ 0.5 centroid similarity (singleton absorption).
- `settings.ts` — per-library enable flag + global threshold/K. `faceRecognitionEnabledForLibrary`
  is the one gate: a personal library is on only while the admin allows it (personal-library
  settings, `faces`), its owner switched it on, and it is neither paused nor orphaned
  (`docs/personal-faces-plan.md`). `turn-on.ts` is the one way to switch a library on (admin
  switch and owner's `PUT /api/profile/personal-library/faces` alike). `model-id.ts` — the active
  `FACE_EMBEDDING_MODEL` id, isolated so the cluster/status layers can read it without
  loading ORT.
- `thumbnails.ts` — per-face avatar crops; `clear.ts` — wipe a library's face data
  (`keepHandTags` when an owner or the admin's withdraw turns a personal library off).
- `../people-names.ts` — which name a viewer sees (below, **Names**).

**Fixing a bad cluster.** Three corrections, in increasing precision:

- **Merge all** folds one person entirely into another — right when a person got split
  into two clusters.
- **Remove** (the ✕ on a tile) says only "not this person in this photo": the face is
  rejected and an exclusion is written, but nobody claims it.
- **Pick photos → Move to…** moves *some* photos to another person, existing or newly
  named (`POST …/people/:id/reassign` → `reassignPersonPhotos`). This is the fix for a
  cluster that swept in a stranger, where merging everything would be wrong. Per photo,
  every non-rejected face of the source moves to the target; **other people's faces in
  the same photo are untouched**. The target's exclusion for that photo is cleared (we
  just asserted it *is* them) and the source is excluded from it, so a rescan can't undo
  the move; the target is flagged `curated` for the same reason a merge target is.
  The move is photo-level because the picker is, so a photo where the source genuinely
  also appears loses them too; the face itself is the finer tool (below). Write access
  is checked per photo, not once, so a viewer can't curate people in a library they
  can only read.
- **One face on the photo.** The asset detail carries `faces` (`listAssetFaces`: scan
  boxes turned by the manual rotation like `faceFocus`, a rejected face listed as
  nobody), and the lightbox draws them (`GalleryFaceOverlay`) behind *Show faces* or
  while a People chip is hovered. Clicking a box names that face:
  `PUT /api/library/gallery/faces/:faceId/person` → `assignGalleryFace` sets it
  `confirmed`, clears the new person's exclusion for the photo, and excludes the old
  person only if that face was their last row there. `wholeGroup` on an unnamed
  group's face renames the group (or merges it into the existing person) first.
  `DELETE` on the same path → `rejectGalleryFace` ("not them", same exclusion rule).
  A **confirmed** scan face is pinned: `clusterGalleryFaces` never moves it (it still
  votes in its group's name tally), and a rescan hands its person to the fresh box
  that overlaps it by IoU ≥ 0.5 (`carryConfirmedFaces`). Photo moves above also write
  `confirmed`, so they are pinned the same way.

**Storage:** `gallery_faces` (one row per detected face — box, embedding, `embedding_model`),
`gallery_people` (incl. the `curated` anchor flag set on merge targets), `gallery_face_scans`
(per-photo scan marker with the model used, plus `status`/`attempts` for the bounded
failure-retry budget), `gallery_face_exclusions` (durable "not this person" removals),
`gallery_person_private_names` (a member's own name for a person).
Face-crop thumbnail files are deleted wherever their rows go away (rescan replaces,
trash teardown, clear), and the recompute job sweeps any `*-face.webp` no row references.

**Names.** `gallery_people.name` is the **family name** ('' while unnamed); each member may
keep a **private name** nobody else sees. Every query that shows a name selects
`personNameSql(alias)` (the viewer's private name, else the family one) and every match by
name uses `personNamedSql(alias)`; the viewer comes from a SQL function,
`gallery_name_viewer()`, that reads the request (NULL in jobs and admin previews, so family
names only). A typed name becomes a person only through `resolvePersonByName` — in the
member's own personal library it makes a person with no family name. Activity log lines,
people sharing (only a person with a family name is shared) and the tree's link keep the
family name. `people-guards.test.ts` fails on a new raw `gallery_people.name` read, and on a
new file writing `gallery_faces`.

**Model-aware incremental scan.** A non-forced scan only processes photos lacking a scan
marker **for the current model**, so bumping `FACE_EMBEDDING_MODEL` re-embeds stale-model
photos on the next scan (no `force` needed). Clustering and the "scanned X of Y" status
likewise filter on the current model, so after a model change progress correctly restarts
from zero and climbs. Changing the model invalidates old embeddings (they're never mixed
across models) and needs a one-time rescan.

**Progress + ETA.** The scan worker throttle-writes `{processed, total, startedAt,
etaSeconds}` into the job's payload via `shared/job-progress.ts` (recent-window rate).
Live progress is rendered on the admin **Tasks** page (Control panel → Overview →
Tasks) — a progress ring with counts, percentage, and time remaining; the Face
recognition window just points there.

**Scheduled job.** The `scan_new_faces` maintenance job (Control panel → Maintenance →
Scheduled jobs) enqueues non-forced scans across every face-enabled library — picking up
new and stale-model photos. Ships **enabled**, daily at **05:00** — deliberately after
the nightly library scans (randomized 01:00–04:59), so the day's new photos are already
cataloged and get their faces the same night.

## Duplicates

Utilities → **Duplicate cleanup**, a saved job that scans once and holds its own
snapshot of what it found. Five tiers over two questions — identical files and
near-identical ones for photos; identical folders, folders stored elsewhere and
folders sharing photos for whole folders — with the size gate keeping the scan off
most of the disk. Removals go to the Recycle Bin, never a hard delete.

Two earlier pages, Duplicate photos and Duplicate folders, were views of one
install-wide scan rebuilt on every visit; they were retired in 3.0.0 once the
cleanup could answer everything they could. Full detail:
[`duplicate-detection.md`](duplicate-detection.md).
## Personal libraries

Photo Sync phase 1 ([photo-sync-plan.md](photo-sync-plan.md), decisions 3–5 and 11). A
**personal library** is an ordinary gallery library marked as one member's, so every gallery
feature works in it on day one; only access changes.

- **Marker:** `libraries.personal_user_id` (migration 87), with `personal_orphaned_at` and
  `personal_adopted_at`. A unique partial index allows one *live* (not orphaned) personal library
  per member. Not `libraries.role`, which is CHECK-limited to the two system libraries.
- **Access:** the library override in `gallery/system-library-access.ts` answers for it: the owner
  is `manager`; everyone else — other members, admins, and an admin *previewing as* the owner —
  gets `null`. Orphaned: nobody. Old grants on the row are ignored and are deleted when a library
  becomes personal. Every scope, stream, viewer and upload check goes through this override, so
  the scope resolvers in `catalog-scope.ts` need no rule of their own.
- **Never shared by person:** `people-access.ts` treats personal libraries like the system
  libraries — no person grant or "photos of yourself" link ever reaches a photo in one.
- **No faces (phase 1):** `faces/settings.ts` reports recognition off for a personal library
  whatever a setting row says, and `faces/queue.ts` never queues one. Private people (seen by the
  owner only) are a later phase; until then nothing in one is scanned.
- **Admin pages:** someone else's personal library appears on admin lists only as "Personal —
  <name>" with its size (`redactedPersonalLibrary` in `shared/library-serializer.ts`). Missing
  photos, video streaming, replaced originals, duplicate cleanup, statistics, the Recycle Bin and
  the Access dialog all leave other members' personal libraries out
  (`personal/personal-libraries.ts` → `personalLibrariesHiddenFrom*`).
- **Library-id routes:** `personal/route-guard.ts` adds one `onRoute` hook (first thing in
  `libraryPlugin`) to every `/api/library/(libraries|gallery-libraries)/:id…` route. Someone
  else's personal library answers 404 — except deleting an *orphaned* one, which an admin may. The
  owner cannot give access (members writes, take-ownership: 409; an edit is forced private), and a
  folder move may not land in someone else's personal library.
- **Activity log:** `personal/activity-gate.ts` registers a gate with `db.ts` so entries about a
  personal library's photos (uploads, views, edits, rescans) are not written at all; only its own
  life (`library.personal.*`, and deletion) is logged.
- **Settings** (`personal/settings.ts`, one `app_settings` row `personal_libraries`): allowed
  (off by default), everyone or chosen members/groups, a storage container plus a folder inside it,
  an optional size limit per member. Edited on **Library › Storage › Personal libraries**.
- **Turning one on** (`POST /api/profile/personal-library`): creates `<container>/<folder>/<display
  name>` and a private gallery library named "<Name>'s library", marks it, queues a scan.
- **Size limit:** the gallery upload route refuses with `507` when a personal library is at its
  limit, or when the batch would pass it.
- **Adopt** (`POST /api/storage/personal-libraries/adopt`): an admin makes an existing gallery
  library a member's personal library; takes effect at once (open question 8). Every grant goes,
  item shares and guest links made by anyone else are revoked, the face setting is cleared. The
  Immich migration uses this for a member's imported phone history.
- **Member removed:** `DELETE /api/users/:id` orphans their personal library and revokes its item
  shares; nothing is deleted. An admin may **hand it over** to a member with none
  (`POST /api/storage/personal-libraries/:id/hand-over`) or delete it through the normal library
  delete. An admin can never make it an ordinary library again. Its phones are revoked with it.
- **Convert (the owner only)** (`POST /api/profile/personal-library/release` `{ visibility }`,
  `releasePersonalLibrary`; [library-ownership-duplicates-plan.md](library-ownership-duplicates-plan.md),
  part 1): the owner turns their live personal library into an ordinary **Private** (only them, as
  manager) or **Public** (Everyone as member) library. Every grant is removed first; the marker
  goes; files and catalogue stay. Their live phones are linked to it (so nothing in it is sent
  again) and move to a new, empty personal library made in the same step — or, when personal
  libraries are off, wait and move to the next one an admin turns on (`createPersonalLibrary`
  moves every live phone of the member). Logged `library.personal.released`.
- **Duplicates**: the owner finds them with Duplicate cleanup like any manager, over the
  libraries they manage, their personal library included
  ([library-ownership-duplicates-plan.md](library-ownership-duplicates-plan.md), part 3; it
  replaced 4.102.0's *Copies in family libraries* page). No one else's cleanup reads it.
- **Phones** (phase 2, `gallery/sync/`): see [photo-sync-plan.md › Phase 2 › As built](photo-sync-plan.md#phase-2--phone-sync-networks-and-devices-no-endpoint-yet).

## Not yet (future phases)

- **Best-of-burst picker** — the one thing duplicate detection deliberately does *not*
  cover. A burst of twelve near-misses isn't a duplicate set, so it must never appear in
  a delete list; it wants its own "pick the best, hide the rest" surface, and
  `similarity.ts`'s 10/64 window is the right signal for it.
- **Semantic / content search** (ML — the heavy part of Immich). Shares the analysis pass
  and model-loading infrastructure with face recognition, but *not* the similarity
  signal: CLIP-style embeddings are invariant to the pixel layout that duplicate
  detection depends on.
- **Photo-pure Collections** — planned; see
  [gallery-memories-albums-proposal.md](gallery-memories-albums-proposal.md).
  (Memories, multi-select actions, share quick links, albums, and slideshows have
  all shipped — slideshows are documented in
  [gallery-slideshows.md](gallery-slideshows.md).)
- **Photo Inbox** — a flagged library for photos under review (re-scanned prints,
  drops from relatives without an account), emptied by Keep / Replace / Discard, with
  an asymmetric duplicate check against the rest of the collection. Proposal:
  [photo-inbox-proposal.md](photo-inbox-proposal.md).
- **Upload into a chosen subfolder** (today everything lands in the library root).
- **Configurable map tile source** (today OSM is hard-wired).
