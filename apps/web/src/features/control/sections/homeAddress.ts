// The address phones use for backup is this server's address on the home network,
// with its port (docs/photo-sync-plan.md, "The address on the setup card"). Inside
// Docker the server cannot see it — only its own container address and inner port —
// but the administrator's browser can: it is whatever they opened the control panel
// at. Offered, never saved by itself, and only when it is plainly a home-network
// address; a public name (a reverse proxy, a domain) is never offered, because
// phones back up over the home network or a VPN only.

const PRIVATE_V4 = [
  /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^192\.168\.\d{1,3}\.\d{1,3}$/,
  /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/
];

/** Names that only a home network answers: Unraid's "tower.local", a router's
 *  ".lan" or ".home.arpa", or a bare machine name. */
const HOME_SUFFIXES = [".local", ".lan", ".home", ".home.arpa", ".internal"];

/** Whether a host name is a home-network one (never localhost: a phone cannot use it). */
export function isHomeNetworkHost(host: string): boolean {
  const name = host.toLowerCase();
  if (name === "localhost" || name.endsWith(".localhost")) return false;
  if (PRIVATE_V4.some((pattern) => pattern.test(name))) return true;
  // IPv6 in a URL keeps its brackets: unique-local addresses (fc00::/7).
  if (/^\[f[cd][0-9a-f]{2}:/.test(name)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(name) || name.startsWith("[")) return false;
  if (!name.includes(".")) return true;
  return HOME_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

/** The address the control panel is open at, when phones at home could use it:
 *  "http://192.168.2.10:4000". Null for a public name or localhost. */
export function homeNetworkAddress(here: { protocol: string; hostname: string; origin: string } = window.location): string | null {
  if (here.protocol !== "http:" && here.protocol !== "https:") return null;
  return isHomeNetworkHost(here.hostname) ? here.origin : null;
}
