import { useTranslation } from "react-i18next";
import { BookOpen, FileText } from "lucide-react";
import { controlHref, navigate } from "../../../router";
import { SegmentedControl } from "../../../shared/SegmentedControl";
import { currentFrom } from "../nav";

type CategoryKind = "categories" | "documentCategories";

// Categories is one page with two lists (owner, 2026-12-03): books' genres and
// documents' kinds of paper. They stay two lists — a novel is never filed under
// Taxes — each at its own address, so this switch moves between them like a tab,
// keeping the ?from= the page was opened with, so it stays in that workspace.
export function CategoryKindSwitch({ current }: { current: CategoryKind }) {
  const { t } = useTranslation("control");
  const go = (next: CategoryKind) => {
    if (next === current) return;
    const from = currentFrom();
    navigate(`${controlHref(next)}${from ? `?from=${encodeURIComponent(from)}` : ""}`);
  };
  return (
    <SegmentedControl<CategoryKind>
      className="category-kind-switch"
      label={t("categoryKinds.label")}
      value={current}
      onChange={go}
      options={[
        { value: "categories", label: t("categoryKinds.books"), icon: <BookOpen size={15} aria-hidden="true" /> },
        { value: "documentCategories", label: t("categoryKinds.documents"), icon: <FileText size={15} aria-hidden="true" /> }
      ]}
    />
  );
}
