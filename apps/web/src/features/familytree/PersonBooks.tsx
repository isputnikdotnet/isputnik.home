import { useEffect, useState } from "react";
import { BookOpen, BookUser, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { followRoute } from "../../router";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { PersonTitleRow, type PersonItem } from "../audiobooks/PersonTitleRow";
import { AuthorLinkModal } from "./AuthorLinkModal";
import type { FamilyPersonProfile, LinkedAuthor } from "./types";

// The Books tab: what a relative wrote, under every author name they are linked to
// (authors.ts on the server). Each name's titles come from the author page's own
// listing, so only books in libraries the viewer may open are shown.
export function PersonBooks({
  person,
  isAdmin,
  onAuthorsChanged
}: {
  person: FamilyPersonProfile;
  isAdmin: boolean;
  onAuthorsChanged: (authors: LinkedAuthor[]) => void;
}) {
  const { t } = useTranslation(["common", "family"]);
  const [items, setItems] = useState<PersonItem[] | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [error, setError] = useState("");
  const names = person.authors.map((author) => author.name).join("\n");

  useEffect(() => {
    let live = true;
    const list = names ? names.split("\n") : [];
    Promise.all(list.map((name) => api<{ items: PersonItem[] }>(`/api/library/people/by-name/items?name=${encodeURIComponent(name)}`)))
      .then((payloads) => {
        if (!live) return;
        // One row per title: a book credited to both of their names, or to them as
        // author and editor, is shown once — as the author when they are.
        const byId = new Map<string, PersonItem>();
        for (const item of payloads.flatMap((payload) => payload.items)) {
          const had = byId.get(item.id);
          if (!had || (had.role !== "author" && item.role === "author")) byId.set(item.id, item);
        }
        setItems([...byId.values()]);
      })
      .catch((err) => { if (live) setError(err instanceof Error ? err.message : t("family:person.booksTab.errors.load")); });
    return () => { live = false; };
  }, [names, t]);

  const unlink = async (author: LinkedAuthor) => {
    setError("");
    try {
      const payload = await api<{ authors: LinkedAuthor[] }>(`/api/family-tree/persons/${person.id}/authors/${author.id}`, { method: "DELETE" });
      onAuthorsChanged(payload.authors);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("family:authorLink.errors.unlink"));
    }
  };

  return (
    <section className="ft-section ft-profile-section">
      {isAdmin && (
        <div className="ft-tab-actions">
          <Button variant="secondary" compact onClick={() => setLinkOpen(true)}>
            <BookUser size={15} aria-hidden="true" />
            {t("family:person.booksTab.linkAuthor")}
          </Button>
        </div>
      )}
      {error && <MessageBox tone="error" title={t("family:person.booksTab.errors.title")}>{error}</MessageBox>}

      {person.authors.length > 0 && (
        <p className="ft-books-authors">
          <span>{t("family:person.booksTab.writesAs")}</span>
          {person.authors.map((author) => (
            <span key={author.id} className="book-tag-chip ft-books-author">
              <a href={`/people/${encodeURIComponent(author.name)}`} onClick={(event) => followRoute(event, `/people/${encodeURIComponent(author.name)}`)}>
                {author.name}
              </a>
              {isAdmin && (
                <Button
                  variant="icon"
                  compact
                  onClick={() => void unlink(author)}
                  title={t("family:person.booksTab.unlinkAuthor", { name: author.name })}
                  aria-label={t("family:person.booksTab.unlinkAuthor", { name: author.name })}
                >
                  <X size={13} aria-hidden="true" />
                </Button>
              )}
            </span>
          ))}
        </p>
      )}

      {person.authors.length === 0 ? (
        <div className="ft-empty-panel">
          <BookOpen size={22} aria-hidden="true" />
          <strong>{t("family:person.booksTab.noAuthorTitle")}</strong>
          <span>{t("family:person.booksTab.noAuthorHint")}</span>
        </div>
      ) : items && items.length === 0 ? (
        <p className="management-empty">{t("family:person.booksTab.noBooks")}</p>
      ) : (
        <div className="person-title-grid">
          {(items ?? []).map((item) => <PersonTitleRow key={item.id} item={item} />)}
        </div>
      )}

      {linkOpen && (
        <AuthorLinkModal
          person={person}
          onClose={() => setLinkOpen(false)}
          onLinked={(authors) => { setLinkOpen(false); onAuthorsChanged(authors); }}
        />
      )}
    </section>
  );
}
