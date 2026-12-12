// What the shared library layer may ask of documents — registered into the
// media-type registry from documentPlugin. See library/shared/media-types.ts.
//
// Scanning only. A document library takes no part in scan rules, the Recycle
// Bin's item-by-item restore or storage moves until a phase asks for them.
import { registerMediaType } from "../shared/media-types.js";
import { enqueueLibraryScans } from "../shared/scan-lock.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "./scanner.js";
import { enqueueDocumentTextScans } from "./text/scanner.js";
import { runDocumentLifecycle } from "./lifecycle.js";
import { sendDisposalNotices, sendExpiryReminders } from "./reminders.js";
import { purgeExpiredBin } from "./bin.js";
import { runRetention } from "./retention.js";
import { documentsLocked } from "./sealed/library.js";
import { checkPendingDocuments, sensitiveCheckOn } from "./sensitive.js";

export function registerDocumentMediaType(): void {
  registerMediaType({
    type: "document",
    enqueueScan: (libraryId) => enqueueDocumentScan(libraryId),
    processQueue: processDocumentScanQueue,
    scheduledJobs: [
      {
        key: "scan_document_libraries",
        label: "Scan document libraries",
        description: "Look for new, changed, or removed files in every document library and update the list.",
        category: "documents",
        defaultEnabled: true,
        defaultFrequency: "daily",
        defaultTime: "03:00",
        randomizeDefaultTime: true,
        run: () => enqueueLibraryScans("document", "document", enqueueDocumentScan)
      },
      {
        // A scan queues this itself for what it found; the nightly run picks up
        // what was left when the engine was away, and a new model's rereading.
        key: "read_document_text",
        label: "Read document text",
        description: "Read the text of documents that have not been read yet, so they can be found by what they say.",
        category: "documents",
        defaultEnabled: true,
        defaultFrequency: "daily",
        defaultTime: "05:45",
        run: () => {
          const queued = enqueueDocumentTextScans().length;
          return queued > 0 ? `Queued reading for ${queued} librar${queued === 1 ? "y" : "ies"}.` : "Every document has been read.";
        }
      },
      {
        // docs/sensitive-info-plan.md, P1. Each document is checked as its text is
        // read; this covers what was there before, and a newer detector.
        key: "check_document_sensitive",
        label: "Check documents for sensitive papers",
        description: "Look at documents not yet checked for what kind of paper they are — a passport, a bank card, bank details, tax or social numbers, a medical paper, passwords — so those kept in a Standard library can be offered a move to an encrypted one. Only the kind is recorded, never what was found on it. Waits while documents are locked.",
        category: "documents",
        defaultEnabled: true,
        defaultFrequency: "weekly",
        defaultTime: "06:15",
        run: () => {
          if (!sensitiveCheckOn()) return "The check for sensitive papers is off (Applications › Documents › Overview).";
          if (documentsLocked()) return "Documents are locked; nothing was checked.";
          const { checked, flagged } = checkPendingDocuments();
          if (checked === 0) return "Every document has been checked.";
          return `Checked ${checked} document${checked === 1 ? "" : "s"}; ${flagged} look${flagged === 1 ? "s" : ""} like a sensitive paper.`;
        }
      },
      {
        // docs/documents-plan.md, "Document lifecycle". In L1 it only archives what
        // has expired and was set to archive by itself; it never deletes. Locked,
        // it does nothing, and runs again at the next unlock (index.ts).
        key: "document_lifecycle",
        label: "Document lifecycle",
        description: "Archive documents that have expired and were set to be archived when they do, move documents whose retention rule has come due to the recycle bin (only with automatic deletion on), empty what has outlived its time there, and email reminders about expiring documents, and notice of documents a retention rule will delete within two weeks, if Notifications says to. Waits while documents are locked.",
        category: "documents",
        defaultEnabled: true,
        defaultFrequency: "daily",
        defaultTime: "00:30",
        run: () => {
          const result = runDocumentLifecycle();
          if (result.locked) return "Documents are locked; this runs again when they are unlocked.";
          const retained = runRetention();
          const purged = purgeExpiredBin();
          const emails = sendExpiryReminders() + sendDisposalNotices();
          const archived = result.archived > 0 ? `Archived ${result.archived} expired document${result.archived === 1 ? "" : "s"}.` : "Nothing to archive.";
          return [
            archived,
            retained.binned > 0 ? `Moved ${retained.binned} document${retained.binned === 1 ? "" : "s"} to the recycle bin by their retention rules.` : null,
            purged > 0 ? `Deleted ${purged} document${purged === 1 ? "" : "s"} whose time in the recycle bin ran out.` : null,
            emails > 0 ? `Sent ${emails} reminder email${emails === 1 ? "" : "s"}.` : null
          ].filter(Boolean).join(" ");
        }
      }
    ]
  });
}
