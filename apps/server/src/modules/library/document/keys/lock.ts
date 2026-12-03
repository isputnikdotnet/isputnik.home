// The documents key and the lock (docs/documents-plan.md, 2.3 and phase E1).
//
// One random key, the DOCUMENTS KEY, stands over every encrypted library. It is
// never stored as it is. What is stored (app_settings, `documents.encryption`) is
// that key wrapped, once per way of opening it:
//
//   passphrase   by a key Argon2id makes from a passphrase an administrator chose
//   recovery     by a key made from the recovery key, shown once at set-up
//   remembered   (optional) by a key kept in a file beside the database, so the
//                server can unlock itself after a restart
//
// Unwrapped, the documents key lives only in this module's memory: from an unlock
// until the process ends or someone locks. A backup holds the settings row, so
// it holds wrapped keys only; the remembered-unlock file is never put in one
// (modules/backups/run.ts names what a backup takes, and this file is not named).
//
// E1 is the keys and the lock alone. Nothing is encrypted with them yet: the
// encrypted library (E2) and the encrypted database (E3) ask documentsKey() and
// register with onDocumentsLock().
import fs from "node:fs";
import { db } from "../../../../db.js";
import { documentsKeyFilePath } from "../../../../config.js";
import {
  newPassphraseCost, newRecoveryKey, passphraseKey, randomKey, recoveryWrappingKey, unwrapKey, wipe, wrapKey,
  type PassphraseCost, type Wrapped
} from "./envelope.js";
import type { AppSettingRow } from "../../../../db/rows.js";

const SETTINGS_KEY = "documents.encryption";
const PURPOSE = {
  rotation: "isputnik.documents/key/rotation/v1",
  passphrase: "isputnik.documents/key/passphrase/v1",
  recovery: "isputnik.documents/key/recovery/v1",
  remembered: "isputnik.documents/key/remembered/v1"
} as const;

export const PASSPHRASE_MIN = 12;
export const PASSPHRASE_MAX = 256;

interface Stored {
  version: 1;
  setUpAt: string;
  passphrase: { cost: PassphraseCost; wrapped: Wrapped; changedAt: string };
  recovery: { wrapped: Wrapped; madeAt: string };
  /** Present while "remember on this server" is on. */
  remembered: { wrapped: Wrapped } | null;
  /** When the documents key itself was last replaced. */
  rotatedAt?: string;
  /** A replacement of the documents key that has begun and not finished: the
   *  NEW key, wrapped by the passphrase, by a new recovery key, and by the old
   *  documents key — so whoever can open the old key can finish the job. */
  pending?: { passphrase: Stored["passphrase"]; recovery: Stored["recovery"]; byOld: Wrapped };
  /** Set while the recovery key on record has been shown to nobody: a set-up
   *  that stored its keys and then could not open the database. The next unlock
   *  makes another and shows that one. */
  recoveryUnseen?: true;
}

export class EncryptionError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "EncryptionError";
  }
}

// ── What is stored ───────────────────────────────────────────────────────────

function read(): Stored | null {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SETTINGS_KEY) as Pick<AppSettingRow, "value"> | undefined;
  if (!row) return null;
  try {
    const value = JSON.parse(row.value) as Stored;
    return value.version === 1 && value.passphrase?.wrapped && value.recovery?.wrapped ? value : null;
  } catch {
    return null;
  }
}

const changeListeners = new Set<() => void>();

/** Run after the passphrase or the recovery key changes: what is kept wrapped
 *  elsewhere (each encrypted library's key file) is written again. */
export function onDocumentsKeysChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function keysChanged(): void {
  for (const listener of changeListeners) {
    try { listener(); } catch { /* a copy that could not be written is written at the next change */ }
  }
}

/** The documents key as it is stored: wrapped by the passphrase and by the
 *  recovery key. For the copy kept in each encrypted library's folder. Never the
 *  remembered-unlock wrap: that one opens with a file on this server. */
export function wrappedDocumentsKeys(): { passphrase: Stored["passphrase"]; recovery: Stored["recovery"] } | null {
  const stored = read();
  return stored ? { passphrase: stored.passphrase, recovery: stored.recovery } : null;
}

function write(value: Stored, userId: string | null): void {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(SETTINGS_KEY, JSON.stringify(value), userId);
  configured = true;
}

// ── What is in memory ────────────────────────────────────────────────────────

let key: Buffer | null = null;
let lockEpoch = 0;
/** Changes on every explicit lock, even while already locked. Async work must
 *  not resume across a lock followed by another unlock. */
export function documentsLockEpoch(): number { return lockEpoch; }
let unlockedAt: string | null = null;
const lockListeners = new Set<() => void>();
const unlockListeners = new Set<(key: Buffer) => void>();

/** Run when documents unlock, with the documents key: open what the key opens
 *  (the documents database). A listener that throws fails the unlock: the key
 *  is dropped again and the caller is told. */
export function onDocumentsUnlock(listener: (key: Buffer) => void): () => void {
  unlockListeners.add(listener);
  return () => unlockListeners.delete(listener);
}

// Whether encryption is set up, remembered so that asking "are documents
// locked" (the fence asks for every library of every request) reads nothing.
let configured: boolean | null = null;

/** Whether documents are locked: encryption is set up and nobody has unlocked.
 *  All of Documents is then closed, ordinary libraries included. */
export function documentsLocked(): boolean {
  if (key) return false;
  configured ??= read() !== null;
  return configured;
}

/** The documents key while documents are unlocked, else null. For the code that
 *  encrypts and decrypts (E2, E3) and for nothing else: never log it, never
 *  send it, never keep a second copy past the call that needed it. */
export function documentsKey(): Buffer | null {
  return key;
}

/** Run when documents lock: end a stream, stop a job, close the encrypted
 *  database, drop anything decrypted that is held in memory. Returns the way to
 *  stop listening. A listener must not throw; one that does is passed over so
 *  the rest still run and the key is still dropped. */
export function onDocumentsLock(listener: () => void): () => void {
  lockListeners.add(listener);
  return () => lockListeners.delete(listener);
}

function open(next: Buffer): void {
  const before = key;
  key = next;
  try {
    for (const listener of unlockListeners) listener(next);
  } catch (err) {
    // What the key should have opened did not open: documents stay locked.
    key = null;
    unlockedAt = null;
    wipe(next);
    wipe(before);
    for (const listener of lockListeners) {
      try { listener(); } catch { /* as in a lock */ }
    }
    throw new EncryptionError(err instanceof Error ? err.message : "Documents could not be opened.", 500);
  }
  if (before !== next) wipe(before);
  unlockedAt = new Date().toISOString();
}

/** Lock now. True when there was something to lock. */
export function lockDocuments(): boolean {
  lockEpoch += 1;
  if (!key) return false;
  for (const listener of lockListeners) {
    try { listener(); } catch { /* the lock goes ahead whatever a listener does */ }
  }
  wipe(key);
  key = null;
  unlockedAt = null;
  return true;
}

export type EncryptionState = "off" | "locked" | "unlocked";

export interface EncryptionStatus {
  state: EncryptionState;
  /** How documents unlock after a restart. */
  mode: "passphrase" | "remembered";
  setUpAt: string | null;
  unlockedAt: string | null;
  passphraseChangedAt: string | null;
  recoveryKeyMadeAt: string | null;
  /** When the documents key itself was last replaced; null if never. */
  keyRotatedAt: string | null;
  /** Milliseconds the last passphrase took to check on this server; null until one has been. */
  passphraseCheckMs: number | null;
}

export function encryptionStatus(): EncryptionStatus {
  const stored = read();
  return {
    state: !stored ? "off" : key ? "unlocked" : "locked",
    mode: stored?.remembered ? "remembered" : "passphrase",
    setUpAt: stored?.setUpAt ?? null,
    unlockedAt: stored && key ? unlockedAt : null,
    passphraseChangedAt: stored?.passphrase.changedAt ?? null,
    recoveryKeyMadeAt: stored?.recovery.madeAt ?? null,
    keyRotatedAt: stored?.rotatedAt ?? null,
    passphraseCheckMs: stored ? passphraseMs : null
  };
}

function checkPassphrase(passphrase: string): void {
  if (passphrase.length < PASSPHRASE_MIN) throw new EncryptionError(`Use at least ${PASSPHRASE_MIN} characters. A few unrelated words work well.`);
  if (passphrase.length > PASSPHRASE_MAX) throw new EncryptionError(`A passphrase can be at most ${PASSPHRASE_MAX} characters.`);
}

// ── Wrong tries ──────────────────────────────────────────────────────────────

// Argon2id makes each guess slow; this makes them few. The count is for the
// whole server, not per person or address: there is one lock, and whoever is
// guessing is guessing at it.
const TRIES = 5;
const WINDOW_MS = 10 * 60_000;
let failures: number[] = [];

function refuseIfTooManyTries(): void {
  const now = Date.now();
  failures = failures.filter((at) => now - at < WINDOW_MS);
  if (failures.length >= TRIES) {
    const minutes = Math.max(1, Math.ceil((WINDOW_MS - (now - failures[0])) / 60_000));
    throw new EncryptionError(`Too many wrong tries. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`, 429);
  }
}

function settle(opened: boolean): boolean {
  if (opened) failures = [];
  else failures.push(Date.now());
  return opened;
}

// ── One at a time ────────────────────────────────────────────────────────────

// Setting up, unlocking, a new passphrase and a new documents key each read
// what is stored, wait on Argon2id, and write. Two of them interleaved could
// write a wrap of a key that is no longer the documents key (a passphrase
// changed while the key was being replaced would open nothing). So they take
// turns. Locking does not wait its turn: it must always work at once.
let turn: Promise<unknown> = Promise.resolve();

type CheckLock = (...secrets: (Buffer | null)[]) => void;

function oneAtATime<T>(work: (checkLock: CheckLock) => Promise<T>): Promise<T> {
  const epoch = lockEpoch;
  const checkLock: CheckLock = (...secrets) => {
    if (epoch === lockEpoch) return;
    for (const secret of secrets) wipe(secret);
    throw new EncryptionError("Documents were locked while this action was waiting. Try again.", 409);
  };
  const run = turn.then(() => { checkLock(); return work(checkLock); });
  turn = run.catch(() => undefined);
  return run;
}

/** A replacement of the documents key that has begun must finish before what
 *  opens the key changes: the unfinished one carries its own wraps, which would
 *  replace whatever was changed in between. */
function refuseWhilePending(stored: Stored): void {
  if (stored.pending) {
    throw new EncryptionError("A replacement of the documents key was begun and not finished. Unlock documents, or replace the key again, to finish it first.", 409);
  }
}

// ── Setting up ───────────────────────────────────────────────────────────────

/** Turn encryption on: make the documents key, keep it wrapped by the
 *  passphrase and by a new recovery key, and leave documents unlocked. The
 *  recovery key is returned this once and is not stored anywhere. */
export function setUpEncryption(passphrase: string, userId: string | null): Promise<{ recoveryKey: string }> {
  return oneAtATime((checkLock) => setUp(passphrase, userId, checkLock));
}

async function setUp(passphrase: string, userId: string | null, checkLock: CheckLock): Promise<{ recoveryKey: string }> {
  if (read()) throw new EncryptionError("Encryption is already set up.", 409);
  checkPassphrase(passphrase);
  const cost = newPassphraseCost();
  const fromPassphrase = await passphraseKey(passphrase, cost);
  checkLock(fromPassphrase);
  // Two administrators pressing the button together: the second finds it done.
  if (read()) { wipe(fromPassphrase); throw new EncryptionError("Encryption is already set up.", 409); }
  const documents = randomKey();
  const recoveryKey = newRecoveryKey();
  const fromRecovery = recoveryWrappingKey(recoveryKey)!;
  const now = new Date().toISOString();
  const stored: Stored = {
    version: 1,
    setUpAt: now,
    passphrase: { cost, wrapped: wrapKey(fromPassphrase, documents, PURPOSE.passphrase), changedAt: now },
    recovery: { wrapped: wrapKey(fromRecovery, documents, PURPOSE.recovery), madeAt: now },
    remembered: null
  };
  wipe(fromPassphrase);
  wipe(fromRecovery);
  // Stored FIRST. Opening is where the documents database becomes an encrypted
  // file; were the keys stored after that, a crash or a failed write between
  // the two would leave an encrypted database that nothing on record opens.
  // This way round, whatever interrupts leaves a database the passphrase opens
  // (still plain, it is encrypted at the first unlock). The recovery key is
  // marked as shown to nobody until this returns it.
  write({ ...stored, recoveryUnseen: true }, userId);
  try {
    open(documents);
  } catch (err) {
    throw new EncryptionError(`Encryption is set up, but the documents database could not be opened: ${err instanceof Error ? err.message : String(err)} Unlock with the passphrase to try again; a recovery key is shown then.`, 500);
  }
  write(stored, userId);
  return { recoveryKey };
}

// ── Unlocking ────────────────────────────────────────────────────────────────

// How long the last passphrase took to stretch on this server, for the
// settings page: the cost is meant to be felt, and is only worth what it costs
// on the machine that actually runs it. Not kept across restarts.
let passphraseMs: number | null = null;

async function keyFromPassphrase(stored: Stored, passphrase: string): Promise<Buffer | null> {
  if (passphrase.length === 0 || passphrase.length > PASSPHRASE_MAX) return null;
  const started = performance.now();
  const wrapping = await passphraseKey(passphrase, stored.passphrase.cost);
  passphraseMs = Math.round(performance.now() - started);
  const documents = unwrapKey(wrapping, stored.passphrase.wrapped, PURPOSE.passphrase);
  wipe(wrapping);
  return documents;
}

function keyFromRecovery(stored: Stored, recoveryKey: string): Buffer | null {
  const wrapping = recoveryWrappingKey(recoveryKey);
  if (!wrapping) return null;
  const documents = unwrapKey(wrapping, stored.recovery.wrapped, PURPOSE.recovery);
  wipe(wrapping);
  return documents;
}

export type Secret = { passphrase: string } | { recoveryKey: string };

async function keyFrom(stored: Stored, secret: Secret): Promise<Buffer | null> {
  return "passphrase" in secret ? keyFromPassphrase(stored, secret.passphrase) : keyFromRecovery(stored, secret.recoveryKey);
}

/** Unlock with the passphrase or the recovery key. False when it is wrong. */
export function unlockDocuments(secret: Secret): Promise<boolean> {
  return oneAtATime((checkLock) => unlock(secret, checkLock));
}

async function unlock(secret: Secret, checkLock: CheckLock): Promise<boolean> {
  const stored = read();
  if (!stored) throw new EncryptionError("Encryption is not set up.", 409);
  refuseIfTooManyTries();
  const documents = await keyFrom(stored, secret);
  checkLock(documents);
  if (!settle(documents !== null)) return false;
  // A replacement of the documents key that was cut short is finished first:
  // the database may already be under the new key.
  const finished = stored.pending ? finishRotation(stored, documents!) : null;
  open(finished ?? documents!);
  if (finished) {
    // The recovery key made for the new key was never shown to anyone.
    recoveryKeyUnseen = true;
    keysChanged();
    return true;
  }
  // "Remember" was on but its file is gone (a restore onto another server, a
  // deleted file): it is off now, and says so, rather than quietly coming back.
  if (stored.remembered && !readRememberedFile()) write({ ...stored, remembered: null }, null);
  return true;
}

// ── A new documents key ──────────────────────────────────────────────────────
//
// Changing the passphrase changes what OPENS the documents key; the key itself
// stays, so an old copy of the wrapped key — in an old backup, in an old copy of
// a library's key file — still opens it with the passphrase of its time.
// Rotation makes a new documents key: the documents database is re-keyed, each
// encrypted library's key is wrapped again, and a new recovery key is made.
// The old documents key no longer opens the current documents database.
//
// What it does not change: the keys of encrypted libraries and of the files in
// them. Someone holding an OLD wrapped library key and the old documents key can
// still open that library's files if they get them. Re-encrypting files means
// moving the documents into a new encrypted library (document/move.ts).

const rotationListeners = new Set<(from: Buffer, to: Buffer) => void>();

/** Run when the documents key is replaced, with the old key and the new: put
 *  what the old key protected under the new one. MUST be safe to run again
 *  after being interrupted at any point (check for the new key first). */
export function onDocumentsKeyRotation(listener: (from: Buffer, to: Buffer) => void): () => void {
  rotationListeners.add(listener);
  return () => rotationListeners.delete(listener);
}

// Set when a rotation was finished at an unlock, where the new recovery key
// could not be shown: the unlock route makes another and shows that.
let recoveryKeyUnseen = false;
export function takeRecoveryKeyUnseen(): boolean {
  const unseen = recoveryKeyUnseen || read()?.recoveryUnseen === true;
  recoveryKeyUnseen = false;
  return unseen;
}

/** Complete a rotation recorded in `stored.pending`, given the old documents
 *  key. Returns the new key; the stored settings then describe it alone. */
function finishRotation(stored: Stored, from: Buffer): Buffer {
  const pending = stored.pending!;
  const to = unwrapKey(from, pending.byOld, PURPOSE.rotation);
  if (!to) throw new EncryptionError("A replacement of the documents key was begun and cannot be finished with this key.", 500);
  for (const listener of rotationListeners) listener(from, to);
  // "Remember on this server" follows the key, when its file is there.
  const serverKey = stored.remembered ? readRememberedFile() : null;
  const next: Stored = {
    version: 1,
    setUpAt: stored.setUpAt,
    passphrase: pending.passphrase,
    recovery: pending.recovery,
    remembered: serverKey ? { wrapped: wrapKey(serverKey, to, PURPOSE.remembered) } : null,
    rotatedAt: new Date().toISOString()
  };
  wipe(serverKey);
  write(next, null);
  return to;
}

/** Replace the documents key. Documents must be unlocked, and the passphrase
 *  is asked for again: it wraps the new key. Returns a new recovery key (the
 *  old one stops working), or null when the passphrase is wrong. */
export function rotateDocumentsKey(passphrase: string, userId: string | null): Promise<{ recoveryKey: string } | null> {
  return oneAtATime((checkLock) => rotate(passphrase, userId, checkLock));
}

async function rotate(passphrase: string, userId: string | null, checkLock: CheckLock): Promise<{ recoveryKey: string } | null> {
  const stored = read();
  if (!stored) throw new EncryptionError("Encryption is not set up.", 409);
  if (!key) throw new EncryptionError("Unlock documents first.", 409);
  refuseIfTooManyTries();
  const proved = await keyFromPassphrase(stored, passphrase);
  checkLock(proved);
  const right = proved !== null && key !== null && proved.equals(key);
  wipe(proved);
  if (!settle(right)) return null;

  // A replacement that began and did not finish (the database could not be
  // re-keyed, a library's key could not be written) is FINISHED, never begun
  // again: the database may already be under that replacement's key, and a
  // second new key would leave it opening with neither.
  if (stored.pending) {
    const old = key;
    if (!old) throw new EncryptionError("Unlock documents first.", 409);
    let finished: Buffer;
    try {
      finished = finishRotation(stored, old);
    } catch (err) {
      throw new EncryptionError(`The documents key could not be replaced: ${err instanceof Error ? err.message : String(err)} Nothing is lost: try again.`, 500);
    }
    key = finished;
    wipe(old);
    // The recovery key made when it began was shown to nobody.
    return makeRecoveryKey(userId);
  }

  const cost = newPassphraseCost();
  const fromPassphrase = await passphraseKey(passphrase, cost);
  checkLock(fromPassphrase);
  const current = key;
  if (!current) throw new EncryptionError("Unlock documents first.", 409);
  const next = randomKey();
  const recoveryKey = newRecoveryKey();
  const fromRecovery = recoveryWrappingKey(recoveryKey)!;
  const now = new Date().toISOString();
  // Written BEFORE anything is re-keyed: from here on, whoever can open the
  // old key can finish, whatever interrupts this.
  const begun: Stored = {
    ...(read() ?? stored),
    pending: {
      passphrase: { cost, wrapped: wrapKey(fromPassphrase, next, PURPOSE.passphrase), changedAt: stored.passphrase.changedAt },
      recovery: { wrapped: wrapKey(fromRecovery, next, PURPOSE.recovery), madeAt: now },
      byOld: wrapKey(current, next, PURPOSE.rotation)
    }
  };
  wipe(fromPassphrase);
  wipe(fromRecovery);
  write(begun, userId);
  try {
    wipe(finishRotation(begun, current));
  } catch (err) {
    wipe(next);
    throw new EncryptionError(`The documents key could not be replaced: ${err instanceof Error ? err.message : String(err)} Nothing is lost: try again to finish.`, 500);
  }
  key = next;
  wipe(current);
  keysChanged();
  return { recoveryKey };
}

// ── Changing what opens it ───────────────────────────────────────────────────

/** A new passphrase, proved by the current one or by the recovery key. The
 *  documents key itself does not change: nothing is encrypted again. */
export function changePassphrase(proof: Secret, next: string, userId: string | null): Promise<boolean> {
  return oneAtATime((checkLock) => newPassphrase(proof, next, userId, checkLock));
}

async function newPassphrase(proof: Secret, next: string, userId: string | null, checkLock: CheckLock): Promise<boolean> {
  const stored = read();
  if (!stored) throw new EncryptionError("Encryption is not set up.", 409);
  refuseWhilePending(stored);
  checkPassphrase(next);
  refuseIfTooManyTries();
  const documents = await keyFrom(stored, proof);
  checkLock(documents);
  if (!settle(documents !== null)) return false;
  const cost = newPassphraseCost();
  const wrapping = await passphraseKey(next, cost);
  checkLock(wrapping, documents);
  const fresh = read() ?? stored;
  write({ ...fresh, passphrase: { cost, wrapped: wrapKey(wrapping, documents!, PURPOSE.passphrase), changedAt: new Date().toISOString() } }, userId);
  wipe(wrapping);
  if (key) wipe(documents); else open(documents!);
  keysChanged();
  return true;
}

/** A new recovery key; the old one stops working. Documents must be unlocked:
 *  whoever asks has already proved they can open them. */
export function replaceRecoveryKey(userId: string | null): { recoveryKey: string } {
  const stored = read();
  if (!stored) throw new EncryptionError("Encryption is not set up.", 409);
  refuseWhilePending(stored);
  return makeRecoveryKey(userId);
}

function makeRecoveryKey(userId: string | null): { recoveryKey: string } {
  const stored = read();
  if (!stored) throw new EncryptionError("Encryption is not set up.", 409);
  if (!key) throw new EncryptionError("Unlock documents first.", 409);
  const recoveryKey = newRecoveryKey();
  const wrapping = recoveryWrappingKey(recoveryKey)!;
  const rest = { ...stored };
  delete rest.recoveryUnseen;
  write({ ...rest, recovery: { wrapped: wrapKey(wrapping, key, PURPOSE.recovery), madeAt: new Date().toISOString() } }, userId);
  wipe(wrapping);
  keysChanged();
  return { recoveryKey };
}

// ── Remember on this server ──────────────────────────────────────────────────

function readRememberedFile(): Buffer | null {
  try {
    const bytes = Buffer.from(fs.readFileSync(documentsKeyFilePath(), "utf8").trim(), "base64");
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}

/** Switch "remember on this server". On: a key goes into a file beside the
 *  database and the documents key is also kept wrapped by it, so the server
 *  unlocks itself at start. Off: the file is deleted. Documents must be
 *  unlocked to turn it on. */
export function setRemembered(on: boolean, userId: string | null): void {
  const stored = read();
  if (!stored) throw new EncryptionError("Encryption is not set up.", 409);
  if (!on) {
    fs.rmSync(documentsKeyFilePath(), { force: true });
    if (stored.remembered) write({ ...stored, remembered: null }, userId);
    return;
  }
  if (!key) throw new EncryptionError("Unlock documents first.", 409);
  refuseWhilePending(stored);
  const serverKey = randomKey();
  fs.writeFileSync(documentsKeyFilePath(), `${serverKey.toString("base64")}\n`, { mode: 0o600 });
  write({ ...stored, remembered: { wrapped: wrapKey(serverKey, key, PURPOSE.remembered) } }, userId);
  wipe(serverKey);
}

/** At start: unlock from the remembered key when that is how this server is set
 *  up. Says what happened, for the log (which never sees a key). */
export function unlockAtStart(): "off" | "locked" | "unlocked" | "remembered-key-missing" {
  const stored = read();
  if (!stored) return "off";
  if (key) return "unlocked";
  if (!stored.remembered) return "locked";
  const serverKey = readRememberedFile();
  const documents = serverKey ? unwrapKey(serverKey, stored.remembered.wrapped, PURPOSE.remembered) : null;
  wipe(serverKey);
  if (!documents) return "remembered-key-missing";
  const finished = stored.pending ? finishRotation(stored, documents) : null;
  open(finished ?? documents);
  if (finished) {
    recoveryKeyUnseen = true;
    keysChanged();
  }
  return "unlocked";
}

/** Tests only: what a restart does to this module — the key is gone, whatever
 *  it had open is closed (a new process starts with nothing open), and the
 *  count of wrong tries starts over. Nothing stored changes. */
export function forgetForRestart(): void {
  lockEpoch += 1;
  for (const listener of lockListeners) {
    try { listener(); } catch { /* as in a lock */ }
  }
  wipe(key);
  key = null;
  unlockedAt = null;
  failures = [];
  configured = null;
}
