// A PDF whose pages are JPEGs, built here with no PDF library: the same plain file
// the upload window's camera makes in the browser (apps/web/…/cameraPdf.ts), so a
// page sent from Gallery reaches the tray as an ordinary scanned PDF — checked by
// its content, read by OCR, previewed. Home still never PARSES a PDF (R5); it only
// writes this one shape.

/** A4's long side in PDF points; every page is scaled to it. */
const PAGE_LONG_SIDE = 842;

export interface PdfPage {
  jpeg: Buffer;
  width: number;
  height: number;
}

export function jpegsToPdf(pages: PdfPage[]): Buffer {
  if (pages.length === 0) throw new Error("No pages.");
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: Buffer) => { parts.push(part); length += part.length; };
  const text = (value: string) => push(Buffer.from(value, "latin1"));
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    text(`${id} 0 obj\n`);
    body();
    text("\nendobj\n");
  };

  text("%PDF-1.4\n");
  // Objects: 1 catalog, 2 page tree, then per page three: page, image, contents.
  const kids = pages.map((_, index) => `${3 + index * 3} 0 R`).join(" ");
  object(1, () => text("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2, () => text(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
  pages.forEach((page, index) => {
    const pageId = 3 + index * 3;
    const scale = PAGE_LONG_SIDE / Math.max(page.width, page.height);
    const w = Math.round(page.width * scale * 100) / 100;
    const h = Math.round(page.height * scale * 100) / 100;
    const contents = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(pageId, () => text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageId + 1} 0 R >> >> /Contents ${pageId + 2} 0 R >>`));
    object(pageId + 1, () => {
      text(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
      push(page.jpeg);
      text("\nendstream");
    });
    object(pageId + 2, () => text(`<< /Length ${contents.length} >>\nstream\n${contents}\nendstream`));
  });

  const count = 3 + pages.length * 3;
  const xref = length;
  text(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id += 1) text(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  text(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}
