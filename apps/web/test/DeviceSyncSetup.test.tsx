import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Device Sync's setup wizard (control/sections/DeviceSyncSetup.tsx): offered while
// phone backup is off, saves nothing until its last step, then saves the three
// answers and opens Add a phone on the admin's own Profile.

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
const { api } = await import("../src/api");
const { PhoneSyncSection } = await import("../src/features/control/sections/PhoneSyncSection");
const mockApi = vi.mocked(api);

let networks: Array<{ id: string; cidr: string; label: string | null }>;
let here: { ip: string; range: string; listed: boolean } | null;
let writes: Array<{ path: string; method: string; body: unknown }>;

beforeEach(() => {
  networks = [];
  here = { ip: "192.168.2.37", range: "192.168.2.0/24", listed: false };
  writes = [];
  window.history.replaceState({}, "", "/control/apps/gallery/device-sync");
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (options?.method && options.method !== "GET") {
      writes.push({ path, method: options.method, body: JSON.parse(String(options.body ?? "null")) });
      return {};
    }
    if (path === "/api/photo-sync/phones") return { phones: [] };
    if (path === "/api/photo-sync/networks") {
      return { networks, address: null, addressOutsideNetworks: false, here, trusted: [{ cidr: "10.8.0.0/24", label: "WireGuard" }] };
    }
    if (path === "/api/storage/personal-libraries") {
      return { settings: { enabled: false, storageRootId: null, folder: "Personal", who: "everyone", subjects: [], sizeLimitGB: null }, libraries: [] };
    }
    if (path === "/api/storage/roots") {
      return { roots: [
        { id: "r1", name: "Backup", path: "/media/backup", libraryCount: 0, createdAt: "", updatedAt: "" },
        { id: "r2", name: "Photos", path: "/media/photos", libraryCount: 3, createdAt: "", updatedAt: "" }
      ] };
    }
    return null;
  });
});

const proceed = () => userEvent.click(screen.getByRole("button", { name: /Continue/ }));

describe("the phone backup setup wizard", () => {
  it("is offered only while phone backup is off", async () => {
    networks = [{ id: "n1", cidr: "192.168.2.0/24", label: "Home" }];
    render(<PhoneSyncSection />);
    await screen.findByText("On");
    expect(screen.queryByRole("button", { name: "Set up phone backup" })).toBeNull();
  });

  it("walks the five steps and saves the answers only at the end", async () => {
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Set up phone backup" }));
    expect(await screen.findByText("How phone backup works")).toBeInTheDocument();
    await proceed();

    // Where photos go: the location already holding libraries is found and chosen.
    expect(await screen.findByLabelText(/\/media\/photos/)).toBeChecked();
    expect(screen.getByText("Found")).toBeInTheDocument();
    expect(screen.getByText("/media/photos/Personal")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "250 GB" }));
    await proceed();

    // Which networks: the admin's own, ticked; a trusted one offered unticked.
    expect(screen.getByLabelText(/Your home network · 192\.168\.2\.0\/24/)).toBeChecked();
    expect(screen.getByLabelText(/WireGuard · 10\.8\.0\.0\/24/)).not.toBeChecked();
    await userEvent.click(screen.getByLabelText(/WireGuard/));
    await proceed();

    // The address: each member's own, the default.
    expect(screen.getByLabelText(/The address each member opens iSputnik at/)).toBeChecked();
    await proceed();

    expect(screen.getByText("Ready to turn on")).toBeInTheDocument();
    expect(writes).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Turn on and add my phone" }));

    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/profile/library?add=phone"));
    expect(writes).toEqual([
      { path: "/api/storage/personal-libraries/settings", method: "PUT", body: expect.objectContaining({ enabled: true, storageRootId: "r2", sizeLimitGB: 250, folder: "Personal" }) },
      { path: "/api/photo-sync/networks", method: "POST", body: { cidr: "192.168.2.0/24", label: "Home network" } },
      { path: "/api/photo-sync/networks", method: "POST", body: { cidr: "10.8.0.0/24", label: "WireGuard" } }
    ]);
  });

  it("asks for a range when the server can't tell the home network", async () => {
    here = null;
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Set up phone backup" }));
    await screen.findByText("How phone backup works");
    await proceed();
    await screen.findByRole("heading", { name: "Where photos go" });
    await proceed();
    expect(screen.getByText("Your home network isn't known from here")).toBeInTheDocument();
    await proceed();
    expect(screen.getByText(/Tick a network or type a range/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Another range (optional)"), "192.168.1.0");
    await proceed();
    expect(screen.getByText(/Type the range with its size/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Another range (optional)"), "/24");
    await proceed();
    expect(screen.getByRole("heading", { name: "What phones are told" })).toBeInTheDocument();
  });

  it("changes nothing when closed", async () => {
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Set up phone backup" }));
    await screen.findByText("How phone backup works");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("How phone backup works")).toBeNull();
    expect(writes).toEqual([]);
  });
});
