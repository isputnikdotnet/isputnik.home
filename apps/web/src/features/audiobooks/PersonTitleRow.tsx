import { BookOpen, Headphones } from "lucide-react";
import { useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { navigate } from "../../router";
import { Button } from "../../shared/Button";
import { formatDuration } from "../../shared/utils";

// A person's titles, as the author page lists them — and the family tree's Books
// tab for a relative who wrote them (familytree/PersonBooks.tsx).

// One item this person is credited on, in any media type / any accessible
// library. `role` is how they're credited on this specific item. narrators is
// audiobook credits only (empty for ebooks); like `authors`, it lists everyone
// in that role on the item, including this person themself when that's the
// role being shown.
export type PersonItem = {
  id: string;
  type: "audiobook" | "ebook";
  role: string;
  title: string;
  authors: string[];
  narrators: string[];
  durationSeconds: number | null;
  yearPublished: number | null;
  coverUrl: string | null;
};

const typeLabel = (type: string) => (type === "ebook" ? i18n.t("common:mediaKind.ebook") : i18n.t("common:mediaKind.audiobook"));
// A component, not a function that hands back a component: picking the icon
// during render makes every row a fresh component type to React.
function TypeIcon({ type, size }: { type: string; size: number }) {
  return type === "ebook"
    ? <BookOpen size={size} aria-hidden="true" />
    : <Headphones size={size} aria-hidden="true" />;
}
const bookHref = (item: PersonItem) =>
  item.type === "ebook" ? `/ebooks/books/${item.id}` : `/audiobooks/books/${item.id}`;

// One row in the Titles grid: cover, title, then whichever of the item's OTHER
// credits and facts are worth showing — the credited people this person page's
// own name would just repeat are left out (the author on an author's own rows,
// the narrator on a narrator's own rows).
export function PersonTitleRow({ item }: { item: PersonItem }) {
  const { t } = useTranslation(["common", "book"]);
  const creditLine = item.role === "narrator"
    ? (item.authors.length > 0 ? t("book:metadata.byAuthors", { authors: item.authors.join(", ") }) : null)
    : item.type === "audiobook" && item.narrators.length > 0
      ? t("book:personPage.narratedByPrefix", { narrators: item.narrators.join(", ") })
      : (item.role !== "author" && item.authors.length > 0 ? t("book:metadata.byAuthors", { authors: item.authors.join(", ") }) : null);
  const durationText = item.type === "audiobook" && item.durationSeconds != null
    ? formatDuration(item.durationSeconds)
    : null;

  return (
    <Button variant="bare" className="person-title-row" onClick={() => navigate(bookHref(item))}>
      <div className="person-title-cover" aria-hidden="true">
        {item.coverUrl ? <img src={item.coverUrl} alt="" /> : <TypeIcon type={item.type} size={26} />}
      </div>
      <div className="person-title-info">
        <strong>{item.title}</strong>
        <span className="person-title-meta">
          <TypeIcon type={item.type} size={16} />
          {typeLabel(item.type)}
        </span>
        {(creditLine || durationText) && (
          <span className="person-title-meta">
            {creditLine}
            {creditLine && durationText && <i className="person-title-sep" aria-hidden="true" />}
            {durationText}
          </span>
        )}
        {item.yearPublished != null && <span className="person-title-meta">{t("book:personPage.publishedYear", { year: item.yearPublished })}</span>}
      </div>
    </Button>
  );
}
