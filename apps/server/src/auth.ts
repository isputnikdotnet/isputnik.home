import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { nanoid } from "nanoid";
import { config } from "./config.js";
import { db, selfUser, type User } from "./db.js";
import { sha256 } from "./crypto.js";
import { clearAppCookie, hostCookieName } from "./core/cookies.js";
import { registerViewerContext } from "./core/viewer-context.js";
import { clearPreviewCookie, previewAllows, previewTargetOf } from "./core/preview.js";
import { sessionGuardRefusal } from "./core/session-guards.js";
import type { SessionRow } from "./db/rows.js";

// On a secure deployment the session cookie carries the __Host- prefix (see
// core/cookies.ts). Existing sessions were issued under the bare name, so reads
// fall back to it: nobody is logged out by the rename, and a session migrates to
// the prefixed name the next time it is issued (sign-in). Logout clears both.
const LEGACY_SESSION_COOKIE = "isputnik_sid";
const cookieName = hostCookieName(LEGACY_SESSION_COOKIE, config.cookieSecure);

function readSessionToken(request: FastifyRequest): string | undefined {
  return request.cookies[cookieName] ?? request.cookies[LEGACY_SESSION_COOKIE];
}

/** Whether the browser sent a session cookie at all — not whether it is good.
 *  The games gateway asks before it considers a guest cookie: a member's
 *  session always wins over a guest link opened in the same browser. */
export function hasSessionCookie(request: FastifyRequest): boolean {
  return Boolean(readSessionToken(request));
}

export function addDays(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

// A session minted by someone signing in here ('browser') or by a display being
// linked from a phone ('device'). The difference matters twice: a device session
// lives far longer, and it is refused on admin routes — see requireAdmin below.
export type SessionKind = SessionRow["kind"];

export interface SessionOptions {
  kind?: SessionKind;
  /** What the owner calls this device; browser sessions leave it null. */
  label?: string | null;
  /** Lifetime override in days. Defaults to config.sessionDays. */
  days?: number;
  /** This sign-in passed a second factor (a code, a backup code, a passkey). */
  secondFactor?: boolean;
}

/** Mints a session, sets the cookie, and returns the new session's id. */
export function issueSession(
  reply: FastifyReply,
  userId: string,
  request: FastifyRequest,
  opts: SessionOptions = {}
): string {
  const token = nanoid(48);
  const sessionId = nanoid(24);
  const expiresAt = addDays(opts.days ?? config.sessionDays).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, expires_at, device_name, ip_address, kind, label, mfa_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sessionId,
    sha256(token),
    userId,
    expiresAt,
    request.headers["user-agent"] ?? null,
    request.ip,
    opts.kind ?? "browser",
    opts.label ?? null,
    // A linked device never carries a factor: whoever approved it passed theirs
    // on their own device, and the thing holding this session is a TV in a room.
    opts.secondFactor && (opts.kind ?? "browser") === "browser" ? new Date().toISOString() : null
  );

  reply.setCookie(cookieName, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt)
  });
  // A new session in this browser starts as whoever signed in, never inside a
  // preview an earlier session began (#102).
  clearPreviewCookie(reply);

  return sessionId;
}

export function clearSession(reply: FastifyReply) {
  clearAppCookie(reply, cookieName, config.cookieSecure);
  // Also clear any cookie left under the bare pre-__Host- name, so a stale legacy
  // cookie can't keep a signed-out browser authenticating via the read fallback.
  if (cookieName !== LEGACY_SESSION_COOKIE) {
    clearAppCookie(reply, LEGACY_SESSION_COOKIE, config.cookieSecure);
  }
}

export async function registerAuthDecorators(app: FastifyInstance) {
  // Every handler registered after this knows who is asking (core/viewer-context.ts).
  registerViewerContext(app);
  app.decorate("authenticate", async (request: FastifyRequest, reply: FastifyReply) => {
    const token = readSessionToken(request);
    if (!token) {
      return reply.code(401).send({ error: "Not authenticated" });
    }

    const tokenHash = sha256(token);
    const row = db.prepare(`
      SELECT users.*, sessions.kind AS session_kind, sessions.id AS session_id, sessions.profile_id AS session_profile_id,
             sessions.mfa_at AS session_mfa_at
      FROM sessions
      JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ?
        AND sessions.revoked_at IS NULL
        AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        AND users.deleted_at IS NULL
        AND users.is_active = 1
    `).get(tokenHash) as (User & { session_kind: SessionKind; session_id: string; session_profile_id: string | null; session_mfa_at: string | null }) | undefined;

    if (!row) {
      clearSession(reply);
      // Returning the reply, not just sending it, for the same reason every
      // handler does — see core/compression.ts.
      return reply.code(401).send({ error: "Not authenticated" });
    }

    db.prepare("UPDATE sessions SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE token_hash = ?").run(tokenHash);
    const { session_kind: sessionKind, session_id: sessionId, session_profile_id: profileId, session_mfa_at: mfaAt, ...user } = row;
    request.user = user as User;
    request.sessionKind = sessionKind;
    request.sessionMfaAt = mfaAt ?? null;
    request.sessionId = sessionId;
    request.profileId = profileId ?? null;

    // "Preview as …" (core/preview.ts): an admin at a keyboard, looking at the app
    // as one member. Everything after this answers as that member; the admin
    // stays in previewBy. A stale cookie naming someone who can't be previewed is
    // ignored, never honoured.
    const previewId = previewTargetOf(request);
    if (previewId && user.role === "admin" && sessionKind !== "device" && previewId !== user.id) {
      const target = db.prepare("SELECT * FROM users WHERE id = ? AND deleted_at IS NULL AND is_active = 1 AND role = 'member'")
        .get(previewId) as User | undefined;
      if (target) {
        request.previewBy = { id: user.id, displayName: user.display_name };
        request.user = target;
        if (!previewAllows(request)) {
          return reply.code(403).send({ error: "This is a read-only preview. Stop the preview to make changes.", preview: true });
        }
      }
    }

    // What modules add to every signed-in request (core/session-guards.ts).
    const refusal = sessionGuardRefusal(request);
    if (refusal) return reply.code(403).send({ error: refusal });
  });

  app.decorate("requireAdmin", async (request: FastifyRequest, reply: FastifyReply) => {
    await app.authenticate(request, reply);
    if (reply.sent) {
      return;
    }

    // A linked display is barred from the control panel whatever its account's
    // role. The session is long-lived and sits in a room anyone can walk into, so
    // "signed in as an admin" must not mean "can administer the server from the
    // sofa". The owner's own devices still can — this is about the session, not
    // the person.
    if (request.sessionKind === "device") {
      return reply.code(403).send({ error: "This device can't use admin features. Sign in on your own device." });
    }

    if (request.user?.role !== "admin") {
      return reply.code(403).send({ error: "Admin access required" });
    }
  });
}

// The signed-in user as they see themselves, plus how they are signed in. The
// kind rides along here because the app has to know: a linked display is refused
// on admin routes (see requireAdmin), and without this the UI would keep offering
// it a control panel that answers 403 to everything on it.
export function currentUserPayload(request: FastifyRequest) {
  return request.user
    ? { ...selfUser(request.user), sessionKind: request.sessionKind ?? "browser", previewBy: request.previewBy ?? null }
    : null;
}

/** Whether this session passed a second factor itself, within the last
 *  `withinMinutes` when given. The step-up check for anything that must not open
 *  on a password alone (docs/documents-plan.md, R4). A linked device and an admin's
 *  "Preview as" never qualify: neither is the person at their own keyboard. */
export function sessionHasSecondFactor(request: FastifyRequest, withinMinutes?: number): boolean {
  if (request.sessionKind !== "browser" || request.previewBy) return false;
  const at = request.sessionMfaAt ? Date.parse(request.sessionMfaAt) : Number.NaN;
  if (Number.isNaN(at)) return false;
  return withinMinutes === undefined || Date.now() - at <= withinMinutes * 60_000;
}

/** Stamp the current session after a second factor was checked again mid-session. */
export function markSessionSecondFactor(request: FastifyRequest): void {
  if (!request.sessionId || request.sessionKind !== "browser") return;
  const now = new Date().toISOString();
  db.prepare("UPDATE sessions SET mfa_at = ? WHERE id = ? AND revoked_at IS NULL").run(now, request.sessionId);
  request.sessionMfaAt = now;
}

export function revokeCurrentSession(request: FastifyRequest) {
  const token = readSessionToken(request);
  if (token) {
    db.prepare("UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE token_hash = ?").run(sha256(token));
  }
}

// Who is making this request, when the route does not require anyone to be.
//
// For public routes — a share link is the case this exists for — where the visitor
// may or may not have a session. It answers null instead of 401, never touches the
// reply, and never clears a cookie, so an expired or bogus session is simply "not
// signed in" rather than a sign-out for whoever holds it. It also leaves
// last_seen_at alone: opening a share link is not the account being used, and
// letting it refresh the session's clock would keep a device looking alive on the
// strength of a link anyone could follow.
//
// Same-origin is what makes it work at all: the share page is served from this
// app, so a signed-in visitor's cookie rides along on the request even though the
// route never asks for it.
export function optionalUser(request: FastifyRequest): User | null {
  const token = readSessionToken(request);
  if (!token) return null;

  const row = db.prepare(`
    SELECT users.*
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?
      AND sessions.revoked_at IS NULL
      AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      AND users.deleted_at IS NULL
      AND users.is_active = 1
  `).get(sha256(token)) as User | undefined;

  return row ?? null;
}

export function currentSessionHash(request: FastifyRequest) {
  const token = readSessionToken(request);
  return token ? sha256(token) : null;
}
