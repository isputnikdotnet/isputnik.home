// Documents, as the server sends them (modules/library/document/routes.ts).

export const DOCUMENTS_HREF = "/documents";
export const TO_FILE_HREF = "/documents/to-file";
export const documentHref = (id: string): string => `/documents/${encodeURIComponent(id)}`;

export type DocumentSort = "recent" | "date" | "title" | "size";

export type DocumentFilters = Record<"categories" | "tags" | "libraries" | "years" | "formats", string[]>;

/** A kind of paper a document can be filed under: one per document. */
export interface DocumentCategory {
  id: string;
  name: string;
}

export interface DocumentItem {
  id: string;
  libraryId: string;
  libraryName: string;
  title: string;
  fileName: string;
  /** The folder inside the library, "" for its top. */
  folder: string;
  format: "pdf" | "jpeg" | "png" | "tiff" | "heic";
  /** A page image rather than a PDF. */
  image: boolean;
  sizeBytes: number;
  pageCount: number | null;
  /** The date on the paper (YYYY-MM-DD), when someone has entered it. */
  documentDate: string | null;
  /** Kept encrypted on disk, in a library the app stores itself. */
  encrypted?: boolean;
  /** What kind of paper it is, from the managed list; null for none. */
  category: DocumentCategory | null;
  /** Its free-form tags, alphabetical. */
  tags: string[];
  source: "scan" | "upload" | "drop";
  addedAt: string;
  fileUrl: string;
  /** A picture made from a file a browser cannot show (a HEIC photo); else null. */
  previewUrl: string | null;
  /** A picture of the first page, once the document has been read. */
  coverUrl: string | null;
  /** Where a search found its words in the text; the match sits between ‹ and ›. */
  match: { page: number; snippet: string } | null;
}

/** What a document says, page by page (GET …/text). */
export interface DocumentText {
  /** "waiting": not read yet. "failed": the reader could not open it. */
  state: "read" | "waiting" | "failed";
  pages: { page: number; source: "layer" | "ocr"; text: string }[];
}

export interface DocumentDetail extends DocumentItem {
  canEdit: boolean;
  canDownload: boolean;
  /** May take it out of its library, to move it to another. */
  canMove?: boolean;
  /** May delete it, file and all. */
  canDelete?: boolean;
}

export interface DocumentCatalog {
  documents: DocumentItem[];
  total: number;
  /** Encrypted libraries are waiting for the passphrase and are not in this list. */
  locked?: boolean;
  facets: {
    libraries: { id: string; name: string; count: number }[];
    formats: { id: string; count: number }[];
    years: { id: string; count: number }[];
    /** Every category in the list's order; id "none" last when any document has none. */
    categories: { id: string; name: string; count: number }[];
    tags: { name: string; count: number }[];
  };
}

/** A document library as the Documents page needs it: can this person add to it. */
export interface DocumentLibrary {
  id: string;
  name: string;
  canUpload: boolean;
  uploadExtensions: string[];
  maxUploadMB: number | null;
  /** Kept encrypted by the app; `locked` while documents wait for the passphrase. */
  encrypted?: boolean;
  locked?: boolean;
}

/** A paper waiting in the household's "To file" tray. */
export interface TrayItem {
  id: string;
  fileName: string;
  /** The folder inside the tray, "" for its top. */
  folder: string;
  sizeBytes: number;
  arrivedAt: string;
  /** Null when the file is not what its name says: discard only. */
  format: string | null;
  image: boolean;
  fileUrl: string;
  /** A picture made from a kind a browser cannot show (HEIC); null otherwise. */
  previewUrl: string | null;
}

export interface DocumentTray {
  /** False for anyone the tray is not for, and when no folder is set. */
  available: boolean;
  items: TrayItem[];
  /** The libraries this person may file into. */
  libraries: { id: string; name: string }[];
  /** There are more waiting than were listed. */
  more: boolean;
}

/** What a browser can show in the page; the rest is offered as a download. */
export const canPreview = (format: DocumentItem["format"]): boolean => format === "pdf" || format === "jpeg" || format === "png";
