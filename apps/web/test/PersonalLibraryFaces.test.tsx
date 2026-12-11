import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/SessionContext", async () => ({ SessionContext: (await import("react")).createContext(null), useSession: () => ({ user: { displayName: "Mia" } }) }));
vi.mock("../src/features/profile/PhonesSection", () => ({ PhonesSection: () => null }));
const { api } = await import("../src/api");
const { MyLibrarySection } = await import("../src/features/profile/MyLibrarySection");
const mockApi = vi.mocked(api);

const view = (faces: { allowed: boolean; enabled: boolean }) => ({
  library: { id: "mine", name: "Mia's library", adoptedAt: null, sizeBytes: 100, items: 3 },
  unavailable: null, sizeLimitBytes: null, releaseMakesNew: true, faces
});

beforeEach(() => {
  mockApi.mockReset();
  window.history.replaceState({}, "", "/profile/library");
});

describe("Face recognition on My library", () => {
  it("says an administrator has not allowed it, with nothing to press", async () => {
    mockApi.mockResolvedValue(view({ allowed: false, enabled: false }));
    render(<MyLibrarySection />);
    expect(await screen.findByText(/has not allowed face recognition/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Turn on…" })).toBeNull();
  });

  it("turns on after saying who sees what, then off after saying what is removed", async () => {
    const user = userEvent.setup();
    let enabled = false;
    mockApi.mockImplementation(async (path, init) => {
      if (path === "/api/profile/personal-library/faces") enabled = JSON.parse(String(init?.body)).enabled;
      return view({ allowed: true, enabled });
    });
    render(<MyLibrarySection />);

    await user.click(await screen.findByRole("button", { name: "Turn on…" }));
    const onDialog = await screen.findByRole("dialog");
    expect(within(onDialog).getByText(/nobody else, administrators included/)).toBeInTheDocument();
    await user.click(within(onDialog).getByRole("button", { name: "Turn on face recognition" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/profile/personal-library/faces",
      { method: "PUT", body: JSON.stringify({ enabled: true }) }));

    await user.click(await screen.findByRole("button", { name: "Turn off…" }));
    const offDialog = await screen.findByRole("alertdialog");
    expect(within(offDialog).getByText(/People you tagged by hand stay/)).toBeInTheDocument();
    await user.click(within(offDialog).getByRole("button", { name: "Turn off and remove faces" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/profile/personal-library/faces",
      { method: "PUT", body: JSON.stringify({ enabled: false }) }));
    expect(await screen.findByRole("button", { name: "Turn on…" })).toBeInTheDocument();
  });
});
