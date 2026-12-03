import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, FileUp, FolderClosed, LibraryBig } from "lucide-react";
import { api } from "../../api";
import { FileUpload } from "../../shared/FileUpload";
import { Modal } from "../../shared/Modal";
import { SegmentedControl } from "../../shared/SegmentedControl";
import { SelectField } from "../../shared/SelectField";
import { SuggestInput } from "../../shared/SuggestInput";
import { TagEditor } from "../../shared/tags/TagEditor";
import { useTagSuggestions } from "../../shared/tags/useTagSuggestions";
import { CameraScan } from "./CameraScan";
import { usePanelChoices } from "./panel";
import type { DocumentLibrary } from "./types";

/** Mirrors MAX_DOCUMENT_UPLOAD_FILES on the server. */
const MAX_FILES = 50;

/** What the upload window can give every file it uploads. */
export interface UploadDetails {
  categoryId: string;
  correspondent: string;
  tags: string[];
}

export const NO_UPLOAD_DETAILS: UploadDetails = { categoryId: "", correspondent: "", tags: [] };

/** The details as the document PATCH takes them, or null when none were chosen. */
export function uploadDetailsBody(details: UploadDetails): Record<string, unknown> | null {
  const body: Record<string, unknown> = {};
  if (details.categoryId) body.categoryId = details.categoryId;
  if (details.correspondent.trim()) body.correspondent = details.correspondent.trim();
  if (details.tags.length > 0) body.tags = details.tags;
  return Object.keys(body).length > 0 ? body : null;
}

/** Give each new document the chosen details, one by one, through the same route
 *  as the details panel (so the same rights apply). Returns how many failed. */
async function applyDetails(ids: string[], details: UploadDetails): Promise<number> {
  const body = uploadDetailsBody(details);
  if (!body) return 0;
  let failed = 0;
  for (const id of ids) {
    try {
      await api(`/api/library/documents/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
    } catch {
      failed += 1;
    }
  }
  return failed;
}

// Upload papers: choose the library when more than one takes uploads, give them a
// category, correspondent or tags if they share one, then drop the files. Each
// file becomes a document. The server checks every file by its content and
// refuses the whole upload if one is not what its name says, so what it answers
// is shown as it is. The details are set after the files are in, as a person
// would set them on each; what the text says then only fills what is still empty.
export function DocumentUpload({ libraries, onClose, onUploaded }: {
  libraries: DocumentLibrary[];
  onClose: () => void;
  onUploaded: (count: number, libraryName: string, detailsFailed: number) => void;
}) {
  const { t } = useTranslation();
  const [libraryId, setLibraryId] = useState(libraries[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [details, setDetails] = useState<UploadDetails>(NO_UPLOAD_DETAILS);
  const [mode, setMode] = useState<"files" | "camera">("files");
  const { categories, correspondents } = usePanelChoices(true);
  const tagSuggestions = useTagSuggestions("document");
  const library = libraries.find((item) => item.id === libraryId);
  const types = (library?.uploadExtensions ?? []).map((ext) => `.${ext}`).join(", ");
  const locked = busy || applying;
  // Pages from the camera become one PDF, so only where PDFs may be uploaded.
  const camera = library?.uploadExtensions.includes("pdf") ?? false;
  const done = (answer: { uploaded?: number; ids?: string[] }) => {
    if (!library) return;
    setApplying(true);
    void applyDetails(answer.ids ?? [], details).then((failed) => onUploaded(answer.uploaded ?? 0, library.name, failed));
  };
  const set = <K extends keyof UploadDetails>(key: K, value: UploadDetails[K]) => setDetails((current) => ({ ...current, [key]: value }));

  return (
    <Modal variant="card" title={t("documents.upload.title")} className="book-upload-modal" busy={locked} onClose={onClose}>
      <div className="dialog-fields">
        {libraries.length > 1 && (
          <SelectField
            className="book-upload-library"
            label={t("documents.field.library")}
            icon={<LibraryBig size={17} />}
            value={libraryId}
            onChange={setLibraryId}
            disabled={locked}
            options={libraries.map((item) => ({ value: item.id, label: item.name }))}
          />
        )}
        <details className="document-upload-details">
          <summary>{t("documents.upload.detailsTitle")}</summary>
          <div className="dialog-fields">
            <p className="muted">{t("documents.upload.detailsNote")}</p>
            <SelectField
              label={t("documents.field.category")}
              icon={<FolderClosed size={17} />}
              value={details.categoryId}
              onChange={(value) => set("categoryId", value)}
              disabled={locked}
              options={[{ value: "", label: t("documents.noCategory") }, ...categories.map((category) => ({ value: category.id, label: category.name }))]}
            />
            <div className="field">
              <span>{t("documents.field.correspondent")}</span>
              <SuggestInput
                value={details.correspondent}
                onChange={(value) => set("correspondent", value)}
                suggestions={correspondents}
                placeholder={t("documents.panel.correspondentPlaceholder")}
                ariaLabel={t("documents.field.correspondent")}
                maxLength={120}
              />
            </div>
            <div className="field">
              <span>{t("documents.field.tags")}</span>
              <TagEditor
                tags={details.tags}
                suggestions={tagSuggestions}
                onAdd={(tag) => set("tags", [...details.tags, tag])}
                onRemove={(tag) => set("tags", details.tags.filter((other) => other !== tag))}
              />
            </div>
          </div>
        </details>
        {camera && (
          <SegmentedControl
            className="document-upload-mode"
            label={t("documents.camera.how")}
            value={mode}
            onChange={setMode}
            disabled={locked}
            options={[
              { value: "files", label: t("documents.camera.files"), icon: <FileUp size={15} /> },
              { value: "camera", label: t("documents.camera.camera"), icon: <Camera size={15} /> }
            ]}
          />
        )}
        {library && camera && mode === "camera" && (
          <CameraScan
            endpoint={`/api/library/document-libraries/${encodeURIComponent(library.id)}/upload`}
            disabled={applying}
            onBusyChange={setBusy}
            onUploaded={done}
          />
        )}
        {library && (!camera || mode === "files") && (
          <FileUpload
            endpoint={`/api/library/document-libraries/${encodeURIComponent(library.id)}/upload`}
            accept={library.uploadExtensions}
            maxBytes={library.maxUploadMB != null ? library.maxUploadMB * 1024 * 1024 : null}
            multiple
            maxFiles={MAX_FILES}
            hint={library.maxUploadMB != null
              ? t("documents.upload.hintWithSize", { types, mb: library.maxUploadMB })
              : t("documents.upload.hint", { types })}
            onUploaded={(response) => done(response as { uploaded?: number; ids?: string[] })}
            onBusyChange={setBusy}
          />
        )}
        {applying && <p className="muted">{t("documents.upload.applying")}</p>}
      </div>
    </Modal>
  );
}
