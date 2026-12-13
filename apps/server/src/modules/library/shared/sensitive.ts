// Noticing sensitive papers (docs/sensitive-info-plan.md): what a page's text says
// about the KIND of paper it is, never what is on it. Pure functions over text,
// shared by Documents (P1) and, later, Gallery's photos of paper (P2).
//
// Two kinds of signal:
//
//   checked   a number in a format with its own check digits, and the digits
//             agree: a passport's machine-readable lines, a card number (Luhn),
//             an IBAN (mod 97), a Russian account with its bank code, a personal
//             ИНН, a СНИЛС. A string of random digits rarely passes.
//   likely    words alone ("passport", "диагноз"): at least TWO different words
//             of one kind, so one stray word on a page is not enough.
//
// What comes back is a kind and how sure, and nothing else: the number that
// matched is not kept, logged or returned. A list of found card numbers would be
// the most sensitive thing in the database.
//
// Nothing here ever says a paper is safe. Finding nothing means only that.
import { normalizeText } from "./tagging.js";

/** Bump when a kind, a pattern or a word list changes: the weekly check reads
 *  again every document an older version looked at. */
export const SENSITIVE_DETECTOR_VERSION = 2;

export const SENSITIVE_KINDS = ["identity", "payment_card", "bank", "tax_social", "medical", "secret"] as const;
export type SensitiveKind = (typeof SENSITIVE_KINDS)[number];
export type SensitiveConfidence = "checked" | "likely";

export interface SensitiveFinding {
  kind: SensitiveKind;
  confidence: SensitiveConfidence;
}

// ── Check digits ─────────────────────────────────────────────────────────────

const digitsOf = (value: string) => value.replace(/\D/g, "");

/** Luhn, as card numbers use it. */
export function luhnValid(number: string): boolean {
  let sum = 0;
  let double = false;
  for (let index = number.length - 1; index >= 0; index -= 1) {
    let digit = number.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) return false;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return number.length > 0 && sum % 10 === 0;
}

/** A card number: Luhn, a length cards have, and a first digit cards start with.
 *  13-digit runs are left out on purpose: that is every receipt's barcode. */
export function isCardNumber(number: string): boolean {
  if (!/^\d+$/.test(number)) return false;
  if (/^(\d)\1+$/.test(number)) return false;
  const length = number.length;
  if (length === 15) {
    if (!/^3[47]/.test(number)) return false; // American Express
  } else if (length !== 16 && length !== 18 && length !== 19) {
    return false;
  } else if (!/^[2-6]/.test(number)) {
    return false;
  }
  return luhnValid(number);
}

/** An IBAN: country, check digits, the rest, and mod 97 = 1. */
export function isIban(value: string): boolean {
  const iban = value.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of moved) {
    const code = char >= "A" && char <= "Z" ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of code) remainder = (remainder * 10 + (digit.charCodeAt(0) - 48)) % 97;
  }
  return remainder === 1;
}

/** A Russian bank account with its bank's БИК: the key digit agrees, read as a
 *  settlement account (the БИК's last three digits) or a correspondent account. */
export function isRussianAccount(account: string, bik: string): boolean {
  if (!/^\d{20}$/.test(account) || !/^04\d{7}$/.test(bik)) return false;
  const weights = [7, 1, 3];
  const keyOk = (prefix: string) => {
    const all = prefix + account;
    let sum = 0;
    for (let index = 0; index < all.length; index += 1) sum += (all.charCodeAt(index) - 48) * weights[index % 3];
    return sum % 10 === 0;
  };
  return keyOk(bik.slice(-3)) || keyOk(`0${bik.slice(4, 6)}`);
}

/** A person's ИНН: 12 digits, two check digits. (A company's has 10 and is on
 *  every receipt; it is public and not looked for.) */
export function isPersonalInn(value: string): boolean {
  if (!/^\d{12}$/.test(value) || /^0+$/.test(value)) return false;
  const digit = (index: number) => value.charCodeAt(index) - 48;
  const check = (weights: number[]) => (weights.reduce((sum, weight, index) => sum + weight * digit(index), 0) % 11) % 10;
  return check([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === digit(10) && check([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === digit(11);
}

/** A СНИЛС: nine digits and a two-digit check number. */
export function isSnils(value: string): boolean {
  const digits = digitsOf(value);
  if (!/^\d{11}$/.test(digits)) return false;
  const body = digits.slice(0, 9);
  // Numbers up to 001-001-998 were issued without a check rule.
  if (Number(body) <= 1001998) return false;
  let sum = 0;
  for (let index = 0; index < 9; index += 1) sum += (body.charCodeAt(index) - 48) * (9 - index);
  let check = sum;
  if (sum > 101) check = sum % 101;
  if (check === 100 || check === 101) check = 0;
  return check === Number(digits.slice(9));
}

/** A US Social Security number in its usual 3-2-4 form, outside the ranges
 *  never issued. */
export function isSsn(area: string, group: string, serial: string): boolean {
  if (area === "000" || area === "666" || area.startsWith("9")) return false;
  return group !== "00" && serial !== "0000";
}

// ── Passport machine-readable zone (ICAO 9303) ───────────────────────────────

const mrzValue = (char: string): number => {
  if (char === "<") return 0;
  if (char >= "0" && char <= "9") return char.charCodeAt(0) - 48;
  if (char >= "A" && char <= "Z") return char.charCodeAt(0) - 55;
  return -1;
};

/** The check digit over `field`, as ICAO 9303 computes it (weights 7, 3, 1). */
export function mrzCheckDigit(field: string): number {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let index = 0; index < field.length; index += 1) {
    const value = mrzValue(field[index]);
    if (value < 0) return -1;
    sum += value * weights[index % 3];
  }
  return sum % 10;
}

const checks = (line: string, from: number, to: number, at: number) =>
  /\d/.test(line[at]) && mrzCheckDigit(line.slice(from, to)) === Number(line[at]);

/** Lines as the machine-readable zone writes them: OCR reads `<` as « or a
 *  space now and then, and splits a line at spaces. */
function mrzLines(text: string): string[] {
  return text.split(/\r?\n/)
    .map((line) => line.toUpperCase().replace(/[«‹]/g, "<").replace(/\s+/g, ""))
    .filter((line) => line.length >= 28 && /^[A-Z0-9<]+$/.test(line) && line.includes("<"));
}

/** Whether the text holds a passport's or an ID card's machine-readable lines
 *  whose check digits agree: the dates of birth and expiry, and the document
 *  number where the line has it. */
export function hasMachineReadableZone(text: string): boolean {
  for (const line of mrzLines(text)) {
    // Passports (TD3, 44) and some cards (TD2, 36): the second line holds the
    // document number, birth date and expiry, each with its check digit.
    if ((line.length === 44 || line.length === 36)
      && checks(line, 0, 9, 9) && checks(line, 13, 19, 19) && checks(line, 21, 27, 27)
      && /^\d{6}$/.test(line.slice(13, 19)) && /^\d{6}$/.test(line.slice(21, 27))) {
      return true;
    }
    // ID cards (TD1, 30): the second line holds the birth date and expiry.
    if (line.length === 30 && /^\d{6}/.test(line) && /^\d{6}$/.test(line.slice(8, 14))
      && checks(line, 0, 6, 6) && checks(line, 8, 14, 14)) {
      return true;
    }
  }
  return false;
}

// ── Numbers in running text ──────────────────────────────────────────────────

/** How cards print their numbers: 4-4-4-4, 4-4-4-4-3, and American Express's
 *  4-6-5. Only these groupings are joined, so a row of amounts ("2500 1200
 *  3400 4500") is not read as one number. */
const CARD_GROUPINGS = [[4, 4, 4, 4], [4, 4, 4, 4, 3], [4, 6, 5]];

/** Card numbers as printed: one run of digits, or groups split by single spaces
 *  or dashes, found also with a date or a code printed right after them. */
function hasCardNumber(text: string): boolean {
  for (const match of text.matchAll(/\d+(?:[ -]\d+)*/g)) {
    const groups = match[0].split(/[ -]/);
    for (let start = 0; start < groups.length; start += 1) {
      if (groups[start].length >= 15 && isCardNumber(groups[start])) return true;
      for (const grouping of CARD_GROUPINGS) {
        const run = groups.slice(start, start + grouping.length);
        if (run.length === grouping.length && run.every((group, index) => group.length === grouping[index]) && isCardNumber(run.join(""))) return true;
      }
    }
  }
  return false;
}

function hasIban(text: string): boolean {
  for (const match of text.toUpperCase().matchAll(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g)) {
    if (isIban(match[0])) return true;
  }
  return false;
}

function hasRussianAccount(text: string): boolean {
  const biks = [...text.matchAll(/(?<!\d)04\d{7}(?!\d)/g)].map((match) => match[0]);
  if (biks.length === 0) return false;
  for (const match of text.matchAll(/(?<!\d)\d{20}(?!\d)/g)) {
    if (biks.some((bik) => isRussianAccount(match[0], bik))) return true;
  }
  return false;
}

/** A personal ИНН, labelled as one: twelve digits right after "ИНН". */
function hasPersonalInn(text: string): boolean {
  for (const match of text.matchAll(/инн\D{0,12}?(\d{12})(?!\d)/giu)) {
    if (isPersonalInn(match[1])) return true;
  }
  return false;
}

function hasSnils(text: string): boolean {
  for (const match of text.matchAll(/(?<!\d)\d{3}-\d{3}-\d{3}[ -]\d{2}(?!\d)/g)) {
    if (isSnils(match[0])) return true;
  }
  return false;
}

function hasSsn(text: string): boolean {
  for (const match of text.matchAll(/(?<![\d-])(\d{3})-(\d{2})-(\d{4})(?![\d-])/g)) {
    if (isSsn(match[1], match[2], match[3])) return true;
  }
  return false;
}

// ── Words ────────────────────────────────────────────────────────────────────
// English and Russian, the two languages the text reader reads. A word ending
// in * matches any ending (Russian changes its endings: паспорт, паспорта,
// паспортом). Written as the text is compared: lower case, no accents.

const WORDS: Record<SensitiveKind, string[]> = {
  identity: [
    "passport", "passport no", "date of birth", "place of birth", "nationality", "identity card", "id card",
    "driver license", "drivers license", "driving licence", "birth certificate", "personal number", "date of expiry",
    "паспорт*", "дата рождения", "место рождения", "гражданство", "удостоверение личности", "водительское удостоверение",
    "свидетельство о рождении", "код подразделения", "кем выдан", "серия и номер"
  ],
  payment_card: [
    "card number", "cardholder", "card holder", "cvv", "cvc", "cvv2", "valid thru", "expiry date", "pin code",
    "номер карты", "держатель карты", "срок действия карты", "банковская карта", "пин код"
  ],
  bank: [
    "iban", "swift", "bic", "routing number", "account number", "sort code", "account holder",
    "bank statement", "statement period", "opening balance", "closing balance", "account statement",
    "расчетный счет", "р с", "корреспондентский счет", "к с", "бик", "лицевой счет", "реквизиты",
    "выписка по счету", "выписка по карте", "владелец счета", "остаток на начало", "остаток на конец"
  ],
  tax_social: [
    "social security", "ssn", "taxpayer identification", "tax id", "national insurance",
    "инн", "снилс", "страховое свидетельство", "налоговый номер"
  ],
  medical: [
    "diagnosis", "prescription", "patient", "medical record", "lab results", "blood test", "discharge summary", "medical history",
    "vaccination*", "immunization*", "immunisation*", "vaccine*", "clinic", "hospital", "sick note", "medical certificate",
    "диагноз*", "рецепт*", "пациент*", "анализ*", "выписка из истории болезни", "медицинская карта", "заключение врача", "история болезни",
    "прививк*", "вакцинац*", "поликлиник*", "больниц*", "больничный лист", "медицинская справка"
  ],
  secret: [
    "password", "passcode", "pin", "recovery code*", "backup code*", "seed phrase", "recovery phrase", "secret key", "username",
    "пароль", "логин", "код восстановления", "резервные коды", "секретный ключ"
  ]
};

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Text as the words are compared to: lower case, no accents or punctuation. */
const wordText = (value: string) => normalizeText(value).replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();

const PATTERNS: { kind: SensitiveKind; word: string; pattern: RegExp }[] = SENSITIVE_KINDS.flatMap((kind) =>
  WORDS[kind].map((word) => {
    const stem = word.endsWith("*");
    const body = wordText(stem ? word.slice(0, -1) : word);
    return { kind, word, pattern: new RegExp(` ${escape(body)}${stem ? "\\S*" : ""} `, "u") };
  }));

/** How many different words of each kind the text holds. */
function wordCounts(text: string): Map<SensitiveKind, number> {
  const haystack = ` ${wordText(text)} `;
  const counts = new Map<SensitiveKind, number>();
  for (const { kind, pattern } of PATTERNS) {
    if (pattern.test(haystack)) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return counts;
}

// ── The detector ─────────────────────────────────────────────────────────────

/** Two different words of a kind make it likely. */
const WORDS_FOR_LIKELY = 2;

/** What kinds of sensitive paper `text` looks like, each once, surest first. */
export function detectSensitive(text: string): SensitiveFinding[] {
  if (!text.trim()) return [];
  const checked = new Set<SensitiveKind>();
  if (hasMachineReadableZone(text)) checked.add("identity");
  if (hasCardNumber(text)) checked.add("payment_card");
  if (hasIban(text) || hasRussianAccount(text)) checked.add("bank");
  if (hasPersonalInn(text) || hasSnils(text) || hasSsn(text)) checked.add("tax_social");

  const findings: SensitiveFinding[] = [...checked].map((kind) => ({ kind, confidence: "checked" as const }));
  for (const [kind, count] of wordCounts(text)) {
    if (!checked.has(kind) && count >= WORDS_FOR_LIKELY) findings.push({ kind, confidence: "likely" });
  }
  return findings.sort((a, b) => (a.confidence === b.confidence ? SENSITIVE_KINDS.indexOf(a.kind) - SENSITIVE_KINDS.indexOf(b.kind) : a.confidence === "checked" ? -1 : 1));
}
