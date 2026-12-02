// Gallery's HEIC photos (every iPhone photo): sharp reads their header but not
// their pixels, and the bundled ffmpeg cannot open a HEIF still at all, so the
// fallback decoder sends them to libheif (shared/heic.ts) instead.
//
// There is no HEIC fixture in the repository (nothing installed can write one;
// see heic-decoder.test.ts), so a stand-in converter answers for libheif here:
// the "HEIC" is a real HEIF header over bytes no decoder can read, and the
// stand-in hands back a JPEG of a known size. A full decode runs only when
// HEIC_SAMPLE names a real file:
//   HEIC_SAMPLE=/path/to/example.heic npm run test:server -- gallery-heic
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { thumbnailAbsolutePath, thumbnailPathSettingKey } from "../src/modules/library/shared/thumbnail.js";
import { looksLikeHeic, setHeicConverter, stopHeicDecoder } from "../src/modules/library/shared/heic.js";
import { decodePhotoToJpeg, generateBackPreview, generateGalleryThumbnails } from "../src/modules/library/gallery/media.js";
import { decodeUpright } from "../src/modules/library/gallery/faces/arcface.js";
import { resetDb } from "./helpers/seed.js";

const sample = process.env.HEIC_SAMPLE && fs.existsSync(process.env.HEIC_SAMPLE) ? process.env.HEIC_SAMPLE : null;

// An iPhone's ftyp box (major brand heic, compatible mif1/MiHE/miaf/MiHB/heic)
// over bytes that are not a picture.
const IPHONE_FTYP = Buffer.concat([
  Buffer.from([0, 0, 0, 0x24]), Buffer.from("ftypheic", "latin1"), Buffer.alloc(4),
  Buffer.from("mif1MiHEmiafMiHBheic", "latin1")
]);
const fakeHeic = () => Buffer.concat([IPHONE_FTYP, Buffer.alloc(200, 7)]);

let root: string;
let given: Buffer[];
let answer: Buffer | null;

beforeEach(async () => {
  resetDb();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-heic-"));
  db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?)").run(thumbnailPathSettingKey, path.join(root, "thumbs"));
  given = [];
  answer = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 200, g: 40, b: 40 } } }).jpeg().toBuffer();
  setHeicConverter(async (bytes) => { given.push(Buffer.from(bytes)); return answer; });
});

afterEach(() => {
  setHeicConverter(null);
  db.prepare("DELETE FROM app_settings WHERE key = ?").run(thumbnailPathSettingKey);
  fs.rmSync(root, { recursive: true, force: true });
});

afterAll(() => stopHeicDecoder());

function writeFake(name: string): string {
  const file = path.join(root, name);
  fs.writeFileSync(file, fakeHeic());
  return file;
}

describe("telling a HEIC by its bytes", () => {
  it("knows an iPhone's, and a mif1 file that names heic among its brands", () => {
    expect(looksLikeHeic(IPHONE_FTYP)).toBe(true);
    const mif1 = Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from("ftypmif1", "latin1"), Buffer.alloc(4), Buffer.from("mif1heichevc", "latin1")]);
    expect(looksLikeHeic(mif1)).toBe(true);
  });

  it("leaves AVIF (sharp reads it), a video, and a JPEG alone", () => {
    const avif = Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from("ftypavif", "latin1"), Buffer.alloc(4), Buffer.from("avifmif1miaf", "latin1")]);
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom", "latin1"), Buffer.alloc(4), Buffer.from("isommp41", "latin1")]);
    expect(looksLikeHeic(avif)).toBe(false);
    expect(looksLikeHeic(mp4)).toBe(false);
    expect(looksLikeHeic(Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.alloc(20)]))).toBe(false);
    expect(looksLikeHeic(Buffer.alloc(0))).toBe(false);
  });
});

describe("Gallery HEIC photos", () => {
  it("decodePhotoToJpeg hands the file's bytes to the HEIC decoder, not ffmpeg", async () => {
    const file = writeFake("IMG_0001.HEIC");
    const jpeg = await decodePhotoToJpeg(file);
    expect(jpeg).toBe(answer);
    expect(given).toHaveLength(1);
    expect(given[0].equals(fs.readFileSync(file))).toBe(true);
  });

  it("gets a cover and a preview thumbnail", async () => {
    const file = writeFake("IMG_0002.heic");
    const keys = await generateGalleryThumbnails("LIB", "ITEM", "photo", file);
    expect(keys).not.toBeNull();
    const cover = await sharp(fs.readFileSync(thumbnailAbsolutePath(keys!.coverKey))).metadata();
    const preview = await sharp(fs.readFileSync(thumbnailAbsolutePath(keys!.previewKey))).metadata();
    expect([cover.format, cover.width, cover.height]).toEqual(["webp", 400, 300]);
    expect([preview.format, preview.width, preview.height]).toEqual(["webp", 640, 480]);
    expect(given).toHaveLength(1);
  });

  it("bakes the user's rotation into the HEIC's thumbnails", async () => {
    const file = writeFake("IMG_0003.heif");
    const keys = await generateGalleryThumbnails("LIB", "ITEM", "photo", file, 90);
    const preview = await sharp(fs.readFileSync(thumbnailAbsolutePath(keys!.previewKey))).metadata();
    expect([preview.width, preview.height]).toEqual([480, 640]);
  });

  it("knows a HEIC saved with a .jpg name by its bytes", async () => {
    const file = writeFake("IMG_0004.jpg");
    const keys = await generateGalleryThumbnails("LIB", "ITEM", "photo", file);
    expect(keys).not.toBeNull();
    expect(given).toHaveLength(1);
  });

  it("gets a back-side preview", async () => {
    const file = writeFake("IMG_0005_back.heic");
    const key = await generateBackPreview("LIB", "ITEM", file);
    expect(key).not.toBeNull();
    expect(fs.existsSync(thumbnailAbsolutePath(key!))).toBe(true);
  });

  it("is face-scan input, upright and decoded", async () => {
    const decoded = await decodeUpright(writeFake("IMG_0006.heic"));
    expect([decoded.width, decoded.height]).toEqual([640, 480]);
    expect(decoded.rgb.length).toBe(640 * 480 * 3);
  });

  it("goes without thumbnails, quietly, when the decoder cannot read it", async () => {
    answer = null;
    const file = writeFake("IMG_0007.heic");
    expect(await generateGalleryThumbnails("LIB", "ITEM", "photo", file)).toBeNull();
    await expect(decodeUpright(file)).rejects.toThrow();
  });

  it("never sends a BMP to the HEIC decoder", async () => {
    const file = path.join(root, "scan.bmp");
    fs.writeFileSync(file, Buffer.from("BM not really a bitmap"));
    await decodePhotoToJpeg(file);
    expect(given).toHaveLength(0);
  });

  it.skipIf(!sample)("makes thumbnails of a real HEIC with the real decoder", async () => {
    setHeicConverter(null);
    const file = path.join(root, "real.heic");
    fs.copyFileSync(sample!, file);
    const size = await sharp(file).metadata();
    const keys = await generateGalleryThumbnails("LIB", "ITEM", "photo", file);
    expect(keys).not.toBeNull();
    const preview = await sharp(fs.readFileSync(thumbnailAbsolutePath(keys!.previewKey))).metadata();
    const scale = Math.min(1, 1600 / Math.max(size.width!, size.height!));
    expect(preview.width).toBe(Math.round(size.width! * scale));
    expect(preview.height).toBe(Math.round(size.height! * scale));
  });
});
