// How each container stands, for Overview › Dashboard: whether it is
// set up, whether it answers, and whether it takes this app's signature. Probed
// when the page asks, never in the background — the page is drawn around the
// answer, so the timeouts are short: a container that is down says so in a
// moment, not a minute.
import type { FastifyRequest } from "fastify";
import type { User } from "../../db.js";
import { forwardedFrom, identityHeaders, type ForwardedRequest } from "./gateway.js";
import { pairingInfo, type AddressSource, type SecretSource } from "./pairing.js";
import { appConfigured, type AppDefinition } from "./registry.js";

const PROBE_TIMEOUT_MS = 4000;

export interface ServerProbe {
  ok: boolean;
  version: string | null;
  error: string | null;
  /** How long the health check took from here, in ms; null when it did not answer. */
  roundTripMs: number | null;
}

export interface AppStatus {
  id: string;
  kind: AppDefinition["kind"];
  /** Keeps no data: no backup card, nothing in a backup. */
  stateless: boolean;
  /** Where the container answers on this origin — its admin events and log are under it. */
  prefix: string;
  configured: boolean;
  reason: string | null;
  url: string | null;
  /** Where the address came from: this container's environment wins over Setup. */
  urlSource: AddressSource;
  /** The usual address on a shared Docker network, offered on Setup. */
  exampleUrl: string;
  secretSet: boolean;
  /** Where the secret in force came from (modules/apps/pairing.ts). */
  secretSource: SecretSource;
  /** When the paired secret was made, and by whom; null without one. */
  pairing: { pairedAt: string; pairedBy: string | null } | null;
  /** The variable names Settings › Apps quotes. */
  variables: { url: string; secret: string; container: string };
  /** true / false (the two secrets differ) / null — asked only of a server that answers. */
  secretAccepted: boolean | null;
  server: ServerProbe | null;
}

/** Whether the container answers its health check, and which version it runs. */
export async function probeServer(app: AppDefinition, upstream: string): Promise<ServerProbe> {
  const started = performance.now();
  try {
    const response = await fetch(`${upstream}${app.prefix}/api/health`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    const roundTripMs = Math.round(performance.now() - started);
    if (!response.ok) return { ok: false, version: null, error: `HTTP ${response.status}`, roundTripMs };
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; version?: string };
    return { ok: body.ok === true, version: body.version ?? null, error: body.ok === true ? null : "Unexpected answer", roundTripMs };
  } catch (err) {
    return { ok: false, version: null, error: err instanceof Error ? err.message : String(err), roundTripMs: null };
  }
}

/** Whether the container takes this app's signature: one signed call as the
 *  admin asking. Health alone answers the same with any secret, so a mismatch
 *  looked "on" while every member got "Not signed in". null = not known (the
 *  call itself failed — the health probe says why). */
export async function probeSecret(app: AppDefinition, upstream: string, secret: string, request: FastifyRequest): Promise<boolean | null> {
  return probeSecretAs(app, upstream, secret, request.user!, forwardedFrom(request));
}

/** The same, signed as someone in particular — the health sweep has no request
 *  and signs as an administrator of this server. */
export async function probeSecretAs(app: AppDefinition, upstream: string, secret: string, user: User, forwarded: ForwardedRequest): Promise<boolean | null> {
  try {
    const response = await fetch(`${upstream}${app.signedProbePath}`, {
      headers: identityHeaders(user, secret, forwarded),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    });
    if (response.status === 401) return false;
    return response.ok ? true : null;
  } catch {
    return null;
  }
}

/** The whole answer for one container. The secret itself never leaves the
 *  server; only whether one is set. */
export async function appStatus(
  app: AppDefinition,
  upstream: string,
  secret: string,
  request: FastifyRequest,
  source: SecretSource = secret ? "environment" : "none",
  urlSource: AddressSource = upstream ? "environment" : "none"
): Promise<AppStatus> {
  const configured = appConfigured(app, upstream, secret);
  const server = configured.enabled ? await probeServer(app, upstream) : null;
  return {
    id: app.id,
    kind: app.kind,
    stateless: app.stateless === true,
    prefix: app.prefix,
    configured: configured.enabled,
    reason: configured.reason ?? null,
    url: upstream || null,
    urlSource,
    exampleUrl: app.exampleUrl,
    secretSet: Boolean(secret),
    secretSource: source,
    pairing: pairingInfo(app.id),
    variables: { url: app.urlVariable, secret: app.secretVariable, container: app.containerSecretVariable },
    secretAccepted: server?.ok ? await probeSecret(app, upstream, secret, request) : null,
    server
  };
}
