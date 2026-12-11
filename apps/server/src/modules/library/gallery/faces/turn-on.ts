// Turning face recognition on for one gallery library — the one path for it, shared by
// the admin's per-library switch (people-routes.ts) and an owner's switch on their
// personal library (personal/faces.ts; docs/personal-faces-plan.md, decision 2).
import { faceDetector } from "./detector.js";
import { setFaceRecognitionEnabledForLibrary } from "./settings.js";
import { enqueueFaceScanBatches, processFaceScanQueue } from "./scanner.js";

/** Switch recognition on and queue the first scan of the library's photos. Throws
 *  NoDetectorError when nothing can find faces (no isputnik.faces container paired):
 *  said at the switch, where faces are expected to start appearing, not as a failed
 *  job on the Tasks page. */
export async function turnOnFaceRecognition(libraryId: string, userId: string): Promise<void> {
  await faceDetector().ensure();
  setFaceRecognitionEnabledForLibrary(libraryId, true, userId);
  // Pre-queued as numbered batches so the Tasks page shows the whole backlog.
  enqueueFaceScanBatches(libraryId);
  void processFaceScanQueue();
}
