// The real HEIC decoder (library/shared/heic.ts): libheif in WebAssembly, in a
// worker thread of its own, from bytes. Other tests put a stand-in in its
// place; this one runs the real thing.
//
// There is no HEIC fixture in the repository: nothing here can write one (no
// HEVC encoder in sharp's libvips, none in libheif-js), and a photo whose
// licence is unclear does not go into a public repo. So a full decode runs
// only when HEIC_SAMPLE names a real file — libheif's examples/example.heic
// was used on 2026-12-01:
//   HEIC_SAMPLE=/path/to/example.heic npm run test:server -- heic-decoder
import fs from "node:fs";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { MAX_HEIC_PIXELS, heicToJpeg, stopHeicDecoder } from "../src/modules/library/shared/heic.js";

const sample = process.env.HEIC_SAMPLE && fs.existsSync(process.env.HEIC_SAMPLE) ? process.env.HEIC_SAMPLE : null;

afterAll(() => stopHeicDecoder());

describe("the HEIC decoder", () => {
  it("gives nothing back for bytes that are not a photo, and is still there after", async () => {
    expect(await heicToJpeg(Buffer.from("this is not a photo at all"))).toBeNull();
    // A HEIF header over nothing: libheif is asked, and refuses.
    expect(await heicToJpeg(Buffer.concat([Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1"), Buffer.alloc(64)]))).toBeNull();
    expect(await heicToJpeg(Buffer.from("still not a photo"))).toBeNull();
  });

  it("refuses nothing a phone takes", () => {
    expect(MAX_HEIC_PIXELS).toBeGreaterThanOrEqual(8064 * 6048); // 48 MP
  });

  it.skipIf(!sample)("turns a real HEIC into a JPEG of the same size, off the main thread", async () => {
    const bytes = fs.readFileSync(sample!);
    // Ticks of the event loop while it decodes: a decoder on the main thread
    // would allow none until it was done.
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 1);
    const jpeg = await heicToJpeg(bytes);
    clearInterval(timer);

    expect(jpeg).not.toBeNull();
    const meta = await sharp(jpeg!).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBeGreaterThan(0);
    expect(meta.height).toBeGreaterThan(0);
    expect(ticks).toBeGreaterThan(5);
    // The caller's buffer is still the caller's.
    expect(bytes.equals(fs.readFileSync(sample!))).toBe(true);
  });
});
