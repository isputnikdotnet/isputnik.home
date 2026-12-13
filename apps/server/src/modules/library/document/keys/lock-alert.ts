// "Documents are locked" as an admin alert (docs/admin-alerts-plan.md): while
// encryption is set up and nobody has unlocked, all of Documents is closed to
// everyone, ordinary libraries included, so an administrator should hear of it.
//
//   after a restart                 warning: nobody can open Documents until an
//                                   administrator types the passphrase
//   the remembered key is missing   warning: the server was set to unlock itself
//                                   and could not
//   locked on purpose               info: an administrator pressed Lock, named
//
// Raised by the health sweep (and at once by the Lock button), cleared the
// moment someone unlocks. A server shutting down also locks: that raises
// nothing, since the sweep is what notices a lock it did not see happen.
import { clearAlert, raiseAlert } from "../../../../core/alerts.js";
import { documentsLocked, encryptionStatus, onDocumentsUnlock } from "./lock.js";

const KEY = "documents";

/** Who locked on purpose, until the next unlock; null after a restart. */
let lockedBy: string | null = null;

/** The Lock button: an info alert naming who, now. */
export function noteDocumentsLockedBy(name: string): void {
  lockedBy = name;
  raiseAlert("documentsLocked", KEY, { level: "info", params: { reason: "byAdmin", by: name } });
}

/** From the health sweep: raise or clear by what the lock says now. */
export function sweepDocumentsLockAlert(): void {
  if (!documentsLocked()) {
    lockedBy = null;
    clearAlert("documentsLocked", KEY);
    return;
  }
  if (lockedBy) {
    raiseAlert("documentsLocked", KEY, { level: "info", params: { reason: "byAdmin", by: lockedBy }, count: 0 });
    return;
  }
  const remembered = encryptionStatus().mode === "remembered";
  raiseAlert("documentsLocked", KEY, { level: "warning", params: { reason: remembered ? "rememberedKeyMissing" : "restart" }, count: 0 });
}

/** Cleared the moment someone unlocks, not at the next sweep. */
export function watchDocumentsUnlock(): () => void {
  return onDocumentsUnlock(() => {
    lockedBy = null;
    clearAlert("documentsLocked", KEY);
  });
}

/** Tests: back to a fresh process. */
export function forgetDocumentsLockAlert(): void {
  lockedBy = null;
}
