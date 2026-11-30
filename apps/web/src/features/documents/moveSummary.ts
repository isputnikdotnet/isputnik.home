import type { TFunction } from "i18next";
import type { MoveOutcome } from "./MoveDocuments";

/** What a move did, in a sentence or three: how many went, how many this person
 *  may not take out of their library, how many could not be moved and why. */
export function moveSummary(t: TFunction, outcome: MoveOutcome): string {
  return [
    outcome.moved > 0 ? t("documents.move.done", { count: outcome.moved, library: outcome.libraryName }) : t("documents.move.none"),
    outcome.forbidden > 0 ? t("documents.move.forbidden", { count: outcome.forbidden }) : "",
    outcome.failed > 0 ? t("documents.move.someFailed", { count: outcome.failed }) : "",
    outcome.problem ?? ""
  ].filter(Boolean).join(" ");
}
