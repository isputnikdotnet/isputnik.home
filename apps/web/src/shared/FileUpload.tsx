import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { UploadCloud, FileUp, FolderUp } from "lucide-react";
import i18n from "../i18n";
import { Button } from "./Button";
import { MessageBox } from "./MessageBox";
import { formatBytes } from "./utils";
import { csrfToken } from "../api";

// The single way to upload a file. A drag-and-drop / pick dropzone that validates
// the client's choice against the same policy the server enforces (extensions +
// size), then streams it with a real progress bar (XMLHttpRequest — fetch can't
// report upload progress). Modal-agnostic content: drop it inside a shared Modal,
// or render it on a page. Each consumer passes its own endpoint + policy.
//
// With `multiple`, every picked/dropped file is sent in ONE multipart request
// (repeated entries under the same field name) — one progress bar for the batch,
// and the server treats the batch atomically (see core/uploads.ts).
//
// With `piecesEndpoint`, a batch over PIECES_ABOVE goes in pieces instead: each file
// is opened there (POST, name and size), sent as raw PUTs of the size the server
// names, then the batch is filed by POSTing the files' ids to `endpoint` as JSON.
// A proxy in front of the app may cap one request (a Cloudflare tunnel stops at
// 100 MB) — a phone's videos pass that easily. A piece that fails on the network is
// tried again; one the server already holds is answered with where the file ends,
// and the upload carries on from there (modules/uploads/pieces.ts on the server).
//
// With `folders`, the user can also pick or drop a whole folder. Folder sources
// are filtered, not validated: files outside `accept` (covers, nfo, …) are
// skipped silently, like a library scan. Subfolders flatten into the filename
// ("CD1/01.mp3" → "CD1 - 01.mp3") so multi-disc rips upload without collisions,
// and the folder's name is reported to the endpoint via UploadBatch.
//
// On success the parsed JSON response is handed to onUploaded; the consumer decides
// what that means (close the dialog, refresh a list, …). onBusyChange lets a host
// Modal block dismissal while bytes are in flight.

// One file queued for upload; `name` is the filename sent to the server (it can
// carry a "Sub - " prefix when the file came from a subfolder).
interface UploadItem {
  file: File;
  name: string;
}

export interface UploadBatch {
  /** Final filenames, in upload order. */
  fileNames: string[];
  /** Name of the picked/dropped folder, when the batch came from one. */
  folderName: string | null;
}

export interface FileUploadProps {
  /** POST endpoint that accepts multipart/form-data — a fixed string, or a
   *  function of the batch (e.g. to carry the source folder name in the URL). */
  endpoint: string | ((batch: UploadBatch) => string);
  /** Allowed dotless, lowercase extensions, e.g. ["zip", "sqlite"]. */
  accept: string[];
  /** Client-side size cap in bytes per file, or null for no limit (mirror the server policy). */
  maxBytes?: number | null;
  /** Allow picking several files, all uploaded in a single request. */
  multiple?: boolean;
  /** Also offer picking/dropping a whole folder (needs `multiple`). */
  folders?: boolean;
  /** Upper bound on files per upload, or null for no limit (mirror the server policy). */
  maxFiles?: number | null;
  /** Where files are opened to come in pieces, for a batch too big for one request
   *  through a proxy; without it a batch is always one multipart request. */
  piecesEndpoint?: string;
  /** Multipart field name; defaults to "file". */
  fieldName?: string;
  /** Helper text under the dropzone; defaults to the accepted-types list. */
  hint?: ReactNode;
  onUploaded: (response: unknown) => void;
  /** Notifies the host when an upload starts/finishes (e.g. to block modal dismissal). */
  onBusyChange?: (busy: boolean) => void;
}

/** A batch bigger than this goes in pieces (when the endpoint takes them): well
 *  under the 100 MB a Cloudflare tunnel lets through in one request. */
const PIECES_ABOVE = 64 * 1024 * 1024;
/** Tries for one piece before giving up, waiting 1, 2, 4… seconds between. */
const PIECE_TRIES = 5;

interface XhrAnswer {
  status: number;
  text: string;
}

/** The upload was cancelled: no error to show. */
class Cancelled extends Error {}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function errorFromXhr(xhr: XhrAnswer | XMLHttpRequest): string {
  const text = "text" in xhr ? xhr.text : xhr.responseText;
  try {
    const payload = JSON.parse(text) as { error?: string };
    if (payload.error) return payload.error;
  } catch {
    /* non-JSON error body */
  }
  return i18n.t("upload.failedStatus", { status: xhr.status || "—" });
}

function parsed<T>(answer: XhrAnswer): T {
  try {
    return JSON.parse(answer.text) as T;
  } catch {
    return {} as T;
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// readEntries delivers results in batches (Chrome: 100 at a time) — drain until
// it comes back empty.
function readAllEntries(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const reader = dir.createReader();
    const all: FileSystemEntry[] = [];
    const next = () =>
      reader.readEntries((batch) => {
        if (batch.length === 0) resolve(all);
        else {
          all.push(...batch);
          next();
        }
      }, reject);
    next();
  });
}

function entryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

// Walk a dropped folder, collecting accepted files. Subfolder names join the
// filename so the upload is flat; hidden entries are skipped like in a scan.
// Collection stops just past `cap` — the caller turns that into a clear error.
async function collectFolderEntry(
  dir: FileSystemDirectoryEntry,
  parts: string[],
  acceptSet: Set<string>,
  cap: number,
  out: UploadItem[]
): Promise<void> {
  for (const child of await readAllEntries(dir)) {
    if (out.length > cap) return;
    if (child.name.startsWith(".")) continue;
    if (child.isFile) {
      if (!acceptSet.has(extensionOf(child.name))) continue;
      const file = await entryFile(child as FileSystemFileEntry);
      out.push({ file, name: [...parts, file.name].join(" - ") });
    } else if (child.isDirectory) {
      await collectFolderEntry(child as FileSystemDirectoryEntry, [...parts, child.name], acceptSet, cap, out);
    }
  }
}

export function FileUpload({
  endpoint,
  accept,
  maxBytes = null,
  multiple = false,
  folders = false,
  maxFiles = null,
  piecesEndpoint,
  fieldName = "file",
  hint,
  onUploaded,
  onBusyChange
}: FileUploadProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  /** Set by Cancel while a batch goes in pieces, between its requests. */
  const cancelledRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [activeName, setActiveName] = useState("");

  const acceptAttr = accept.map((ext) => `.${ext}`).join(",");
  const acceptLabel = accept.map((ext) => `.${ext}`).join(", ");
  const acceptSet = new Set(accept.map((ext) => ext.toLowerCase()));

  const setBusy = (value: boolean) => {
    setUploading(value);
    onBusyChange?.(value);
  };

  // One request with the CSRF header, as a promise; status 0 is a network failure.
  const send = (method: string, url: string, body: Document | XMLHttpRequestBodyInit | null, contentType: string | null, onProgress?: (loaded: number) => void) =>
    new Promise<XhrAnswer>((resolve, reject) => {
      if (cancelledRef.current) return reject(new Cancelled());
      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;
      xhr.open(method, url);
      xhr.withCredentials = true;
      const token = csrfToken();
      if (token) xhr.setRequestHeader("X-CSRF-Token", token);
      if (contentType) xhr.setRequestHeader("Content-Type", contentType);
      if (onProgress) xhr.upload.onprogress = (event) => onProgress(event.loaded);
      xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
      xhr.onerror = () => resolve({ status: 0, text: "" });
      xhr.onabort = () => reject(new Cancelled());
      xhr.send(body);
    });

  // A batch too big for one request: each file in pieces, then the batch filed.
  const uploadInPieces = async (items: UploadItem[], url: string, opener: string) => {
    const total = items.reduce((sum, item) => sum + item.file.size, 0);
    let done = 0;
    const ids: string[] = [];
    for (const item of items) {
      const opened = await send("POST", opener, JSON.stringify({ name: item.name, size: item.file.size }), "application/json");
      if (opened.status !== 201) throw new Error(opened.status ? errorFromXhr(opened) : t("upload.networkError"));
      const { id, pieceBytes } = parsed<{ id: string; pieceBytes: number }>(opened);
      let offset = 0;
      let tries = 0;
      while (offset < item.file.size) {
        const end = Math.min(offset + pieceBytes, item.file.size);
        const at = offset;
        const answer = await send(
          "PUT",
          `${opener}/${encodeURIComponent(id)}?offset=${at}`,
          item.file.slice(at, end),
          "application/octet-stream",
          (loaded) => setProgress(Math.min(99, Math.round(((done + at + loaded) / total) * 100)))
        );
        const held = parsed<{ received?: number }>(answer).received;
        if (answer.status === 200 || (answer.status === 409 && typeof held === "number")) {
          // Taken; or the server holds more (or less) than we thought — go on from there.
          offset = held ?? end;
          tries = 0;
        } else if (answer.status === 0 && ++tries < PIECE_TRIES) {
          await wait(1000 * 2 ** (tries - 1));
        } else {
          throw new Error(answer.status ? errorFromXhr(answer) : t("upload.networkError"));
        }
      }
      done += item.file.size;
      ids.push(id);
    }
    setProgress(100);
    return send("POST", url, JSON.stringify({ pieces: ids }), "application/json");
  };

  const upload = (items: UploadItem[], folderName: string | null) => {
    const url = typeof endpoint === "function"
      ? endpoint({ fileNames: items.map((item) => item.name), folderName })
      : endpoint;
    setError("");
    setActiveName(items.length === 1
      ? items[0].name
      : t("upload.batchSummary", { count: items.length, size: formatBytes(items.reduce((total, item) => total + item.file.size, 0)) }));
    setProgress(0);
    cancelledRef.current = false;

    if (piecesEndpoint && items.reduce((sum, item) => sum + item.file.size, 0) > PIECES_ABOVE) {
      setBusy(true);
      void uploadInPieces(items, url, piecesEndpoint)
        .then((answer) => {
          if (answer.status >= 200 && answer.status < 300) onUploaded(parsed<unknown>(answer));
          else setError(answer.status ? errorFromXhr(answer) : t("upload.networkError"));
        })
        .catch((err: unknown) => {
          if (!(err instanceof Cancelled)) setError(err instanceof Error ? err.message : t("upload.networkError"));
        })
        .finally(() => {
          xhrRef.current = null;
          setBusy(false);
        });
      return;
    }

    const form = new FormData();
    for (const item of items) {
      form.append(fieldName, item.file, item.name);
    }

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("POST", url);
    xhr.withCredentials = true;
    const token = csrfToken();
    if (token) xhr.setRequestHeader("X-CSRF-Token", token);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) setProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      xhrRef.current = null;
      setBusy(false);
      if (xhr.status >= 200 && xhr.status < 300) {
        let payload: unknown = {};
        try {
          payload = JSON.parse(xhr.responseText);
        } catch {
          /* tolerate an empty body */
        }
        onUploaded(payload);
      } else {
        setError(errorFromXhr(xhr));
      }
    };
    xhr.onerror = () => {
      xhrRef.current = null;
      setBusy(false);
      setError(t("upload.networkError"));
    };
    xhr.onabort = () => {
      xhrRef.current = null;
      setBusy(false);
    };

    setBusy(true);
    xhr.send(form);
  };

  const tooMany = () => t("upload.tooMany", { count: maxFiles ?? 0 });

  // Explicitly picked files: an unsupported pick is the user's mistake — fail loudly.
  const beginFiles = (picked: File[]) => {
    const files = multiple ? picked : picked.slice(0, 1);
    for (const file of files) {
      const problem = !acceptSet.has(extensionOf(file.name))
        ? t("upload.wrongType", { types: acceptLabel })
        : file.size === 0
          ? t("upload.emptyFile")
          : maxBytes != null && file.size > maxBytes
            ? t("upload.tooLarge", { limit: formatBytes(maxBytes) })
            : "";
      if (problem) {
        setError(files.length > 1 ? `${file.name}: ${problem}` : problem);
        return;
      }
    }
    if (maxFiles != null && files.length > maxFiles) {
      setError(tooMany());
      return;
    }
    if (files.length > 0) upload(files.map((file) => ({ file, name: file.name })), null);
  };

  // A folder source: keep only accepted, non-empty files (covers/nfo are skipped
  // silently, like a library scan) and upload them in name order.
  const beginFolder = (items: UploadItem[], folderName: string | null) => {
    const usable = items
      .filter((item) => acceptSet.has(extensionOf(item.name)) && item.file.size > 0)
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }));
    if (usable.length === 0) {
      setError(t("upload.noneInFolder", { types: acceptLabel }));
      return;
    }
    if (maxFiles != null && usable.length > maxFiles) {
      setError(tooMany());
      return;
    }
    const oversize = maxBytes != null ? usable.find((item) => item.file.size > maxBytes) : undefined;
    if (oversize) {
      setError(t("upload.oversize", { name: oversize.name, limit: formatBytes(maxBytes!) }));
      return;
    }
    upload(usable, folderName);
  };

  // Folder picked via the webkitdirectory input: relative paths come on each file.
  const beginFolderPick = (files: File[]) => {
    setError("");
    let folderName: string | null = null;
    const items = files
      .filter((file) => !file.name.startsWith("."))
      .map((file) => {
        const parts = (file.webkitRelativePath || file.name).split("/");
        if (parts.length > 1) folderName = folderName ?? parts[0];
        return { file, name: parts.length > 2 ? parts.slice(1).join(" - ") : file.name };
      });
    beginFolder(items, folderName);
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (uploading) return;
    const transfer = event.dataTransfer;
    // Entries must be grabbed synchronously — the DataTransfer is gone after an await.
    const dropped = folders
      ? Array.from(transfer.items).map((item) => ({ entry: item.webkitGetAsEntry?.() ?? null, file: item.getAsFile() }))
      : [];
    if (!dropped.some((item) => item.entry?.isDirectory)) {
      beginFiles(Array.from(transfer.files ?? []));
      return;
    }
    setError("");
    void (async () => {
      try {
        const items: UploadItem[] = [];
        let folderName: string | null = null;
        const cap = maxFiles ?? 1000;
        for (const { entry, file } of dropped) {
          if (entry?.isDirectory) {
            folderName = folderName ?? entry.name;
            await collectFolderEntry(entry as FileSystemDirectoryEntry, [], acceptSet, cap, items);
          } else if (file) {
            items.push({ file, name: file.name });
          }
        }
        beginFolder(items, folderName);
      } catch {
        setError(t("upload.folderReadError"));
      }
    })();
  };

  return (
    <div className="file-upload">
      {uploading ? (
        <div className="file-upload-active">
          <div className="file-upload-row">
            <span className="file-upload-name">{activeName}</span>
            <span className="file-upload-pct">{progress}%</span>
          </div>
          <div className="file-upload-track" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="file-upload-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="file-upload-actions">
            <Button variant="text" onClick={() => { cancelledRef.current = true; xhrRef.current?.abort(); }}>{t("upload.cancel")}</Button>
          </div>
        </div>
      ) : (
        <div
          className={`file-dropzone${dragging ? " dragging" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <input
            ref={inputRef}
            type="file"
            accept={acceptAttr}
            multiple={multiple}
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = ""; // allow re-picking the same file
              if (files.length > 0) beginFiles(files);
            }}
          />
          {folders && (
            <input
              // webkitdirectory isn't in React's typed props — set it on the node.
              ref={(element) => {
                folderInputRef.current = element;
                element?.setAttribute("webkitdirectory", "");
              }}
              type="file"
              hidden
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length > 0) beginFolderPick(files);
              }}
            />
          )}
          <span className="file-dropzone-icon" aria-hidden="true">
            <UploadCloud size={30} />
          </span>
          <p className="file-dropzone-title">
            {folders ? t("upload.dragFilesOrFolder") : multiple ? t("upload.dragFiles") : t("upload.dragFile")}
          </p>
          <div className="file-dropzone-buttons">
            <Button variant="secondary" compact onClick={() => inputRef.current?.click()}>
              <FileUp size={16} /> {multiple ? t("upload.chooseFiles") : t("upload.chooseFile")}
            </Button>
            {folders && (
              <Button variant="secondary" compact onClick={() => folderInputRef.current?.click()}>
                <FolderUp size={16} /> {t("upload.chooseFolder")}
              </Button>
            )}
          </div>
          <p className="file-dropzone-hint muted">{hint ?? t("upload.accepted", { types: acceptLabel })}</p>
        </div>
      )}
      {error && <MessageBox tone="error" title={t("upload.failedTitle")}>{error}</MessageBox>}
    </div>
  );
}
