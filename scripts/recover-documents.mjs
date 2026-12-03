#!/usr/bin/env node
// Recover the documents of an ENCRYPTED iSputnik document library without
// iSputnik (docs/documents-encryption-format.md).
//
// This file is the whole tool. It needs Node 24.7 or newer and nothing else: no
// install, no network, no part of the app. Copy it anywhere, with a copy of the
// library's folder, and run:
//
//   node recover-documents.mjs <library folder> <output folder>
//
// It asks for the passphrase, or for the recovery key (the 13 groups of four
// characters shown once when encryption was set up). To run it unattended, put
// one of them in the environment instead: ISPUTNIK_PASSPHRASE or
// ISPUTNIK_RECOVERY_KEY. Never on the command line, where the shell remembers it.
//
// What it gives back: every document as an ordinary file under the name it was
// added with. What it cannot give back: titles, dates, categories, tags and the
// text read from the pages — those are in the app's documents database, not in
// the library's folder. For that database, add:
//
//   --database-key      also print the key of documents.sqlite, for opening a
//                       copy of it with a SQLCipher 4 tool
//   --pictures          also write the pictures of first pages
//
// Nothing in the library's folder is changed. The output folder must be empty or
// not exist yet.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const KEY_FILE = "isputnik-keys.json";
const MAGIC = Buffer.from("ISPDOC\0\x01", "latin1");
const HEADER_BYTES = 90;
const TAG_BYTES = 16;
const WRAPPED_BYTES = 60;
const META_MAX = 16 * 1024 + TAG_BYTES;

const fail = (message) => { console.error(`\n${message}`); process.exit(1); };

// ── Keys ─────────────────────────────────────────────────────────────────────

/** AES-256-GCM unwrap of nonce(12) | ciphertext(32) | tag(16). null = wrong key. */
function unwrap(wrappingKey, wrapped, bound) {
  if (wrapped.length !== WRAPPED_BYTES) return null;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", wrappingKey, wrapped.subarray(0, 12))
      .setAAD(bound)
      .setAuthTag(wrapped.subarray(wrapped.length - TAG_BYTES));
    return Buffer.concat([decipher.update(wrapped.subarray(12, wrapped.length - TAG_BYTES)), decipher.final()]);
  } catch {
    return null;
  }
}

function fromPassphrase(passphrase, cost) {
  if (typeof crypto.argon2Sync !== "function") fail("This Node is too old: Argon2id needs Node 24.7 or newer.");
  if (cost.kdf !== "argon2id") fail(`This library's passphrase is protected with "${cost.kdf}", which this tool does not know.`);
  return crypto.argon2Sync("argon2id", {
    message: Buffer.from(passphrase.normalize("NFKC"), "utf8"),
    nonce: Buffer.from(cost.salt, "base64"),
    parallelism: cost.parallelism,
    tagLength: 32,
    memory: cost.memory,
    passes: cost.passes
  });
}

// Crockford's alphabet, as the key was shown; O, I and L read as 0 and 1.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function fromRecoveryKey(typed) {
  const letters = typed.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (letters.length !== 52) return null;
  let bits = 0n;
  for (const letter of letters) {
    const value = ALPHABET.indexOf(letter);
    if (value < 0) return null;
    bits = (bits << 5n) | BigInt(value);
  }
  if ((bits & 0xFn) !== 0n) return null;
  bits >>= 4n;
  const bytes = Buffer.alloc(32);
  for (let i = 31; i >= 0; i -= 1) { bytes[i] = Number(bits & 255n); bits >>= 8n; }
  return Buffer.from(crypto.hkdfSync("sha256", bytes, Buffer.alloc(0), "isputnik.documents/recovery/v1", 32));
}

// ── One sealed file ──────────────────────────────────────────────────────────

function nonce(counter, flag) {
  const bytes = Buffer.alloc(12);
  bytes.writeUInt32BE(counter, 7);
  bytes[11] = flag;
  return bytes;
}

function open(key, iv, bound, sealed) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv).setAAD(bound).setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
  return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)), decipher.final()]);
}

/** Reads a sealed file's header and name block. Throws when it is not one of
 *  this library's, or was altered. */
function readSealed(file, libraryKey) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const header = Buffer.alloc(HEADER_BYTES);
    if (fs.readSync(fd, header, 0, HEADER_BYTES, 0) !== HEADER_BYTES || !header.subarray(0, 8).equals(MAGIC)) throw new Error("not a sealed document");
    if (header[8] !== 1) throw new Error(`written in format ${header[8]}, which this tool does not know`);
    if (header[9] !== 16) throw new Error("unsupported chunk size");
    const chunkBytes = 1 << header[9];
    const fileId = header.subarray(10, 26);
    const fileKey = unwrap(libraryKey, header.subarray(26, 86), Buffer.concat([Buffer.from("isputnik.documents/file-key/v1/"), fileId]));
    if (!fileKey) throw new Error("does not open with this library's key");
    const bound = crypto.createHash("sha256").update(header).digest();
    const metaLength = header.readUInt32BE(86);
    if (metaLength < TAG_BYTES || metaLength > META_MAX) throw new Error("damaged");
    const metaSealed = Buffer.alloc(metaLength);
    fs.readSync(fd, metaSealed, 0, metaLength, HEADER_BYTES);
    const meta = JSON.parse(open(fileKey, nonce(0xffffffff, 2), bound, metaSealed).toString("utf8"));

    const start = HEADER_BYTES + metaLength;
    const step = chunkBytes + TAG_BYTES;
    const body = size - start;
    const chunks = Math.ceil(body / step);
    const lastSealed = body - (chunks - 1) * step;
    if (chunks < 1 || lastSealed < TAG_BYTES) throw new Error("cut short");
    return { meta, fileKey, bound, start, step, chunks, lastSealed };
  } finally {
    fs.closeSync(fd);
  }
}

/** Decrypts a sealed file into `target`, a chunk at a time. Every chunk is
 *  authenticated: a file that was altered or cut short fails, and what was
 *  written of it is removed. */
function writePlain(file, sealed, target) {
  const input = fs.openSync(file, "r");
  let output = null;
  try {
    output = fs.openSync(target, "wx", 0o600);
    for (let index = 0; index < sealed.chunks; index += 1) {
      const last = index === sealed.chunks - 1;
      const length = last ? sealed.lastSealed : sealed.step;
      const chunk = Buffer.alloc(length);
      if (fs.readSync(input, chunk, 0, length, sealed.start + index * sealed.step) !== length) throw new Error("cut short");
      const plain = open(sealed.fileKey, nonce(index, last ? 1 : 0), sealed.bound, chunk);
      for (let offset = 0; offset < plain.length;) {
        const written = fs.writeSync(output, plain, offset, plain.length - offset, null);
        if (written <= 0) throw new Error("could not write the complete document");
        offset += written;
      }
    }
    fs.fsyncSync(output);
  } catch (err) {
    if (output !== null) {
      fs.closeSync(output);
      output = null;
      fs.rmSync(target, { force: true });
    }
    throw err;
  } finally {
    fs.closeSync(input);
    if (output !== null) fs.closeSync(output);
    sealed.fileKey.fill(0);
  }
}

// ── The run ──────────────────────────────────────────────────────────────────

function sealedFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    // .incoming holds files that never got a place: not documents.
    if (entry.name.startsWith(".")) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sealedFiles(full);
    return entry.name.endsWith(".isdoc") ? [full] : [];
  }).sort();
}

/** A name safe on any disk, and not yet used in `dir`. */
function freeName(dir, wanted, taken) {
  const clean = path.basename(String(wanted || "document"))
    // eslint-disable-next-line no-control-regex -- stripping control characters from the name is the point
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/^[\s.]+|[\s.]+$/g, "") || "document";
  const ext = path.extname(clean);
  const stem = path.basename(clean, ext);
  let candidate = clean;
  for (let counter = 2; taken.has(candidate.toLowerCase()); counter += 1) candidate = `${stem} (${counter})${ext}`;
  taken.add(candidate.toLowerCase());
  return path.join(dir, candidate);
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // What is typed is not shown.
    rl._writeToOutput = (text) => { if (text.includes(question)) rl.output.write(text); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write("\n"); resolve(answer); });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((arg) => arg.startsWith("--")));
  const [libraryDir, outputDir] = args.filter((arg) => !arg.startsWith("--"));
  if (!libraryDir || !outputDir || flags.has("--help")) {
    console.log("Usage: node recover-documents.mjs <library folder> <output folder> [--pictures] [--database-key]");
    process.exit(flags.has("--help") ? 0 : 1);
  }
  const keyPath = path.join(libraryDir, KEY_FILE);
  if (!fs.existsSync(keyPath)) fail(`${keyPath} is missing. It holds the library's wrapped keys; without it the documents cannot be opened.`);
  let keys;
  try { keys = JSON.parse(fs.readFileSync(keyPath, "utf8")); } catch { fail(`${keyPath} cannot be read.`); }
  if (keys.format !== "isputnik.documents/keys/v1") fail(`${keyPath} is in a format this tool does not know (${keys.format}).`);
  if (fs.existsSync(outputDir) && fs.readdirSync(outputDir).length > 0) fail(`${outputDir} is not empty. Choose an empty or new folder.`);

  // The documents key, by the passphrase or by the recovery key.
  let documentsKey = null;
  const recoveryKey = process.env.ISPUTNIK_RECOVERY_KEY;
  const passphrase = process.env.ISPUTNIK_PASSPHRASE;
  const tryRecovery = (typed) => {
    const wrapping = fromRecoveryKey(typed);
    return wrapping ? unwrap(wrapping, Buffer.from(keys.documentsKey.recovery.wrapped, "base64"), Buffer.from("isputnik.documents/key/recovery/v1")) : null;
  };
  const tryPassphrase = (typed) =>
    unwrap(fromPassphrase(typed, keys.documentsKey.passphrase.cost), Buffer.from(keys.documentsKey.passphrase.wrapped, "base64"), Buffer.from("isputnik.documents/key/passphrase/v1"));
  if (recoveryKey) documentsKey = tryRecovery(recoveryKey);
  else if (passphrase) documentsKey = tryPassphrase(passphrase);
  else {
    const typed = await ask("Passphrase, or recovery key: ");
    documentsKey = tryRecovery(typed) ?? tryPassphrase(typed);
  }
  if (!documentsKey) fail("That is not the passphrase or the recovery key of this library.");

  const libraryKey = unwrap(documentsKey, Buffer.from(keys.libraryKey, "base64"), Buffer.from(`isputnik.documents/library-key/v1/${keys.libraryId}`));
  if (!libraryKey) fail("The library's key does not open with that documents key. This key file belongs to another library or set-up.");

  if (flags.has("--database-key")) {
    const databaseKey = Buffer.from(crypto.hkdfSync("sha256", documentsKey, Buffer.alloc(0), "isputnik.documents/database/v1", 32));
    console.log("\nKey of documents.sqlite (SQLCipher 4 defaults; give it as a raw key, not a passphrase):");
    console.log(`  x'${databaseKey.toString("hex")}'`);
    console.log("Keep it as carefully as the passphrase: it opens every title and word.\n");
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const pictures = flags.has("--pictures") ? path.join(outputDir, "first pages") : null;
  if (pictures) fs.mkdirSync(pictures);
  const taken = new Set();
  const takenPictures = new Set();
  let recovered = 0;
  const failed = [];
  for (const file of sealedFiles(libraryDir)) {
    const picture = file.endsWith(".cover.isdoc");
    if (picture && !pictures) continue;
    try {
      const sealed = readSealed(file, libraryKey);
      const target = picture
        ? freeName(pictures, `${path.basename(file, ".cover.isdoc")}.jpg`, takenPictures)
        : freeName(outputDir, sealed.meta.name, taken);
      writePlain(file, sealed, target);
      if (!picture) recovered += 1;
    } catch (err) {
      failed.push(`${path.relative(libraryDir, file)}: ${err instanceof Error && !/unable to authenticate|Unsupported state/.test(err.message) ? err.message : "damaged or altered"}`);
    }
  }

  console.log(`Recovered ${recovered} document${recovered === 1 ? "" : "s"} into ${outputDir}`);
  if (failed.length > 0) {
    console.log(`\n${failed.length} file${failed.length === 1 ? "" : "s"} could not be recovered:`);
    for (const line of failed) console.log(`  ${line}`);
    process.exit(2);
  }
}

await main();
