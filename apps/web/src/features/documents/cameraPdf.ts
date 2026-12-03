// Pages photographed with the phone's camera, made into one PDF in the browser
// (docs/documents-plan.md, "Pages from the camera"). Each photo is turned upright
// (its EXIF orientation, then the quarter turns a person asked for), scaled to at
// most LONG_SIDE pixels, optionally made black and white for print, and stored as
// a JPEG; the JPEGs become the pages of a plain PDF built here, so the server sees
// an ordinary scanned PDF: checked by its content, read by OCR, previewed.

/** Long side of a page picture, in pixels: about 200 dpi for an A4 page. */
const LONG_SIDE = 2400;
/** A4's long side in PDF points; every page is scaled to it. */
const PAGE_LONG_SIDE = 842;

export interface CameraPage {
  /** The JPEG to put in the PDF. */
  jpeg: Blob;
  width: number;
  height: number;
}

export type QuarterTurns = 0 | 1 | 2 | 3;

/** One photo as a page: upright, scaled, turned, and grey for paper if asked. */
export async function photoToPage(photo: Blob, turns: QuarterTurns, paper: boolean): Promise<CameraPage> {
  const bitmap = await createImageBitmap(photo, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const sideways = turns % 2 === 1;
    const canvas = document.createElement("canvas");
    canvas.width = sideways ? h : w;
    canvas.height = sideways ? w : h;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot draw the page.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((turns * Math.PI) / 2);
    // Black and white, with more contrast: grey paper and shadows go lighter.
    if (paper) context.filter = "grayscale(1) contrast(1.35) brightness(1.08)";
    context.drawImage(bitmap, -w / 2, -h / 2, w, h);
    const jpeg = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("This browser cannot save the page."))), "image/jpeg", 0.85);
    });
    return { jpeg, width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}

const encoder = new TextEncoder();

/** A PDF whose pages are these JPEGs, each filling a page of A4's long side. */
export async function pagesToPdf(pages: CameraPage[]): Promise<Blob> {
  if (pages.length === 0) throw new Error("No pages.");
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: Uint8Array) => { parts.push(part); length += part.length; };
  const text = (value: string) => push(encoder.encode(value));
  // Objects: 1 catalog, 2 page tree, then per page three: page, image, contents.
  const object = (id: number, body: () => void | Promise<void>) => async () => {
    offsets[id] = length;
    text(`${id} 0 obj\n`);
    await body();
    text("\nendobj\n");
  };

  text("%PDF-1.4\n");
  const kids = pages.map((_, index) => `${3 + index * 3} 0 R`).join(" ");
  const writers: (() => Promise<void>)[] = [
    object(1, () => text("<< /Type /Catalog /Pages 2 0 R >>")),
    object(2, () => text(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`))
  ];
  pages.forEach((page, index) => {
    const pageId = 3 + index * 3;
    const scale = PAGE_LONG_SIDE / Math.max(page.width, page.height);
    const w = Math.round(page.width * scale * 100) / 100;
    const h = Math.round(page.height * scale * 100) / 100;
    const contents = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    writers.push(
      object(pageId, () => text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageId + 1} 0 R >> >> /Contents ${pageId + 2} 0 R >>`)),
      object(pageId + 1, async () => {
        const bytes = new Uint8Array(await page.jpeg.arrayBuffer());
        text(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
        push(bytes);
        text("\nendstream");
      }),
      object(pageId + 2, () => text(`<< /Length ${contents.length} >>\nstream\n${contents}\nendstream`))
    );
  });
  for (const write of writers) await write();

  const count = 3 + pages.length * 3;
  const xref = length;
  text(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id += 1) text(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  text(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: "application/pdf" });
}

/** The file's name: a title if one was typed, else "Camera scan". Never today's
 *  date — filing takes a date in a file name for the date on the paper. */
export function scanFileName(title: string): string {
  const clean = title.replace(/[<>:"/\\|?*]/g, " ").split("").filter((ch) => ch.charCodeAt(0) >= 32).join("").replace(/\s+/g, " ").trim().slice(0, 100);
  return `${clean || "Camera scan"}.pdf`;
}
