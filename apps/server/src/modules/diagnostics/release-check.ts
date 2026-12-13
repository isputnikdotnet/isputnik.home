// "A new release is available" (docs/admin-alerts-plan.md, A3): once a day, when
// System Settings › Alerts allows it, ask GitHub which release is the latest and
// raise an Info alert when it is newer than what runs here. Cleared once this
// server runs it (or newer), or when the check is turned off. The request carries
// nothing about this server: an anonymous GET of a public page.
import { config } from "../../config.js";
import { alertSettings, clearAlert, raiseAlert } from "../../core/alerts.js";

const LATEST_URL = "https://api.github.com/repos/isputnikdotnet/isputnik.home/releases/latest";
const RELEASES_PAGE = "https://github.com/isputnikdotnet/isputnik.home/releases";
const TIMEOUT_MS = 10_000;

/** -1, 0 or 1, numeric part by part; anything after a "-" is ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string) => version.replace(/^v/i, "").split("-")[0].split(".").map((part) => Number.parseInt(part, 10) || 0);
  const left = parts(a);
  const right = parts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

type Fetcher = (url: string) => Promise<{ tag: string; url: string | null } | null>;

const fromGitHub: Fetcher = async (url) => {
  const response = await fetch(url, {
    headers: { accept: "application/vnd.github+json", "user-agent": "isputnik-home-release-check" },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { tag_name?: unknown; html_url?: unknown };
  return typeof body.tag_name === "string" ? { tag: body.tag_name, url: typeof body.html_url === "string" ? body.html_url : null } : null;
};

let defaultFetcher: Fetcher = fromGitHub;

/** Tests: who answers "which is the latest release" (null: back to GitHub). */
export function setReleaseFetcher(fetcher: Fetcher | null): void {
  defaultFetcher = fetcher ?? fromGitHub;
  lastDay = null;
}

/** One look: raise, clear, or (GitHub not answering) leave things as they are. */
export async function checkForRelease(current = config.version, fetcher: Fetcher = defaultFetcher): Promise<"newer" | "current" | "off" | "unknown"> {
  if (!alertSettings().releaseCheck) {
    clearAlert("newRelease", "latest");
    return "off";
  }
  let latest: Awaited<ReturnType<Fetcher>>;
  try {
    latest = await fetcher(LATEST_URL);
  } catch {
    return "unknown";
  }
  if (!latest) return "unknown";
  const version = latest.tag.replace(/^v/i, "");
  if (compareVersions(version, current) > 0) {
    raiseAlert("newRelease", "latest", { level: "info", params: { version, running: current, url: latest.url ?? RELEASES_PAGE }, count: 0 });
    return "newer";
  }
  clearAlert("newRelease", "latest");
  return "current";
}

let lastDay: string | null = null;

/** From the health sweep: once a day (the first sweep of the day). */
export async function maybeCheckForRelease(at = new Date()): Promise<void> {
  const day = at.toISOString().slice(0, 10);
  if (lastDay === day) return;
  lastDay = day;
  await checkForRelease();
}
