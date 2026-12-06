// The server, port and SSL a phone's backup app is told (docs/photo-sync-plan.md,
// decision 2). The administrator's "Address phones use" wins when one is set — an
// override. Without it, the address this page is open at: the member's browser
// reached the server, so a phone on the same network can too. Only from home, as the
// server judges the request (`atHome`, the same rule that skips MFA on a trusted
// network) — away, that address may be one a phone at home cannot use — and never
// localhost, which only the server itself can use. Home never guesses its own LAN
// address: inside Docker it cannot see it, nor the port mapped to it.

export interface PhoneAddress {
  host: string;
  port: number;
  ssl: boolean;
  /** Read from this page's address rather than set by an administrator. */
  fromBrowser: boolean;
}

interface SetupAddress {
  host: string | null;
  port: number | null;
  ssl: boolean;
  atHome?: boolean;
}

type Here = { protocol: string; hostname: string; port: string };

const LOOPBACK = /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|\[::1\])$/i;

export function phoneAddress(setup: SetupAddress | null | undefined, here: Here = window.location): PhoneAddress | null {
  if (!setup) return null;
  if (setup.host && setup.port) return { host: setup.host, port: setup.port, ssl: setup.ssl, fromBrowser: false };
  if (!setup.atHome) return null;
  if (here.protocol !== "http:" && here.protocol !== "https:") return null;
  if (LOOPBACK.test(here.hostname)) return null;
  const ssl = here.protocol === "https:";
  // An IPv6 host comes bracketed ("[fd00::5]"); the apps' server field wants it bare.
  const host = here.hostname.startsWith("[") ? here.hostname.slice(1, -1) : here.hostname;
  return { host, port: here.port ? Number(here.port) : ssl ? 443 : 80, ssl, fromBrowser: true };
}
