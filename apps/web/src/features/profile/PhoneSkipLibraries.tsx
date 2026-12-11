import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Library } from "lucide-react";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";

// Profile › My library › Phones › Check libraries…: which shared libraries one phone checks
// before saving a photo (docs/library-ownership-duplicates-plan.md, part 2). A photo already in one of them
// counts as backed up and is not stored again in the personal library. Offered: the Public
// and Private libraries the member can open — never a personal or system library.
export function PhoneSkipLibraries({ phoneName, libraries, linked, onSave, onClose }: {
  phoneName: string;
  libraries: { id: string; name: string }[];
  /** The libraries this phone skips now. */
  linked: string[];
  onSave: (libraryIds: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(linked));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toggle = (id: string) => setChosen((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(libraries.filter((library) => chosen.has(library.id)).map((library) => library.id));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("profile.phones.skip.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      variant="card"
      title={t("profile.phones.skip.title", { name: phoneName })}
      icon={<Library size={22} />}
      busy={saving}
      onClose={onClose}
      onSubmit={save}
    >
      <p className="opds-intro">{t("profile.phones.skip.intro")}</p>
      {libraries.length === 0
        ? <MessageBox tone="info" title={t("profile.phones.skip.noneTitle")}>{t("profile.phones.skip.none")}</MessageBox>
        : (
          <fieldset className="phone-skip-list">
            <legend className="sr-only">{t("profile.phones.skip.legend")}</legend>
            {libraries.map((library) => (
              <label key={library.id} className="phone-skip-option">
                <input type="checkbox" checked={chosen.has(library.id)} onChange={() => toggle(library.id)} disabled={saving} />
                <span>{library.name}</span>
              </label>
            ))}
          </fieldset>
        )}
      <p className="opds-intro">{t("profile.phones.skip.note")}</p>
      {error && <MessageBox tone="error" title={t("profile.phones.skip.failed")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose} disabled={saving}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={saving || libraries.length === 0}>
          {saving ? t("profile.phones.skip.saving") : t("profile.phones.skip.save")}
        </Button>
      </div>
    </Modal>
  );
}
