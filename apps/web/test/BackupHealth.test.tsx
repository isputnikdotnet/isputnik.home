import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackupHealthView } from "../src/features/control/sections/BackupHealth";

vi.mock("../src/api", () => ({ api: vi.fn() }));
const { api } = await import("../src/api");
const { BackupHealth } = await import("../src/features/control/sections/BackupHealth");
const { PhoneSyncSection } = await import("../src/features/control/sections/PhoneSyncSection");
const { MemberPhonesCard } = await import("../src/features/control/members/MemberPhonesCard");
const mockApi = vi.mocked(api);
const at = new Date().toISOString();
const fixture = (): BackupHealthView => ({ enabled: true, updatedAt: at, members: Array.from({ length: 12 }, (_, n) => ({
  id: `user-${n}`, name: `User ${String(n).padStart(2, "0")}`, state: n === 1 ? "attention" : "waiting",
  library: { usedBytes: 1024, limitBytes: 10240, nearLimit: false }, lastContact: at, lastSuccessful: null,
  phones: [{ id: `phone-${n}`, label: "Pixel", lastContact: at, lastSuccessful: null, network: "Home Wi-Fi", stale: n === 1, problem: null }]
})) });
beforeEach(() => {
  mockApi.mockReset();
  mockApi.mockResolvedValue(fixture());
  window.history.replaceState({}, "", "/control/apps/gallery/device-sync?show=health");
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

describe("admin Backup health", () => {
  it("pages all users and resets the page for search and attention filters", async () => {
    const user = userEvent.setup();
    render(<BackupHealth />);
    await screen.findByRole("link", { name: "User 00" });
    expect(screen.queryByRole("link", { name: "User 10" })).not.toBeInTheDocument();
    await user.click(within(screen.getByRole("navigation", { name: "User pages" })).getByRole("button", { name: "Page 2" }));
    expect(screen.getByRole("link", { name: "User 10" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Find a user"), "User 01");
    expect(screen.getByRole("link", { name: "User 01" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "User pages" })).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Find a user"));
    await user.click(screen.getByRole("button", { name: "Health filter: All users" }));
    await user.click(screen.getByRole("option", { name: "Needs attention" }));
    expect(screen.getByRole("link", { name: "User 01" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "User 00" })).not.toBeInTheDocument();
  });

  it("opens a user's reloadable page and links to phone management without owner analytics", async () => {
    const user = userEvent.setup();
    const mounted = render(<PhoneSyncSection />);
    await user.click(await screen.findByRole("link", { name: "User 01" }));
    expect(window.location.search).toBe("?show=health%3Auser-1");
    expect(await screen.findByRole("heading", { name: "Backup health · User 01" })).toBeInTheDocument();
    mounted.unmount();
    render(<PhoneSyncSection />);
    await screen.findByRole("heading", { name: "Backup health · User 01" });
    expect(screen.getByRole("link", { name: "Pixel" })).toHaveAttribute("href", "/control/apps/gallery/device-sync?show=phone%3Aphone-1");
    expect(screen.getByRole("link", { name: "Manage user" })).toHaveAttribute("href", expect.stringContaining("user-1"));
    expect(screen.getByText("No contact for at least a week.")).toBeInTheDocument();
    expect(mockApi.mock.calls.every(([url]) => url === "/api/photo-sync/health")).toBe(true);
    expect(screen.queryByText("Daily activity")).not.toBeInTheDocument();
  });

  it("links from a user's phone card to that user's health page", async () => {
    mockApi.mockResolvedValue({ library: { id: "lib", sizeBytes: 0, paused: false }, cannotTurnOn: null, phones: [] });
    render(<MemberPhonesCard userId="mia" name="Mia" />);
    expect(await screen.findByRole("link", { name: "Backup health" })).toHaveAttribute("href", "/control/apps/gallery/device-sync?show=health%3Amia");
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/photo-sync/members/mia"));
  });

  it("handles a removed user, disabled backup and a failed request without inventing health", async () => {
    const user = userEvent.setup();
    mockApi.mockRejectedValueOnce(new Error("Connection lost"));
    const mounted = render(<BackupHealth userId="gone" />);
    expect(await screen.findByText("Connection lost")).toBeInTheDocument();
    expect(screen.queryByLabelText("Backup health summary")).not.toBeInTheDocument();
    mockApi.mockResolvedValue({ ...fixture(), enabled: false });
    await user.click(screen.getByRole("button", { name: /Refresh/ }));
    expect(await screen.findByText("User not found")).toBeInTheDocument();
    expect(screen.getByText("Phone backup is off")).toBeInTheDocument();
    mounted.rerender(<BackupHealth userId="user-0" />);
    expect(screen.getByRole("heading", { name: "Backup health · User 00" })).toBeInTheDocument();
    expect(within(screen.getByLabelText("Backup health summary")).getByText("None recorded")).toBeInTheDocument();
  });

  it("keeps the latest response when an earlier refresh finishes late", async () => {
    let resolveOld!: (value: BackupHealthView) => void;
    mockApi.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    render(<BackupHealth />);
    await userEvent.click(screen.getByRole("button", { name: /Refresh/ }));
    await screen.findByRole("link", { name: "User 00" });
    await act(async () => { resolveOld({ ...fixture(), members: [] }); });
    expect(screen.getByRole("link", { name: "User 00" })).toBeInTheDocument();
  });
});
