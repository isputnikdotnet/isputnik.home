import { useTranslation } from "react-i18next";
import type { SensitiveFinding } from "./types";

/** "a passport" when the paper was named by its title, else its kind ("an
 *  identity document"): what follows "Looks like". */
export function useSensitiveLabel(): (finding: SensitiveFinding) => string {
  const { t } = useTranslation();
  return (finding) => (finding.paper ? t(`documents.sensitive.paper.${finding.paper}`) : t(`documents.sensitive.kind.${finding.kind}`));
}
