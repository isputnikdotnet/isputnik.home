// Phone sync, phase 2 (docs/photo-sync-plan.md): the admin's phone-sync networks card
// (Security › Phone sync since phase 5, with every member's phones) and the member's Profile › My library ›
// Phones. The /dav endpoint itself is dav.ts (phase 3), built on authenticatePhone().
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { logActivity } from "../../../../db.js";
import { parseBody } from "../../../../core/shared.js";
import { hasForwardedHeader, isHomeRequest, isProxyTrustConfigured, listTrustedNetworks } from "../../../../core/security.js";
import { personalLibraryIdOf, personalLibraryOf } from "../personal/personal-libraries.js";
import { getPersonalSettings, personalParentFolder } from "../personal/settings.js";
import {
  addSyncNetwork, copyTrustedNetworks, getSavedSyncAddress, isPhoneSyncOn, listSyncNetworks, parseSyncAddress,
  phoneSyncAddress, removeSyncNetwork, saveSyncAddress, suggestedRangeOf, syncAddressOutsideNetworks, SyncNetworkError,
  syncNetworkOf
} from "./networks.js";
import { addPhone, listAllPhones, listPhones, MAX_PHONES, PhoneError, revokePhone, type Phone } from "./devices.js";
import { phoneStatuses, type PhoneStatus } from "./status.js";
import { librarySize, personalQuota } from "../personal/service.js";
import {
  linkableLibrariesFor, linkableLibrary, linksOfPhones, phonesForLibrary, PhoneLinkError, setLibraryPhones, setPhoneLinks, type PhoneLink
} from "./links.js";
import { activityPhones, backupActivity } from "./activity.js";
import { backupHealth } from "./health.js";

/** Where phones send to (dav.ts serves it). */
export const DAV_PATH = "/dav/";
/** A personal library this full (of its size limit) warns its owner before phones are refused. */
export const NEAR_LIMIT = 0.9;

/** How full a personal library is against the member's size limit; null with no limit. */
function usageOf(libraryId: string | null) {
  const quota = libraryId ? personalQuota(libraryId) : null;
  if (!quota) return null;
  return {
    usedBytes: quota.usedBytes,
    limitBytes: quota.limitBytes,
    nearLimit: quota.usedBytes >= quota.limitBytes * NEAR_LIMIT,
    atLimit: quota.usedBytes >= quota.limitBytes
  };
}

const networkSchema = z.object({
  cidr: z.string().trim().min(1).max(64),
  label: z.string().trim().max(60).optional()
});
const addressSchema = z.object({ address: z.string().trim().max(300).nullable() });
const phoneSchema = z.object({ label: z.string().trim().min(1).max(60) });
const linksSchema = z.object({ deviceIds: z.array(z.string().min(1).max(64)).max(500) });
const activityQuery = z.object({
  days: z.coerce.number().refine((days) => [7, 30, 90].includes(days)).default(30),
  phone: z.string().min(1).max(64).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  result: z.enum(["stored", "present", "failed", "suppressed"]).optional()
}).strict();

function sendError(reply: FastifyReply, err: unknown) {
  if (err instanceof SyncNetworkError || err instanceof PhoneError || err instanceof PhoneLinkError) {
    return reply.code(err.statusCode).send({ error: err.message, code: err.code });
  }
  throw err;
}

function adminView() {
  return {
    networks: listSyncNetworks().map((n) => ({ id: n.id, cidr: n.cidr, label: n.label, createdAt: n.created_at })),
    address: getSavedSyncAddress(),
    // A warning, never a block: the address is an IP outside every listed network.
    addressOutsideNetworks: syncAddressOutsideNetworks()
  };
}

/** For the setup wizard (Device Sync): where the admin is now — their address and its
 *  /24, offered as "your home network" — when the request provably comes from home
 *  (core/security.ts), and the trusted networks it may copy. Never a guess from away. */
function setupHints(request: FastifyRequest) {
  const seen = request.ip.replace(/^::ffff:/, "");
  // On the server itself (127.x, ::1) is no network a phone is on.
  const loopback = /^127\./.test(seen) || seen === "::1";
  const ip = isHomeRequest(request) && !loopback ? seen : null;
  const range = suggestedRangeOf(ip);
  return {
    here: ip && range ? { ip, range, listed: syncNetworkOf(ip) != null } : null,
    trusted: listTrustedNetworks().map((network) => ({ cidr: network.cidr, label: network.label })),
    proxy: proxyOf(request)
  };
}

/** How this page reached the server (owner, 2026-12-10): "untrusted" — through a
 *  proxy the server does not trust (no TRUST_PROXY), so a phone using a name that goes
 *  through it is refused, its own address unseen; "trusted" — through one it trusts;
 *  "none" — straight to the server. The setup warns from this; it never blocks. */
function proxyOf(request: FastifyRequest): "none" | "trusted" | "untrusted" {
  if (!hasForwardedHeader(request.headers)) return "none";
  return isProxyTrustConfigured() ? "trusted" : "untrusted";
}

/** Security › Phone sync: every member's phones on one page — whose, last contact, the
 *  address and phone-sync network it last came from, and its state: a device-level
 *  problem (the privacy line of phase 4 holds — never counts, files or file types),
 *  out of touch, or a library near its limit. A phone refused from an address no
 *  network holds carries the /24 to offer as the fix. */
function phonesOverview() {
  const phones = listAllPhones();
  const statuses = phoneStatuses(phones, true);
  const links = linksOfPhones(phones.map((phone) => phone.id));
  const usage = new Map<string, ReturnType<typeof usageOf>>();
  return phones.map((phone) => {
    const status = statuses.get(phone.id);
    const problem = status?.problem ?? null;
    if (phone.library_id && !usage.has(phone.library_id)) usage.set(phone.library_id, usageOf(phone.library_id));
    const libraryUsage = phone.library_id ? usage.get(phone.library_id) ?? null : null;
    const refusedFrom = problem?.current && problem.code === "not_listed" ? problem.detail : null;
    const network = syncNetworkOf(phone.last_ip);
    return {
      id: phone.id,
      label: phone.label,
      createdAt: phone.created_at,
      lastSeen: phone.last_seen_at,
      lastIp: phone.last_ip,
      network: network ? (network.label ?? network.cidr) : null,
      member: { id: phone.user_id, name: phone.user_name },
      problem,
      stale: status?.stale ?? false,
      nearLimit: libraryUsage?.nearLimit ?? false,
      atLimit: libraryUsage?.atLimit ?? false,
      // Phase 6: the libraries whose photos it doesn't send again.
      links: links.get(phone.id) ?? [],
      // Only while the address is still on no list (the fix may already be in).
      suggestedRange: refusedFrom && !syncNetworkOf(refusedFrom) ? suggestedRangeOf(refusedFrom) : null
    };
  });
}

function serializePhone(phone: Phone, status: PhoneStatus | undefined, links: PhoneLink[]) {
  return { id: phone.id, label: phone.label, createdAt: phone.created_at, lastSeen: phone.last_seen_at, lastIp: phone.last_ip, status: status ?? null, links };
}

/** The member's own phones, with how each one's backup is going. */
function ownPhones(userId: string) {
  const phones = listPhones(userId);
  const statuses = phoneStatuses(phones);
  // Only links that count: a library the member can't open is not named to them.
  const links = linksOfPhones(phones.map((phone) => phone.id));
  return phones.map((phone) => serializePhone(phone, statuses.get(phone.id), (links.get(phone.id) ?? []).filter((link) => link.counts)));
}

/** A member's page, for an admin: their personal library's size and their phones —
 *  name, added, last contact, and a problem only when it is about the phone or the
 *  server (not reached, disk full). Never counts of what was sent, never a file. */
function memberView(userId: string) {
  // Live or paused: the admin turns it on and off from here, so a paused one is shown.
  const own = personalLibraryOf(userId);
  const libraryId = own?.id ?? null;
  const phones = listPhones(userId);
  const statuses = phoneStatuses(phones, true);
  const links = linksOfPhones(phones.map((phone) => phone.id));
  const settings = getPersonalSettings();
  return {
    // Its size, and whether it is empty (an empty one can be replaced by an existing
    // library) — never how many photos are in it.
    library: own ? (() => { const size = librarySize(own.id); return { id: own.id, sizeBytes: size.bytes, empty: size.items === 0, paused: own.paused }; })() : null,
    // Why a new one can't be turned on yet: personal libraries aren't set up.
    cannotTurnOn: own ? null : !settings.enabled ? "off" : !personalParentFolder(settings) ? "no_folder" : null,
    usage: usageOf(libraryId),
    phones: phones.map((phone) => ({
      id: phone.id,
      label: phone.label,
      createdAt: phone.created_at,
      lastSeen: phone.last_seen_at,
      problem: statuses.get(phone.id)?.problem ?? null,
      stale: statuses.get(phone.id)?.stale ?? false,
      links: links.get(phone.id) ?? []
    }))
  };
}

type PhonesUnavailable = "off" | "no_library";

function phonesView(request: FastifyRequest) {
  const user = request.user!;
  const hasLibrary = personalLibraryIdOf(user.id) != null;
  const unavailable: PhonesUnavailable | null = !isPhoneSyncOn() ? "off" : !hasLibrary ? "no_library" : null;
  return {
    unavailable,
    maxPhones: MAX_PHONES,
    // Phase 5: how full the library is, so each phone can warn before the limit.
    usage: usageOf(personalLibraryIdOf(user.id)),
    phones: ownPhones(user.id),
    // What each phone may skip photos already in (part 2 of
    // docs/library-ownership-duplicates-plan.md): the shared libraries they can open.
    linkable: linkableLibrariesFor(user),
    // What a phone is told, minus its password — nothing here is secret, so the page
    // can show the address whenever it is known, not only once on the setup card.
    setup: setupDetails(request)
  };
}

function setupDetails(request: FastifyRequest) {
  const address = phoneSyncAddress();
  return {
    // The admin's "Address phones use", when one is set: an override. Without it the
    // page offers the address the member has it open at — but only from home
    // (`atHome`), where that address is one a phone on the same network can use.
    // Home never guesses its own LAN address (docs/photo-sync-plan.md, decision 2).
    address: address?.url ?? null,
    host: address?.host ?? null,
    port: address?.port ?? null,
    path: DAV_PATH,
    ssl: address?.ssl ?? false,
    username: request.user!.email,
    // Trusted zone or a private address, believed by the proxy rule (core/security.ts).
    atHome: isHomeRequest(request)
  };
}

export async function photoSyncRoutesPlugin(app: FastifyInstance) {
  app.get("/api/photo-sync/health", { preHandler: app.requireAdmin }, async () => backupHealth());
  app.get("/api/profile/backup-activity", { preHandler: app.authenticate }, async (request, reply) => {
    // A previewing administrator must not gain access to another member's
    // private transfer counts, even when the UI impersonates that member.
    if (request.previewBy) return reply.code(403).send({ error: "Backup activity is private to its owner." });
    const libraryId = personalLibraryIdOf(request.user!.id);
    if (!libraryId) return reply.code(404).send({ error: "Personal library not found." });
    const parsed = activityQuery.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid activity filters." });
    if (parsed.data.phone && !activityPhones(request.user!.id, libraryId).some((phone) => phone.id === parsed.data.phone)) {
      return reply.code(404).send({ error: "Phone not found." });
    }
    return backupActivity(request.user!.id, libraryId, parsed.data);
  });

  // ── The admin: phone-sync networks ──
  app.get("/api/photo-sync/networks", { preHandler: app.requireAdmin }, async (request) => ({ ...adminView(), ...setupHints(request) }));

  app.post("/api/photo-sync/networks", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(networkSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid network", details: parsed.error });
    try {
      addSyncNetwork(parsed.data.cidr, parsed.data.label?.length ? parsed.data.label : null, request.user!.id);
    } catch (err) {
      return sendError(reply, err);
    }
    logActivity({
      event: "photo_sync.network_added",
      actorUserId: request.user!.id,
      detail: `Added phone-sync network ${parsed.data.cidr}.`,
      ipAddress: request.ip
    });
    return reply.code(201).send(adminView());
  });

  app.post("/api/photo-sync/networks/copy-trusted", { preHandler: app.requireAdmin }, async (request, reply) => {
    const added = copyTrustedNetworks(request.user!.id);
    if (added > 0) {
      logActivity({
        event: "photo_sync.network_added",
        actorUserId: request.user!.id,
        detail: `Copied ${added} trusted network(s) to the phone-sync networks.`,
        ipAddress: request.ip
      });
    }
    return reply.send({ ...adminView(), added });
  });

  // untrustedAllow: taking a network off the list only ever closes the door.
  app.delete("/api/photo-sync/networks/:id", { preHandler: app.requireAdmin, config: { untrustedAllow: true } }, async (request, reply) => {
    const removed = removeSyncNetwork((request.params as { id: string }).id);
    if (!removed) return reply.code(404).send({ error: "Network not found" });
    logActivity({
      event: "photo_sync.network_removed",
      actorUserId: request.user!.id,
      detail: `Removed phone-sync network ${removed.cidr}.`,
      ipAddress: request.ip
    });
    return reply.send(adminView());
  });

  app.put("/api/photo-sync/address", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(addressSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid address", details: parsed.error });
    const raw = parsed.data.address;
    const address = raw ? parseSyncAddress(raw) : null;
    if (raw && !address) {
      return reply.code(400).send({ error: "Enter an http:// or https:// address with the port, such as http://192.168.2.10:4000.", code: "bad_address" });
    }
    saveSyncAddress(address, request.user!.id);
    logActivity({
      event: "photo_sync.address_set",
      actorUserId: request.user!.id,
      detail: address
        ? `Phones are told to connect to ${address}.`
        : "Cleared the address phones are told to connect to.",
      ipAddress: request.ip
    });
    return reply.send(adminView());
  });

  // ── The admin: Security › Phone sync ──
  app.get("/api/photo-sync/phones", { preHandler: app.requireAdmin }, async () => ({ ...adminView(), phones: phonesOverview() }));

  // ── The admin: a library's Phone backups tab (phase 6) ──
  app.get("/api/photo-sync/libraries/:id/phones", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    if (!linkableLibrary(id)) return reply.code(404).send({ error: "Phones can be linked only to a shared photo library.", code: "not_linkable" });
    return { syncOn: isPhoneSyncOn(), phones: phonesForLibrary(id) };
  });

  app.put("/api/photo-sync/libraries/:id/phones", { preHandler: app.requireAdmin }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const parsed = parseBody(linksSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid phones", details: parsed.error });
    try {
      return { syncOn: isPhoneSyncOn(), phones: setLibraryPhones(id, parsed.data.deviceIds, request.user!, request.ip) };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── The admin: a member's page ──
  app.get("/api/photo-sync/members/:userId", { preHandler: app.requireAdmin }, async (request) =>
    memberView((request.params as { userId: string }).userId));

  // untrustedAllow: revoking a phone only ever closes the door.
  app.delete("/api/photo-sync/members/:userId/phones/:id", { preHandler: app.requireAdmin, config: { untrustedAllow: true } }, async (request, reply) => {
    const { userId, id } = request.params as { userId: string; id: string };
    if (!revokePhone(userId, id, request.ip, request.user!.id)) return reply.code(404).send({ error: "Phone not found" });
    return reply.send(memberView(userId));
  });

  // ── The member: Profile › My library › Phones ──
  app.get("/api/profile/phones", { preHandler: app.authenticate }, async (request) => phonesView(request));

  app.post("/api/profile/phones", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = parseBody(phoneSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Give the phone a name.", code: "no_label", details: parsed.error });
    if (!isPhoneSyncOn()) {
      return reply.code(409).send({ error: "Phone sync is unavailable: no phone-sync network is set.", code: "sync_off" });
    }
    let added: ReturnType<typeof addPhone>;
    try {
      added = addPhone(request.user!, parsed.data.label, request.ip);
    } catch (err) {
      return sendError(reply, err);
    }
    // The token is in this answer and nowhere else, ever.
    return reply.code(201).send({
      ...phonesView(request),
      added: { id: added.id, label: parsed.data.label, token: added.raw, setup: setupDetails(request) }
    });
  });

  // The member picks what one of their phones skips (links.ts, setPhoneLinks).
  const phoneLinksSchema = z.object({ libraryIds: z.array(z.string().min(1).max(64)).max(200) });
  app.put("/api/profile/phones/:id/links", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = parseBody(phoneLinksSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid request", details: parsed.error });
    try {
      setPhoneLinks(request.user!, (request.params as { id: string }).id, parsed.data.libraryIds, request.ip);
    } catch (err) {
      return sendError(reply, err);
    }
    return reply.send(phonesView(request));
  });

  // untrustedAllow: revoking a phone protects the account — never refused.
  app.delete("/api/profile/phones/:id", { preHandler: app.authenticate, config: { untrustedAllow: true } }, async (request, reply) => {
    if (!revokePhone(request.user!.id, (request.params as { id: string }).id, request.ip)) {
      return reply.code(404).send({ error: "Phone not found" });
    }
    return reply.send(phonesView(request));
  });
}
