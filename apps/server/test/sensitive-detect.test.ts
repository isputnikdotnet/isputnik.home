// The sensitive-paper detector (modules/library/shared/sensitive.ts): the checked
// formats against published specimens, the look-alikes that must not pass, and
// the two-word rule for words alone.
import { describe, expect, it } from "vitest";
import {
  detectSensitive,
  hasMachineReadableZone,
  isCardNumber,
  isSsn,
  isIban,
  isPersonalInn,
  isRussianAccount,
  isSnils,
  luhnValid,
  mrzCheckDigit
} from "../src/modules/library/shared/sensitive.js";

const kinds = (text: string) => detectSensitive(text).map((finding) => `${finding.kind}:${finding.confidence}`);

// ICAO 9303's own specimens (Part 4 and Part 5).
const PASSPORT_MRZ = "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10";
const ID_CARD_MRZ = "I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<<<<<<<<";

describe("check digits", () => {
  it("computes ICAO check digits as the specimen prints them", () => {
    expect(mrzCheckDigit("L898902C3")).toBe(6);
    expect(mrzCheckDigit("740812")).toBe(2);
    expect(mrzCheckDigit("120415")).toBe(9);
  });

  it("knows card numbers by Luhn, length and first digit", () => {
    expect(luhnValid("4111111111111111")).toBe(true);
    expect(isCardNumber("4111111111111111")).toBe(true);
    expect(isCardNumber("4111111111111112")).toBe(false);
    expect(isCardNumber("378282246310005")).toBe(true); // American Express, 15 digits
    expect(isCardNumber("0000000000000000")).toBe(false);
    // A receipt's EAN-13 barcode: never a card, whatever its check digit.
    expect(isCardNumber("4006381333931")).toBe(false);
  });

  it("wants an issuer's prefix at its length, not just any first digit (v3)", () => {
    expect(isCardNumber("5555555555554444")).toBe(true); // Mastercard
    expect(isCardNumber("2223003122003222")).toBe(true); // Mastercard 2-series
    expect(isCardNumber("6011111111111117")).toBe(true); // Discover
    expect(isCardNumber("3530111333300000")).toBe(true); // JCB
    // Luhn-valid, but no network issues these: an account number, a run of boxes.
    expect(isCardNumber("5012345678901234".slice(0, 15) + "8")).toBe(false);
    expect(isCardNumber("2000000000000008")).toBe(false);
    expect(isCardNumber("3000000000000004")).toBe(false);
  });

  it("knows an SSN, and an ITIN, outside the ranges never issued", () => {
    expect(isSsn("123", "45", "6789")).toBe(true);
    expect(isSsn("666", "45", "6789")).toBe(false);
    expect(isSsn("900", "70", "1234")).toBe(true); // ITIN
    expect(isSsn("987", "45", "4321")).toBe(false); // 9xx outside ITIN groups
  });

  it("knows IBANs by mod 97", () => {
    expect(isIban("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(isIban("DE89 3704 0044 0532 0130 00")).toBe(true);
    expect(isIban("GB82 WEST 1234 5698 7654 33")).toBe(false);
  });

  it("knows a Russian account by its bank's БИК", () => {
    expect(isRussianAccount("30101810400000000225", "044525225")).toBe(true);
    expect(isRussianAccount("30101810400000000226", "044525225")).toBe(false);
  });

  it("knows a personal ИНН and a СНИЛС by their check numbers", () => {
    expect(isPersonalInn("500100732259")).toBe(true);
    expect(isPersonalInn("500100732258")).toBe(false);
    expect(isSnils("112-233-445 95")).toBe(true);
    expect(isSnils("112-233-445 94")).toBe(false);
  });
});

describe("the machine-readable zone", () => {
  it("finds a passport's and an ID card's", () => {
    expect(hasMachineReadableZone(PASSPORT_MRZ)).toBe(true);
    expect(hasMachineReadableZone(ID_CARD_MRZ)).toBe(true);
  });

  it("reads through what OCR does to it: spaces, « for <", () => {
    const misread = PASSPORT_MRZ.replace(/<</g, "«<").replace("L898902C3", "L898 902C3");
    expect(hasMachineReadableZone(misread)).toBe(true);
  });

  it("refuses a line whose check digits disagree", () => {
    expect(hasMachineReadableZone(PASSPORT_MRZ.replace("7408122", "7408123"))).toBe(false);
  });
});

describe("detecting", () => {
  it("flags each checked format as checked", () => {
    expect(kinds(PASSPORT_MRZ)).toEqual(["identity:checked"]);
    expect(kinds("Card 4111 1111 1111 1111 12/27 CVV 123")).toEqual(["payment_card:checked"]);
    expect(kinds("Amex 3782 822463 10005")).toEqual(["payment_card:checked"]);
    expect(kinds("Pay to GB82 WEST 1234 5698 7654 32")).toEqual(["bank:checked"]);
    expect(kinds("Банк ПАО Сбербанк БИК 044525225 к/с 30101810400000000225")).toEqual(["bank:checked"]);
    expect(kinds("ИНН 500100732259")).toEqual(["tax_social:checked"]);
    expect(kinds("СНИЛС 112-233-445 95")).toEqual(["tax_social:checked"]);
    expect(kinds("SSN 123-45-6789")).toEqual(["tax_social:checked"]);
  });

  it("needs two different words before words alone make a kind likely", () => {
    expect(kinds("Паспорт гражданина РФ. Дата рождения 01.01.1980. Место рождения г. Москва")).toEqual(["identity:likely"]);
    expect(kinds("My passport photo")).toEqual([]);
    expect(kinds("Диагноз: ОРВИ. Рецепт выписан")).toEqual(["medical:likely"]);
    expect(kinds("Wi-Fi password: hunter2, username: admin")).toEqual(["secret:likely"]);
  });

  it("puts checked kinds before likely ones, and never the same kind twice", () => {
    const found = kinds(`${PASSPORT_MRZ}\nPassport. Date of birth. Place of birth. Diagnosis. Prescription.`);
    expect(found).toEqual(["identity:checked", "medical:likely"]);
  });

  // Measured 2026-12-13: the reader got these test papers word for word, and one
  // word of each kind was all the first word lists knew.
  it("knows a bank statement and a vaccination record by their words", () => {
    expect(kinds("Riverbank — statement\nAccount holder: Robin Example\nStatement period: April 2026\n01 Apr Opening balance ... 3,420.18\n30 Apr Closing balance .... 4,983.78")).toEqual(["bank:likely"]);
    expect(kinds("Vaccination record\nPatient: Sam Example\nTetanus booster .... 14 June 2024\nClinic: Fairhaven Family Practice")).toEqual(["medical:likely"]);
    expect(kinds("Выписка по счёту\nВладелец счёта: Иван Примеров\nОстаток на начало периода 12 000,00")).toEqual(["bank:likely"]);
    expect(kinds("Сертификат о профилактических прививках\nПоликлиника № 5")).toEqual(["medical:likely"]);
    // One word is still not enough: a letter from a clinic is not a medical record.
    expect(kinds("Fairhaven Clinic is closed over the holidays. Happy new year!")).toEqual([]);
  });

  // Reported 2026-12-13: an account number from a website, and a TurboTax 1040
  // whose PDF text ran the boxes together, both came up as bank cards; the
  // return's SSN, printed in boxes, did not come up at all.
  it("does not take an account number or a row of boxes for a card", () => {
    expect(luhnValid("4532015112830366")).toBe(true);
    expect(kinds("Your account number: 4532015112830366. Keep it for your records.")).toEqual([]);
    expect(kinds("Card number: 4532015112830366")).toEqual(["payment_card:checked"]);
    // Grouped like a card, but a slice of a longer row of numbers.
    expect(kinds("Line 1a 1z 2025 4111 1111 1111 1111 0 0")).toEqual([]);
  });

  it("finds an SSN as tax forms print it", () => {
    expect(kinds("Your social security number 123 45 6789")).toEqual(["tax_social:checked"]);
    expect(kinds(["Your social security number", "123456789", "Spouse"].join(String.fromCharCode(10)))).toEqual(["tax_social:checked"]);
    // An en dash, as a PDF's text may carry it.
    expect(kinds(`SSN 123${String.fromCharCode(0x2013)}45${String.fromCharCode(0x2013)}6789`)).toEqual(["tax_social:checked"]);
    expect(kinds("ITIN 900-70-1234")).toEqual(["tax_social:checked"]);
    // Nine digits with no label nearby are just a number.
    expect(kinds("Order 123456789 shipped")).toEqual([]);
    expect(kinds("Totals 123 45 6789")).toEqual([]);
  });

  it("leaves ordinary papers alone", () => {
    // A receipt: its barcode, the shop's 10-digit ИНН, a phone number, amounts.
    expect(kinds("Чек № 1532 4607001771234 ИНН 7707083893 тел. +7 916 123-45-67 Итого 2500 1200 3400 4500")).toEqual([]);
    expect(kinds("Invoice 2026-12-01, order 4521-88, total 1 234,56, call 612-555-0199")).toEqual([]);
    // Broken 3-2-4 and starting with 9, outside the ITIN groups: not a tax number.
    expect(kinds("987-45-4321")).toEqual([]);
    expect(kinds("")).toEqual([]);
  });
});
