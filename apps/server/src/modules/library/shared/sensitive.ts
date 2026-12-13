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
export const SENSITIVE_DETECTOR_VERSION = 4;

export const SENSITIVE_KINDS = ["identity", "payment_card", "bank", "tax_social", "medical", "secret"] as const;
export type SensitiveKind = (typeof SENSITIVE_KINDS)[number];
export type SensitiveConfidence = "checked" | "likely";

/** Which paper it is, when its title says so (v4): "Looks like a passport"
 *  reads better than "an identity document". One per document, on the finding
 *  of its kind. */
export const SENSITIVE_PAPERS = [
  "passport", "id_card", "driver_license", "birth_certificate",
  "ssn_card", "w2", "form_1099", "tax_return", "income_statement", "snils", "inn_certificate"
] as const;
export type SensitivePaper = (typeof SENSITIVE_PAPERS)[number];

export interface SensitiveFinding {
  kind: SensitiveKind;
  confidence: SensitiveConfidence;
  paper?: SensitivePaper;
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

/** Which issuers' numbers look like what, by prefix and length (v3). A first
 *  digit of 2–6 let one random 16-digit number in ten through — an account
 *  number on a website, a run of a tax return's boxes read as one. These are the
 *  ranges the networks publish. 13-digit runs are left out on purpose: that is
 *  every receipt's barcode. */
const ISSUERS: { prefix: RegExp; lengths: number[] }[] = [
  { prefix: /^4/, lengths: [16, 19] }, // Visa
  { prefix: /^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)/, lengths: [16] }, // Mastercard
  { prefix: /^3[47]/, lengths: [15] }, // American Express
  { prefix: /^(6011|64[4-9]|65)/, lengths: [16, 19] }, // Discover
  { prefix: /^220[0-4]/, lengths: [16, 18, 19] }, // Mir
  { prefix: /^35(2[89]|[3-8]\d)/, lengths: [16, 19] }, // JCB
  { prefix: /^62/, lengths: [16, 19] } // UnionPay
];

/** A card number: an issuer's prefix at one of its lengths, and Luhn. */
export function isCardNumber(number: string): boolean {
  if (!/^\d+$/.test(number)) return false;
  if (/^(\d)\1+$/.test(number)) return false;
  if (!ISSUERS.some((issuer) => issuer.prefix.test(number) && issuer.lengths.includes(number.length))) return false;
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

/** A US Social Security number, outside the ranges never issued — or an ITIN,
 *  the tax number for people without one (9xx, its group 50–65, 70–88, 90–92
 *  or 94–99). */
export function isSsn(area: string, group: string, serial: string): boolean {
  if (group === "00" || serial === "0000") return false;
  if (area.startsWith("9")) {
    const g = Number(group);
    return (g >= 50 && g <= 65) || (g >= 70 && g <= 88) || (g >= 90 && g <= 92) || g >= 94;
  }
  return area !== "000" && area !== "666";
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
  return machineReadableZone(text) !== null;
}

/** Which paper the machine-readable lines belong to: a passport's are two lines
 *  of 44, an ID card's three of 30 (or two of 36). */
export function machineReadableZone(text: string): "passport" | "id_card" | null {
  for (const line of mrzLines(text)) {
    // Passports (TD3, 44) and some cards (TD2, 36): the second line holds the
    // document number, birth date and expiry, each with its check digit.
    if ((line.length === 44 || line.length === 36)
      && checks(line, 0, 9, 9) && checks(line, 13, 19, 19) && checks(line, 21, 27, 27)
      && /^\d{6}$/.test(line.slice(13, 19)) && /^\d{6}$/.test(line.slice(21, 27))) {
      return line.length === 44 ? "passport" : "id_card";
    }
    // ID cards (TD1, 30): the second line holds the birth date and expiry.
    if (line.length === 30 && /^\d{6}/.test(line) && /^\d{6}$/.test(line.slice(8, 14))
      && checks(line, 0, 6, 6) && checks(line, 8, 14, 14)) {
      return "id_card";
    }
  }
  return null;
}

// ── Numbers in running text ──────────────────────────────────────────────────

/** How cards print their numbers: 4-4-4-4, 4-4-4-4-3, and American Express's
 *  4-6-5. Only these groupings are joined, so a row of amounts ("2500 1200
 *  3400 4500") is not read as one number. */
const CARD_GROUPINGS = [[4, 4, 4, 4], [4, 4, 4, 4, 3], [4, 6, 5]];

/** Words that say a page is about a card: what makes a bare run of digits one. */
const CARD_CONTEXT = /\b(card|cardholder|visa|mastercard|master card|amex|american express|maestro|cvv2?|cvc|valid thru)\b|(?<!\p{L})(карт[аыуе]?|мир)(?!\p{L})/iu;
/** How far before a bare run of digits its card words may be. */
const CARD_CONTEXT_CHARS = 100;

/** Card numbers as printed: groups split by single spaces or dashes in the way
 *  cards print them (4-4-4-4, 4-4-4-4-3, 4-6-5), standing on their own — not a
 *  slice of a longer row of numbers — with at most a date or a code after them;
 *  or one unbroken run, only right after words about a card. A PDF's text runs
 *  neighbouring boxes together (a tax return's SSN, ZIP and amounts as one
 *  string of digits), and a website's account numbers are as long as a card's. */
function hasCardNumber(text: string): boolean {
  for (const match of text.matchAll(/(?<![\d.,/])\d+(?:[ -]\d+)*(?![\d.,])/g)) {
    const groups = match[0].split(/[ -]/);
    if (groups.length === 1) {
      const before = text.slice(Math.max(0, (match.index ?? 0) - CARD_CONTEXT_CHARS), match.index);
      if (isCardNumber(groups[0]) && CARD_CONTEXT.test(before)) return true;
      continue;
    }
    for (const grouping of CARD_GROUPINGS) {
      if (groups.length < grouping.length || groups.length > grouping.length + 1) continue;
      const run = groups.slice(0, grouping.length);
      const after = groups.slice(grouping.length);
      if (!run.every((group, index) => group.length === grouping[index])) continue;
      // What may follow on the same line: a CVV or a 4-digit date.
      if (after.some((group) => group.length > 4)) continue;
      if (isCardNumber(run.join(""))) return true;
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

/** Where a page names a Social Security or taxpayer number. */
const SSN_LABEL = /\b(ssn|itin|social security(?: number| no\.?)?|taxpayer identification number|identifying number)\b/giu;

/** An SSN as printed: 3-2-4 with a hyphen (or a dash OCR and PDFs turn it into)
 *  anywhere; with spaces between the parts, or as nine digits in a row, only
 *  close after a label (a tax form's boxes: "Your social security number
 *  123 45 6789"). */
function hasSsn(text: string): boolean {
  for (const match of text.matchAll(/(?<![\d-])(\d{3}) ?[-\u2010-\u2015\u2212] ?(\d{2}) ?[-\u2010-\u2015\u2212] ?(\d{4})(?![\d-])/g)) {
    if (isSsn(match[1], match[2], match[3])) return true;
  }
  for (const label of text.matchAll(SSN_LABEL)) {
    const after = text.slice(label.index + label[0].length, label.index + label[0].length + 80);
    const spaced = /(?<!\d)(\d{3})\s+(\d{2})\s+(\d{4})(?!\d)/.exec(after) ?? /(?<!\d)(\d{3})(\d{2})(\d{4})(?!\d)/.exec(after);
    if (spaced && isSsn(spaced[1], spaced[2], spaced[3])) return true;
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
    "driver license", "drivers license", "driver s license", "driver licence", "driving licence", "identification card",
    "birth certificate", "certificate of birth", "certificate of live birth", "personal number", "date of expiry", "dob",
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
    "wage and tax statement", "wage tax statement", "employer identification number", "form w 2", "form 1099", "form 1040", "individual income tax return",
    "инн", "снилс", "страховое свидетельство", "налоговый номер", "налоговая декларация", "3 ндфл", "2 ндфл", "справка о доходах"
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

// ── Which paper ──────────────────────────────────────────────────────────────
// A paper is named by its title AND one more word that such a paper carries, so
// a letter that says "bring your birth certificate" is not one. The first paper
// in this list that matches wins.

const PAPERS: { paper: SensitivePaper; kind: SensitiveKind; titles: string[]; support: string[] }[] = [
  { paper: "passport", kind: "identity",
    titles: ["passport", "passeport", "паспорт*", "загранпаспорт*"],
    support: ["nationality", "date of birth", "place of birth", "date of issue", "date of expiration", "date of expiry", "surname", "given names", "passport no",
      "гражданство", "дата рождения", "место рождения", "дата выдачи", "кем выдан", "код подразделения", "фамилия"] },
  { paper: "driver_license", kind: "identity",
    titles: ["driver license", "drivers license", "driver s license", "driver licence", "driving licence", "водительское удостоверение"],
    support: ["dob", "date of birth", "exp", "expires", "class", "iss", "issued", "restrictions", "endorsements", "дата рождения", "категори*", "действительно до"] },
  { paper: "birth_certificate", kind: "identity",
    titles: ["birth certificate", "certificate of birth", "certificate of live birth", "свидетельство о рождении"],
    support: ["date of birth", "place of birth", "time of birth", "mother", "mother s", "father", "father s", "registrar", "county of birth",
      "мать", "отец", "место рождения", "дата рождения", "запись акта"] },
  { paper: "id_card", kind: "identity",
    titles: ["identification card", "identity card", "id card", "удостоверение личности"],
    support: ["dob", "date of birth", "exp", "expires", "nationality", "дата рождения", "гражданство"] },
  { paper: "ssn_card", kind: "tax_social",
    titles: ["this number has been established for"],
    support: ["social security", "signature"] },
  { paper: "w2", kind: "tax_social",
    // "&" is dropped with the punctuation: "Wage & Tax Statement" reads "wage tax statement".
    titles: ["wage and tax statement", "wage tax statement", "form w 2"],
    support: ["wages", "employer", "federal income tax withheld", "medicare"] },
  { paper: "form_1099", kind: "tax_social",
    titles: ["form 1099", "1099 misc", "1099 nec", "1099 int", "1099 div", "1099 r", "1099 b", "1099 k"],
    support: ["payer", "payer s", "recipient", "recipient s", "nonemployee", "dividends", "interest income", "proceeds", "distributions"] },
  { paper: "tax_return", kind: "tax_social",
    titles: ["form 1040", "individual income tax return", "налоговая декларация", "3 ндфл"],
    support: ["adjusted gross income", "taxable income", "filing status", "refund", "amount you owe", "доход*", "налог*"] },
  { paper: "income_statement", kind: "tax_social",
    titles: ["справка о доходах", "2 ндфл"],
    support: ["налоговый агент", "доход*", "налог*"] },
  { paper: "snils", kind: "tax_social",
    titles: ["снилс", "страховое свидетельство"],
    support: ["обязательного пенсионного страхования", "страховой номер", "пенсионного"] },
  { paper: "inn_certificate", kind: "tax_social",
    titles: ["свидетельство о постановке на учет"],
    support: ["инн", "налоговом органе", "налоговый орган"] }
];

const phrase = (word: string) => {
  const stem = word.endsWith("*");
  return new RegExp(` ${escape(wordText(stem ? word.slice(0, -1) : word))}${stem ? "\\S*" : ""} `, "u");
};
/** Which kind of sensitive paper each paper is. */
export function paperKind(paper: SensitivePaper): SensitiveKind {
  return PAPERS.find((entry) => entry.paper === paper)!.kind;
}

/** Built-in titles of each paper, as an administrator sees them beside their own. */
export function builtInPaperTitles(): Record<SensitivePaper, string[]> {
  return Object.fromEntries(PAPERS.map((entry) => [entry.paper, entry.titles.map((title) => title.replace(/\*$/, ""))])) as Record<SensitivePaper, string[]>;
}

/** A phrase an administrator added (System › Documents): on its own it names the
 *  paper, the way a category keyword files a document. */
export interface PaperPhrase { paper: SensitivePaper; phrase: string }

const PAPER_PATTERNS = PAPERS.map((entry) => ({ ...entry, titles: entry.titles.map(phrase), support: entry.support.map(phrase) }));

/** Which paper the text is, by its title and one more word of such a paper. */
export function detectPaper(text: string, phrases: PaperPhrase[] = []): { paper: SensitivePaper; kind: SensitiveKind } | null {
  const mrz = machineReadableZone(text);
  if (mrz) return { paper: mrz, kind: "identity" };
  const haystack = ` ${wordText(text)} `;
  // The household's own phrases first, and each is enough by itself.
  for (const { paper, phrase: words } of phrases) {
    const body = wordText(words);
    if (body && haystack.includes(` ${body} `)) return { paper, kind: paperKind(paper) };
  }
  for (const entry of PAPER_PATTERNS) {
    const title = entry.titles.find((pattern) => pattern.test(haystack));
    if (!title) continue;
    // The title on its own is not enough, and does not count as its own support
    // ("passport" does not support "passport no").
    const rest = haystack.replace(new RegExp(title.source, "gu"), " ");
    if (entry.support.some((pattern) => pattern.test(rest))) return { paper: entry.paper, kind: entry.kind };
  }
  return null;
}

// ── The detector ─────────────────────────────────────────────────────────────

/** Two different words of a kind make it likely. */
const WORDS_FOR_LIKELY = 2;

/** What kinds of sensitive paper `text` looks like, each once, surest first. */
export function detectSensitive(text: string, phrases: PaperPhrase[] = []): SensitiveFinding[] {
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
  // A paper named by its title is what the document IS: its kind first, even
  // when another kind was only found by its words.
  const named = detectPaper(text, phrases);
  if (named) {
    const own = findings.find((finding) => finding.kind === named.kind);
    if (own) own.paper = named.paper;
    else findings.push({ kind: named.kind, confidence: "likely", paper: named.paper });
  }
  return sortFindings(findings);
}

/** The paper named by its title first, then checked before likely, then by kind. */
export function sortFindings<T extends { kind: SensitiveKind; confidence: SensitiveConfidence; paper?: SensitivePaper | null }>(findings: T[]): T[] {
  return findings.sort((a, b) => {
    if (Boolean(a.paper) !== Boolean(b.paper)) return a.paper ? -1 : 1;
    if (a.confidence !== b.confidence) return a.confidence === "checked" ? -1 : 1;
    return SENSITIVE_KINDS.indexOf(a.kind) - SENSITIVE_KINDS.indexOf(b.kind);
  });
}
