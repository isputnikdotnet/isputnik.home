import type { TFunction } from "i18next";

// Retention rules as the web shows them (docs/documents-plan.md, L3). The server
// works the dates out (document/retention.ts); this only names the choices.

export type RetentionMode = "keep" | "category" | "delete";
export type RetentionFrom = "expiry" | "archive" | "paper" | "added" | "date";

export interface RetentionRule {
  from: RetentionFrom;
  months: number;
  days: number;
  disposeOn: string | null;
}

/** What the server says a document is kept by, and when a rule bins it. */
export interface RetentionPlan {
  mode: RetentionMode;
  source: "document" | "category" | "none";
  rule: RetentionRule | null;
  disposeDate: string | null;
  missing: RetentionFrom | null;
  protected: boolean;
}

/** The periods offered, as "d30", "m6"… */
export const PERIODS = ["d30", "d90", "m6", "m12", "m36", "m60", "m84", "m120"] as const;
export type PeriodKey = (typeof PERIODS)[number];

export const periodKey = (months: number, days: number): PeriodKey | "" => {
  const key = (months > 0 ? `m${months}` : `d${days}`) as PeriodKey;
  return (PERIODS as readonly string[]).includes(key) ? key : "";
};

export const periodValue = (key: PeriodKey | ""): { months: number; days: number } => {
  if (!key) return { months: 0, days: 0 };
  const n = Number(key.slice(1));
  return key.startsWith("m") ? { months: n, days: 0 } : { months: 0, days: n };
};

export function periodLabel(t: TFunction, key: PeriodKey): string {
  const n = Number(key.slice(1));
  if (key.startsWith("d")) return t("documents.retention.periodDays", { count: n });
  return n % 12 === 0 ? t("documents.retention.periodYears", { count: n / 12 }) : t("documents.retention.periodMonths", { count: n });
}

export const FROMS: RetentionFrom[] = ["expiry", "archive", "paper", "added", "date"];
