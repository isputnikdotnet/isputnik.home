// An on-page developer console (Eruda) for devices with no DevTools of their own:
// an iPhone or iPad, where Safari's Web Inspector needs a Mac, or the installed
// app, which has no address bar to open one from.
//
//   …/any-page?debug     turn it on (remembered in this browser)
//   …/any-page?debug=0   turn it off again
//
// Remembered because the installed app (PWA) has no address bar: open it once
// with ?debug in Safari, add to Home Screen, and the console comes along. The
// flag is per browser and shows nothing the person's own browser does not
// already hold, so it needs no account role.
//
// Eruda is ~500 KB and is loaded with a dynamic import, so nobody downloads it
// unless the flag is on, and the service worker does not precache it
// (vite.config.ts precaches only what the shell imports statically).
//
// The CSP has no 'unsafe-eval', so typing JavaScript into Eruda's console does
// not run; the console log, network list, elements and storage views all work.

export const DEBUG_STORAGE_KEY = "isputnik-debug";
const PARAM = "debug";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Whether the console is wanted, updating the remembered choice when the URL asks. */
export function debugWanted(search: string, store: Store | null): boolean {
  const params = new URLSearchParams(search);
  if (params.has(PARAM)) {
    const value = (params.get(PARAM) ?? "").toLowerCase();
    const on = !["0", "off", "false", "no"].includes(value);
    try {
      if (on) store?.setItem(DEBUG_STORAGE_KEY, "1");
      else store?.removeItem(DEBUG_STORAGE_KEY);
    } catch { /* private mode: still honour the URL for this visit */ }
    return on;
  }
  try {
    return store?.getItem(DEBUG_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** The URL without the debug parameter, so it is not copied into shared links. */
export function withoutDebugParam(href: string): string | null {
  const url = new URL(href);
  if (!url.searchParams.has(PARAM)) return null;
  url.searchParams.delete(PARAM);
  return url.pathname + url.search + url.hash;
}

function storage(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Called once at boot; does nothing unless ?debug was given here or before. */
export function startDebugConsole(): void {
  const wanted = debugWanted(window.location.search, storage());
  // Before the router reads the URL, so no page ever sees ?debug.
  const clean = withoutDebugParam(window.location.href);
  if (clean) window.history.replaceState(window.history.state, "", clean);
  if (!wanted) return;
  void import("eruda")
    .then(({ default: eruda }) => eruda.init())
    .catch((err: unknown) => console.warn("Debug console failed to load", err));
}
