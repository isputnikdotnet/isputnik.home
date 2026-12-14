import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileText, FolderOpen, Tag } from "lucide-react";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { Field } from "../../shared/Field";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";
import { SelectField } from "../../shared/SelectField";

/** Photos in one send (the server's MAX_PHOTOS_PER_SEND). */
export const MAX_PHOTOS_PER_SEND = 50;

/** Where this person may send photos (GET /api/library/document-tray/from-gallery). */
export interface SendPlaces {
  available: boolean;
  libraries: { id: string; name: string; encrypted: boolean }[];
  /** The To file tray: theirs, and set up. */
  tray: boolean;
}

export interface SendToDocumentsResult {
  /** The papers' file names. */
  files: string[];
  documentIds: string[];
  /** The library they were filed into; null for To file. */
  libraryId: string | null;
  /** Photos that left Gallery, into its Recycle Bin. */
  moved: number;
  /** Photos that stayed in Gallery: the app may not delete them there. */
  kept: number;
}

const TRAY = "to-file";
/** The place last sent to, per browser: the same library is the usual next one. */
const LAST_PLACE = "gallery.sendToDocuments.place";

// Photos of paper — receipts, letters, a passport — out of Gallery and into a
// document library (server: document/from-gallery.ts), filed as an upload is:
// sealed in an encrypted library, read for its text. Where the scanner's folder is
// set up, To file is one more choice, for sorting later. Several photos are asked
// about each time: the pages of one document, or a document each. The photos go to
// Gallery's Recycle Bin; what the app may not delete stays, and Documents gets a copy.
export function SendToDocumentsModal({
  photoIds,
  leftOut,
  places,
  preferEncrypted = false,
  onClose,
  onSent
}: {
  photoIds: string[];
  /** Selected videos and sound, which stay behind. */
  leftOut: number;
  places: SendPlaces;
  /** Suggest an encrypted library first: a photo that looks like a sensitive paper. */
  preferEncrypted?: boolean;
  onClose: () => void;
  onSent: (result: SendToDocumentsResult, placeName: string) => void;
}) {
  const { t } = useTranslation(["common", "galleryModals"]);
  const count = photoIds.length;
  const placeOptions = [
    ...places.libraries.map((library) => ({
      value: library.id,
      label: library.encrypted ? t("galleryModals:toDocuments.encryptedLibrary", { name: library.name }) : library.name
    })),
    ...(places.tray ? [{ value: TRAY, label: t("galleryModals:toDocuments.toFile") }] : [])
  ];
  const [place, setPlace] = useState(() => {
    const sealed = preferEncrypted ? places.libraries.find((library) => library.encrypted) : undefined;
    if (sealed) return sealed.id;
    const last = localStorage.getItem(LAST_PLACE);
    return placeOptions.find((option) => option.value === last)?.value ?? placeOptions[0]?.value ?? "";
  });
  // One photo needs no choice. Several: nothing is assumed — a contract's pages
  // and a pile of receipts are both common.
  const [together, setTogether] = useState<boolean | null>(count === 1 ? false : null);
  const [title, setTitle] = useState("");
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toTray = place === TRAY;
  // A name is for the one paper this send makes.
  const oneDocument = together === true || count === 1;

  useEffect(() => {
    let live = true;
    api<{ categories: { id: string; name: string }[] }>("/api/library/document-categories")
      .then((answer) => { if (live) setCategories(answer.categories); })
      .catch(() => { /* filed without one */ });
    return () => { live = false; };
  }, []);

  const tooMany = count > MAX_PHOTOS_PER_SEND;
  const ready = count > 0 && !tooMany && together !== null && place !== "";

  const send = async () => {
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<SendToDocumentsResult>("/api/library/document-tray/from-gallery", {
        method: "POST",
        body: JSON.stringify({
          itemIds: photoIds,
          together,
          ...(toTray ? { toTray: true } : { libraryId: place }),
          ...(oneDocument && title.trim() ? { title: title.trim() } : {}),
          ...(!toTray && categoryId ? { categoryId } : {})
        })
      });
      localStorage.setItem(LAST_PLACE, place);
      onSent(result, placeOptions.find((option) => option.value === place)?.label ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("galleryModals:toDocuments.failed"));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t("galleryModals:toDocuments.title")}
      icon={<FileText size={20} />}
      busy={busy}
      className="gallery-bulk-edit-modal"
      onClose={onClose}
      onSubmit={(event) => { event.preventDefault(); void send(); }}
    >
      <p className="muted">{t("galleryModals:toDocuments.intro", { count })}</p>

      {error && <MessageBox tone="error" title={t("galleryModals:toDocuments.unableTitle")}>{error}</MessageBox>}
      {tooMany && (
        <MessageBox tone="warning" title={t("galleryModals:toDocuments.tooManyTitle")}>
          {t("galleryModals:toDocuments.tooMany", { count: MAX_PHOTOS_PER_SEND })}
        </MessageBox>
      )}
      {count === 0 && (
        <MessageBox tone="warning" title={t("galleryModals:toDocuments.noPhotosTitle")}>
          {t("galleryModals:toDocuments.noPhotos")}
        </MessageBox>
      )}

      <SelectField
        label={t("galleryModals:toDocuments.placeLabel")}
        icon={<FolderOpen size={16} />}
        value={place}
        options={placeOptions}
        onChange={setPlace}
        disabled={busy}
        hint={toTray ? t("galleryModals:toDocuments.toFileHint") : undefined}
      />

      {count > 1 && (
        <div className="gallery-bulk-edit-modes" role="radiogroup" aria-label={t("galleryModals:toDocuments.shapeAria")}>
          <label>
            <input type="radio" name="documents-shape" checked={together === true} onChange={() => setTogether(true)} disabled={busy} />
            <span>{t("galleryModals:toDocuments.together", { count })}</span>
          </label>
          <label>
            <input type="radio" name="documents-shape" checked={together === false} onChange={() => setTogether(false)} disabled={busy} />
            <span>{t("galleryModals:toDocuments.separate", { count })}</span>
          </label>
        </div>
      )}

      {oneDocument && (
        <Field
          label={t("galleryModals:toDocuments.nameLabel")}
          value={title}
          onChange={(value) => setTitle(value.slice(0, 150))}
          placeholder={t("galleryModals:toDocuments.namePlaceholder")}
          required={false}
          disabled={busy}
        />
      )}

      {!toTray && categories.length > 0 && (
        <SelectField
          label={t("galleryModals:toDocuments.categoryLabel")}
          icon={<Tag size={16} />}
          value={categoryId}
          options={[
            { value: "", label: t("galleryModals:toDocuments.noCategory") },
            ...categories.map((category) => ({ value: category.id, label: category.name }))
          ]}
          onChange={setCategoryId}
          disabled={busy}
        />
      )}

      <MessageBox tone="info" title={t("galleryModals:toDocuments.whatHappensTitle")}>
        {t("galleryModals:toDocuments.whatHappens")}
        {leftOut > 0 && <> {t("galleryModals:toDocuments.leftOut", { count: leftOut })}</>}
      </MessageBox>

      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose} disabled={busy}>{t("common:common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={!ready || busy}>
          {busy ? t("galleryModals:toDocuments.sending") : t("galleryModals:toDocuments.send")}
        </Button>
      </div>
    </Modal>
  );
}
