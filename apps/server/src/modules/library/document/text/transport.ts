// HTTP consent belongs to one exact OCR address, never to a subnet or every
// paired engine. Re-read it before every request, including between PDF pages.
import { db } from "../../../../db.js";

const KEY = "documents.ocr_trusted_http";

export function documentTransport(upstream: string): "https" | "http" | "unconfigured" | "invalid" {
  if (!upstream) return "unconfigured";
  try {
    const url = new URL(upstream);
    if (url.username || url.password || url.search || url.hash) return "invalid";
    if (url.protocol === "https:") return "https";
    if (url.protocol === "http:") return "http";
  } catch { /* Invalid addresses cannot receive documents. */ }
  return "invalid";
}

export function documentHttpTrusted(upstream: string): boolean {
  if (documentTransport(upstream) !== "http") return false;
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(KEY) as { value: string } | undefined;
  return row?.value === upstream;
}

export function setDocumentHttpTrust(upstream: string | null, userId: string): void {
  if (upstream === null) {
    db.prepare("DELETE FROM app_settings WHERE key = ?").run(KEY);
    return;
  }
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(KEY, upstream, userId);
}

export function documentTransportProblem(upstream: string): string | null {
  const transport = documentTransport(upstream);
  if (transport === "https" || (transport === "http" && documentHttpTrusted(upstream))) return null;
  return "Document reading is paused. Use HTTPS for the engine, or explicitly trust its HTTP connection in Control panel → Applications › Documents › Settings › OCR connection.";
}
