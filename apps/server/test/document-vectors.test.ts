// The known-answer vectors of docs/documents-encryption-format.md ("Test
// vectors"): fixed keys, a fixed passphrase and recovery key, and a small library
// sealed once and committed (test/fixtures/documents-vectors, made by
// scripts/make-document-vectors.ts). Each derivation is checked twice: by the
// app's own code, and again here with nothing but Node's crypto and the spec, so
// a vector is a statement about the format and not only about this code.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { passphraseKey, recoveryWrappingKey, unwrapKey } from "../src/modules/library/document/keys/envelope.js";
import { databaseKey } from "../src/modules/library/document/keys/database.js";
import { openSealed } from "../src/modules/library/document/sealed/format.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(HERE, "fixtures/documents-vectors");
const TOOL = path.resolve(HERE, "../../../scripts/recover-documents.mjs");
const V = JSON.parse(fs.readFileSync(path.join(DIR, "vectors.json"), "utf8")) as {
  documentsKey: string; passphrase: string; passphraseCost: { kdf: "argon2id"; memory: number; passes: number; parallelism: number; salt: string };
  passphraseWrappingKey: string; recoveryKey: string; recoveryKeyBytes: string; recoveryWrappingKey: string; databaseKey: string;
  libraryId: string; libraryKey: string; itemId: string; storedName: string; sealedFile: string; sealedFileSha256: string; fileId: string;
  document: { name: string; format: string; length: number; sha256: string };
};
const KEYS = JSON.parse(fs.readFileSync(path.join(DIR, "library/isputnik-keys.json"), "utf8")) as {
  libraryKey: string; documentsKey: { passphrase: { wrapped: string }; recovery: { wrapped: string } };
};
const hex = (value: string) => Buffer.from(value, "hex");
const sha = (buffer: Buffer) => crypto.createHash("sha256").update(buffer).digest("hex");
const hkdf = (key: Buffer, info: string) => Buffer.from(crypto.hkdfSync("sha256", key, Buffer.alloc(0), info, 32)).toString("hex");
const expected = () => Buffer.from(Array.from({ length: V.document.length }, (_, i) => i % 251));
const haveArgon2 = typeof (crypto as unknown as { argon2?: unknown }).argon2 === "function";

/** Unwrap as the spec says: nonce(12) | ciphertext(32) | tag(16), AES-256-GCM, purpose as associated data. */
function specUnwrap(wrappingKey: Buffer, wrapped: string, purpose: string): string {
  const bytes = Buffer.from(wrapped, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", wrappingKey, bytes.subarray(0, 12)).setAAD(Buffer.from(purpose)).setAuthTag(bytes.subarray(44));
  return Buffer.concat([decipher.update(bytes.subarray(12, 44)), decipher.final()]).toString("hex");
}

describe("the test vectors", () => {
  it("are the committed ones, unchanged", () => {
    expect(sha(fs.readFileSync(path.join(DIR, "library", V.sealedFile)))).toBe(V.sealedFileSha256);
    expect(sha(expected())).toBe(V.document.sha256);
  });

  it("decode the recovery key as the spec says (Crockford base32, four zero bits last)", () => {
    const letters = V.recoveryKey.replace(/-/g, "");
    let bits = 0n;
    for (const letter of letters) bits = (bits << 5n) | BigInt("0123456789ABCDEFGHJKMNPQRSTVWXYZ".indexOf(letter));
    expect(bits & 15n).toBe(0n);
    expect((bits >> 4n).toString(16).padStart(64, "0")).toBe(V.recoveryKeyBytes);
    // Typed the way a person reads it off paper: lower case, spaces, O for 0.
    expect(recoveryWrappingKey(V.recoveryKey.toLowerCase().replace(/-/g, " ").replace(/0/g, "O"))?.toString("hex")).toBe(V.recoveryWrappingKey);
  });

  it("give the recovery and database keys by HKDF, in the app and from the spec alone", () => {
    expect(recoveryWrappingKey(V.recoveryKey)?.toString("hex")).toBe(V.recoveryWrappingKey);
    expect(hkdf(hex(V.recoveryKeyBytes), "isputnik.documents/recovery/v1")).toBe(V.recoveryWrappingKey);
    expect(databaseKey(hex(V.documentsKey))).toBe(V.databaseKey);
    expect(hkdf(hex(V.documentsKey), "isputnik.documents/database/v1")).toBe(V.databaseKey);
  });

  it.skipIf(!haveArgon2)("give the passphrase key by Argon2id over the passphrase in NFKC", async () => {
    expect((await passphraseKey(V.passphrase, V.passphraseCost)).toString("hex")).toBe(V.passphraseWrappingKey);
    const direct = await new Promise<Buffer>((resolve, reject) => {
      (crypto as unknown as { argon2: (a: string, o: object, cb: (e: Error | null, k: Buffer) => void) => void }).argon2("argon2id", {
        message: Buffer.from(V.passphrase.normalize("NFKC"), "utf8"),
        nonce: Buffer.from(V.passphraseCost.salt, "base64"),
        parallelism: V.passphraseCost.parallelism, tagLength: 32, memory: V.passphraseCost.memory, passes: V.passphraseCost.passes
      }, (err, key) => (err ? reject(err) : resolve(key)));
    });
    expect(direct.toString("hex")).toBe(V.passphraseWrappingKey);
  });

  it("unwrap to the documents key and the library key, in the app and from the spec alone", () => {
    for (const [wrappingKey, wrapped, purpose] of [
      [V.passphraseWrappingKey, KEYS.documentsKey.passphrase.wrapped, "isputnik.documents/key/passphrase/v1"],
      [V.recoveryWrappingKey, KEYS.documentsKey.recovery.wrapped, "isputnik.documents/key/recovery/v1"]
    ] as const) {
      expect(unwrapKey(hex(wrappingKey), wrapped, purpose)?.toString("hex")).toBe(V.documentsKey);
      expect(specUnwrap(hex(wrappingKey), wrapped, purpose)).toBe(V.documentsKey);
    }
    const purpose = `isputnik.documents/library-key/v1/${V.libraryId}`;
    expect(unwrapKey(hex(V.documentsKey), KEYS.libraryKey, purpose)?.toString("hex")).toBe(V.libraryKey);
    expect(specUnwrap(hex(V.documentsKey), KEYS.libraryKey, purpose)).toBe(V.libraryKey);
    // The purpose is bound: the same wrap under another purpose opens nothing.
    expect(unwrapKey(hex(V.documentsKey), KEYS.libraryKey, `${purpose}x`)).toBeNull();
  });

  it("name the sealed file from the document's id", () => {
    expect(crypto.createHash("sha256").update(`isputnik.documents/stored-name/${V.itemId}`).digest("hex").slice(0, 32)).toBe(V.storedName);
    expect(V.sealedFile).toBe(`${V.storedName.slice(0, 2)}/${V.storedName}.isdoc`);
  });

  it("open the sealed file to the document, in the app", () => {
    const file = openSealed(path.join(DIR, "library", V.sealedFile), hex(V.libraryKey));
    try {
      expect(file.fileId).toBe(V.fileId);
      expect(file.meta).toMatchObject({ name: V.document.name, format: V.document.format });
      expect(file.size).toBe(V.document.length);
      expect(sha(file.readAll())).toBe(V.document.sha256);
    } finally {
      file.close();
    }
  });

  it("open the sealed file to the document with the recovery tool, by passphrase and by recovery key", () => {
    for (const env of [{ ISPUTNIK_PASSPHRASE: V.passphrase }, { ISPUTNIK_RECOVERY_KEY: V.recoveryKey }]) {
      if ("ISPUTNIK_PASSPHRASE" in env && !haveArgon2) continue;
      const out = fs.mkdtempSync(path.join(os.tmpdir(), "documents-vectors-"));
      fs.rmSync(out, { recursive: true });
      try {
        const run = spawnSync(process.execPath, [TOOL, path.join(DIR, "library"), out], { env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8" });
        expect(run.status, run.stderr).toBe(0);
        expect(sha(fs.readFileSync(path.join(out, V.document.name)))).toBe(V.document.sha256);
      } finally {
        fs.rmSync(out, { recursive: true, force: true });
      }
    }
  });
});
