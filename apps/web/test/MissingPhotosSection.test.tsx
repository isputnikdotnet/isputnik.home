import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn(), isAdminSession: () => true }));

const { api } = await import("../src/api");
const { MissingPhotosSection } = await import("../src/features/control/sections/MissingPhotosSection");
const mockApi = vi.mocked(api);

// Missing photos › Remove all now: every photo listed goes at once, whatever its
// auto-remove date, and only those — the page sends the ids it shows.

const photo = (id: string) => ({
  id, libraryId: "L1", libraryName: "Current Phone", path: `2026/${id}.jpg`, title: `${id}.jpg`,
  coverUrl: null, detectedAt: "2026-12-03T22:39:50.000Z", purgesAt: "2027-01-02T22:39:50.000Z"
});

function serve(items: ReturnType<typeof photo>[]) {
  let listed = items;
  mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/library/gallery/missing") return { items: listed, retentionDays: 30 };
    if (path === "/api/library/gallery/missing/remove" && init?.method === "POST") {
      listed = [];
      return { purged: items.length };
    }
    return null;
  });
}

beforeEach(() => { mockApi.mockReset(); });

describe("Remove all now", () => {
  it("removes every listed photo, before its auto-remove date, after a confirmation that counts them", async () => {
    const actor = userEvent.setup();
    serve([photo("a"), photo("b"), photo("c")]);
    render(<MissingPhotosSection />);

    await actor.click(await screen.findByRole("button", { name: "Remove all now" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Remove all 3 missing photos for good?")).toBeInTheDocument();
    await actor.click(within(dialog).getByRole("button", { name: "Remove 3 photos" }));

    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/gallery/missing/remove", {
      method: "POST",
      body: JSON.stringify({ ids: ["a", "b", "c"] })
    }));
    expect(await screen.findByText(/No missing photos|nothing/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove all now" })).toBeNull();
  });

  it("is not offered when nothing is missing", async () => {
    serve([]);
    render(<MissingPhotosSection />);
    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Remove all now" })).toBeNull();
  });
});
