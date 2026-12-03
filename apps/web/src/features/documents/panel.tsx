import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { api } from "../../api";
import type { DocumentCatalog, DocumentCategory } from "./types";

// The pieces of a details panel that a document's page and a scan waiting in the
// tray share: a field with its icon in a column of its own, and a folded part.

/** One field of the details, with its icon in a column of its own. */
export function PanelRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="document-panel-row">
      <span className="document-panel-icon" aria-hidden="true">{icon}</span>
      <div className="document-panel-control">{children}</div>
    </div>
  );
}

/** A folded part of the panel: its name and what it comes to, opened for the rest. */
export function PanelSection({ icon, title, value, children }: { icon: ReactNode; title: string; value: ReactNode; children: ReactNode }) {
  return (
    <details className="document-panel-section">
      <summary>
        <span className="document-panel-icon" aria-hidden="true">{icon}</span>
        <span className="document-panel-section-title">{title}</span>
        <span className="document-panel-section-value">{value}</span>
        <ChevronDown size={16} className="document-panel-chevron" aria-hidden="true" />
      </summary>
      <div className="document-panel-section-body">{children}</div>
    </details>
  );
}

/** The category list and the correspondent names already in use (of what this
 *  person may open), for a panel that edits. `start` is offered until the list comes. */
export function usePanelChoices(enabled: boolean, start: DocumentCategory[] = []): { categories: DocumentCategory[]; correspondents: string[] } {
  const [categories, setCategories] = useState<DocumentCategory[]>(start);
  const [correspondents, setCorrespondents] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    api<{ categories: DocumentCategory[] }>("/api/library/document-categories")
      .then((answer) => { if (live) setCategories(answer.categories); })
      .catch(() => undefined);
    api<DocumentCatalog>("/api/library/documents/catalog", { method: "POST", body: JSON.stringify({ limit: 1 }) })
      .then((answer) => { if (live) setCorrespondents((answer.facets.correspondents ?? []).map((one) => one.name)); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [enabled]);
  return { categories, correspondents };
}
