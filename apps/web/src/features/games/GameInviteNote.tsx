import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronRight, Gamepad2, X } from "lucide-react";
import { api } from "../../api";
import { followRoute, FOR_YOU_PATH } from "../../router";
import { Button } from "../../shared/Button";
import { formatDate } from "../../shared/dates";
import { MessageBox } from "../../shared/MessageBox";
import { useIsMobile } from "../../shared/useIsMobile";
import { gameName } from "./GameRows";
import { gameMatchHref, refreshGamesSummary, useGamesSummary, type GameInvitation } from "./useGamesSummary";

/** Invitations drawn on Home; the rest are one link away on For you. */
const SHOWN = 2;

// An invitation to a game, at the top of Home where it cannot be missed
// (it used to wait only on For you). Answered here on the games' own API
// through the gateway, as For you does: Accept opens the board, Decline turns
// it down and the box goes. Nothing at all without the games or an invitation.
export function GameInviteNote() {
  const { t } = useTranslation(["common", "user"]);
  const summary = useGamesSummary();
  const isMobile = useIsMobile();
  const [busy, setBusy] = useState("");
  const [answered, setAnswered] = useState<string[]>([]);
  const [error, setError] = useState("");

  const invitations = (summary?.invitations ?? []).filter((card) => !answered.includes(card.id));
  if (invitations.length === 0 && !error) return null;

  const answer = async (card: GameInvitation, choice: "accept" | "decline") => {
    setBusy(card.id);
    setError("");
    try {
      await api(`/games/api/matches/${encodeURIComponent(card.id)}/${choice}`, { method: "POST" });
      setAnswered((ids) => [...ids, card.id]);
      refreshGamesSummary();
      if (choice === "accept") window.location.assign(gameMatchHref(card.game, card.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("user:games.answerFailed"));
    } finally {
      setBusy("");
    }
  };

  const more = invitations.length - SHOWN;
  return (
    <>
      {error && <MessageBox tone="error" title={t("user:games.answerFailed")}>{error}</MessageBox>}
      {invitations.slice(0, SHOWN).map((card) => {
        const name = gameName(card.game, t);
        return (
          <MessageBox
            key={card.id}
            tone="info"
            className={`home-game-invite${isMobile ? " is-compact" : ""}`}
            icon={<Gamepad2 size={18} aria-hidden="true" />}
            title={t("user:games.inviteTitle", { name: card.from.name, game: name })}
            action={
              <>
                <Button variant="primary" compact disabled={busy === card.id} onClick={() => void answer(card, "accept")} title={t("user:games.acceptTitle", { name })}>
                  <Check size={15} aria-hidden="true" /> {t("user:games.accept")}
                </Button>
                <Button variant="secondary" compact disabled={busy === card.id} onClick={() => void answer(card, "decline")} title={t("user:games.declineTitle")}>
                  <X size={15} aria-hidden="true" /> {t("user:games.decline")}
                </Button>
              </>
            }
          >
            <p className="home-game-invite-when">{t("user:games.inviteSent", { date: formatDate(card.createdAt) })}</p>
          </MessageBox>
        );
      })}
      {more > 0 && (
        <p className="home-game-invite-more">
          <a href={FOR_YOU_PATH} onClick={(event) => followRoute(event, FOR_YOU_PATH)}>
            {t("user:games.moreInvites", { count: more })} <ChevronRight size={15} aria-hidden="true" />
          </a>
        </p>
      )}
    </>
  );
}
