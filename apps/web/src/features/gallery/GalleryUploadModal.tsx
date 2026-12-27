import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Images, X } from "lucide-react";
import { Modal } from "../../shared/Modal";
import { FileUpload } from "../../shared/FileUpload";
import { SelectField } from "../../shared/SelectField";
import type { GalleryLibrary } from "./types";
import { Button } from "../../shared/Button";

// Upload photos/videos into a managed gallery. Each file becomes its own asset
// (one file = one item), so this is a multi-file / whole-folder dropzone — drop a
// batch of photos or an album folder and the server catalogs each on its own,
// reading EXIF and building thumbnails. Files land in the library root; folders
// flatten into the filename, like the other library uploaders.
export function GalleryUploadModal({
  libraries,
  onClose,
  onUploaded
}: {
  libraries: GalleryLibrary[];
  onClose: () => void;
  onUploaded: (count: number, libraryName: string) => void;
}) {
  const { t } = useTranslation(["common", "galleryModals"]);
  const [libraryId, setLibraryId] = useState(() => libraries[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const library = libraries.find((item) => item.id === libraryId);

  return (
    <Modal
      title={t("galleryModals:upload.title")}
      className="book-upload-modal"
      busy={busy}
      onClose={onClose}
      headerAction={
        <Button variant="bare" className="modal-close" onClick={onClose} disabled={busy} aria-label={t("common:common.close")}>
          <X size={18} aria-hidden="true" />
        </Button>
      }
    >
      {libraries.length > 1 && (
        <SelectField
          className="gallery-upload-library"
          label={t("galleryModals:upload.libraryLabel")}
          icon={<Images size={17} />}
          value={libraryId}
          onChange={setLibraryId}
          disabled={busy}
          options={libraries.map((item) => ({ value: item.id, label: item.name }))}
        />
      )}

      {library && (
        <FileUpload
          endpoint={`/api/library/gallery-libraries/${library.id}/assets/upload`}
          piecesEndpoint={`/api/library/gallery-libraries/${library.id}/assets/upload/pieces`}
          accept={library.uploadExtensions}
          maxBytes={library.maxUploadMB != null ? library.maxUploadMB * 1024 * 1024 : null}
          multiple
          folders
          maxFiles={200} // mirrors MAX_GALLERY_UPLOAD_FILES on the server
          hint={`${t("galleryModals:upload.hintAccepted", { extensions: library.uploadExtensions.map((ext) => `.${ext}`).join(", ") })}${library.maxUploadMB != null ? t("galleryModals:upload.hintMaxSize", { mb: library.maxUploadMB }) : ""}`}
          onUploaded={(response) => {
            const payload = response as { uploaded?: number };
            onUploaded(payload.uploaded ?? 0, library.name);
          }}
          onBusyChange={setBusy}
        />
      )}
    </Modal>
  );
}
