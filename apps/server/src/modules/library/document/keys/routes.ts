// Document encryption's routes: set it up, unlock, lock, and change what opens
// it (lock.ts says what the keys are). Administrators only, and only from the
// home network: a stolen admin session on the internet can neither try
// passphrases nor switch the server to unlocking itself.
//
// Nothing here logs a passphrase, a recovery key or a key. The activity log gets
// who did what and from where; a wrong try is logged too, since someone guessing
// at the lock is the event worth seeing.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { logActivity } from "../../../../db.js";
import { isHomeRequest, networkClass } from "../../../../core/security.js";
import { parseBody } from "../../../../core/shared.js";
import { passphraseHashingAvailable } from "./envelope.js";
import { noteDocumentsLockedBy } from "./lock-alert.js";
import { cleanUpPlainResidue, plainResidueSince } from "./database.js";
import { listBackupFiles } from "../../../backups/run.js";
import { keyFilesBehind, writeKeyFiles } from "../sealed/library.js";
import {
  EncryptionError, PASSPHRASE_MAX, PASSPHRASE_MIN, changePassphrase, encryptionStatus, lockDocuments, replaceRecoveryKey,
  rotateDocumentsKey, setRemembered, setUpEncryption, takeRecoveryKeyUnseen, unlockDocuments, type Secret
} from "./lock.js";

const URL = "/api/library/manage/document-encryption";
const SLOW = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

const passphrase = z.string().min(1).max(PASSPHRASE_MAX);
const secretSchema = z.union([
  z.object({ passphrase }).strict(),
  z.object({ recoveryKey: z.string().trim().min(1).max(120) }).strict()
]);
const setUpSchema = z.object({ passphrase });
const changeSchema = z.object({
  current: passphrase.optional(),
  recoveryKey: z.string().trim().min(1).max(120).optional(),
  next: passphrase
}).refine((body) => (body.current === undefined) !== (body.recoveryKey === undefined), "Give the current passphrase or the recovery key.");
const modeSchema = z.object({ mode: z.enum(["passphrase", "remembered"]) });

export async function documentEncryptionRoutesPlugin(app: FastifyInstance) {
  // Backups made before the catalogue left the main database still carry its
  // titles and text; they are named so they can be deleted on the Backup page.
  const residue = () => {
    const since = plainResidueSince();
    if (!since) return null;
    return { since, backups: listBackupFiles().filter((file) => file.createdAt < since).map((file) => file.name) };
  };

  const view = (request: FastifyRequest) => ({
    ...encryptionStatus(),
    /** Set while unencrypted traces of documents remain in the main database's file. */
    residue: residue(),
    /** Encrypted libraries whose folder's own copy of the keys could not be
     *  brought up to date (names). */
    keyFilesBehind: keyFilesBehind(),
    /** Whether this request may change anything: it comes from the home network. */
    here: isHomeRequest(request),
    /** Whether this server can protect a passphrase at all. */
    available: passphraseHashingAvailable(),
    passphraseMin: PASSPHRASE_MIN
  });

  const refuseOutside = (request: FastifyRequest, reply: FastifyReply): boolean => {
    if (isHomeRequest(request)) return false;
    void reply.code(403).send({ error: "Document encryption is managed from the home network only." });
    return true;
  };

  const log = (request: FastifyRequest, event: string, detail: string) => logActivity({
    event,
    actorUserId: request.user!.id,
    targetType: "documents",
    targetId: "encryption",
    detail: `${detail} (${networkClass(request) === "trusted" ? "trusted network" : "home network"})`,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"]
  });

  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof EncryptionError) return reply.code(err.statusCode).send({ error: err.message });
    throw err;
  };

  app.get(URL, { preHandler: app.requireAdmin }, async (request) => view(request));

  // Turn encryption on. The answer carries the recovery key, this once.
  app.post(`${URL}/setup`, { preHandler: app.requireAdmin, ...SLOW }, async (request, reply) => {
    if (refuseOutside(request, reply)) return reply;
    const parsed = parseBody(setUpSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Enter a passphrase.", details: parsed.error });
    try {
      const { recoveryKey } = await setUpEncryption(parsed.data.passphrase, request.user!.id);
      log(request, "documents.encryption.set_up", "Document encryption set up");
      return reply.header("Cache-Control", "no-store").send({ ...view(request), recoveryKey });
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post(`${URL}/unlock`, { preHandler: app.requireAdmin, ...SLOW }, async (request, reply) => {
    if (refuseOutside(request, reply)) return reply;
    const parsed = parseBody(secretSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Enter the passphrase or the recovery key." });
    const secret = parsed.data as Secret;
    const withRecovery = "recoveryKey" in secret;
    try {
      if (!(await unlockDocuments(secret))) {
        log(request, "documents.encryption.unlock_failed", withRecovery ? "A wrong recovery key was tried" : "A wrong passphrase was tried");
        return reply.code(403).send({ error: withRecovery ? "That is not the recovery key." : "That is not the passphrase." });
      }
      log(request, "documents.encryption.unlocked", withRecovery ? "Documents unlocked with the recovery key" : "Documents unlocked");
      // A replacement of the documents key was finished by this unlock: the
      // recovery key made for it was never shown, so a fresh one is made and
      // shown now.
      if (takeRecoveryKeyUnseen()) {
        const { recoveryKey } = replaceRecoveryKey(request.user!.id);
        log(request, "documents.encryption.recovery_key_replaced", "Finished an interrupted change of keys; a new recovery key was made");
        return reply.header("Cache-Control", "no-store").send({ ...view(request), recoveryKey });
      }
      return reply.send(view(request));
    } catch (err) {
      return fail(reply, err);
    }
  });

  // Locking protects: it is never refused for where it comes from.
  app.post(`${URL}/lock`, { preHandler: app.requireAdmin }, async (request, reply) => {
    if (lockDocuments()) {
      log(request, "documents.encryption.locked", "Documents locked");
      noteDocumentsLockedBy(request.user!.display_name);
    }
    return reply.send(view(request));
  });

  app.put(`${URL}/passphrase`, { preHandler: app.requireAdmin, ...SLOW }, async (request, reply) => {
    if (refuseOutside(request, reply)) return reply;
    const parsed = parseBody(changeSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Enter the current passphrase or the recovery key, and a new passphrase." });
    const withRecovery = parsed.data.recoveryKey !== undefined;
    const proof: Secret = withRecovery ? { recoveryKey: parsed.data.recoveryKey! } : { passphrase: parsed.data.current! };
    try {
      if (!(await changePassphrase(proof, parsed.data.next, request.user!.id))) {
        log(request, "documents.encryption.unlock_failed", withRecovery ? "A wrong recovery key was tried" : "A wrong passphrase was tried");
        return reply.code(403).send({ error: withRecovery ? "That is not the recovery key." : "That is not the current passphrase." });
      }
      log(request, "documents.encryption.passphrase_changed", withRecovery ? "Passphrase changed with the recovery key" : "Passphrase changed");
      return reply.send(view(request));
    } catch (err) {
      return fail(reply, err);
    }
  });

  // A new documents key (lock.ts, "A new documents key"). The answer carries
  // the new recovery key, once.
  app.post(`${URL}/rotate`, { preHandler: app.requireAdmin, ...SLOW }, async (request, reply) => {
    if (refuseOutside(request, reply)) return reply;
    const parsed = parseBody(setUpSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Enter the passphrase." });
    try {
      const rotated = await rotateDocumentsKey(parsed.data.passphrase, request.user!.id);
      if (!rotated) {
        log(request, "documents.encryption.unlock_failed", "A wrong passphrase was tried");
        return reply.code(403).send({ error: "That is not the passphrase." });
      }
      log(request, "documents.encryption.key_rotated", "Documents key replaced");
      return reply.header("Cache-Control", "no-store").send({ ...view(request), recoveryKey: rotated.recoveryKey });
    } catch (err) {
      return fail(reply, err);
    }
  });

  // A new recovery key; the old one stops working. The answer carries it, once.
  app.post(`${URL}/recovery-key`, { preHandler: app.requireAdmin, ...SLOW }, async (request, reply) => {
    if (refuseOutside(request, reply)) return reply;
    try {
      const { recoveryKey } = replaceRecoveryKey(request.user!.id);
      log(request, "documents.encryption.recovery_key_replaced", "Recovery key replaced");
      return reply.header("Cache-Control", "no-store").send({ ...view(request), recoveryKey });
    } catch (err) {
      return fail(reply, err);
    }
  });

  // Write each encrypted library's key file again, after one could not be.
  app.post(`${URL}/key-files`, { preHandler: app.requireAdmin }, async (request, reply) => {
    if (refuseOutside(request, reply)) return reply;
    const behind = writeKeyFiles();
    log(request, "documents.encryption.key_files_written", behind.length === 0
      ? "Key files of encrypted libraries written"
      : `Key files could not be written for ${behind.length} encrypted ${behind.length === 1 ? "library" : "libraries"}`);
    return reply.send(view(request));
  });

  // Rewrite the main database's file without the pages that held document
  // titles and text before they moved to the documents database.
  app.post(`${URL}/cleanup`, { preHandler: app.requireAdmin }, async (request, reply) => {
    if (refuseOutside(request, reply)) return reply;
    if (plainResidueSince()) {
      cleanUpPlainResidue();
      log(request, "documents.encryption.cleaned_up", "Rewrote the main database without the old document catalogue");
    }
    return reply.send(view(request));
  });

  app.put(`${URL}/mode`, { preHandler: app.requireAdmin }, async (request, reply) => {
    if (refuseOutside(request, reply)) return reply;
    const parsed = parseBody(modeSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose how documents unlock." });
    try {
      setRemembered(parsed.data.mode === "remembered", request.user!.id);
      log(request, "documents.encryption.mode_changed", parsed.data.mode === "remembered"
        ? "Documents now unlock by themselves on this server"
        : "Documents now need the passphrase after a restart");
      return reply.send(view(request));
    } catch (err) {
      return fail(reply, err);
    }
  });
}
