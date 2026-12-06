import { useEffect, useState } from "react";
import { BookUser, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import type { FamilyPersonProfile, LinkedAuthor } from "./types";

interface AuthorRow {
  name: string;
  audiobookCount: number;
  ebookCount: number;
}

// Link a relative to an author whose books are in the library (authors.ts on the
// server): the Books tab then lists their books, and the author page names them.
// A person may be several authors — a name in two alphabets, a pen name.
export function AuthorLinkModal({
  person,
  onClose,
  onLinked
}: {
  person: FamilyPersonProfile;
  onClose: () => void;
  onLinked: (authors: LinkedAuthor[]) => void;
}) {
  const { t } = useTranslation(["common", "family"]);
  const [authors, setAuthors] = useState<AuthorRow[] | null>(null);
  const [search, setSearch] = useState("");
  const [busyName, setBusyName] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ authors: AuthorRow[] }>("/api/library/people/authors")
      .then((payload) => setAuthors(payload.authors))
      .catch((err) => setError(err instanceof Error ? err.message : t("family:authorLink.errors.load")));
  }, [t]);

  const link = async (authorName: string) => {
    setBusyName(authorName);
    setError("");
    try {
      const payload = await api<{ authors: LinkedAuthor[] }>(`/api/family-tree/persons/${person.id}/authors`, {
        method: "POST",
        body: JSON.stringify({ authorName })
      });
      onLinked(payload.authors);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("family:authorLink.errors.link"));
      setBusyName(null);
    }
  };

  const linked = new Set(person.authors.map((author) => author.name.toLowerCase()));
  const term = search.trim().toLowerCase();
  const shown = (authors ?? []).filter((row) => !term || row.name.toLowerCase().includes(term));

  return (
    <Modal
      variant="card"
      title={t("family:authorLink.modalTitle", { name: person.name })}
      icon={<BookUser size={18} />}
      className="ft-modal ft-picker-modal"
      busy={busyName != null}
      onClose={onClose}
    >
      {error && <MessageBox tone="error" title={t("family:authorLink.errors.title")}>{error}</MessageBox>}
      <p className="ft-modal-hint">{t("family:authorLink.hint")}</p>
      <label className="ft-picker-search">
        <Search size={17} aria-hidden="true" />
        <span className="sr-only">{t("family:authorLink.searchAria")}</span>
        <input
          type="search"
          value={search}
          placeholder={t("family:authorLink.searchPlaceholder")}
          onChange={(event) => setSearch(event.target.value)}
          autoFocus
        />
      </label>

      <div className="ft-picker-list">
        {shown.map((row) => {
          const isLinked = linked.has(row.name.toLowerCase());
          return (
            <Button
              variant="bare"
              key={row.name}
              className={`ft-picker-row${isLinked ? " is-linked" : ""}`}
              onClick={() => void link(row.name)}
              disabled={busyName != null || isLinked}
            >
              <span className="ft-avatar" style={{ width: 36, height: 36 }} aria-hidden="true">
                <BookUser size={20} />
              </span>
              <span className="ft-picker-row-name">
                <strong>{row.name}</strong>
                <small>
                  {isLinked
                    ? t("family:authorLink.linked")
                    : t("family:authorLink.titles", { count: row.audiobookCount + row.ebookCount })}
                </small>
              </span>
            </Button>
          );
        })}
        {authors && shown.length === 0 && (
          <p className="management-empty">{authors.length === 0 ? t("family:authorLink.noAuthors") : t("family:common.noOneMatches")}</p>
        )}
      </div>

      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose} disabled={busyName != null}>{t("common.close")}</Button>
      </div>
    </Modal>
  );
}
