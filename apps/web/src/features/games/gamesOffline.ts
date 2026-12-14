import { useEffect, useState } from "react";

// Whether the games (isputnik.games behind /games) are stored on this device.
// The games keep themselves: their own service worker, scoped to /games/, stores
// the whole games app on the first visit after each release (no per-game
// download, unlike books and documents). Home and the games share an origin, so
// home can read that worker's cache by its name to offer the games when there
// is no connection. Keep the prefix in step with the games' sw/worker.js.
const GAMES_CACHE_PREFIX = "isputnik-games-";

export async function gamesStoredOffline(): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const names = await caches.keys();
    return names.some((name) => name.startsWith(GAMES_CACHE_PREFIX));
  } catch {
    return false;
  }
}

export function useGamesStoredOffline(): boolean {
  const [stored, setStored] = useState(false);
  useEffect(() => {
    let live = true;
    void gamesStoredOffline().then((found) => { if (live) setStored(found); });
    return () => { live = false; };
  }, []);
  return stored;
}
