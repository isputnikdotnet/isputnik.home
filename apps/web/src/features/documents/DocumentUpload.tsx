import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LibraryBig } from "lucide-react";
import { FileUpload } from "../../shared/FileUpload";
import { Modal } from "../../shared/Modal";
import { SelectField } from "../../shared/SelectField";
import type { DocumentLibrary } from "./types";

/** Mirrors MAX_DOCUMENT_UPLOAD_FILES on the server. */
const MAX_FILES = 50;

// Upload papers: choose the library when more than one takes uploads, then drop
// the files. Each file becomes a document. The server checks every file by its
// content and refuses the whole upload if one is not what its name says, so what
// it answers is shown as it is.
export function DocumentUpload({ libraries, onClose, onUploaded }: {
  libraries: DocumentLibrary[];
  onClose: () => void;
  onUploaded: (count: number, libraryName: string) => void;
}) {
  const { t } = useTranslation();
  const [libraryId, setLibraryId] = useState(libraries[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const library = libraries.find((item) => item.id === libraryId);
  const types = (library?.uploadExtensions ?? []).map((ext) => `.${ext}`).join(", ");

  return (
    <Modal variant="card" title={t("documents.upload.title")} className="book-upload-modal" busy={busy} onClose={onClose}>
      {libraries.length > 1 && (
        <SelectField
          className="book-upload-library"
          label={t("documents.field.library")}
          icon={<LibraryBig size={17} />}
          value={libraryId}
          onChange={setLibraryId}
          disabled={busy}
          options={libraries.map((item) => ({ value: item.id, label: item.name }))}
        />
      )}
      {library && (
        <FileUpload
          endpoint={`/api/library/document-libraries/${encodeURIComponent(library.id)}/upload`}
          accept={library.uploadExtensions}
          maxBytes={library.maxUploadMB != null ? library.maxUploadMB * 1024 * 1024 : null}
          multiple
          maxFiles={MAX_FILES}
          hint={library.maxUploadMB != null
            ? t("documents.upload.hintWithSize", { types, mb: library.maxUploadMB })
            : t("documents.upload.hint", { types })}
          onUploaded={(response) => onUploaded((response as { uploaded?: number }).uploaded ?? 0, library.name)}
          onBusyChange={setBusy}
        />
      )}
    </Modal>
  );
}
