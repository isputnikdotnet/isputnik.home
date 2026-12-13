// The household's own phrases that name a sensitive paper (docs/sensitive-info-plan.md,
// detector v4): "Form W-2" → a W-2. Set by administrators on Applications ›
// Documents › Overview; each one on its own names the paper, the way a category
// keyword files a document. Kept in app_settings: a phrase like "Form W-2" says
// nothing about any one paper.
import { db } from "../../../db.js";
import { SENSITIVE_PAPERS, type PaperPhrase, type SensitivePaper } from "./sensitive.js";

const KEY = "documents.sensitive_phrases";
export const MAX_PHRASES = 200;
export const MAX_PHRASE = 80;

let cached: PaperPhrase[] | null = null;

export function paperPhrases(): PaperPhrase[] {
  if (cached) return cached;
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(KEY) as { value: string } | undefined;
  let list: PaperPhrase[] = [];
  try {
    const parsed = row ? (JSON.parse(row.value) as unknown) : [];
    if (Array.isArray(parsed)) {
      list = parsed.filter((entry): entry is PaperPhrase =>
        Boolean(entry) && typeof entry.phrase === "string" && (SENSITIVE_PAPERS as readonly string[]).includes(entry.paper));
    }
  } catch {
    list = [];
  }
  cached = list;
  return list;
}

/** Replaces the whole list: trimmed, one of each phrase (case aside). */
export function savePaperPhrases(list: { paper: SensitivePaper; phrase: string }[], userId: string): PaperPhrase[] {
  const seen = new Set<string>();
  const clean: PaperPhrase[] = [];
  for (const entry of list) {
    const phrase = entry.phrase.replace(/\s+/g, " ").trim().slice(0, MAX_PHRASE);
    const key = phrase.toLowerCase();
    if (!phrase || seen.has(key)) continue;
    seen.add(key);
    clean.push({ paper: entry.paper, phrase });
  }
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(KEY, JSON.stringify(clean.slice(0, MAX_PHRASES)), userId);
  cached = null;
  return paperPhrases();
}

/** Tests: forget the cache (resetDb empties app_settings under it). */
export function forgetPaperPhrases(): void {
  cached = null;
}
