import { describe, expect, it } from "vitest";
import { pagesToPdf, scanFileName } from "../src/features/documents/cameraPdf";

// A JPEG's bytes are only carried, never read, so any bytes stand in for one.
const jpeg = (marker: string) => new Blob([`ÿØ${marker}ÿÙ`]);

async function text(blob: Blob): Promise<string> {
  return new TextDecoder("latin1").decode(await blob.arrayBuffer());
}

describe("pages from the camera as a PDF", () => {
  it("is a PDF whose cross-reference table points at each object", async () => {
    const pdf = await pagesToPdf([
      { jpeg: jpeg("one"), width: 1200, height: 1600 },
      { jpeg: jpeg("two"), width: 1600, height: 1200 }
    ]);
    expect(pdf.type).toBe("application/pdf");
    const body = await text(pdf);
    expect(body.startsWith("%PDF-1.4\n")).toBe(true);
    expect(body.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(body).toContain("/Type /Pages /Kids [3 0 R 6 0 R] /Count 2");
    // Every page as tall as A4 on its long side, keeping its shape.
    expect(body).toContain("/MediaBox [0 0 631.5 842]");
    expect(body).toContain("/MediaBox [0 0 842 631.5]");

    const bytes = new Uint8Array(await pdf.arrayBuffer());
    const startxref = Number(/startxref\n(\d+)\n/.exec(body)![1]);
    expect(body.slice(startxref, startxref + 4)).toBe("xref");
    const offsets = [...body.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
    expect(offsets).toHaveLength(8);
    offsets.forEach((offset, index) => {
      expect(new TextDecoder("latin1").decode(bytes.slice(offset, offset + 12))).toMatch(new RegExp(`^${index + 1} 0 obj`));
    });
  });

  it("is named by its title, never by a date", () => {
    expect(scanFileName("")).toBe("Camera scan.pdf");
    expect(scanFileName("  Car: insurance / 2026 ")).toBe("Car insurance 2026.pdf");
  });
});
