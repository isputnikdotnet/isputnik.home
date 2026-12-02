// Media probing for the gallery scanner: image metadata + EXIF (sharp + exifr),
// video metadata (ffprobe), and thumbnail/poster generation (sharp; ffmpeg for the
// video poster frame). ffmpeg/ffprobe are external binaries — every call degrades
// gracefully (returns nulls) when they're missing or a file can't be decoded, so a
// scan still indexes the asset (just without dimensions/thumbnail).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import exifr from "exifr";
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import { heicToJpeg, looksLikeHeic } from "../shared/heic.js";
import { renderInTurn, thumbnailAbsolutePath, thumbnailStorageKey } from "../shared/thumbnail.js";

// Prefer the bundled static binaries — they ship in node_modules, so video probing
// works on a dev box and in the Docker image without a system ffmpeg install. Fall
// back to a PATH lookup if a binary is somehow missing.
const FFMPEG_BIN: string = (ffmpegStatic as unknown as string | null) || "ffmpeg";
const FFPROBE_BIN: string = ffprobeStatic?.path || "ffprobe";

const PHOTO_EXTENSIONS = new Set([
  ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".heif", ".tiff", ".tif", ".bmp", ".avif"
]);
const VIDEO_EXTENSIONS = new Set([
  ".mp4", ".mov", ".m4v", ".webm", ".avi", ".mkv", ".wmv", ".flv", ".mpg", ".mpeg", ".3gp"
]);
// Voice recordings / narration clips. ".webm" stays a video extension (a camera
// clip is the far likelier owner); audio-in-webm uses ".weba", which is what a
// MediaRecorder capture should be saved as. The dotless list is exported for
// the places that opt a library into audio (the recordings-library setting
// merges it into that library's scan extensions).
export const AUDIO_SCAN_EXTENSIONS = ["mp3", "m4a", "aac", "ogg", "oga", "opus", "flac", "wav", "wma", "weba"];
const AUDIO_EXTENSIONS = new Set(AUDIO_SCAN_EXTENSIONS.map((ext) => `.${ext}`));

export type AssetKind = "photo" | "video" | "audio";

export function kindForExtension(extension: string): AssetKind | null {
  const ext = extension.toLowerCase();
  if (PHOTO_EXTENSIONS.has(ext)) return "photo";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  if (AUDIO_EXTENSIONS.has(ext)) return "audio";
  return null;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  ".gif": "image/gif", ".heic": "image/heic", ".heif": "image/heif", ".tiff": "image/tiff",
  ".tif": "image/tiff", ".bmp": "image/bmp", ".avif": "image/avif",
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/x-m4v", ".webm": "video/webm",
  ".avi": "video/x-msvideo", ".mkv": "video/x-matroska", ".wmv": "video/x-ms-wmv",
  ".flv": "video/x-flv", ".mpg": "video/mpeg", ".mpeg": "video/mpeg", ".3gp": "video/3gpp",
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg",
  ".oga": "audio/ogg", ".opus": "audio/opus", ".flac": "audio/flac", ".wav": "audio/wav",
  ".wma": "audio/x-ms-wma", ".weba": "audio/webm"
};

export function mimeForExtension(extension: string): string {
  return MIME_BY_EXTENSION[extension.toLowerCase()] ?? "application/octet-stream";
}

export interface AssetMetadata {
  width: number | null;
  height: number | null;
  orientation: number | null;
  durationSeconds: number | null;
  takenAt: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
  cameraMake: string | null;
  cameraModel: string | null;
  // ffprobe codec names (lowercased) for the video/audio streams; null when unknown
  // (not a video, or ffprobe unavailable). Feed browserPlayability().
  videoCodec: string | null;
  audioCodec: string | null;
}

const EMPTY_METADATA: AssetMetadata = {
  width: null, height: null, orientation: null, durationSeconds: null,
  takenAt: null, gpsLat: null, gpsLng: null, cameraMake: null, cameraModel: null,
  videoCodec: null, audioCodec: null
};

// Whether a browser's <video> element can play this file as-is — we serve originals
// untranscoded, so this decides whether the grid shows a "download to view" hint.
// Requires BOTH a web container AND web codecs: H.264 inside an AVI still won't play
// because browsers can't demux AVI. Returns null when unknown (ffprobe didn't run):
// callers leave the asset unflagged and let playback attempt + fail gracefully.
const PLAYABLE_CONTAINERS = new Set([".mp4", ".m4v", ".mov", ".webm"]);
const PLAYABLE_VIDEO_CODECS = new Set(["h264", "vp8", "vp9", "av1"]);
const PLAYABLE_AUDIO_CODECS = new Set(["aac", "mp3", "opus", "vorbis", "flac"]);

export function browserPlayability(extension: string, meta: AssetMetadata): boolean | null {
  if (meta.videoCodec == null) return null; // not probed → unknown
  if (!PLAYABLE_CONTAINERS.has(extension.toLowerCase())) return false;
  if (!PLAYABLE_VIDEO_CODECS.has(meta.videoCodec)) return false;
  // A file may legitimately have no audio track; only a present, non-web codec fails.
  if (meta.audioCodec != null && !PLAYABLE_AUDIO_CODECS.has(meta.audioCodec)) return false;
  return true;
}

// Run an external binary and capture stdout. Resolves { ok:false } on any failure
// (binary missing, non-zero exit, timeout) so callers never throw on a bad asset.
function run(command: string, args: string[], timeoutMs = 30000): Promise<{ ok: boolean; stdout: Buffer }> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, { windowsHide: true });
    } catch {
      resolve({ ok: false, stdout: Buffer.alloc(0) });
      return;
    }
    const chunks: Buffer[] = [];
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve({ ok, stdout: Buffer.concat(chunks) });
    };
    const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* ignore */ } done(false); }, timeoutMs);
    timer.unref?.();
    child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", () => { clearTimeout(timer); done(false); });
    child.on("close", (code) => { clearTimeout(timer); done(code === 0); });
  });
}

function isoOrNull(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === "string") {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return null;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// Photo metadata: dimensions/orientation from sharp, date/GPS/camera from EXIF.
async function readPhotoMetadata(absolutePath: string): Promise<AssetMetadata> {
  const meta: AssetMetadata = { ...EMPTY_METADATA };
  try {
    const info = await sharp(absolutePath).metadata();
    meta.width = finiteOrNull(info.width);
    meta.height = finiteOrNull(info.height);
    meta.orientation = finiteOrNull(info.orientation);
  } catch {
    // sharp has no loader for this format (BMP is the common case): ffprobe still
    // reports the dimensions of most stills, so the asset keeps width/height.
    const probed = await readVideoMetadata(absolutePath);
    meta.width = probed.width;
    meta.height = probed.height;
  }
  try {
    // Default parse reads TIFF/EXIF/GPS and adds computed latitude/longitude.
    // exifr gets a buffer, never the path: its chunked file mode opens a
    // FileHandle it leaks when parsing throws on a malformed file, and on
    // Node 24+ a GC'd unclosed FileHandle is a fatal process error
    // (ERR_INVALID_STATE), taking the whole server down mid-scan.
    const exif = await exifr.parse(await fs.promises.readFile(absolutePath));
    if (exif) {
      meta.takenAt = isoOrNull(exif.DateTimeOriginal ?? exif.CreateDate ?? exif.ModifyDate);
      meta.gpsLat = finiteOrNull(exif.latitude);
      meta.gpsLng = finiteOrNull(exif.longitude);
      meta.cameraMake = typeof exif.Make === "string" ? exif.Make.trim() || null : null;
      meta.cameraModel = typeof exif.Model === "string" ? exif.Model.trim() || null : null;
      if (meta.orientation == null) meta.orientation = finiteOrNull(exif.Orientation);
    }
  } catch { /* no/!invalid EXIF */ }
  return meta;
}

// Video/audio metadata via ffprobe (JSON). Missing ffprobe → empty metadata.
// Audio files simply have no video stream: width/height/videoCodec stay null
// while duration, audio codec, and any creation_time tag come through.
async function readVideoMetadata(absolutePath: string): Promise<AssetMetadata> {
  const meta: AssetMetadata = { ...EMPTY_METADATA };
  const probe = await run(FFPROBE_BIN, [
    "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", absolutePath
  ]);
  if (!probe.ok) return meta;
  try {
    const json = JSON.parse(probe.stdout.toString("utf8")) as {
      streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; tags?: Record<string, string> }[];
      format?: { duration?: string; tags?: Record<string, string> };
    };
    const video = json.streams?.find((s) => s.codec_type === "video");
    if (video) {
      meta.width = finiteOrNull(video.width);
      meta.height = finiteOrNull(video.height);
      meta.videoCodec = typeof video.codec_name === "string" ? video.codec_name.toLowerCase() : null;
    }
    const audio = json.streams?.find((s) => s.codec_type === "audio");
    meta.audioCodec = audio && typeof audio.codec_name === "string" ? audio.codec_name.toLowerCase() : null;
    const duration = json.format?.duration ? Number.parseFloat(json.format.duration) : NaN;
    meta.durationSeconds = Number.isFinite(duration) ? duration : null;
    const created = json.format?.tags?.creation_time
      ?? json.streams?.find((s) => s.tags?.creation_time)?.tags?.creation_time;
    meta.takenAt = isoOrNull(created);
  } catch { /* malformed ffprobe output */ }
  return meta;
}

export function readAssetMetadata(kind: AssetKind, absolutePath: string): Promise<AssetMetadata> {
  return kind === "photo" ? readPhotoMetadata(absolutePath) : readVideoMetadata(absolutePath);
}

// Extract a poster frame from a video as a JPEG buffer (ffmpeg). Seeks ~1s in to
// skip black intro frames; null when ffmpeg is unavailable or the seek fails.
async function videoPosterBuffer(absolutePath: string): Promise<Buffer | null> {
  const result = await run(FFMPEG_BIN, [
    "-v", "quiet", "-ss", "1", "-i", absolutePath,
    "-frames:v", "1", "-f", "image2", "-vcodec", "mjpeg", "pipe:1"
  ]);
  if (result.ok && result.stdout.length > 0) return result.stdout;
  // Retry from the very start for clips shorter than the 1s seek.
  const retry = await run(FFMPEG_BIN, [
    "-v", "quiet", "-i", absolutePath,
    "-frames:v", "1", "-f", "image2", "-vcodec", "mjpeg", "pipe:1"
  ]);
  return retry.ok && retry.stdout.length > 0 ? retry.stdout : null;
}

const HEIF_EXTENSIONS = new Set([".heic", ".heif"]);

/** Whether a photo is a HEIC, by its name or (a HEIC saved as .jpg) its first bytes. */
async function isHeicFile(absolutePath: string): Promise<boolean> {
  if (HEIF_EXTENSIONS.has(path.extname(absolutePath).toLowerCase())) return true;
  let handle: fs.promises.FileHandle | null = null;
  try {
    handle = await fs.promises.open(absolutePath, "r");
    const head = Buffer.alloc(64);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    return looksLikeHeic(head.subarray(0, bytesRead));
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

// Decode a photo sharp has no loader for into a JPEG buffer, for thumbnails, face
// detection and share copies to work from. Null when it can't be decoded.
//  - HEIC/HEIF (every iPhone photo): sharp reads its header but has no HEVC
//    decoder, and the bundled ffmpeg can't open a HEIF still at all ("moov atom
//    not found"), so it goes to libheif (shared/heic.ts), from bytes, in its
//    worker, one picture at a time.
//  - Anything else (BMP is the common case — libvips' prebuilt binaries can't
//    read it): the bundled ffmpeg, near-lossless (-q:v 2). Null when ffmpeg is
//    missing or can't decode the file either.
export async function decodePhotoToJpeg(absolutePath: string): Promise<Buffer | null> {
  if (await isHeicFile(absolutePath)) {
    let bytes: Buffer;
    try { bytes = await fs.promises.readFile(absolutePath); } catch { return null; }
    return heicToJpeg(bytes);
  }
  const result = await run(FFMPEG_BIN, [
    "-v", "quiet", "-i", absolutePath,
    "-frames:v", "1", "-f", "image2", "-vcodec", "mjpeg", "-q:v", "2", "pipe:1"
  ]);
  return result.ok && result.stdout.length > 0 ? result.stdout : null;
}

// 64-bit dHash perceptual fingerprint (16 hex chars): shrink to a 9×8 grayscale grid
// and record whether each pixel is brighter than its right neighbour. Near-identical
// photos (burst frames, re-takes of the same scene) land within a few bits of each
// other; genuinely different shots don't. Computed from the cached preview thumbnail,
// so it never re-reads originals. Null when the image can't be decoded.
export async function computeDhash(
  input: string | Buffer,
  /** Clockwise degrees to turn the picture before hashing (0/90/180/270). The
   *  Photo Inbox check hashes an incoming scan all four ways so a print fed in
   *  sideways still finds its upright twin; the catalogue keeps one hash. */
  rotation = 0
): Promise<string | null> {
  try {
    const { data } = await sharp(input, { failOn: "none" })
      .rotate(rotation)
      .grayscale()
      .resize(9, 8, { fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    let hash = 0n;
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        hash = (hash << 1n) | (data[row * 9 + col] > data[row * 9 + col + 1] ? 1n : 0n);
      }
    }
    return hash.toString(16).padStart(16, "0");
  } catch {
    return null;
  }
}

export interface ThumbnailKeys {
  coverKey: string;   // grid thumbnail (~400px) → item_metadata.cover_storage_key
  previewKey: string; // lightbox preview (~1600px) → gallery_details.preview_storage_key
}

/** The thumbnail-store key of a photo's back-side preview (docs/back-sides-proposal.md). */
export function backPreviewKey(libraryId: string, itemId: string): string {
  return thumbnailStorageKey(libraryId, itemId, `${itemId}-back-large.webp`);
}

// The preview of a print's BACK (gallery_details.back_preview_storage_key): one
// lightbox-sized image, no grid thumbnail — the grid only ever shows fronts.
// `rotation` is the back's own turn (back_rotation), baked in like the front's.
// Rendered through renderInTurn like every other sharp pipeline, and never at the
// same time as the front's render (the scanner awaits one, then the other).
export async function generateBackPreview(
  libraryId: string,
  itemId: string,
  absolutePath: string,
  rotation = 0
): Promise<string | null> {
  if (!fs.existsSync(absolutePath)) return null;
  const key = backPreviewKey(libraryId, itemId);
  const out = thumbnailAbsolutePath(key);
  const render = async (input: Buffer | string) => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await renderInTurn([
      () => {
        const img = sharp(input, { failOn: "none" }).rotate();
        return (rotation ? img.rotate(rotation) : img)
          .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
          .webp({ quality: 82 })
          .toFile(out);
      }
    ]);
    return key;
  };
  try {
    return await render(absolutePath);
  } catch {
    const converted = await decodePhotoToJpeg(absolutePath);
    if (!converted) return null;
    try { return await render(converted); } catch { return null; }
  }
}

// Generate a grid thumbnail + a larger preview for one asset. For photos the source
// is the file; for videos it's an ffmpeg poster frame; for audio it's embedded cover
// art when the file carries any (ID3/MP4 attached picture — the no-seek ffmpeg frame
// extraction pulls it out; a plain voice memo yields nothing and the asset renders
// with the audio placeholder tile). `rotation` is a user-applied clockwise angle
// (0/90/180/270) baked in on top of the EXIF orientation. Returns null when no image
// could be produced (e.g. a damaged photo or a video with ffmpeg missing) — the
// asset is still indexed, just without artwork.
export async function generateGalleryThumbnails(
  libraryId: string,
  itemId: string,
  kind: AssetKind,
  absolutePath: string,
  rotation = 0
): Promise<ThumbnailKeys | null> {
  // Nothing there to make a thumbnail of: say so before starting anything. A
  // missing photo would otherwise open a libvips pipeline that can only fail, and
  // a missing video would spawn ffmpeg twice to seek in a file that isn't there,
  // for a null either way. The scanner meets this whenever a file goes between
  // being listed and being read, and the test suite does it in volume.
  if (!fs.existsSync(absolutePath)) return null;
  const source: Buffer | string | null = kind === "photo" ? absolutePath : await videoPosterBuffer(absolutePath);
  if (!source) return null;
  const render = async (input: Buffer | string): Promise<ThumbnailKeys> => {
    const coverKey = thumbnailStorageKey(libraryId, itemId, `${itemId}-cover.webp`);
    const previewKey = thumbnailStorageKey(libraryId, itemId, `${itemId}-cover-large.webp`);
    const coverPath = thumbnailAbsolutePath(coverKey);
    const previewPath = thumbnailAbsolutePath(previewKey);
    fs.mkdirSync(path.dirname(coverPath), { recursive: true });
    // rotate() applies the EXIF orientation so thumbnails are upright; a second
    // rotate(angle) then adds any manual rotation (sharp composes the two).
    const oriented = () => {
      const img = sharp(input, { failOn: "none" }).rotate();
      return rotation ? img.rotate(rotation) : img;
    };
    // One at a time — see renderInTurn. Two of these at once is what kills the
    // process when the photo turns out not to be readable.
    await renderInTurn([
      () => oriented().resize(400, 400, { fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toFile(coverPath),
      () => oriented().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toFile(previewPath)
    ]);
    return { coverKey, previewKey };
  };
  try {
    return await render(source);
  } catch {
    // A photo sharp can't read (HEIC, BMP et al): decode it to a JPEG and retry.
    // The file is known to be there by now, so this is about format, not absence.
    if (kind === "photo") {
      const converted = await decodePhotoToJpeg(absolutePath);
      if (converted) {
        try { return await render(converted); } catch { return null; }
      }
    }
    return null;
  }
}
