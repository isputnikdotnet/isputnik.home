import type { RetentionPlan } from "./retention";
// Documents, as the server sends them (modules/library/document/routes.ts).

export const DOCUMENTS_HREF = "/documents";
export const TO_FILE_HREF = "/documents/to-file";
export const BIN_HREF = "/documents/bin";
export const DUPLICATES_HREF = "/documents/duplicates";
export const trayPaperHref = (id: string): string => `${TO_FILE_HREF}/${encodeURIComponent(id)}`;
export const documentHref = (id: string): string => `/documents/${encodeURIComponent(id)}`;

export type DocumentSort = "recent" | "date" | "title" | "size" | "expires";

export type DocumentFilters = Record<"status" | "sensitive" | "duplicates" | "categories" | "tags" | "correspondents" | "libraries" | "years" | "formats", string[]>;

/** What kind of sensitive paper a document looks like (docs/sensitive-info-plan.md). */
export type SensitiveKind = "identity" | "payment_card" | "bank" | "tax_social" | "medical" | "secret";
export const SENSITIVE_KINDS: SensitiveKind[] = ["identity", "payment_card", "bank", "tax_social", "medical", "secret"];
/** Which paper it is, when its title named it (detector v4). */
export type SensitivePaper = "passport" | "id_card" | "driver_license" | "birth_certificate" | "ssn_card" | "w2" | "form_1099" | "tax_return" | "income_statement" | "snils" | "inn_certificate";
export const SENSITIVE_PAPERS: SensitivePaper[] = ["passport", "id_card", "driver_license", "birth_certificate", "ssn_card", "w2", "form_1099", "tax_return", "income_statement", "snils", "inn_certificate"];
/** checked: a number whose check digits agree; likely: words alone. */
export interface SensitiveFinding { kind: SensitiveKind; confidence: "checked" | "likely"; paper?: SensitivePaper }

/** Where a document is in its life (docs/documents-plan.md, "Document lifecycle"). */
export type DocumentStatus = "active" | "expiring" | "expired" | "archived" | "scheduled";

/** A kind of paper a document can be filed under: one per document. */
export interface DocumentCategory {
  id: string;
  name: string;
  /** Its icon's key (audiobooks/categoryIcons); null: a folder. */
  icon?: string | null;
}

export interface DocumentItem {
  id: string;
  libraryId: string;
  libraryName: string;
  title: string;
  fileName: string;
  /** The folder inside the library, "" for its top. */
  folder: string;
  format: "pdf" | "jpeg" | "png" | "tiff" | "heic" | "text";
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
  /** Who it is from or to, by name; null when nobody has said. */
  correspondent: string | null;
  /** The date it stops being valid (YYYY-MM-DD); null for never. */
  expiresOn: string | null;
  /** Archive it by itself once that date has passed. */
  autoArchive: boolean;
  /** Archived: out of the everyday views, still in its library. */
  archivedAt: string | null;
  /** Who archived it; null when the app did, or the person is gone. */
  archivedBy: string | null;
  /** Archived by the app when it expired, not by a person. */
  archivedAutomatically?: boolean;
  source: "scan" | "upload" | "drop";
  addedAt: string;
  fileUrl: string;
  /** A picture made from a file a browser cannot show (a HEIC photo); else null. */
  previewUrl: string | null;
  /** A picture of the first page, once the document has been read. */
  coverUrl: string | null;
  /** Where a search found its words in the text; the match sits between ‹ and ›. */
  match: { page: number; snippet: string } | null;
  /** What kind of sensitive paper it looks like, surest first; [] for none or
   *  when someone said it is not. The kind only, never what was found. */
  sensitive?: SensitiveFinding[];
}

/** What a document says, page by page (GET …/text). */
export interface DocumentText {
  /** "waiting": not read yet. "failed": the reader could not open it. */
  state: "read" | "waiting" | "failed";
  pages: { page: number; source: "layer" | "ocr"; text: string }[];
}

export interface DocumentDetail extends DocumentItem {
  /** A person's free-text note; "" for none. */
  note: string;
  /** Whether the text reader has read it (see DocumentText). */
  textState: DocumentText["state"];
  /** Details the app filled in from the text and no one has saved since. */
  autoFilled?: FilingField[];
  canEdit: boolean;
  canDownload: boolean;
  /** May say "Not sensitive" (whoever may edit it). */
  canDismissSensitive?: boolean;
  /** May keep a copy on this device (a download; the feature on). */
  canKeepOffline?: boolean;
  /** May take it out of its library, to move it to another. */
  canMove?: boolean;
  /** May delete it, file and all. */
  canDelete?: boolean;
  /** May see who opened it (administrators). */
  canSeeHistory?: boolean;
  /** Protected from deletion, by hand or by a rule. */
  protected?: boolean;
  /** May protect it, or take the protection off (whoever may delete). */
  canProtect?: boolean;
  /** What it is kept by, and when a rule sends it to the bin (L3). */
  retention?: RetentionPlan;
  /** The email reminder set on it; sent only to whoever may edit it, else null. */
  reminder?: { leadDays: number; onDay: boolean; recipients: ReminderRecipient[] } | null;
  /** Whether a reminder would go out: "noMail" without a relay, "off" when the
   *  server's switch is off. Null for someone who may not edit it. */
  reminderDelivery?: ReminderDelivery | null;
  /** The same paper kept elsewhere too, of what this person can open. */
  copies?: { id: string; title: string; libraryName: string; level: DuplicateLevel }[];
}

/** How sure a pair of copies is (docs/duplicate-documents-plan.md). */
export type DuplicateLevel = "file" | "text" | "maybe";

/** A paper in a group of possible duplicates, as the side-by-side view shows it. */
export interface DuplicateDocument extends DocumentItem {
  note: string;
  /** Named by a person, not by its file name. */
  named: boolean;
  reminder: { leadDays: number; people: number } | null;
  protected: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export interface DuplicateGroup {
  level: DuplicateLevel;
  documents: DuplicateDocument[];
  pairs: { a: string; b: string; level: DuplicateLevel }[];
}

/** What the copy that goes gives the one kept. */
export interface DuplicateCarried {
  tags: string[];
  category: boolean;
  correspondent: boolean;
  date: boolean;
  expiry: boolean;
  note: boolean;
  reminder: boolean;
  title: boolean;
  notSensitive: boolean;
}

export interface DuplicatePreview {
  others: { id: string; carried: DuplicateCarried; conflicts: { date: [string, string] | null; expiry: [string, string] | null }; protected: boolean }[];
}

export interface ReminderRecipient { type: "user" | "group"; id: string; name: string }
export type ReminderDelivery = "ok" | "noMail" | "off";

/** A document waiting in the recycle bin (GET …/documents/bin). */
export interface BinEntry {
  id: string;
  title: string;
  fileName: string;
  libraryId: string;
  libraryName: string;
  binnedAt: string;
  /** Who deleted it; null when a retention rule did, or the person is gone. */
  binnedBy: string | null;
  /** When it is deleted for good. */
  purgeAfter: string;
  reason: "manual" | "retention";
}

/** What has happened to one document (GET …/history), newest first. */
export interface DocumentHistory {
  events: { event: string; at: string; who: string | null; outside: boolean; automatic?: boolean }[];
  /** More happened than was sent. */
  more: boolean;
  addedAt: string;
  source: DocumentItem["source"];
}

export interface DocumentCatalog {
  documents: DocumentItem[];
  total: number;
  /** Encrypted libraries are waiting for the passphrase and are not in this list. */
  locked?: boolean;
  /** Opened from outside the home network: some of this person's libraries answer only at home. */
  outside?: boolean;
  /** Documents may be kept on a device (the feature is on). */
  keepOffline?: boolean;
  facets: {
    libraries: { id: string; name: string; count: number }[];
    formats: { id: string; count: number }[];
    years: { id: string; count: number }[];
    /** Every category in the list's order; id "none" last when any document has none. */
    categories: { id: string; name: string; count: number }[];
    tags: { name: string; count: number }[];
    correspondents: { name: string; count: number }[];
    /** How many are in each status; archived ones are counted only here. */
    status: { id: DocumentStatus; count: number }[];
    /** Papers that look sensitive and are not kept encrypted, by kind; only kinds with any. */
    sensitive?: { id: SensitiveKind; count: number }[];
    /** How many papers those are: one of two kinds counts once. */
    sensitiveTotal?: number;
    /** Papers found as kept twice: "any", when there are some. */
    duplicates?: { id: "any"; count: number }[];
  };
  /** Of what this person may open: how many expire within 60 days, and have expired. */
  due?: { expiring: number; expired: number };
  /** How many of this person's deletable documents wait in the recycle bin. */
  binned?: number;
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
  /** The same file, already filed in a library this person may open. */
  alreadyFiled?: { id: string; title: string; libraryName: string }[];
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

/** A detail the app may fill in from a document's text (D5). */
export type FilingField = "date" | "correspondent" | "category";

/** What a document's own words suggest (GET …/:id/suggestions). */
export interface DocumentSuggestions {
  dates: string[];
  correspondents: string[];
  /** Tags of the library named in its text: offered, never added by the app. */
  tags: string[];
  categoryId: string | null;
  autoFilled: FilingField[];
}
