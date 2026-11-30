// The cryptography under document encryption (docs/documents-plan.md, 2.3): how
// one key is kept safe by another. Nothing here knows about the database, the
// lock or a request — it is the part that must be right, kept small enough to
// read in one sitting. Everything comes from Node's own `crypto`.
//
//   wrap     AES-256-GCM with a random 96-bit nonce. A wrapping key wraps a
//            handful of keys in its life, so random nonces never come near the
//            limit. The `purpose` is bound in as associated data: a key wrapped
//            as one thing cannot be presented as another.
//   derive   Argon2id turns a passphrase into a wrapping key; its cost is stored
//            beside the result so it can be raised later.
//   recovery 256 random bits, shown once as letters and digits. It needs no
//            stretching (it is not guessable), only separation: HKDF.
import crypto from "node:crypto";

export const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** A wrapped key, as stored: base64 of nonce | ciphertext | tag. */
export type Wrapped = string;

export function randomKey(): Buffer {
  return crypto.randomBytes(KEY_BYTES);
}

/** A wrapped key as bytes: nonce | ciphertext | tag. */
export const WRAPPED_BYTES = NONCE_BYTES + KEY_BYTES + TAG_BYTES;

/** Wrap a key, as bytes, bound to whatever `bound` is (a purpose, a file's id). */
export function wrapKeyBytes(wrappingKey: Buffer, key: Buffer, bound: Buffer): Buffer {
  const nonce = crypto.randomBytes(NONCE_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", wrappingKey, nonce).setAAD(bound);
  return Buffer.concat([nonce, cipher.update(key), cipher.final(), cipher.getAuthTag()]);
}

export function unwrapKeyBytes(wrappingKey: Buffer, bytes: Buffer, bound: Buffer): Buffer | null {
  if (bytes.length !== WRAPPED_BYTES) return null;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", wrappingKey, bytes.subarray(0, NONCE_BYTES))
      .setAAD(bound)
      .setAuthTag(bytes.subarray(bytes.length - TAG_BYTES));
    return Buffer.concat([decipher.update(bytes.subarray(NONCE_BYTES, bytes.length - TAG_BYTES)), decipher.final()]);
  } catch {
    return null;
  }
}

export function wrapKey(wrappingKey: Buffer, key: Buffer, purpose: string): Wrapped {
  return wrapKeyBytes(wrappingKey, key, Buffer.from(purpose)).toString("base64");
}

/** The key inside, or null when the wrapping key is the wrong one or anything
 *  about the wrapped value was altered. Never throws for a wrong key: a wrong
 *  passphrase is an ordinary answer, not an error. */
export function unwrapKey(wrappingKey: Buffer, wrapped: Wrapped, purpose: string): Buffer | null {
  return unwrapKeyBytes(wrappingKey, Buffer.from(wrapped, "base64"), Buffer.from(purpose));
}

// ── A passphrase ─────────────────────────────────────────────────────────────

export interface PassphraseCost {
  kdf: "argon2id";
  /** KiB of memory. */
  memory: number;
  passes: number;
  parallelism: number;
  /** base64, 16 random bytes. */
  salt: string;
}

/** 64 MiB, 3 passes, one lane: about a tenth of a second on the dev PC (E0). To
 *  be measured on a NAS before release; a stored cost is honoured as it is, so
 *  raising this later only affects passphrases set afterwards. */
export const PASSPHRASE_COST = { memory: 65536, passes: 3, parallelism: 1 } as const;

export function newPassphraseCost(): PassphraseCost {
  return { kdf: "argon2id", ...PASSPHRASE_COST, salt: crypto.randomBytes(16).toString("base64") };
}

interface Argon2Options { message: Buffer; nonce: Buffer; parallelism: number; tagLength: number; memory: number; passes: number }
type Argon2 = (algorithm: "argon2id", options: Argon2Options, callback: (err: Error | null, key: Buffer) => void) => void;

/** Whether this Node can stretch a passphrase (crypto.argon2, Node 24.7+). */
export function passphraseHashingAvailable(): boolean {
  return typeof (crypto as unknown as { argon2?: Argon2 }).argon2 === "function";
}

/** The wrapping key a passphrase gives at a stored cost. Off the event loop:
 *  it is meant to take a noticeable moment. */
export function passphraseKey(passphrase: string, cost: PassphraseCost): Promise<Buffer> {
  const argon2 = (crypto as unknown as { argon2?: Argon2 }).argon2;
  if (typeof argon2 !== "function") return Promise.reject(new Error("This server's Node is too old to protect a passphrase (Argon2id needs Node 24.7 or newer)."));
  // What is stored names its method. One this version does not know is refused,
  // not quietly treated as Argon2id: the answer would be a wrong key at best.
  if ((cost.kdf as string) !== "argon2id") return Promise.reject(new Error(`The passphrase is protected with "${String(cost.kdf)}", which this version does not know.`));
  return new Promise((resolve, reject) => {
    argon2("argon2id", {
      // NFKC: the same passphrase typed on a phone and on a PC is the same bytes.
      message: Buffer.from(passphrase.normalize("NFKC"), "utf8"),
      nonce: Buffer.from(cost.salt, "base64"),
      parallelism: cost.parallelism,
      tagLength: KEY_BYTES,
      memory: cost.memory,
      passes: cost.passes
    }, (err, key) => (err ? reject(err) : resolve(Buffer.from(key))));
  });
}

// ── The recovery key ─────────────────────────────────────────────────────────

// Crockford's alphabet: no I, L, O or U, so a key read off paper cannot be
// mistyped into a different valid one by look-alikes.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const RECOVERY_BYTES = 32;
/** 256 bits in 5-bit letters, padded to whole groups of four: 13 groups. */
const RECOVERY_LETTERS = 52;

/** A new recovery key as it is shown and printed: 13 groups of four. */
export function newRecoveryKey(): string {
  const bytes = crypto.randomBytes(RECOVERY_BYTES);
  let bits = 0n;
  for (const byte of bytes) bits = (bits << 8n) | BigInt(byte);
  bits <<= BigInt(RECOVERY_LETTERS * 5 - RECOVERY_BYTES * 8);
  let letters = "";
  for (let i = RECOVERY_LETTERS - 1; i >= 0; i -= 1) letters += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return letters.match(/.{4}/g)!.join("-");
}

/** The wrapping key a typed recovery key gives, or null when it is not one.
 *  Forgiving of how it was typed: case, spaces, dashes, and the look-alikes. */
export function recoveryWrappingKey(typed: string): Buffer | null {
  const letters = typed.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (letters.length !== RECOVERY_LETTERS) return null;
  let bits = 0n;
  for (const letter of letters) {
    const value = ALPHABET.indexOf(letter);
    if (value < 0) return null;
    bits = (bits << 5n) | BigInt(value);
  }
  const padding = BigInt(RECOVERY_LETTERS * 5 - RECOVERY_BYTES * 8);
  if ((bits & ((1n << padding) - 1n)) !== 0n) return null;
  bits >>= padding;
  const bytes = Buffer.alloc(RECOVERY_BYTES);
  for (let i = RECOVERY_BYTES - 1; i >= 0; i -= 1) { bytes[i] = Number(bits & 255n); bits >>= 8n; }
  return Buffer.from(crypto.hkdfSync("sha256", bytes, Buffer.alloc(0), "isputnik.documents/recovery/v1", KEY_BYTES));
}

/** Overwrite a key that is no longer needed. JavaScript cannot promise the bytes
 *  were never copied elsewhere; this only makes sure this copy does not linger. */
export function wipe(key: Buffer | null | undefined): void {
  key?.fill(0);
}
