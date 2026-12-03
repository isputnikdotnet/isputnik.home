// Makes the document-encryption test vectors once (docs/documents-encryption-format.md,
// "Test vectors"): fixed keys, a fixed passphrase and recovery key, and a small
// encrypted library sealed by the app's own code. What it writes is committed and
// then never changes; apps/server/test/document-vectors.test.ts checks that the
// app and the recovery tool still read it to the same bytes.
//
// Run from apps/server only to make NEW vectors (a new format version):
//   npx tsx scripts/make-document-vectors.ts
// The wrap nonces and the file id are random, so a second run writes different
// files: the vectors are what is committed, not what this prints.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { passphraseKey, recoveryWrappingKey, wrapKey } from "../src/modules/library/document/keys/envelope.js";
import { databaseKey } from "../src/modules/library/document/keys/database.js";
import { sealBuffer } from "../src/modules/library/document/sealed/format.js";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../test/fixtures/documents-vectors");
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const bytes = (from: number) => Buffer.from(Array.from({ length: 32 }, (_, i) => (from + i) & 255));

/** 32 bytes as a recovery key is shown: 52 base32 letters (four zero bits last), groups of four. */
function recoveryText(raw: Buffer): string {
  let bits = 0n;
  for (const byte of raw) bits = (bits << 8n) | BigInt(byte);
  bits <<= 4n;
  let letters = "";
  for (let i = 51; i >= 0; i -= 1) letters += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return letters.match(/.{4}/g)!.join("-");
}

const documentsKey = bytes(0x00);
const libraryKey = bytes(0x40);
const recoveryRaw = bytes(0x20);
const recoveryKey = recoveryText(recoveryRaw);
const passphrase = "correct horse battery staple";
const cost = { kdf: "argon2id" as const, memory: 65536, passes: 3, parallelism: 1, salt: Buffer.from("isputnik-vector!").toString("base64") };
const libraryId = "vector-library-1";
const itemId = "vector-document-1";
// 65,546 bytes, so two chunks: one full, one of ten bytes. Byte i is i mod 251.
const plaintext = Buffer.from(Array.from({ length: 65_546 }, (_, i) => i % 251));

const fromPassphrase = await passphraseKey(passphrase, cost);
const fromRecovery = recoveryWrappingKey(recoveryKey)!;
const storedName = crypto.createHash("sha256").update(`isputnik.documents/stored-name/${itemId}`).digest("hex").slice(0, 32);

fs.rmSync(OUT, { recursive: true, force: true });
const library = path.join(OUT, "library");
fs.mkdirSync(path.join(library, storedName.slice(0, 2)), { recursive: true });
const sealedPath = path.join(library, storedName.slice(0, 2), `${storedName}.isdoc`);
const sealed = sealBuffer(sealedPath, libraryKey, { name: "Vector document.pdf", format: "pdf", sealedAt: "2026-12-02T00:00:00.000Z" }, plaintext);

fs.writeFileSync(path.join(library, "isputnik-keys.json"), `${JSON.stringify({
  format: "isputnik.documents/keys/v1",
  libraryId,
  libraryKey: wrapKey(documentsKey, libraryKey, `isputnik.documents/library-key/v1/${libraryId}`),
  documentsKey: {
    passphrase: { cost, wrapped: wrapKey(fromPassphrase, documentsKey, "isputnik.documents/key/passphrase/v1") },
    recovery: { wrapped: wrapKey(fromRecovery, documentsKey, "isputnik.documents/key/recovery/v1") }
  }
}, null, 2)}\n`);

const sha = (buffer: Buffer) => crypto.createHash("sha256").update(buffer).digest("hex");
fs.writeFileSync(path.join(OUT, "vectors.json"), `${JSON.stringify({
  note: "Known-answer vectors for docs/documents-encryption-format.md. Committed once; never regenerate for the same format version.",
  documentsKey: documentsKey.toString("hex"),
  passphrase,
  passphraseCost: cost,
  passphraseWrappingKey: fromPassphrase.toString("hex"),
  recoveryKey,
  recoveryKeyBytes: recoveryRaw.toString("hex"),
  recoveryWrappingKey: fromRecovery.toString("hex"),
  databaseKey: databaseKey(documentsKey),
  libraryId,
  libraryKey: libraryKey.toString("hex"),
  itemId,
  storedName,
  sealedFile: `${storedName.slice(0, 2)}/${storedName}.isdoc`,
  sealedFileSha256: sha(fs.readFileSync(sealedPath)),
  fileId: sealed.fileId,
  document: { name: "Vector document.pdf", format: "pdf", length: plaintext.length, rule: "byte i is i mod 251", sha256: sha(plaintext) }
}, null, 2)}\n`);
console.log(`Wrote ${OUT}`);
