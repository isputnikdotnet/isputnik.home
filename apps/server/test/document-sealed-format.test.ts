// The sealed file format (docs/documents-plan.md, 2.3, "Files"): what goes in
// comes out, at any range, and every way of altering a file is refused. The
// list of attacks is the one from the E0 trial.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHUNK_BYTES, SealWriter, SealedFileError, openSealed, sealBuffer, sealFile, type SealedMeta } from "../src/modules/library/document/sealed/format.js";

const STEP = CHUNK_BYTES + 16;
const META: SealedMeta = { name: "Справка о доходах.pdf", format: "pdf", sealedAt: "2026-11-30T10:00:00.000Z" };

let dir: string;
let key: Buffer;
const at = (name: string) => path.join(dir, name);

/** Bytes that do not repeat, so a chunk out of place cannot pass as its neighbour. */
function plainBytes(length: number): Buffer {
  const bytes = Buffer.alloc(length + 4);
  for (let i = 0; i < length; i += 4) bytes.writeUInt32LE(Math.imul(i + 1, 2654435761) >>> 0, i);
  return bytes.subarray(0, length);
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sealed-"));
  key = crypto.randomBytes(32);
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }); });

describe("a failed disk write", () => {
  it("handles short writes without accepting a truncated encrypted file", () => {
    const write = fs.writeSync.bind(fs);
    const spy = vi.spyOn(fs, "writeSync").mockImplementation(((fd: number, bytes: Buffer, offset = 0, length = bytes.length - offset, position: number | null = null) =>
      write(fd, bytes, offset, Math.min(length, 17), position)) as typeof fs.writeSync);
    const plain = plainBytes(2000);
    sealBuffer(at("short"), key, META, plain);
    spy.mockRestore();
    const file = openSealed(at("short"), key);
    try { expect(file.readAll()).toEqual(plain); } finally { file.close(); }
  });

  it.each(["header", "sync", "rename"])("closes the file and removes its staging copy after a %s failure", (stage) => {
    const open = fs.openSync.bind(fs);
    let fd: number | undefined;
    vi.spyOn(fs, "openSync").mockImplementation(((...args: Parameters<typeof fs.openSync>) => {
      fd = open(...args);
      return fd;
    }) as typeof fs.openSync);
    if (stage === "header") vi.spyOn(fs, "writeSync").mockImplementationOnce(() => { throw new Error("disk full"); });
    if (stage === "sync") vi.spyOn(fs, "fsyncSync").mockImplementationOnce(() => { throw new Error("disk full"); });
    if (stage === "rename") vi.spyOn(fs, "renameSync").mockImplementationOnce(() => { throw new Error("disk full"); });
    try {
      expect(() => sealBuffer(at("broken"), key, META, Buffer.from("private paper"))).toThrow("disk full");
      expect(fd).toBeDefined();
      expect(() => fs.fstatSync(fd!)).toThrow();
      expect(fs.readdirSync(dir)).toEqual([]);
    } finally {
      // Also clean up against the old implementation that leaked the handle.
      if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* already closed */ } }
    }
  });
});

describe("sealing and opening", () => {
  it.each([0, 1, 100, CHUNK_BYTES - 1, CHUNK_BYTES, CHUNK_BYTES + 1, 3 * CHUNK_BYTES, 5 * CHUNK_BYTES + 12345])("gives back a document of %i bytes", (length) => {
    const plain = plainBytes(length);
    sealBuffer(at("a"), key, META, plain);
    const file = openSealed(at("a"), key);
    try {
      expect(file.size).toBe(length);
      expect(file.meta).toEqual(META);
      expect(file.readAll().equals(plain)).toBe(true);
    } finally { file.close(); }
  });

  it("reads any range by its chunks, seams included", () => {
    const plain = plainBytes(4 * CHUNK_BYTES + 777);
    sealBuffer(at("a"), key, META, plain);
    const file = openSealed(at("a"), key);
    try {
      const ranges: [number, number][] = [[0, 0], [CHUNK_BYTES - 1, CHUNK_BYTES], [plain.length - 1, plain.length - 1], [plain.length - CHUNK_BYTES - 3, plain.length - 1], [5, 3 * CHUNK_BYTES + 9]];
      for (let i = 0; i < 100; i += 1) {
        const from = crypto.randomInt(plain.length);
        ranges.push([from, Math.min(plain.length - 1, from + crypto.randomInt(1, 2 * CHUNK_BYTES))]);
      }
      for (const [from, to] of ranges) {
        expect(Buffer.concat([...file.read(from, to)]).equals(plain.subarray(from, to + 1))).toBe(true);
      }
    } finally { file.close(); }
  });

  it("seals the same whether the bytes arrive at once, in drips, or from a file", () => {
    const plain = plainBytes(2 * CHUNK_BYTES + 5000);
    const writer = new SealWriter(at("drips"), key, META);
    for (let offset = 0; offset < plain.length; offset += 7001) writer.write(plain.subarray(offset, offset + 7001));
    expect(writer.finish().size).toBe(plain.length);
    fs.writeFileSync(at("plain.pdf"), plain);
    sealFile(at("plain.pdf"), at("from-file"), key, META);
    for (const name of ["drips", "from-file"]) {
      const file = openSealed(at(name), key);
      try { expect(file.readAll().equals(plain)).toBe(true); } finally { file.close(); }
    }
    // The source is left as it was.
    expect(fs.readFileSync(at("plain.pdf")).equals(plain)).toBe(true);
  });

  it("shows nothing of the document or its name in the file", () => {
    const plain = Buffer.concat([Buffer.from("%PDF-1.7 a recognisable sentence in the paper"), plainBytes(CHUNK_BYTES)]);
    sealBuffer(at("a"), key, META, plain);
    const sealed = fs.readFileSync(at("a"));
    expect(sealed.includes(Buffer.from("%PDF"))).toBe(false);
    expect(sealed.includes(Buffer.from("recognisable sentence"))).toBe(false);
    expect(sealed.includes(Buffer.from("Справка"))).toBe(false);
    expect(sealed.length).toBe(90 + Buffer.byteLength(JSON.stringify(META)) + 16 + plain.length + 2 * 16);
  });

  it("never writes the same document the same way twice", () => {
    const plain = plainBytes(CHUNK_BYTES + 10);
    sealBuffer(at("a"), key, META, plain);
    sealBuffer(at("b"), key, META, plain);
    const a = fs.readFileSync(at("a"));
    const b = fs.readFileSync(at("b"));
    expect(a.subarray(10, 26).equals(b.subarray(10, 26))).toBe(false);
    expect(a.subarray(a.length - 2000).equals(b.subarray(b.length - 2000))).toBe(false);
  });

  it("leaves nothing behind when sealing is given up", () => {
    const writer = new SealWriter(at("a"), key, META);
    writer.write(plainBytes(3 * CHUNK_BYTES));
    writer.abort();
    expect(fs.readdirSync(dir)).toEqual([]);
    // A file being written is not yet in place under its name.
    const second = new SealWriter(at("b"), key, META);
    expect(fs.existsSync(at("b"))).toBe(false);
    second.finish();
    expect(fs.readdirSync(dir)).toEqual(["b"]);
  });
});

describe("a sealed file that was altered", () => {
  let sealed: Buffer;
  let other: Buffer;
  let start: number;

  beforeEach(() => {
    const plain = plainBytes(6 * CHUNK_BYTES + 100);
    sealBuffer(at("a"), key, META, plain);
    sealBuffer(at("other"), key, META, plain);
    sealed = fs.readFileSync(at("a"));
    other = fs.readFileSync(at("other"));
    start = 90 + sealed.readUInt32BE(86);
  });

  /** Opening and reading everything must be refused. */
  const refused = (mutate: (bytes: Buffer) => Buffer) => {
    fs.writeFileSync(at("bad"), mutate(Buffer.from(sealed)));
    expect(() => {
      const file = openSealed(at("bad"), key);
      try { file.readAll(); } finally { file.close(); }
    }).toThrow(SealedFileError);
  };

  it("refuses one flipped bit in a chunk", () => refused((b) => { b[start + 3 * STEP + 100] ^= 1; return b; }));
  it("refuses two chunks swapped", () => refused((b) => {
    const third = Buffer.from(b.subarray(start + 2 * STEP, start + 3 * STEP));
    b.copy(b, start + 2 * STEP, start + 3 * STEP, start + 4 * STEP);
    third.copy(b, start + 3 * STEP);
    return b;
  }));
  it("refuses a file cut at a chunk boundary", () => refused((b) => b.subarray(0, start + 5 * STEP)));
  it("refuses a file cut inside a chunk", () => refused((b) => b.subarray(0, b.length - 1000)));
  it("refuses a file cut to nothing after the header", () => refused((b) => b.subarray(0, start)));
  it("refuses bytes added at the end", () => refused((b) => Buffer.concat([b, Buffer.alloc(40, 7)])));
  it("refuses a chunk repeated at the end", () => refused((b) => Buffer.concat([b.subarray(0, start + 6 * STEP), b.subarray(start + 5 * STEP, start + 6 * STEP), b.subarray(start + 6 * STEP)])));
  it("refuses a changed chunk size", () => refused((b) => { b[9] = 15; return b; }));
  it("refuses a changed version", () => refused((b) => { b[8] = 2; return b; }));
  it("refuses a changed file id", () => refused((b) => { b[12] ^= 1; return b; }));
  it("refuses a changed name block", () => refused((b) => { b[92] ^= 1; return b; }));
  it("refuses a chunk taken from another write of the same document", () => refused((b) => { other.copy(b, start + STEP, start + STEP, start + 2 * STEP); return b; }));
  it("refuses another file's header on this body", () => refused((b) => { other.copy(b, 0, 0, start); return b; }));
  it("refuses a file that is not one", () => refused(() => Buffer.from("%PDF-1.7 just a pdf")));

  it("refuses the cut before any byte is given out, whichever range is asked", () => {
    fs.writeFileSync(at("bad"), sealed.subarray(0, start + 5 * STEP));
    // Even the first byte: opening proves the end.
    expect(() => openSealed(at("bad"), key)).toThrow(SealedFileError);
  });

  it("refuses the wrong key, saying no more than for any other damage", () => {
    let message = "";
    try { openSealed(at("a"), crypto.randomBytes(32)); } catch (err) { message = (err as Error).message; }
    let damaged = "";
    fs.writeFileSync(at("bad"), Buffer.from("not a sealed file at all, but long enough to have a header's worth of bytes in it ........"));
    try { openSealed(at("bad"), key); } catch (err) { damaged = (err as Error).message; }
    expect(message).not.toBe("");
    expect(message).toBe(damaged);
  });
});
