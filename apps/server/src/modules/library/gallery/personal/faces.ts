// Face recognition in personal libraries (docs/personal-faces-plan.md, F1).
//
// Two switches, both off by default (decision 2): the admin allows it for every personal
// library (`faces` in the personal-library settings), then each owner turns it on for
// their own. The owner's switch IS the library's ordinary face setting
// (faces/settings.ts), so the scanner, the queue and the grouping need nothing of their
// own. Turning it off — the owner's switch, or the admin withdrawing "allow" — clears
// what the scan found; hand tags stay (decision 3).
import { logActivity } from "../../../../db.js";
import { clearLibraryFaceData } from "../faces/clear.js";
import { faceRecognitionEnabledForLibrary, personalLibrariesWithFacesOn, setFaceRecognitionEnabledForLibrary } from "../faces/settings.js";
import { turnOnFaceRecognition } from "../faces/turn-on.js";
import { personalLibraryIdOf } from "./personal-libraries.js";
import { personalFacesAllowed } from "./settings.js";
import { PersonalLibraryError } from "./service.js";

export interface MyLibraryFaces {
  /** The admin allows face recognition in personal libraries. */
  allowed: boolean;
  /** It is on for this library. */
  enabled: boolean;
}

export function myLibraryFaces(libraryId: string): MyLibraryFaces {
  return { allowed: personalFacesAllowed(), enabled: faceRecognitionEnabledForLibrary(libraryId) };
}

/** The owner switches face recognition for their own live personal library. On needs
 *  the admin's allow; off clears what the scan found. Throws PersonalLibraryError, or
 *  NoDetectorError when nothing can find faces. */
export async function setMyLibraryFaces(userId: string, enabled: boolean, ip: string): Promise<MyLibraryFaces & { removed: number }> {
  const libraryId = personalLibraryIdOf(userId);
  if (!libraryId) throw new PersonalLibraryError("You have no personal library.", 404, "no_library");
  let removed = 0;
  if (enabled) {
    if (!personalFacesAllowed()) {
      throw new PersonalLibraryError("An administrator has not allowed face recognition in personal libraries.", 403, "faces_not_allowed");
    }
    await turnOnFaceRecognition(libraryId, userId);
  } else {
    setFaceRecognitionEnabledForLibrary(libraryId, false, userId);
    removed = (await clearLibraryFaceData(libraryId, { keepHandTags: true })).faces;
  }
  logActivity({
    event: "library.gallery.faces.settings",
    actorUserId: userId,
    targetType: "library",
    targetId: libraryId,
    // Never a name or a count of what is inside: only that it was switched.
    detail: `Face recognition ${enabled ? "turned on" : "turned off"} for their personal library.`,
    ipAddress: ip
  });
  return { ...myLibraryFaces(libraryId), removed };
}

/** The admin withdrew "allow": every personal library that had faces on is switched
 *  off and cleared. Returns how many libraries. */
export async function withdrawPersonalFaces(adminId: string): Promise<number> {
  const ids = personalLibrariesWithFacesOn();
  for (const id of ids) {
    setFaceRecognitionEnabledForLibrary(id, false, adminId);
    await clearLibraryFaceData(id, { keepHandTags: true });
  }
  return ids.length;
}
