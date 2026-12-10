import i18n from "./i18n";

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: "admin" | "member";
  theme: "system" | "light" | "dark" | "plain-light" | "plain-dark" | "minimalist" | "orbit" | "thanksgiving" | "christmas";
  protectedFromDelete: boolean;
  isActive: boolean;
  createdAt: string;
  deletedAt: string | null;
  // Self-only: the interface language (session + profile payloads), mirrored to
  // localStorage by App so the sign-in screen speaks it before a session exists.
  language?: "en" | "ru";
  // Self-only: present on the signed-in user (session + profile), absent on the
  // admin user list. Used by Send-to-e-reader and the Profile field.
  ereaderEmail?: string | null;
  // Whether two-factor is on. Self-only on the session/profile payload; also
  // surfaced on the admin user list so an admin can reset a locked-out member.
  mfaEnabled?: boolean;
  // Which second factor the account uses — a code from an authenticator app, or
  // one emailed at sign-in. Only meaningful when mfaEnabled is true.
  mfaMethod?: MfaMethod;
  // How this session was minted. Self-only, and a property of the session rather
  // than the account — it travels here because `user` is what every screen
  // already has in hand. See isAdminSession below.
  sessionKind?: SessionKind;
  /** Set while an admin previews the app as this member (server: core/preview.ts):
   *  this user is the member, previewBy the admin looking. Read-only while it lasts. */
  previewBy?: { id: string; displayName: string } | null;
}

export type MfaMethod = "totp" | "email";

export type SessionKind = "browser" | "device";

/** Whether this caller may be shown administrative UI.
 *
 *  Being an admin is necessary but not sufficient: a session minted by linking a
 *  display is refused on every admin route by the server, so offering it the
 *  control panel produces a page of 403s instead of a page. The check lives here
 *  so the answer is the same in all five places that ask. */
export function isAdminSession(user: PublicUser | null | undefined): boolean {
  return user?.role === "admin" && user.sessionKind !== "device";
}

interface ApiErrorPayload {
  error?: string;
  /** A stable machine-readable identifier (e.g. "auth.invalid_credentials"), sent
   *  alongside `error` by routes that have been given one. The client maps it to a
   *  localized message via {@link localizedErrorMessage}; routes without a `code`
   *  (most of them, so far — this is an incremental sweep) just show `error` as-is,
   *  in English. */
  code?: string;
  details?: {
    fieldErrors?: Record<string, string[]>;
    formErrors?: string[];
  };
}

/** Resolves a server error `code` to a localized message, falling back to the
 *  server's English `error` sentence for a code with no translation yet — the
 *  whole point of shipping `code` is that this fallback degrades gracefully
 *  instead of ever showing the user a raw key like "auth.invalid_credentials". */
function localizedErrorMessage(payload: ApiErrorPayload): string | undefined {
  if (!payload.code) return payload.error;
  // `code` is a runtime value from the server, not a key from the typed key
  // union react-i18next generates from common.json — there is no literal-union
  // type to check it against, so `t` is called through a plain string signature
  // here, the one untyped key lookup in the i18n sweep. `defaultValue` is what
  // makes the graceful-fallback promise real: a code with no entry under
  // errors.codes.* returns `error` unchanged.
  const fallback = payload.error ?? "";
  const translate = i18n.t as unknown as (key: string, options: { defaultValue: string }) => string;
  const message = translate(`common:errors.codes.${payload.code}`, { defaultValue: fallback });
  return message || undefined;
}

export class ApiError extends Error {
  status: number;

  /** The parsed error body, for the routes that send more than a sentence — a refused
   *  duplicate deletion returns which copies moved and why, and the page can only say
   *  so if the payload survives being turned into an Error. */
  body: unknown;

  /** This reply was written by something between the browser and the server — a
   *  corporate proxy, a content filter, a captive portal — not by iSputnik. */
  blockedByNetwork: boolean;

  constructor(message: string, status: number, body?: unknown, blockedByNetwork = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    this.blockedByNetwork = blockedByNetwork;
  }
}

// Statuses a security gateway hands back when it refuses to pass a request on:
// 403 (blocked / caution page — what Zscaler returns for an uncategorised host),
// 407 (proxy wants credentials), 451 (blocked for legal reasons), 511 (captive
// portal wants a sign-in). Our own 403s — CSRF, permissions — are JSON, which is
// what tells the two apart.
const GATEWAY_STATUSES = [403, 407, 451, 511];

/** Whether an /api reply came from a middlebox rather than from iSputnik. Every JSON
 *  route answers in JSON even when it fails, so a gateway status carrying HTML (or no
 *  content type at all) means someone else wrote this reply. Worth naming: a filtered
 *  request looks exactly like a broken app from the inside — the sign-in call fails,
 *  the server looks down — and the user can spend an evening blaming the wrong thing. */
export function isBlockedByNetwork(response: Response): boolean {
  if (response.ok) return false;
  if (!GATEWAY_STATUSES.includes(response.status)) return false;
  const type = response.headers.get("content-type") ?? "";
  return !type.includes("json");
}

/** What to tell the user when {@link isBlockedByNetwork} says yes. A function, not a
 *  constant, so it is read in the language the app is in when the block happens (the
 *  same string the sign-in screen shows). */
export function networkBlockMessage(): string {
  return i18n.t("common:network.blocked", { host: window.location.host });
}

export function isAccessOrMissingApiError(error: unknown): boolean {
  // A gateway's 403 is not the server saying no — it never reached the server. Callers
  // use this to decide whether an offline copy is still worth showing, and behind a
  // filter it very much is.
  if (error instanceof ApiError && error.blockedByNetwork) return false;
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

// The double-submit CSRF token the server issued as a JS-readable cookie. Echoed
// in the X-CSRF-Token header on every state-changing request (see core/csrf.ts).
// Over HTTPS the server issues it under the __Host- prefix, which pins it to this
// exact origin; on a plain-http LAN it can't (browsers require Secure for that
// prefix) and the bare name is used. Always prefer the prefixed one: right after
// an upgrade both can exist, and echoing the stale bare value would 403 forever.
export function csrfToken(): string {
  const match =
    document.cookie.match(/(?:^|;\s*)__Host-isputnik_csrf=([^;]+)/) ??
    document.cookie.match(/(?:^|;\s*)isputnik_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  // Only a serialised body is JSON. FormData has to set its own Content-Type,
  // because only the browser knows the multipart boundary it generated.
  if (typeof options.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const method = (options.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    const token = csrfToken();
    if (token) headers.set("X-CSRF-Token", token);
  }

  const response = await fetch(path, {
    ...options,
    credentials: "include",
    headers
  });

  if (!response.ok) {
    if (isBlockedByNetwork(response)) {
      throw new ApiError(networkBlockMessage(), response.status, undefined, true);
    }
    const payload = (await response.json().catch(() => ({}))) as ApiErrorPayload;
    const fieldMessage = payload.details?.fieldErrors
      ? Object.entries(payload.details.fieldErrors)
          .flatMap(([field, messages]) => messages.map((message) => `${field}: ${message}`))
          .join("; ")
      : "";
    const formMessage = payload.details?.formErrors?.join("; ") ?? "";
    throw new ApiError(
      fieldMessage || formMessage || localizedErrorMessage(payload) || i18n.t("common:errors.requestFailed"),
      response.status,
      payload
    );
  }

  return response.json() as Promise<T>;
}
