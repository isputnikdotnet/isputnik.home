// Administrative health only. Do not reuse the owner's activity response here:
// counts, transfer sizes, filenames and file-level errors stay private.
import { db } from "../../../../db.js";
import { personalLibrariesForAdmin } from "../personal/service.js";
import { sizeLimitBytes } from "../personal/settings.js";
import { listAllPhones } from "./devices.js";
import { isPhoneSyncOn, syncNetworkOf } from "./networks.js";
import { phoneStatuses } from "./status.js";

export function backupHealth() {
  const users = db.prepare("SELECT id, display_name AS name, is_active AS active FROM users WHERE deleted_at IS NULL ORDER BY display_name COLLATE NOCASE, id")
    .all() as { id: string; name: string; active: number }[];
  const libraries = new Map(personalLibrariesForAdmin().filter((library) => !library.orphanedAt).map((library) => [library.ownerId, library]));
  // A stale token belonging to an earlier owner/library cannot describe the
  // current owner's backup, even if a handover did not revoke it yet.
  const phones = listAllPhones().filter((phone) => phone.library_id === libraries.get(phone.user_id)?.id);
  const statuses = phoneStatuses(phones, true);
  const successes = new Map((db.prepare(`SELECT a.device_id, a.last_success_at FROM photo_sync_activity_devices a
    JOIN api_tokens t ON t.id = a.device_id AND t.user_id = a.user_id AND t.library_id = a.library_id
    JOIN libraries l ON l.id = a.library_id AND l.personal_user_id = a.user_id
    WHERE t.revoked_at IS NULL AND t.scope = 'photo-sync' AND l.personal_orphaned_at IS NULL`).all() as { device_id: string; last_success_at: string | null }[])
    .map((row) => [row.device_id, row.last_success_at]));
  const enabled = isPhoneSyncOn();
  const limitBytes = sizeLimitBytes();
  const latest = (values: (string | null)[]) => values.reduce<string | null>((a, b) => b && (!a || b > a) ? b : a, null);
  return {
    enabled, updatedAt: new Date().toISOString(),
    members: users.map((user) => {
      const library = libraries.get(user.id);
      const nearLimit = Boolean(library && limitBytes != null && library.sizeBytes >= limitBytes * .9);
      const memberPhones = phones.filter((phone) => phone.user_id === user.id).map((phone) => {
        const status = statuses.get(phone.id);
        const network = syncNetworkOf(phone.last_ip);
        return {
          id: phone.id, label: phone.label, lastContact: phone.last_seen_at,
          lastSuccessful: successes.get(phone.id) ?? null,
          network: network ? network.label ?? network.cidr : null,
          stale: status?.stale ?? false,
          problem: status?.problem ?? null
        };
      });
      const lastSuccessful = latest(memberPhones.map((phone) => phone.lastSuccessful));
      const state = !user.active ? "disabled" : !library ? "no_library" : !enabled ? "off"
        : nearLimit || memberPhones.some((phone) => phone.stale || phone.problem?.current) ? "attention" : memberPhones.length === 0 ? "no_phones"
        : !lastSuccessful ? "waiting" : "ok";
      return {
        id: user.id, name: user.name, state,
        library: library ? { usedBytes: library.sizeBytes, limitBytes, nearLimit } : null,
        lastContact: latest(memberPhones.map((phone) => phone.lastContact)), lastSuccessful,
        phones: memberPhones
      };
    })
  };
}
