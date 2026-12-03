// The file an encrypted document library keeps on disk (docs/documents-plan.md,
// 2.3, "Files"; measured and attacked in phase E0). One sealed file per document
// or page picture, self-describing, readable at any byte range.
//
//   header   magic(8) | version(1) | chunkLog2(1) | fileId(16)
//            | wrappedFileKey(60) | metaLength(4)                      = 90 bytes
//   meta     AES-256-GCM(fileKey) of a small JSON block: the original file name
//            and format — what recovery needs to give the document back under
//            its own name from the folder alone
//   chunks   AES-256-GCM(fileKey) of up to 64 KiB each, ciphertext | tag(16)
//
// This is the published STREAM construction (as in age and Tink), not one of our
// own. The rules it keeps:
//
//   · A NEW KEY FOR EVERY WRITE. The file key is random and wraps once; it is
//     never reused, so a nonce (the chunk's number) never repeats under a key.
//   · THE HEADER IS AUTHENTICATED. Its hash is the associated data of the meta
//     block and of every chunk: change the version, the chunk size, the file id
//     or the wrapped key and nothing decrypts. The file key is wrapped bound to
//     the file id, so a header cannot be moved onto another body either.
//   · A CHUNK IS BOUND TO ITS PLACE. Its nonce is its number and a last-chunk
//     flag: chunks cannot be reordered, dropped, repeated or swapped between
//     files, and a file cut short ends on a chunk that is not marked last.
//     Opening a file authenticates its last chunk, so a cut is refused before a
//     byte is given out, whichever range is asked for.
//
// Nothing here knows about libraries, the database or the lock. It takes a key
// and bytes. Never log what passes through.
import crypto from "node:crypto";
import fs from "node:fs";
import { WRAPPED_BYTES, unwrapKeyBytes, wipe, wrapKeyBytes } from "../keys/envelope.js";

const MAGIC = Buffer.from("ISPDOC\0\x01", "latin1");
const VERSION = 1;
const CHUNK_LOG2 = 16;
export const CHUNK_BYTES = 1 << CHUNK_LOG2;
const TAG_BYTES = 16;
const FILE_ID_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + 1 + FILE_ID_BYTES + WRAPPED_BYTES + 4;
const META_MAX = 16 * 1024;
const KEY_PURPOSE = Buffer.from("isputnik.documents/file-key/v1/");

const LAST = 1;
const META = 2;
const META_COUNTER = 0xffffffff;

/** What a sealed file says about itself. Kept small: it is read on every open. */
export interface SealedMeta {
  /** The file's own name, as it was when it was added. */
  name: string;
  /** The verified format id (pdf, jpeg, …), or "cover" for a page picture. */
  format: string;
  /** When it was sealed, ISO. */
  sealedAt: string;
  /** On a page picture: the id of the document it is the picture of. */
  of?: string;
}

/** A sealed file that is damaged, altered, cut short, or not one at all — or the
 *  wrong key. Deliberately says no more: which check failed is no one's business. */
export class SealedFileError extends Error {
  constructor(message = "This file is damaged or was not written by this library.") {
    super(message);
    this.name = "SealedFileError";
  }
}

function nonce(counter: number, flag: number): Buffer {
  const bytes = Buffer.alloc(12);
  bytes.writeUInt32BE(counter, 7);
  bytes[11] = flag;
  return bytes;
}

function seal(key: Buffer, iv: Buffer, bound: Buffer, plain: Buffer): Buffer {
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv).setAAD(bound);
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

function unseal(key: Buffer, iv: Buffer, bound: Buffer, sealed: Buffer): Buffer {
  if (sealed.length < TAG_BYTES) throw new SealedFileError();
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv).setAAD(bound).setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
    return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)), decipher.final()]);
  } catch {
    throw new SealedFileError();
  }
}

// ── Writing ──────────────────────────────────────────────────────────────────

/** Seals bytes into a new file as they arrive, holding one chunk in memory.
 *  Writes beside the target and moves into place on finish(), so a half-written
 *  file is never mistaken for a document. Use once; abort() on any failure. */
export class SealWriter {
  private fd: number | null = null;
  private readonly partPath: string;
  private readonly fileKey = crypto.randomBytes(32);
  private readonly bound: Buffer;
  /** This file's own id, as written in its header (hex). */
  readonly fileId: string;
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private counter = 0;
  private plainBytes = 0;
  private done = false;

  constructor(private readonly targetPath: string, libraryKey: Buffer, meta: SealedMeta) {
    const metaPlain = Buffer.from(JSON.stringify(meta), "utf8");
    if (metaPlain.length > META_MAX) throw new Error("The file's name is too long to seal.");
    const fileId = crypto.randomBytes(FILE_ID_BYTES);
    this.fileId = fileId.toString("hex");
    const header = Buffer.alloc(HEADER_BYTES);
    let at = MAGIC.copy(header, 0);
    header[at++] = VERSION;
    header[at++] = CHUNK_LOG2;
    at += fileId.copy(header, at);
    at += wrapKeyBytes(libraryKey, this.fileKey, Buffer.concat([KEY_PURPOSE, fileId])).copy(header, at);
    header.writeUInt32BE(metaPlain.length + TAG_BYTES, at);
    this.bound = crypto.createHash("sha256").update(header).digest();

    this.partPath = `${targetPath}.part`;
    try {
      this.fd = fs.openSync(this.partPath, "wx", 0o600);
    } catch (err) {
      wipe(this.fileKey);
      throw err; // A pre-existing .part file is not ours to remove.
    }
    try {
      this.writeAll(header);
      this.writeAll(seal(this.fileKey, nonce(META_COUNTER, META), this.bound, metaPlain));
    } catch (err) {
      this.abort();
      throw err;
    }
  }

  private writeAll(bytes: Buffer): void {
    for (let offset = 0; offset < bytes.length;) {
      const written = fs.writeSync(this.fd!, bytes, offset, bytes.length - offset, null);
      if (written <= 0) throw new Error("The encrypted file could not be written completely.");
      offset += written;
    }
  }

  /** How many bytes of the document have been taken so far. */
  get size(): number {
    return this.plainBytes;
  }

  write(bytes: Buffer): void {
    if (this.done) throw new Error("This file is already sealed.");
    if (bytes.length === 0) return;
    this.pending.push(bytes);
    this.pendingBytes += bytes.length;
    this.plainBytes += bytes.length;
    // The last chunk is marked as last, so one chunk's worth is always held back
    // until finish() says there is no more.
    if (this.pendingBytes <= CHUNK_BYTES) return;
    let all = Buffer.concat(this.pending);
    while (all.length > CHUNK_BYTES) {
      this.emit(all.subarray(0, CHUNK_BYTES), 0);
      all = all.subarray(CHUNK_BYTES);
    }
    this.pending = [Buffer.from(all)];
    this.pendingBytes = all.length;
  }

  private emit(plain: Buffer, flag: number): void {
    if (this.counter >= META_COUNTER) throw new Error("This file is too large to seal.");
    this.writeAll(seal(this.fileKey, nonce(this.counter, flag), this.bound, plain));
    this.counter += 1;
  }

  /** Writes the last chunk and puts the file in place. */
  finish(): { size: number; fileId: string } {
    if (this.done) throw new Error("This file is already sealed.");
    try {
      this.emit(Buffer.concat(this.pending), LAST);
      fs.fsyncSync(this.fd!);
      fs.closeSync(this.fd!);
      this.fd = null;
      fs.renameSync(this.partPath, this.targetPath);
      this.done = true;
      this.pending = [];
      wipe(this.fileKey);
      return { size: this.plainBytes, fileId: this.fileId };
    } catch (err) {
      this.abort();
      throw err;
    }
  }

  /** Gives up: nothing is left behind. Safe to call after finish(). */
  abort(): void {
    if (this.done) return;
    this.done = true;
    this.pending = [];
    wipe(this.fileKey);
    if (this.fd !== null) {
      try { fs.closeSync(this.fd); } catch { /* already closed */ }
      this.fd = null;
    }
    fs.rmSync(this.partPath, { force: true });
  }
}

export function sealBuffer(targetPath: string, libraryKey: Buffer, meta: SealedMeta, bytes: Buffer): { size: number; fileId: string } {
  const writer = new SealWriter(targetPath, libraryKey, meta);
  try {
    writer.write(bytes);
    return writer.finish();
  } catch (err) {
    writer.abort();
    throw err;
  }
}

/** Seals a file that is on disk, a megabyte at a time. The source is not touched. */
export function sealFile(sourcePath: string, targetPath: string, libraryKey: Buffer, meta: SealedMeta): { size: number; fileId: string } {
  const writer = new SealWriter(targetPath, libraryKey, meta);
  let source: number | null = null;
  try {
    source = fs.openSync(sourcePath, "r");
    const buffer = Buffer.alloc(1024 * 1024);
    for (;;) {
      const read = fs.readSync(source, buffer, 0, buffer.length, null);
      if (read === 0) break;
      writer.write(Buffer.from(buffer.subarray(0, read)));
    }
    return writer.finish();
  } catch (err) {
    writer.abort();
    throw err;
  } finally {
    if (source !== null) fs.closeSync(source);
  }
}

// ── Reading ──────────────────────────────────────────────────────────────────

export interface SealedFile {
  /** The file's own id from its header (hex). */
  fileId: string;
  meta: SealedMeta;
  /** The document's own length in bytes. */
  size: number;
  /** When the sealed file was written. */
  mtimeMs: number;
  /** Bytes `from`..`to` inclusive, one piece per chunk touched. */
  read(from: number, to: number): Generator<Buffer>;
  /** The whole document. For files known to be small enough to hold. */
  readAll(): Buffer;
  close(): void;
}

/** Opens a sealed file: checks that it is one, that the key is right, that the
 *  header and name block are as written, and that it was not cut short. Throws
 *  SealedFileError otherwise. The caller closes it. */
export function openSealed(filePath: string, libraryKey: Buffer): SealedFile {
  const fd = fs.openSync(filePath, "r");
  let fileKey: Buffer | null = null;
  try {
    const stat = fs.fstatSync(fd);
    const header = Buffer.alloc(HEADER_BYTES);
    if (fs.readSync(fd, header, 0, HEADER_BYTES, 0) !== HEADER_BYTES) throw new SealedFileError();
    if (!header.subarray(0, MAGIC.length).equals(MAGIC) || header[MAGIC.length] !== VERSION || header[MAGIC.length + 1] !== CHUNK_LOG2) throw new SealedFileError();
    const fileId = header.subarray(MAGIC.length + 2, MAGIC.length + 2 + FILE_ID_BYTES);
    const wrapped = header.subarray(MAGIC.length + 2 + FILE_ID_BYTES, HEADER_BYTES - 4);
    fileKey = unwrapKeyBytes(libraryKey, wrapped, Buffer.concat([KEY_PURPOSE, fileId]));
    if (!fileKey) throw new SealedFileError();
    const key = fileKey;
    const bound = crypto.createHash("sha256").update(header).digest();

    const metaLength = header.readUInt32BE(HEADER_BYTES - 4);
    if (metaLength < TAG_BYTES || metaLength > META_MAX + TAG_BYTES) throw new SealedFileError();
    const metaSealed = Buffer.alloc(metaLength);
    if (fs.readSync(fd, metaSealed, 0, metaLength, HEADER_BYTES) !== metaLength) throw new SealedFileError();
    let meta: SealedMeta;
    try {
      meta = JSON.parse(unseal(key, nonce(META_COUNTER, META), bound, metaSealed).toString("utf8")) as SealedMeta;
    } catch {
      throw new SealedFileError();
    }

    const start = HEADER_BYTES + metaLength;
    const body = stat.size - start;
    const step = CHUNK_BYTES + TAG_BYTES;
    const chunks = Math.ceil(body / step);
    const lastSealed = body - (chunks - 1) * step;
    if (chunks < 1 || lastSealed < TAG_BYTES) throw new SealedFileError();
    const size = body - chunks * TAG_BYTES;

    const chunk = (index: number): Buffer => {
      const last = index === chunks - 1;
      const length = last ? lastSealed : step;
      const sealed = Buffer.alloc(length);
      if (fs.readSync(fd, sealed, 0, length, start + index * step) !== length) throw new SealedFileError();
      return unseal(key, nonce(index, last ? LAST : 0), bound, sealed);
    };
    // The end of the file is where a cut shows: prove it now, once.
    wipe(chunk(chunks - 1));

    let closed = false;
    return {
      fileId: Buffer.from(fileId).toString("hex"),
      meta,
      size,
      mtimeMs: stat.mtimeMs,
      *read(from: number, to: number) {
        if (closed) throw new SealedFileError("This file is closed.");
        if (size === 0 || from > to) return;
        const first = Math.floor(Math.max(0, from) / CHUNK_BYTES);
        const final = Math.floor(Math.min(size - 1, to) / CHUNK_BYTES);
        for (let index = first; index <= final; index += 1) {
          if (closed) throw new SealedFileError("This file is closed.");
          const plain = chunk(index);
          const base = index * CHUNK_BYTES;
          yield plain.subarray(Math.max(0, from - base), Math.min(plain.length, to - base + 1));
        }
      },
      readAll() {
        return Buffer.concat([...this.read(0, size - 1)]);
      },
      close() {
        if (closed) return;
        closed = true;
        wipe(key);
        fs.closeSync(fd);
      }
    };
  } catch (err) {
    wipe(fileKey);
    fs.closeSync(fd);
    throw err;
  }
}
