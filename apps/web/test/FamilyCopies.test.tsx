import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/SessionContext", async () => ({ SessionContext: (await import("react")).createContext(null), useSession: () => ({ user: { displayName: "Mia" } }) }));
vi.mock("../src/features/profile/PhonesSection", () => ({ PhonesSection: () => null }));
const { api } = await import("../src/api");
const { FamilyCopies } = await import("../src/features/profile/FamilyCopies");
const { MyLibrarySection } = await import("../src/features/profile/MyLibrarySection");
const mockApi = vi.mocked(api);

const copy = (itemId: string, name: string) => ({
  itemId, relativePath: `Phone/${name}`, kind: "photo" as const, size: 2048, takenAt: null, coverUrl: null,
  matches: [{ itemId: `a-${itemId}`, libraryId: "archive", libraryName: "Archive", relativePath: `Holidays/${name}` }]
});
const view = (over: Record<string, unknown> = {}) => ({
  libraryId: "mine", targets: [{ id: "archive", name: "Archive" }], total: 2, totalBytes: 4096, pending: 0,
  checking: null, lastCheckedAt: null, lastError: null, page: 1, totalPages: 1,
  copies: [copy("m1", "beach.jpg"), copy("m2", "cake.jpg")], ...over
});

beforeEach(() => { mockApi.mockReset(); });

describe("Copies in family libraries", () => {
  it("opens from My library at its own address", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/profile/library");
    mockApi.mockImplementation(async (path) => path === "/api/profile/personal-library"
      ? { library: { id: "mine", name: "My photos", adoptedAt: null, sizeBytes: 100, items: 1 }, sizeLimitBytes: null }
      : view());
    render(<MyLibrarySection />);
    await user.click(await screen.findByRole("button", { name: "Copies in family libraries" }));
    expect(window.location.search).toBe("?show=copies");
    expect(await screen.findByText("Also in Archive › Holidays/beach.jpg")).toBeInTheDocument();
    window.history.replaceState({}, "", "/profile/library");
  });

  it("lists each copy with where it also is, and deletes only the ticked ones after a confirmation", async () => {
    const user = userEvent.setup();
    mockApi.mockImplementation(async (path, options) => {
      if (String(path).endsWith("/delete")) return { done: 1, notCopies: 0, locked: 0, missing: 0, failed: 0 };
      void options;
      return view();
    });
    render(<FamilyCopies onBack={() => {}} />);
    expect(await screen.findByText("2 files (4.00 KB) are already in a family library")).toBeInTheDocument();
    expect(screen.getByText("Compared with: Archive")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Select Phone/beach.jpg" }));
    await user.click(screen.getByRole("button", { name: "Delete 1 selected" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Delete 1 copy from My library?")).toBeInTheDocument();
    expect(within(dialog).getByText(/copies in family libraries are not touched/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete copies" }));

    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/profile/personal-library/family-copies/delete",
      { method: "POST", body: JSON.stringify({ itemIds: ["m1"] }) }));
    expect(await screen.findByText("Moved 1 copy to the Recycle Bin")).toBeInTheDocument();
  });

  it("asks to check files not compared yet, and says when nothing is a copy", async () => {
    const user = userEvent.setup();
    mockApi.mockImplementation(async (path) => String(path).endsWith("/check")
      ? view({ total: 0, copies: [], pending: 0 })
      : view({ total: 0, copies: [], pending: 3 }));
    render(<FamilyCopies onBack={() => {}} />);
    expect(await screen.findByText("3 files not compared yet")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Check now" })[0]);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/profile/personal-library/family-copies/check", { method: "POST" }));
    expect(await screen.findByText("No copies found")).toBeInTheDocument();
  });
});
