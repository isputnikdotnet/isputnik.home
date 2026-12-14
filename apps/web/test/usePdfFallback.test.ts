import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePdfFallback } from "../src/shared/usePdfFallback";

afterEach(() => vi.restoreAllMocks());

describe("PDF preview fallback", () => {
  it.each([
    ["Android tablet Chrome", "Mozilla/5.0 (Linux; Android 14; Pixel Tablet) Chrome/131.0.0.0 Safari/537.36", true, false, true],
    ["Android tablet without a PDF viewer", "Mozilla/5.0 (Linux; Android 14; SM-X700)", false, false, true],
    ["desktop without a PDF viewer", "Mozilla/5.0 (Windows NT 10.0)", false, false, true],
    ["desktop with a PDF viewer", "Mozilla/5.0 (Windows NT 10.0)", true, false, false],
    ["phone", "Mozilla/5.0 (iPhone)", true, true, true]
  ])("chooses the appropriate preview for %s", (_name, userAgent, pdfViewerEnabled, narrow, expected) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
    const original = Object.getOwnPropertyDescriptor(navigator, "pdfViewerEnabled");
    Object.defineProperty(navigator, "pdfViewerEnabled", { configurable: true, value: pdfViewerEnabled });
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ ...matchMedia(query), matches: narrow }));
    try {
      const { result } = renderHook(() => usePdfFallback());
      expect(result.current).toBe(expected);
    } finally {
      if (original) Object.defineProperty(navigator, "pdfViewerEnabled", original);
      else Reflect.deleteProperty(navigator, "pdfViewerEnabled");
    }
  });
});
