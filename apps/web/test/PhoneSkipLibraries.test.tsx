import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn() }));
const { api } = await import("../src/api");
const { PhonesSection } = await import("../src/features/profile/PhonesSection");
const mockApi = vi.mocked(api);

const phonesView = (links: Array<{ libraryId: string; name: string }>) => ({
  unavailable: null, maxPhones: 5, usage: null,
  phones: [{ id: "p1", label: "Pixel", createdAt: "2026-11-05T10:00:00.000Z", lastSeen: null, lastIp: null, status: null, links }],
  linkable: [{ id: "archive", name: "Archive One" }, { id: "history", name: "Current Phone" }],
  setup: { address: null, host: null, port: null, path: "/dav", ssl: false, username: "mia@test.local", atHome: true }
});

beforeEach(() => { mockApi.mockReset(); });

describe("choosing which libraries a phone checks", () => {
  it("ticks the libraries it checks now and saves the new choice", async () => {
    const user = userEvent.setup();
    mockApi.mockImplementation(async (path) => String(path).endsWith("/links")
      ? phonesView([{ libraryId: "archive", name: "Archive One" }, { libraryId: "history", name: "Current Phone" }])
      : phonesView([{ libraryId: "history", name: "Current Phone" }]));
    render(<PhonesSection />);
    expect(await screen.findByText("Checks Current Phone before saving.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Check libraries…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("checkbox", { name: "Current Phone" })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: "Archive One" })).not.toBeChecked();
    await user.click(within(dialog).getByRole("checkbox", { name: "Archive One" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/profile/phones/p1/links",
      { method: "PUT", body: JSON.stringify({ libraryIds: ["archive", "history"] }) }));
    expect(await screen.findByText("Checks Archive One, Current Phone before saving.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers nothing when the member can't open a shared library", async () => {
    mockApi.mockResolvedValue({ ...phonesView([]), linkable: [] });
    render(<PhonesSection />);
    await screen.findByText("Pixel");
    expect(screen.queryByRole("button", { name: "Check libraries…" })).not.toBeInTheDocument();
  });
});
