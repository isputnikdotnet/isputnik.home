// A phone's photo of a paper is often HEIC (the iPhone camera's default), which
// neither a browser nor the engine's image library can open. Wherever a document
// library needs to LOOK at one — to read its text, to show it in the viewer — it
// becomes a JPEG first, through the same ffmpeg conversion Gallery uses for its
// photos. The file on disk is never changed, and the JPEG is never kept.
//
// This is the one place a document's bytes are decoded in this server rather than
// in the engine. It is a picture going through the decoder Gallery already hands
// every phone photo to; PDFs still never open here (docs/documents-plan.md, R5).
import { decodePhotoToJpeg } from "../gallery/media.js";

export type HeicConverter = (absolutePath: string) => Promise<Buffer | null>;

let converter: HeicConverter = decodePhotoToJpeg;

/** The picture as a JPEG, or null when it cannot be converted (no ffmpeg, or a
 *  file ffmpeg cannot decode either). */
export function heicToJpeg(absolutePath: string): Promise<Buffer | null> {
  return converter(absolutePath);
}

/** Tests put a stand-in in place (CI has no ffmpeg with an HEVC decoder); null
 *  restores the real one. */
export function setHeicConverter(next: HeicConverter | null): void {
  converter = next ?? decodePhotoToJpeg;
}
