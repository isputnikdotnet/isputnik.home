import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * A plain-text document drawn in the page, in the app's own type and colours, rather
 * than in a frame: the browser's own text/plain page follows the system's light or
 * dark mode, not the app's theme, and could come out light on light. React escapes
 * what it shows, so the file can never be markup here either.
 */
export function TextFile({ url }: { url: string }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState<{ url: string; text: string | null; failed: boolean }>({ url, text: null, failed: false });

  useEffect(() => {
    let live = true;
    setShown({ url, text: null, failed: false });
    fetch(url, { credentials: "same-origin" })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.text();
      })
      .then((text) => { if (live) setShown({ url, text, failed: false }); })
      .catch(() => { if (live) setShown({ url, text: null, failed: true }); });
    return () => { live = false; };
  }, [url]);

  return (
    <div className="document-view-text">
      {shown.failed ? (
        <p className="muted">{t("documents.textFile.failed")}</p>
      ) : shown.text === null || shown.url !== url ? (
        <p className="muted">{t("documents.text.loading")}</p>
      ) : (
        <pre>{shown.text}</pre>
      )}
    </div>
  );
}
