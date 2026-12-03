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
import { sendExpiryReminders } from "./reminders.js";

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
        // docs/documents-plan.md, "Document lifecycle". In L1 it only archives what
        // has expired and was set to archive by itself; it never deletes. Locked,
        // it does nothing, and runs again at the next unlock (index.ts).
        key: "document_lifecycle",
        label: "Document lifecycle",
        description: "Archive documents that have expired and were set to be archived when they do, and email reminders about expiring documents if Notifications says to. Nothing is ever deleted. Waits while documents are locked.",
        category: "documents",
        defaultEnabled: true,
        defaultFrequency: "daily",
        defaultTime: "00:30",
        run: () => {
          const result = runDocumentLifecycle();
          if (result.locked) return "Documents are locked; this runs again when they are unlocked.";
          const emails = sendExpiryReminders();
          const archived = result.archived > 0 ? `Archived ${result.archived} expired document${result.archived === 1 ? "" : "s"}.` : "Nothing to archive.";
          return emails > 0 ? `${archived} Sent ${emails} reminder email${emails === 1 ? "" : "s"}.` : archived;
        }
      }
    ]
  });
}
