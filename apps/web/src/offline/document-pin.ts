import { openOfflineDb } from "./downloads";
import type { StoredDocumentPin } from "./document-store";

// The phone PIN that seals a document copied from an encrypted library
// (docs/offline-documents-plan.md, O2). Web Crypto only:
// - the key is made from the PIN with PBKDF2 (SHA-256, PIN_ROUNDS rounds, a salt
//   of this person's on this phone) and is never stored, nor extractable;
// - each part is sealed with AES-GCM under a fresh 12-byte IV;
// - a sealed known value tells a right PIN from a wrong one, so nothing is
//   decrypted with a wrong key and shown as garbage;
// - MAX_PIN_ATTEMPTS wrong PINs in a row delete every sealed copy and the PIN.
// Once opened, the key is kept in memory for UNLOCKED_MS, never on disk.
//
// It needs a secure context (HTTPS, or localhost): crypto.subtle is absent on a
// plain-HTTP address, and sealed copies are then not offered at all.

export interface Sealed {
  iv: Uint8Array;
  data: ArrayBuffer;
}

export const PIN_LENGTH = { min: 4, max: 12 } as const;
export const MAX_PIN_ATTEMPTS = 5;
const PIN_ROUNDS = 310_000;
const UNLOCKED_MS = 15 * 60 * 1000;
const CHECK_VALUE = "isputnik-document-pin/1";

let unlocked: { key: CryptoKey; until: number; userDb: unknown } | null = null;

/** Whether this browser can seal copies at all. */
export function canSeal(): boolean {
  return typeof window !== "undefined" && window.isSecureContext === true && typeof crypto !== "undefined" && !!crypto.subtle;
}

export function validPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH.min},${PIN_LENGTH.max}}$`).test(pin);
}

async function deriveKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: PIN_ROUNDS },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function seal(key: CryptoKey, bytes: Uint8Array): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, data: await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, bytes as BufferSource) };
}

export async function openSealed(key: CryptoKey, sealed: Sealed): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv as BufferSource }, key, sealed.data);
}

async function pinRow(): Promise<StoredDocumentPin | null> {
  const handle = openOfflineDb();
  if (!handle) return null;
  return (await (await handle).get("documentPin", "pin")) ?? null;
}

export async function hasPin(): Promise<boolean> {
  return (await pinRow().catch(() => null)) !== null;
}

/** The key while the PIN was given within UNLOCKED_MS (for this account); else null. */
export function unlockedKey(): CryptoKey | null {
  if (!unlocked || Date.now() > unlocked.until || unlocked.userDb !== openOfflineDb()) {
    unlocked = null;
    return null;
  }
  return unlocked.key;
}

export function lockNow(): void {
  unlocked = null;
}

function remember(key: CryptoKey): CryptoKey {
  unlocked = { key, until: Date.now() + UNLOCKED_MS, userDb: openOfflineDb() };
  return key;
}

/** Chooses the PIN the first time a sealed copy is kept. */
export async function choosePin(pin: string): Promise<CryptoKey> {
  if (!validPin(pin)) throw new Error("pin");
  const handle = openOfflineDb();
  if (!handle) throw new Error("signed out");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(pin, salt);
  const row: StoredDocumentPin = { key: "pin", salt, check: await seal(key, new TextEncoder().encode(CHECK_VALUE)), attempts: 0 };
  await (await handle).put("documentPin", row);
  return remember(key);
}

export type UnlockResult = { key: CryptoKey } | { wrong: number } | { wiped: true };

/** Opens sealed copies with the PIN. A wrong one counts; the last wrong one
 *  deletes every sealed copy and the PIN itself. */
export async function unlockWithPin(pin: string, wipe: () => Promise<void>): Promise<UnlockResult> {
  const row = await pinRow();
  const handle = openOfflineDb();
  if (!row || !handle) return { wiped: true };
  const key = await deriveKey(pin, row.salt);
  let right = false;
  try {
    right = new TextDecoder().decode(await openSealed(key, row.check)) === CHECK_VALUE;
  } catch {
    right = false;
  }
  const database = await handle;
  if (right) {
    if (row.attempts !== 0) await database.put("documentPin", { ...row, attempts: 0 });
    return { key: remember(key) };
  }
  const attempts = row.attempts + 1;
  if (attempts >= MAX_PIN_ATTEMPTS) {
    await wipe();
    await forgetPin();
    return { wiped: true };
  }
  await database.put("documentPin", { ...row, attempts });
  return { wrong: MAX_PIN_ATTEMPTS - attempts };
}

/** Forgets the PIN (its sealed copies must be gone first, or they stay sealed for good). */
export async function forgetPin(): Promise<void> {
  lockNow();
  const handle = openOfflineDb();
  if (!handle) return;
  await (await handle).delete("documentPin", "pin").catch(() => undefined);
}
