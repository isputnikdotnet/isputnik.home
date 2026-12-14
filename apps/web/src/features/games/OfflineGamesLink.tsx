import { useTranslation } from "react-i18next";
import { ChevronRight, Gamepad2 } from "lucide-react";

/** The games, offered where offline things are listed (the phone's offline
 *  Home, the Offline page) once they are stored on this device
 *  (`useGamesStoredOffline`). A full page load, not a route: /games is the
 *  games app's own, served by its worker. */
export function OfflineGamesLink() {
  const { t } = useTranslation();
  return (
    <a className="home-offline-games" href="/games/">
      <Gamepad2 size={22} aria-hidden="true" />
      <span className="home-offline-games-copy">
        <strong>{t("home.offlineGamesTitle")}</strong>
        <small>{t("home.offlineGamesBody")}</small>
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}
