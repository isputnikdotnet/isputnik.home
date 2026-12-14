import { useIsMobile } from "./useIsMobile";

// Layout width does not tell us whether a browser can embed PDFs. In particular,
// Android tablets can use the desktop layout while their PDF iframe stays blank
// (including in the installed app). Keep the existing phone hand-off as well.
export function usePdfFallback(): boolean {
  const phone = useIsMobile();
  return phone || (typeof navigator !== "undefined" && (
    /Android/i.test(navigator.userAgent) || navigator.pdfViewerEnabled === false
  ));
}
