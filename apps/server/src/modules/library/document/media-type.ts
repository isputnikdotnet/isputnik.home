// What the shared library layer may ask of documents — registered into the
// media-type registry from documentPlugin. See library/shared/media-types.ts.
//
// Scanning only. A document library takes no part in scan rules, the Recycle
// Bin's item-by-item restore or storage moves until a phase asks for them.
import { registerMediaType } from "../shared/media-types.js";
import { enqueueLibraryScans } from "../shared/scan-lock.js";
import { enqueueDocumentScan, processDocumentScanQueue } from "./scanner.js";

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
      }
    ]
  });
}
