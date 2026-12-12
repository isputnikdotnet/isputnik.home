import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Sparkles } from "lucide-react";
import { Button } from "../../shared/Button";
import { api } from "../../api";
import type { DocumentCatalog, DocumentCategory } from "./types";

// The pieces of a details panel that a document's page and a scan waiting in the
// tray share: a field, and a folded part.

/** Under a detail: that the app filled it in from the text (until someone saves
 *  it), and what else the paper offers for it, one click each (D5, filing.ts). */
export function FromTheText({ field, auto, offers, onPick }: {
  field: string;
  auto: boolean;
  offers: { value: string; label: ReactNode; name: string }[];
  onPick: (value: string) => void;
}) {
  const { t } = useTranslation();
  if (!auto && offers.length === 0) return null;
  return (
    <div className="document-from-text">
      {auto && (
        <span className="document-from-text-mark">
          <Sparkles size={13} aria-hidden="true" />
          {t("documents.filing.fromText")}
        </span>
      )}
      {offers.length > 0 && (
        <div className="document-from-text-offers" role="group" aria-label={t("documents.filing.offers", { field })}>
          <span className="muted">{t("documents.filing.onThePaper")}</span>
          {offers.map((offer) => (
            <Button key={offer.value} variant="chip" className="document-offer" aria-label={t("documents.filing.use", { value: offer.name })} onClick={() => onPick(offer.value)}>
              {offer.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** One field of the details, with what the paper offers for it under it. */
export function PanelRow({ children }: { children: ReactNode }) {
  return <div className="document-panel-row">{children}</div>;
}

/** One tab of a document's panel: its name and what it comes to, then the rest. */
export function PanelPane({ icon, title, value, children }: { icon: ReactNode; title: string; value: ReactNode; children: ReactNode }) {
  return (
    <section className="document-panel-pane">
      <header className="document-panel-pane-head">
        <span className="document-panel-icon" aria-hidden="true">{icon}</span>
        <h2 className="document-panel-section-title">{title}</h2>
        <span className="document-panel-section-value">{value}</span>
      </header>
      <div className="document-panel-pane-body">{children}</div>
    </section>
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
