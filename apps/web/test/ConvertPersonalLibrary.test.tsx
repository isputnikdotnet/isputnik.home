import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/SessionContext", async () => ({ SessionContext: (await import("react")).createContext(null), useSession: () => ({ user: { displayName: "Mia" } }) }));
vi.mock("../src/features/profile/PhonesSection", () => ({ PhonesSection: () => null }));
const { api } = await import("../src/api");
const { MyLibrarySection } = await import("../src/features/profile/MyLibrarySection");
const mockApi = vi.mocked(api);

const view = (library: { id: string; name: string }, releaseMakesNew = true) => ({
  library: { ...library, adoptedAt: null, sizeBytes: 100, items: 3 }, unavailable: null, sizeLimitBytes: null, releaseMakesNew
});

beforeEach(() => {
  mockApi.mockReset();
  window.history.replaceState({}, "", "/profile/library");
});

describe("Converting a personal library", () => {
  it("asks Public or Private, says what admins will see, and then shows the new personal library", async () => {
    const user = userEvent.setup();
    let converted = false;
    mockApi.mockImplementation(async (path) => {
      if (path === "/api/profile/personal-library/release") { converted = true; return { libraryId: "old", newLibraryId: "new", phones: 1 }; }
      return converted ? view({ id: "new", name: "Mia's library" }) : view({ id: "old", name: "Current Phone" });
    });
    render(<MyLibrarySection />);
    await user.click(await screen.findByRole("button", { name: "Convert library…" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Convert \"Current Phone\" to an ordinary library?")).toBeInTheDocument();
    expect(within(dialog).getByText(/only you can open it/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Administrators will see it/)).toBeInTheDocument();
    expect(within(dialog).getByText(/into a new, empty personal library/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Public" }));
    expect(within(dialog).getByText(/every member can view and download/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Convert library" }));

    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/profile/personal-library/release",
      { method: "POST", body: JSON.stringify({ visibility: "public" }) }));
    expect(await screen.findByText("\"Current Phone\" is now a Public library")).toBeInTheDocument();
    expect(screen.getByText(/Your new personal library is empty/)).toBeInTheDocument();
    expect(await screen.findByText("Mia's library")).toBeInTheDocument();
  });

  it("warns that phones wait when no new personal library can be made", async () => {
    const user = userEvent.setup();
    mockApi.mockResolvedValue(view({ id: "old", name: "Current Phone" }, false));
    render(<MyLibrarySection />);
    await user.click(await screen.findByRole("button", { name: "Convert library…" }));
    expect(await screen.findByText(/backups stop until an administrator turns one on/)).toBeInTheDocument();
  });
});
