import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackupActivityView } from "../src/features/profile/backup-activity-types";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/SessionContext", async () => ({ SessionContext: (await import("react")).createContext(null), useSession: () => ({ user: { displayName: "Mia" } }) }));
vi.mock("../src/features/profile/PhonesSection", () => ({ PhonesSection: () => null }));
const { api } = await import("../src/api");
const { BackupActivity } = await import("../src/features/profile/BackupActivity");
const { MyLibrarySection } = await import("../src/features/profile/MyLibrarySection");
const mockApi = vi.mocked(api);
const at = new Date().toISOString();
const totals = { stored: { files: 12, bytes: 2048 }, present: { files: 3, bytes: 1024 }, failed: 2, suppressed: 0 };
const fixture = (): BackupActivityView => ({
  library: { id: "mine", name: "My photos", usedBytes: 10240, limitBytes: 20480 },
  phones: [{ id: "pixel", label: "Pixel", revoked: false }, { id: "old", label: "Old phone", revoked: true }],
  day: totals, daily: [{ day: at.slice(0, 10), ...totals }],
  startedAt: at, lastSuccessful: at, lastContact: at, updatedAt: at, retentionDays: 90,
  problems: [], recent: [{ id: 1, phoneId: "pixel", outcome: "failed", bytes: 0, problem: "checksum", at }],
  page: 1, totalPages: 1, total: 1
});

beforeEach(() => { mockApi.mockReset(); mockApi.mockResolvedValue(fixture()); });

describe("Backup activity", () => {
  it("opens from My library at a reloadable address and returns to the library", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/profile/library");
    mockApi.mockImplementation(async (path) => path === "/api/profile/personal-library"
      ? { library: { id: "mine", name: "My photos", adoptedAt: null, sizeBytes: 100, items: 1 }, sizeLimitBytes: null }
      : fixture());
    const mounted = render(<MyLibrarySection />);
    await user.click(await screen.findByRole("button", { name: "Backup activity" }));
    expect(window.location.search).toBe("?show=backup");
    await screen.findByLabelText("Backup activity at a glance");
    mounted.unmount();
    render(<MyLibrarySection />);
    await screen.findByLabelText("Backup activity at a glance");
    await user.click(screen.getByRole("link", { name: "My library" }));
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(await screen.findByRole("button", { name: "Backup activity" })).toBeInTheDocument();
  });

  it("separates successful files from failure markers in both chart units", async () => {
    const user = userEvent.setup();
    render(<BackupActivity onBack={() => {}} />);
    const summary = await screen.findByLabelText("Backup activity at a glance");
    expect(within(summary).getByText("12 files")).toBeInTheDocument();
    expect(within(summary).getByText("3 files")).toBeInTheDocument();
    expect(screen.getByText(/A failed attempt may have succeeded/)).toBeInTheDocument();
    const chart = screen.getByRole("figure", { name: "Daily activity" });
    expect(within(chart).getByRole("button")).toHaveAccessibleName(/Stored: 12 · Already present: 3 · 2 failed attempts/);
    await user.click(screen.getByRole("button", { name: "Data" }));
    expect(within(chart).getByRole("button")).toHaveAccessibleName(/Stored: 2.00 KB · Already present: 1.00 KB · 2 failed attempts/);
    await user.click(within(chart).getByText("Show daily values"));
    expect(within(chart).getByRole("cell", { name: "2.00 KB" })).toBeVisible();
    expect(screen.getByText(/Check PhotoSync on your phone to confirm/)).toBeInTheDocument();
  });

  it("requests phone, period, outcome and page filters and resets paging when filters change", async () => {
    const user = userEvent.setup();
    mockApi.mockImplementation(async (path) => ({ ...fixture(), page: Number(new URL(path, "http://x").searchParams.get("page")), totalPages: 3, total: 43 }));
    render(<BackupActivity onBack={() => {}} />);
    const pager = await screen.findByRole("navigation", { name: "Activity pages" });
    await user.click(within(pager).getByRole("button", { name: "Page 2" }));
    await waitFor(() => expect(mockApi).toHaveBeenLastCalledWith("/api/profile/backup-activity?days=30&page=2"));
    await user.click(screen.getByRole("button", { name: "Phone filter: All phones" }));
    await user.click(screen.getByRole("option", { name: "Old phone (revoked)" }));
    await waitFor(() => expect(mockApi).toHaveBeenLastCalledWith("/api/profile/backup-activity?days=30&page=1&phone=old"));
    await user.click(screen.getByRole("button", { name: "Period: Last 30 days" }));
    await user.click(screen.getByRole("option", { name: "Last 7 days" }));
    await waitFor(() => expect(mockApi).toHaveBeenLastCalledWith("/api/profile/backup-activity?days=7&page=1&phone=old"));
    await user.click(await screen.findByRole("button", { name: "View failed attempts" }));
    await waitFor(() => expect(mockApi).toHaveBeenLastCalledWith("/api/profile/backup-activity?days=7&page=1&phone=old&result=failed"));
  });

  it("shows an honest empty history and keeps intentional deletion separate", async () => {
    mockApi.mockResolvedValue({ ...fixture(), lastSuccessful: null, startedAt: null, recent: [], day: { ...totals, failed: 0 } });
    render(<BackupActivity onBack={() => {}} />);
    expect(await screen.findByText("None recorded")).toBeInTheDocument();
    expect(screen.getByText("No activity matches these filters.")).toBeInTheDocument();
    expect(screen.getByText(/Earlier uploads are not reconstructed/)).toBeInTheDocument();
    mockApi.mockResolvedValue({ ...fixture(), recent: [{ id: 2, phoneId: "pixel", outcome: "suppressed", bytes: 100, problem: null, at }] });
    await userEvent.click(screen.getByRole("button", { name: /Refresh/ }));
    expect(await screen.findByText("Kept deleted")).toBeInTheDocument();
    expect(screen.getByText(/Sending it again did not restore it/)).toBeInTheDocument();
  });

  it("does not display stale results under a failed filter request, and can retry", async () => {
    const user = userEvent.setup();
    render(<BackupActivity onBack={() => {}} />);
    await screen.findByLabelText("Backup activity at a glance");
    mockApi.mockRejectedValueOnce(new Error("Connection lost"));
    await user.click(screen.getByRole("button", { name: "Period: Last 30 days" }));
    await user.click(screen.getByRole("option", { name: "Last 90 days" }));
    expect(await screen.findByText("Connection lost")).toBeInTheDocument();
    expect(screen.queryByLabelText("Backup activity at a glance")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Refresh/ }));
    expect(await screen.findByLabelText("Backup activity at a glance")).toBeInTheDocument();
    expect(screen.queryByText("Connection lost")).not.toBeInTheDocument();
  });

  it("ignores an earlier response that arrives after the selected phone's response", async () => {
    const user = userEvent.setup();
    let resolveOld!: (value: BackupActivityView) => void;
    render(<BackupActivity onBack={() => {}} />);
    await screen.findByLabelText("Backup activity at a glance");
    mockApi.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    await user.click(screen.getByRole("button", { name: "Period: Last 30 days" }));
    await user.click(screen.getByRole("option", { name: "Last 7 days" }));
    mockApi.mockResolvedValue({ ...fixture(), day: { ...totals, stored: { files: 45, bytes: 100 } } });
    await user.click(screen.getByRole("button", { name: "Phone filter: All phones" }));
    await user.click(screen.getByRole("option", { name: "Pixel" }));
    expect(await screen.findByText("45 files")).toBeInTheDocument();
    await act(async () => { resolveOld(fixture()); });
    expect(screen.getByText("45 files")).toBeInTheDocument();
    expect(screen.queryByText("12 files")).not.toBeInTheDocument();
  });
});
