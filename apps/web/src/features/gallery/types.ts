// Client shapes for the gallery API (see modules/library/gallery/catalog.ts).
import type { TakenPrecision } from "./taken-date";

export type { TakenPrecision };

export interface GalleryAsset {
  id: string;
  libraryId: string;
  /** Null only for an asset whose library row has gone (snapshot-style reads). */
  libraryName: string | null;
  folderPath: string;
  folder: string;
  kind: "photo" | "video" | "audio";
  title: string;
  description: string | null;
  takenAt: string | null;
  // How much of takenAt is known (docs/photo-review-plan.md): a reviewed print
  // may be dated to the year only, and "about" reads as "around 1962". Format
  // through features/gallery/taken-date.ts, never straight off takenAt.
  takenPrecision: TakenPrecision;
  takenApprox: boolean;
  // The place as a person wrote it ("the dacha in Ratomka"); the pin is `gps`.
  placeText: string | null;
  // Who went through this photo in Review mode, and when. Null until someone has.
  reviewedAt: string | null;
  reviewedBy: string | null;
  addedAt: string; // when the scanner/upload discovered the item

  width: number | null;
  height: number | null;
  orientation: number | null;
  rotation: number; // user-applied clockwise angle (0/90/180/270), baked into thumbnails
  durationSeconds: number | null;
  // Video only: false = the browser can't decode this file (unsupported container/
  // codec) so the UI offers a download instead; true = playable; null = photo,
  // audio, or not yet probed (attempt playback, fall back on error).
  playable: boolean | null;
  mimeType: string | null;
  size: number | null;
  gps: { lat: number; lng: number } | null;
  // The named place the pin falls in, when the server has a place names database
  // (Control panel → Maps). By id on every read; spelled out, in the viewer's language,
  // only on the single-asset detail as `placeLabel`.
  place: { id: number; distanceKm: number } | null;
  placeLabel?: PlaceLabel | null;
  camera: { make: string | null; model: string | null } | null;
  coverUrl: string | null;
  previewUrl: string | null;
  fileUrl: string; // the ORIGINAL — used for downloads
  // What the <video>/<audio> plays: a converted web copy when a video's original
  // codec isn't browser-decodable, otherwise the same as fileUrl.
  playbackUrl: string;
  tags: string[];
  saved: boolean;
  // The BACK of a scanned print (docs/back-sides-proposal.md): shown with Flip in
  // the lightbox, never in a grid. previewUrl is the rendered preview (the file
  // itself until one exists); rotation is the back's own turn, already baked in.
  back: { previewUrl: string; fileUrl: string; rotation: number } | null;
  /** A Live Photo's motion: a short clip played over the still (press, hold or hover). */
  motion?: { url: string; durationSeconds: number | null } | null;
  // "Written on the back", as someone typed it. Null when nobody has.
  backText: string | null;
  // Centre of the faces in this photo, in percent, for aiming a cropped tile
  // (see faceFocusStyle). null when nothing was detected — crop from the centre.
  faceFocus: { x: number; y: number } | null;
  // Present only on the single-asset detail (lightbox), not on list/timeline rows.
  people?: GalleryPersonTag[];
  // Where recognition found faces, for the lightbox to draw. Detail only.
  faces?: GalleryFace[];
  // Voice notes recorded on the photo (docs/photo-review-plan.md, phase 4).
  // Detail only, like people.
  voiceNotes?: VoiceNote[];
  /** "Don't share this photo" (sharing by person), for whoever manages its library.
   *  Detail only; null when the viewer may not change it. */
  shareControl?: { excluded: boolean } | null;
  /** What kind of sensitive paper it looks like, surest first (docs/sensitive-info-plan.md);
   *  [] for none, when dismissed, or for a viewer who does not open its library. */
  sensitive?: { kind: string; confidence: "checked" | "likely" }[];
  /** May say "Not sensitive" (whoever may edit its library); on the detail read only. */
  canDismissSensitive?: boolean;
  /** Which of the viewer's own phones backed it up, and when. Detail only; null
   *  unless a phone of theirs did. `removed`: that phone was revoked since. */
  backedUpFrom?: { phone: string | null; at: string; removed: boolean } | null;
}

/** One detected face on a photo. */
export interface GalleryFace {
  id: string;
  /** Fractions of the photo as shown (orientation and rotation applied): top-left corner plus size. */
  box: { x: number; y: number; w: number; h: number };
  /** null: nobody — never grouped, or someone said it isn't who it was grouped as. */
  personId: string | null;
  /** "" for a group nobody has named yet. */
  personName: string | null;
  /** Someone said who this is, rather than recognition guessing. */
  confirmed: boolean;
  thumbUrl: string | null;
}

/** A recording kept on a photo. `url` streams through the photo's own route. */
export interface VoiceNote {
  id: string;
  url: string;
  durationSeconds: number | null;
  recordedBy: string | null;
  createdAt: string;
}

/**
 * Aim a `object-fit: cover` thumbnail at the faces instead of the middle of the
 * photo. A square tile showing a standing person otherwise crops to their torso.
 *
 * `object-position: x% y%` lines the image's x%/y% point up with the same point
 * of the tile, so passing the face centre straight through keeps it in frame —
 * and is a no-op (50% 50%) for a photo whose faces are already centred, or on
 * the axis that isn't being cropped.
 */
export function faceFocusStyle(asset: { faceFocus?: { x: number; y: number } | null }) {
  return asset.faceFocus ? { objectPosition: `${asset.faceFocus.x}% ${asset.faceFocus.y}%` } : undefined;
}

// "On this day" memories: past-year assets matching today's month/day, grouped by
// year (newest first). `precision` says how far the server had to widen the match
// to find anything: the exact day, ±3 days, or the whole month.
export interface GalleryMemoryGroup {
  year: number;
  count: number;
  /** How far THIS year had to widen to match — a year whose photos are dated a
   *  day or two off still joins the row, and says so rather than claiming the
   *  date the others share. */
  precision: "day" | "near" | "month";
  items: GalleryAsset[];
}

export interface GalleryMemories {
  precision: "day" | "near" | "month";
  groups: GalleryMemoryGroup[];
}

// A suggested "memory": an event/trip moment clustered from the library, offered as
// a ready-to-create slideshow. `itemIds` is the (chronological, sampled) montage;
// nothing is persisted until the user creates the slideshow from it.
export interface GalleryMemorySuggestion {
  id: string;
  title: string;
  subtitle: string;
  coverUrl: string | null;
  count: number;
  itemIds: string[];
}

// A gallery album (hand-curated set spanning libraries). itemCount/coverUrl
// reflect only the viewer's accessible items; canEdit = creator or admin.
export interface GalleryAlbum {
  id: string;
  name: string;
  description: string | null;
  itemCount: number;
  coverUrl: string | null;
  sortMode: "taken_at" | "manual";
  canEdit: boolean;
  updatedAt: string;
}

// The album-detail header (items arrive separately, paged).
export interface GalleryAlbumDetail {
  id: string;
  name: string;
  description: string | null;
  sortMode: "taken_at" | "manual";
  coverItemId: string | null;
  canEdit: boolean;
  updatedAt: string;
  /** Tags on the album itself — how it joins the cross-type tag browse. */
  tags: string[];
}

// "random" varies the transition on every slide change (player and MP4 render alike).
// "dipblack" fades out to black, then fades the next slide in (the classic film cut).
export type SlideshowTransition = "none" | "crossfade" | "fade" | "slide" | "kenburns" | "dipblack" | "random";
export type SlideshowRenderStatus = "draft" | "queued" | "rendering" | "ready" | "failed";

// The opening card of the rendered movie: what it says, how long it holds, and what
// the words sit on — black, one of the slideshow's own photos (sharp or blurred), or
// a collage tiled from several of them.
export type SlideshowSubtitleMode = "count" | "custom" | "none";
export type SlideshowTitleBackground = "black" | "photo" | "blur" | "collage";
// Lettering: which bundled face the card's text is set in, and how large. The
// server draws the movie's card with the same faces the editor's chips preview.
export type SlideshowCardFont = "classic" | "serif" | "bold" | "script" | "typewriter";
export type SlideshowCardSize = "small" | "medium" | "large";

// The title-card settings, carried on the detail and taken by the PATCH. A null in a
// nullable field means "back to the default": the slideshow's name, no custom
// subtitle, the first slide as the background photo.
export interface SlideshowTitleSettings {
  titleEnabled: boolean;
  titleText: string | null;
  titleSubtitleMode: SlideshowSubtitleMode;
  titleSubtitle: string | null;
  titleSeconds: number;
  titleBackground: SlideshowTitleBackground;
  titlePhotoItemId: string | null;
  cardFont: SlideshowCardFont;
  cardSize: SlideshowCardSize;
  // The closing card. Off by default; closingText null = "The End"; closingLines
  // holds up to six newline-separated credit lines.
  closingEnabled: boolean;
  closingText: string | null;
  closingLines: string | null;
  closingSeconds: number;
  closingBackground: SlideshowTitleBackground;
  closingPhotoItemId: string | null;
  // Whether the post-credit clip's own audio plays in the movie (the music pauses
  // under it, resuming where it left off). On by default; a clip file with no
  // audio stream keeps the music running regardless.
  outroSound: boolean;
}

// Everything the slideshow PATCH accepts. One type, so the editor, the hook and the
// page can never drift over which fields exist.
export interface SlideshowPatch extends Partial<SlideshowTitleSettings> {
  name?: string;
  transition?: SlideshowTransition;
  slideSeconds?: number;
  transitionSeconds?: number;
  musicTrackId?: string | null;
  // The post-credit clip, by gallery item id (any accessible video; null clears).
  outroItemId?: string | null;
  // Where the finished movie is filed. null = don't save (the default).
  movieTargetLibraryId?: string | null;
  movieOnConflict?: MovieConflictPolicy;
  // Rename: the filename without ".mp4". null puts it back on the slideshow's name.
  movieFileStem?: string | null;
  coverItemId?: string | null;
}

// A gallery slideshow: an ordered photo set with presentation settings. itemCount/
// coverUrl reflect only the viewer's accessible items; canEdit = creator or admin.
// Music + MP4 render (renderStatus) arrive in later phases.
export interface GallerySlideshow {
  id: string;
  name: string;
  itemCount: number;
  coverUrl: string | null;
  transition: SlideshowTransition;
  slideSeconds: number;
  transitionSeconds: number;
  musicTrackId: string | null;
  renderStatus: SlideshowRenderStatus;
  canEdit: boolean;
  updatedAt: string;
}

// The slideshow-detail header (items arrive with it / paged, in presentation order).
// The music fields are resolved server-side from musicTrackId (all null when the
// slideshow has no music or its track was deleted).
// An opening/closing clip as the detail carries it: enough for the editor to draw
// its row. Resolved server-side from intro/outro_item_id against the viewer's
// access — null when unset, gone, or out of reach.
export interface SlideshowClipInfo {
  id: string;
  title: string;
  coverUrl: string | null;
  durationSeconds: number | null;
}

export interface GallerySlideshowDetail extends SlideshowTitleSettings {
  id: string;
  name: string;
  transition: SlideshowTransition;
  slideSeconds: number;
  // Cross-fade length in seconds (0.5–5): playback animations + the movie's xfade.
  transitionSeconds: number;
  coverItemId: string | null;
  canEdit: boolean;
  updatedAt: string;
  /** Tags on the slideshow itself — how it joins the cross-type tag browse. */
  tags: string[];
  outroClip: SlideshowClipInfo | null;
  // Where this slideshow files its movie. movieFileName is the name the next save would
  // use, so the editor never has to work it out; movieSaveError says why the last one
  // didn't land (a read-only folder, a name taken by someone's video).
  movieTargetLibraryId: string | null;
  movieOnConflict: MovieConflictPolicy;
  movieFileStem: string | null;
  movieFileName: string;
  movieSaveError: string | null;
  musicTrackId: string | null;
  musicTitle: string | null;
  musicUrl: string | null;
  // MP4 render (Phase 4). movieUrl/outputBytes/renderedAt are set only when ready;
  // renderPercent is the live encode progress while queued/rendering.
  renderStatus: SlideshowRenderStatus;
  // A ready movie that predates a later edit — still playable, but out of date.
  renderStale: boolean;
  renderError: string | null;
  renderPercent: number | null;
  renderedAt: string | null;
  outputBytes: number | null;
  movieUrl: string | null;
  // True when the latest render was auto-saved into a gallery library as a video item;
  // deleting the slideshow leaves that item in place.
  movieSavedToLibrary: boolean;
}

// A music track for slideshows: a built-in ambient bed or a user upload. `url` is
// the streaming endpoint used by the picker's preview and the live-preview <audio>.
export interface GalleryMusicTrack {
  id: string;
  title: string;
  artist: string | null;
  builtin: boolean;
  durationSeconds: number | null;
  url: string;
  uploadedBy: string | null;
}

// A person tagged in a photo (id + name), as returned on the asset detail.
export interface GalleryPersonTag {
  id: string;
  name: string;
}

// A person in the People view: name, how many photos they're in, and a cover. An
// auto-detected cluster that hasn't been named yet has an empty `name`.
export interface GalleryPerson {
  id: string;
  /** The name this viewer sees: their own name for the person, else the family's. */
  name: string;
  /** The family's name ('' while unnamed) and this viewer's own, if any
   *  (docs/personal-faces-plan.md, decision 7). */
  familyName?: string;
  privateName?: string | null;
  faceCount: number;
  coverUrl: string | null;
}

// Admin face-recognition settings: per-gallery-library enablement + scan progress.
export interface GalleryFaceLibrary {
  id: string;
  name: string;
  enabled: boolean;
  /** A member's personal library: its owner's name. Only the owner switches it. */
  personalOwner: string | null;
  photos: number;
  scanned: number;
  // Photos that failed every scan retry (corrupt/unsupported files) and are now
  // skipped by incremental scans; a full rescan retries them.
  unreadable: number;
}

// The face scan currently running (or next queued); null when the queue is idle.
export interface GalleryFaceScan {
  libraryId: string | null;
  status: "pending" | "running";
  recompute: boolean;
  processed: number;
  total: number;
  startedAt: string | null;
  etaSeconds: number | null;
}

// How faces are found (modules/library/gallery/faces/detector.ts): the
// isputnik.faces container, the models in this server, or nothing — with why.
export interface GalleryFaceEngineStatus {
  where: "container" | "in-process" | "none";
  version: string | null;
  model: string | null;
  gpu: boolean | null;
  reason: string | null;
}

export interface GalleryFaceSettings {
  threshold: number;
  groupingStrength: number; // 2..8: lower = purer/more groups, higher = more consolidated
  libraries: GalleryFaceLibrary[];
  scan: GalleryFaceScan | null;
}

// Global slideshow-movie settings (admin): the default gallery library every rendered
// movie is auto-saved into. renderLibraryId is null when saving to a library is off.
/** A gallery library as a possible home for a movie, with WHY it can't be one. */
export interface MovieLibraryOption {
  id: string;
  name: string;
  canWrite: boolean;      // this viewer's permission
  writable: boolean;      // …and the folder itself accepts writes
  reason: "permission" | "readonly" | null;
}

export interface GallerySlideshowSettings {
  libraries: MovieLibraryOption[];
  /** The house "App files" library, pre-selected for a slideshow with no
   *  target of its own; null when none is set or this viewer cannot write it. */
  defaultLibraryId: string | null;
}

/** What to do when the movie's filename is already taken in the chosen library. */
export type MovieConflictPolicy = "overwrite" | "keep_both";

/**
 * What saving into a library WOULD do, asked before anything is written.
 *
 * `conflict`: "none" the name is free · "own" it's this slideshow's own movie, which is
 * just a re-save · "file" a loose file has the name (overwrite is offered) · "item" a
 * catalogued video someone has in their gallery, where overwrite is REFUSED and the only
 * ways forward are Rename or Keep both.
 */
export interface MovieTargetPreview {
  usable: boolean;
  reason?: string;
  wantedPath?: string;
  resolvedPath?: string;
  fileName?: string;
  conflict?: "none" | "own" | "file" | "item";
  canOverwrite?: boolean;
  existingTitle?: string | null;
  existingTakenAt?: string | null;
}

// Clustering-health diagnostic: how many people are likely the same person split across
// clusters (an under-merging signal), plus one-click merge suggestions.
export interface ClusterHealthPerson {
  id: string;
  name: string;
  faceCount: number;
  coverUrl: string | null;
}

export interface ClusterHealthPair {
  a: ClusterHealthPerson; // suggested survivor of the merge
  b: ClusterHealthPerson; // folded into `a`
  similarity: number;
}

export interface ClusterHealth {
  mergeLine: number; // automatic merge threshold; pairs above it were kept apart (a named side)
  totalPeople: number;
  peopleWithTwin: number;
  bands: { nearCertain: number; likely: number; possible: number };
  pairs: ClusterHealthPair[];
}

export interface GalleryFolder {
  name: string;
  path: string;
  assetCount: number;
  coverUrl: string | null;
  /** A folder lock covers it — nothing inside can be deleted from the app. */
  locked: boolean;
}

// A lightweight map marker — just what a pin + its popup thumbnail need. The full
// asset is fetched on click for the lightbox.
export interface GalleryMapPoint {
  id: string;
  kind: "photo" | "video" | "audio";
  title: string;
  lat: number;
  lng: number;
  coverUrl: string | null;
}

export interface GalleryFacets {
  kinds: { kind: string; count: number }[];
  years: string[];
  withGps: number;
  people: string[];
  tags: string[];
  cameras: string[];
  /** Places photos in scope were taken in, most photographed first. Empty
   *  without a place names database. */
  places: GalleryPlaceFacet[];
  /** Photos that look like sensitive papers, by kind; only kinds with any. */
  sensitive?: { id: string; count: number }[];
}

/** A named place, in the reader's language (modules/maps/places/namer.ts). */
export interface PlaceLabel {
  place: string;
  region: string | null;
  country: string;
  countryCode: string;
}

/** One place in the Places view (GET /api/library/gallery/places). */
export interface GalleryPlace {
  id: number;
  name: string;
  region: string | null;
  country: string;
  countryCode: string;
  count: number;
  cover: { coverUrl: string | null; faceFocus: { x: number; y: number } | null } | null;
}

export interface GalleryPlaceFacet {
  id: number;
  name: string;
  region: string | null;
  country: string;
  count: number;
}

export interface GalleryLibrary {
  id: string;
  name: string;
  bookCount: number;
  /** A Photo Inbox: photos under review, kept out of every browse surface until
   *  someone keeps them — reviewed on its own page (PhotoInboxPage). */
  inbox: boolean;
  /** A system library (docs/system-data-plan.md): 'inbox' = the Photo Inbox, 'app-files' =
   *  App files. Both are left out of the gallery's implicit scope and labelled in the filter. */
  role: "inbox" | "app-files" | null;
  /** A member's personal library (docs/photo-sync-plan.md): only they can open it.
   *  Someone else's comes to an admin as whose it is and its size, nothing more. */
  personal?: { ownerId: string; ownerName: string; orphaned: boolean; orphanedAt: string | null; adoptedAt: string | null } | null;
  scanStatus: "idle" | "scanning" | "error";
  canWrite: boolean;
  canDelete: boolean;
  canDownload: boolean;
  canUpload: boolean;
  canCurate: boolean;
  uploadExtensions: string[];
  maxUploadMB: number | null;
}
