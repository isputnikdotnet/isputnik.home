import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FileText } from "lucide-react";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { Field } from "../../shared/Field";
import { MessageBox } from "../../shared/MessageBox";
import { Modal } from "../../shared/Modal";

/** Photos in one send (the server's MAX_PHOTOS_PER_SEND). */
export const MAX_PHOTOS_PER_SEND = 50;

export interface SendToDocumentsResult {
  /** The papers' names in the tray. */
  files: string[];
  /** Photos that left Gallery, into its Recycle Bin. */
  moved: number;
  /** Photos that stayed in Gallery: the app may not delete them there. */
  kept: number;
}

// Photos of paper — receipts, letters, a passport — out of Gallery and into
// Documents › To file, where they get a library, title and category
// (server: document/from-gallery.ts). Several photos are asked about each time:
// the pages of one document, or a document each. The photos go to Gallery's
// Recycle Bin; what the app may not delete stays, and the tray gets a copy.
export function SendToDocumentsModal({
  photoIds,
  leftOut,
  onClose,
  onSent
}: {
  photoIds: string[];
  /** Selected videos and sound, which stay behind. */
  leftOut: number;
  onClose: () => void;
  onSent: (result: SendToDocumentsResult) => void;
}) {
  const { t } = useTranslation(["common", "galleryModals"]);
  const count = photoIds.length;
  // One photo needs no choice. Several: nothing is assumed — a contract's pages
  // and a pile of receipts are both common.
  const [together, setTogether] = useState<boolean | null>(count === 1 ? false : null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const tooMany = count > MAX_PHOTOS_PER_SEND;
  const ready = count > 0 && !tooMany && together !== null;

  const send = async () => {
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<SendToDocumentsResult>("/api/library/document-tray/from-gallery", {
        method: "POST",
        body: JSON.stringify({ itemIds: photoIds, together, ...(together && title.trim() ? { title: title.trim() } : {}) })
      });
      onSent(result);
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

      {together === true && (
        <Field
          label={t("galleryModals:toDocuments.nameLabel")}
          value={title}
          onChange={(value) => setTitle(value.slice(0, 150))}
          placeholder={t("galleryModals:toDocuments.namePlaceholder")}
          required={false}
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
