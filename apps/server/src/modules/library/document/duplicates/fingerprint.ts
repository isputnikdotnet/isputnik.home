// What a paper's text looks like, to find two scans of one paper
// (docs/duplicate-documents-plan.md, DD2). Pure: no database.
//
// The text is folded (case, accents, punctuation, spacing), cut into
// overlapping runs of five words, and reduced to a MinHash of 64 numbers: the
// share of equal numbers between two papers estimates how many of their word
// runs they share. Alone that would take twelve monthly statements of one bank
// for one paper, so the NUMBERS in each text (amounts, account numbers, dates)
// must agree as well.

export const MINHASH_SIZE = 64;
/** Fewer words than this and a paper is never matched on its text. */
export const MIN_WORDS = 40;
/** Fewer words than this and a paper is not matched on its numbers either. */
export const MIN_SET_WORDS = 8;
const RUN = 5;
/** Bands for finding candidates without comparing every pair: 16 bands of 4.
 *  At 0.75 overlap a pair shares a band with a chance of 0.998. */
const BANDS = 16;
const ROWS = MINHASH_SIZE / BANDS;

export type TextLevel = "text" | "maybe";
/** Same text: word runs and numbers both nearly all shared. */
export const SAME_TEXT = { words: 0.9, numbers: 0.9 } as const;
/** May be the same paper: a rougher scan, or a photo of it. */
export const MAYBE_SAME = { words: 0.75, numbers: 0.8 } as const;

export interface Fingerprint {
  words: number;
  /** Of its five-word runs; null when there were too few words to make one. */
  minhash: Uint32Array | null;
  /** Of its words one by one, whatever their order: what a photographed
   *  paper's reading keeps when its misread words break up every run.
   *  null below MIN_SET_WORDS, or for a fingerprint stored before it existed. */
  wordSet?: Uint32Array | null;
  /** Numbers and dates in the text, digits only, two or more, sorted. */
  numbers: string[];
}

/** Lower case, accents gone, everything but letters and digits a space. */
export function foldWords(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Every number in the text, as its digits: "1,234.56" and "1 234.56" are one
 *  amount, "03/14/2025" one date. Single digits (page 1, item 2) say nothing. */
export function numbersOf(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\d(?:[\d.,/:-]|\s(?=\d{3}\b))*\d|\d/g)) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length >= 2) found.add(digits);
  }
  return [...found].sort();
}

// FNV-1a over a string, then a different mix per MinHash row.
function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mix(value: number): number {
  let h = value;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const SEEDS = Array.from({ length: MINHASH_SIZE }, (_, index) => mix(0x9e3779b9 ^ Math.imul(index + 1, 0x632be5ab)));

/** MinHash of a set of strings. */
function minhashOf(values: Iterable<string>): Uint32Array {
  const minhash = new Uint32Array(MINHASH_SIZE).fill(0xffffffff);
  for (const value of values) {
    const hashed = hashString(value);
    for (let row = 0; row < MINHASH_SIZE; row += 1) {
      const mixed = mix(hashed ^ SEEDS[row]);
      if (mixed < minhash[row]) minhash[row] = mixed;
    }
  }
  return minhash;
}

export function fingerprintOf(text: string): Fingerprint {
  const words = foldWords(text);
  const numbers = numbersOf(text);
  const wordSet = words.length >= MIN_SET_WORDS ? minhashOf(new Set(words)) : null;
  if (words.length < MIN_WORDS) return { words: words.length, minhash: null, wordSet, numbers };
  const minhash = new Uint32Array(MINHASH_SIZE).fill(0xffffffff);
  for (let start = 0; start + RUN <= words.length; start += 1) {
    const run = hashString(words.slice(start, start + RUN).join(" "));
    for (let row = 0; row < MINHASH_SIZE; row += 1) {
      const value = mix(run ^ SEEDS[row]);
      if (value < minhash[row]) minhash[row] = value;
    }
  }
  return { words: words.length, minhash, wordSet, numbers };
}

/** Estimated share of word runs two papers have in common. */
export function wordOverlap(a: Uint32Array, b: Uint32Array): number {
  let same = 0;
  for (let row = 0; row < MINHASH_SIZE; row += 1) if (a[row] === b[row]) same += 1;
  return same / MINHASH_SIZE;
}

/** Share of numbers two papers have in common (of all numbers in either).
 *  Two papers with none at all agree; one with and one without do not. */
export function numberOverlap(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const inA = new Set(a);
  let shared = 0;
  for (const value of b) if (inA.has(value)) shared += 1;
  return shared / (a.length + b.length - shared);
}

/** The same numbers (owner, 2026-12-14): a photo of a paper and its scan, or
 *  two photos of it, are read with misspellings that break up every run of
 *  words, but an ID's number, a check's amounts and dates come out the same.
 *  Nearly all numbers shared, enough of them to mean something, and most of the
 *  words, in any order: "maybe". A yearly form or a monthly statement shares
 *  its words and never its numbers. */
export const SAME_NUMBERS = { numbers: 0.85, shared: 3, words: 0.5 } as const;

export function sharedNumbers(a: string[], b: string[]): number {
  const inA = new Set(a);
  let shared = 0;
  for (const value of b) if (inA.has(value)) shared += 1;
  return shared;
}

/** Whether two papers are alike by their numbers and their words, as above. */
export function numbersLevel(a: Fingerprint, b: Fingerprint): TextLevel | null {
  if (!a.wordSet || !b.wordSet) return null;
  if (sharedNumbers(a.numbers, b.numbers) < SAME_NUMBERS.shared) return null;
  if (numberOverlap(a.numbers, b.numbers) < SAME_NUMBERS.numbers) return null;
  return wordOverlap(a.wordSet, b.wordSet) >= SAME_NUMBERS.words ? "maybe" : null;
}

/** Pairs worth comparing by numbers: those sharing at least `least` numbers,
 *  not counting a number so common it says nothing (a year on most papers). */
export function numberCandidates(numbers: string[][], least = SAME_NUMBERS.shared): [number, number][] {
  const holders = new Map<string, number[]>();
  numbers.forEach((list, index) => {
    for (const value of list) {
      const at = holders.get(value);
      if (at) at.push(index);
      else holders.set(value, [index]);
    }
  });
  const common = Math.max(20, Math.ceil(numbers.length / 10));
  const counts = new Map<number, number>();
  const width = numbers.length;
  for (const at of holders.values()) {
    if (at.length < 2 || at.length > common) continue;
    for (let i = 0; i < at.length; i += 1) {
      for (let j = i + 1; j < at.length; j += 1) {
        const key = at[i] * width + at[j];
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  const out: [number, number][] = [];
  for (const [key, count] of counts) if (count >= least) out.push([Math.floor(key / width), key % width]);
  return out;
}

/** How alike two papers' texts are: "text", "maybe", or null. */
export function textLevel(a: Fingerprint, b: Fingerprint): TextLevel | null {
  if (!a.minhash || !b.minhash) return null;
  const words = wordOverlap(a.minhash, b.minhash);
  if (words < MAYBE_SAME.words) return null;
  const numbers = numberOverlap(a.numbers, b.numbers);
  if (words >= SAME_TEXT.words && numbers >= SAME_TEXT.numbers) return "text";
  if (numbers >= MAYBE_SAME.numbers) return "maybe";
  return null;
}

/** Pairs worth comparing: those that share at least one band of their MinHash.
 *  Each pair once, as [smaller index, larger index]. */
export function candidatePairs(minhashes: (Uint32Array | null)[]): [number, number][] {
  const pairs = new Set<number>();
  const out: [number, number][] = [];
  const width = minhashes.length;
  for (let band = 0; band < BANDS; band += 1) {
    const buckets = new Map<string, number[]>();
    minhashes.forEach((minhash, index) => {
      if (!minhash) return;
      let key = "";
      for (let row = band * ROWS; row < (band + 1) * ROWS; row += 1) key += `${minhash[row]},`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(index);
      else buckets.set(key, [index]);
    });
    for (const bucket of buckets.values()) {
      for (let i = 0; i < bucket.length; i += 1) {
        for (let j = i + 1; j < bucket.length; j += 1) {
          const key = bucket[i] * width + bucket[j];
          if (pairs.has(key)) continue;
          pairs.add(key);
          out.push([bucket[i], bucket[j]]);
        }
      }
    }
  }
  return out;
}

// Stored: the runs' MinHash, then the words' MinHash after it when there is one
// (a runs half of all 0xFFFFFFFF stands for "too few words for runs"). A blob of
// the runs alone was stored before the words' half existed: such papers are
// fingerprinted again from their text (store.ts).
const ABSENT = 0xffffffff;
export const PRINT_BYTES = MINHASH_SIZE * 4 * 2;

export function printToBlob(print: Pick<Fingerprint, "minhash" | "wordSet">): Buffer | null {
  if (!print.wordSet) return minhashToBlob(print.minhash);
  const buffer = Buffer.alloc(PRINT_BYTES);
  for (let row = 0; row < MINHASH_SIZE; row += 1) {
    buffer.writeUInt32LE(print.minhash ? print.minhash[row] : ABSENT, row * 4);
    buffer.writeUInt32LE(print.wordSet[row], (MINHASH_SIZE + row) * 4);
  }
  return buffer;
}

export function printFromBlob(blob: Buffer | null): { minhash: Uint32Array | null; wordSet: Uint32Array | null } {
  if (!blob) return { minhash: null, wordSet: null };
  if (blob.length !== PRINT_BYTES) return { minhash: minhashFromBlob(blob), wordSet: null };
  const minhash = new Uint32Array(MINHASH_SIZE);
  const wordSet = new Uint32Array(MINHASH_SIZE);
  let absent = true;
  for (let row = 0; row < MINHASH_SIZE; row += 1) {
    minhash[row] = blob.readUInt32LE(row * 4);
    if (minhash[row] !== ABSENT) absent = false;
    wordSet[row] = blob.readUInt32LE((MINHASH_SIZE + row) * 4);
  }
  return { minhash: absent ? null : minhash, wordSet };
}

export function minhashToBlob(minhash: Uint32Array | null): Buffer | null {
  if (!minhash) return null;
  const buffer = Buffer.alloc(MINHASH_SIZE * 4);
  for (let row = 0; row < MINHASH_SIZE; row += 1) buffer.writeUInt32LE(minhash[row], row * 4);
  return buffer;
}

export function minhashFromBlob(blob: Buffer | null): Uint32Array | null {
  if (!blob || blob.length !== MINHASH_SIZE * 4) return null;
  const minhash = new Uint32Array(MINHASH_SIZE);
  for (let row = 0; row < MINHASH_SIZE; row += 1) minhash[row] = blob.readUInt32LE(row * 4);
  return minhash;
}
