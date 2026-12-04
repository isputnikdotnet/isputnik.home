import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { nanoid } from "nanoid";
import { db, hasUsers, logActivity, publicUser, type User } from "../db.js";
import { hashPassword } from "../crypto.js";
import { issueSession } from "../auth.js";
import { parseBody, setupSchema } from "./shared.js";
import { getDefaultTheme } from "./app-config.js";
import { getSections } from "./sections.js";
import { noteSignInNetwork } from "./security.js";
import { deviceLinkAccess } from "./device-link.js";
import { passkeysAvailable } from "./webauthn.js";
import type { AppSettingRow } from "../db/rows.js";

// Whether the first admin has been offered the setup guide yet.
//
// One flag for the INSTALL, not per user: the guide walks through storage, mail and
// the default theme, all of which are install-wide. A second admin joining later has
// nothing to set up, and being shown a wizard for settings someone else already chose
// would be worse than showing nothing.
const ONBOARDING_KEY = "onboarding_completed_at";

export function onboardingPending(): boolean {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(ONBOARDING_KEY) as Pick<AppSettingRow, "value"> | undefined;
  return !row?.value;
}

/** Finishing and skipping both land here. Skipping is a real answer — an admin who
 *  wants to look around first should not be asked again on every sign-in — and the
 *  guide stays reachable at /welcome for whenever they do want it. */
export function completeOnboarding(userId: string): void {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(ONBOARDING_KEY, userId);
}

// The Dashboard's "Finish setting up" card (docs/application-setup-proposal.md). What
// it lists is worked out from real settings in the browser, never stored; the one
// thing kept is which items the admin dismissed — their answer, not progress. Opaque
// keys: core knows nothing of what they name.
const SETUP_REMINDERS_KEY = "setup_reminders_dismissed";
const reminderKeySchema = z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9:._-]+$/);
const dismissSchema = z.object({ key: reminderKeySchema });

export function dismissedSetupReminders(): string[] {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SETUP_REMINDERS_KEY) as Pick<AppSettingRow, "value"> | undefined;
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string") : [];
  } catch {
    return [];
  }
}

function dismissSetupReminder(key: string, userId: string): string[] {
  const next = [...new Set([...dismissedSetupReminders(), key])].slice(-100);
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(SETUP_REMINDERS_KEY, JSON.stringify(next), userId);
  return next;
}

export async function setupPlugin(app: FastifyInstance) {
  // The one endpoint an unauthenticated caller can reach freely, so it carries a
  // limit of its own rather than leaning on the global ceiling — the same treatment
  // every other public route here gets. Generous because the installed app probes
  // this every 6 seconds per open tab to tell "server down" from "no network"
  // (pwa/useOnlineStatus.ts): 240/min leaves room for two dozen tabs behind one
  // household address while still capping anyone hammering it.
  app.get("/api/setup/status", { config: { rateLimit: { max: 240, timeWindow: "1 minute" } } }, async (request) => ({
    requiresSetup: !hasUsers(),
    defaultTheme: getDefaultTheme(),
    // Which sections the household uses (core/sections.ts). Public like the
    // default theme — it says what the app has, not who has what — and on this
    // call so the menu is drawn right the first time, not trimmed after.
    sections: getSections(),
    // Rides along on the call the app already makes before rendering, so the sign-in
    // screen knows whether to offer the passkey button without a second request.
    // Safe to say publicly: it only restates whether this install is reached over
    // HTTPS at a domain, which the caller can see from its own address bar.
    passkeysAvailable: passkeysAvailable(),
    // Whether "Link a TV or display" is worth offering to THIS caller, so the
    // sign-in screen can leave it out entirely rather than show a button that
    // answers 403 — which is how people learn to click through refusals.
    //
    // Unlike passkeysAvailable, this one does disclose something: from outside the
    // house it is false almost always, so a `true` tells an anonymous caller that
    // an admin has a registration window open right now. Not whose, and not for how
    // long — but it does say "someone here is expecting to approve a device", which
    // is the best moment to try talking them into approving the wrong one. Accepted
    // deliberately: the window is an hour, shut the rest of the time, and approving
    // still needs the account password and a code that matches the screen in the
    // room.
    deviceLinkAvailable: deviceLinkAccess(request.ip, request.headers as Record<string, unknown>).allowed
  }));

  // Deliberately NOT on /api/setup/status, which is public: whether an install has
  // been configured yet is not something to tell an unauthenticated caller.
  app.get("/api/setup/onboarding", { preHandler: app.requireAdmin }, async () => ({
    pending: onboardingPending()
  }));

  app.post("/api/setup/onboarding/complete", { preHandler: app.requireAdmin }, async (request, reply) => {
    completeOnboarding(request.user!.id);
    logActivity({
      event: "setup.onboarding_completed",
      actorUserId: request.user!.id,
      targetType: "setting",
      targetId: "onboarding",
      detail: "Finished or skipped the setup guide.",
      ipAddress: request.ip
    });
    return reply.send({ pending: false });
  });

  app.get("/api/setup/reminders", { preHandler: app.requireAdmin }, async () => ({
    dismissed: dismissedSetupReminders()
  }));

  app.post("/api/setup/reminders/dismiss", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(dismissSchema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Invalid reminder", details: parsed.error });
    return reply.send({ dismissed: dismissSetupReminder(parsed.data.key, request.user!.id) });
  });

  app.post("/api/setup/admin", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    if (hasUsers()) {
      return reply.code(409).send({ error: "Setup has already been completed" });
    }

    const parsed = parseBody(setupSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid setup details", details: parsed.error });
    }

    const userId = nanoid(16);
    const passwordHash = await hashPassword(parsed.data.password);
    const user = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, email, password_hash, display_name, role, protected_from_delete, theme)
        VALUES (?, ?, ?, ?, 'admin', 1, ?)
      `).run(userId, parsed.data.email, passwordHash, parsed.data.displayName, getDefaultTheme());

      return db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as User;
    })();

    issueSession(reply, user.id, request);
    noteSignInNetwork(user.id, request.ip);
    logActivity({
      event: "account.setup",
      actorUserId: user.id,
      targetType: "user",
      targetId: user.id,
      detail: "Created the setup administrator account.",
      ipAddress: request.ip
    });
    return reply.code(201).send({ user: publicUser(user) });
  });
}
