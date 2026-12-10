import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Device Sync's setup wizard (control/sections/DeviceSyncSetup.tsx): offered while
// phone backup is off, saves nothing until its last step, then saves the three
// answers — the server address always a real one — and opens the admin's own page
// under Users, the one place a member's library is turned on (owner, 2026-12-10).

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
// The page is open at a home-network address, so it is offered as the server's.
let pageAddress: string | null = "http://192.168.2.10:4000";
vi.mock("../src/features/control/sections/homeAddress", async (original) => ({
  ...(await original<typeof import("../src/features/control/sections/homeAddress")>()),
  homeNetworkAddress: () => pageAddress
}));
const { api } = await import("../src/api");
const { PhoneSyncSection } = await import("../src/features/control/sections/PhoneSyncSection");
const { SessionContext } = await import("../src/app/SessionContext");
const asAdmin = (node: React.ReactNode) => (
  <SessionContext.Provider value={{ user: { id: "admin-1" } as never, logout: async () => {}, isAdminSession: true }}>{node}</SessionContext.Provider>
);
const mockApi = vi.mocked(api);

let networks: Array<{ id: string; cidr: string; label: string | null }>;
let here: { ip: string; range: string; listed: boolean } | null;
let trusted: Array<{ cidr: string; label: string | null }>;
let writes: Array<{ path: string; method: string; body: unknown }>;

beforeEach(() => {
  networks = [];
  here = { ip: "192.168.2.37", range: "192.168.2.0/24", listed: false };
  trusted = [{ cidr: "10.8.0.0/24", label: "WireGuard" }];
  writes = [];
  pageAddress = "http://192.168.2.10:4000";
  window.history.replaceState({}, "", "/control/apps/gallery/device-sync");
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (options?.method && options.method !== "GET") {
      writes.push({ path, method: options.method, body: JSON.parse(String(options.body ?? "null")) });
      return {};
    }
    if (path === "/api/photo-sync/phones") return { phones: [] };
    if (path === "/api/photo-sync/networks") {
      return { networks, address: null, addressOutsideNetworks: false, here, trusted };
    }
    if (path === "/api/storage/personal-libraries") {
      return { settings: { enabled: false, storageRootId: null, folder: "Personal", sizeLimitGB: null }, libraries: [] };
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

/** Opens the wizard and walks it to its networks step. */
async function openNetworks() {
  render(<PhoneSyncSection />);
  await userEvent.click(await screen.findByRole("button", { name: "Set up phone backup" }));
  await screen.findByText("How phone backup works");
  await proceed();
  await screen.findByRole("heading", { name: "Where photos go" });
  await proceed();
  await screen.findByRole("heading", { name: "Which networks may send photos" });
}

describe("the phone backup setup wizard", () => {
  it("is offered only while phone backup is off", async () => {
    networks = [{ id: "n1", cidr: "192.168.2.0/24", label: "Home" }];
    render(<PhoneSyncSection />);
    await screen.findByText("On");
    expect(screen.queryByRole("button", { name: "Set up phone backup" })).toBeNull();
  });

  it("walks the five steps and saves the answers only at the end", async () => {
    render(asAdmin(<PhoneSyncSection />));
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

    // The address: the one this page is open at, shown and recommended.
    expect(screen.getByRole("radio", { name: /http:\/\/192\.168\.2\.10:4000/ })).toBeChecked();
    await proceed();

    expect(screen.getByText("Ready to turn on")).toBeInTheDocument();
    expect(screen.getAllByText("http://192.168.2.10:4000").length).toBeGreaterThan(0);
    expect(writes).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Turn on phone backup" }));

    await waitFor(() => expect(window.location.pathname).toBe("/control/members/admin-1"));
    expect(writes).toEqual([
      { path: "/api/storage/personal-libraries/settings", method: "PUT", body: expect.objectContaining({ enabled: true, storageRootId: "r2", sizeLimitGB: 250, folder: "Personal" }) },
      { path: "/api/photo-sync/networks", method: "POST", body: { cidr: "192.168.2.0/24", label: "Home network" } },
      { path: "/api/photo-sync/networks", method: "POST", body: { cidr: "10.8.0.0/24", label: "WireGuard" } },
      // Saved, always: the address phones are told is a real one.
      { path: "/api/photo-sync/address", method: "PUT", body: { address: "http://192.168.2.10:4000" } }
    ]);
  });

  it("asks for the address when the page isn't open at a home-network one", async () => {
    pageAddress = null;
    await openNetworks();
    await proceed();
    expect(screen.getByRole("radio", { name: /The address you opened iSputnik at/ })).toBeDisabled();
    await proceed();
    expect(screen.getByText(/Choose or type the address phones use/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Address"), "http://10.0.0.5:4000");
    await proceed();
    await userEvent.click(screen.getByRole("button", { name: "Turn on phone backup" }));
    await waitFor(() => expect(writes).toContainEqual({ path: "/api/photo-sync/address", method: "PUT", body: { address: "http://10.0.0.5:4000" } }));
  });

  it("asks for a network when the server can't tell the home network", async () => {
    here = null;
    await openNetworks();
    expect(screen.getByText("Your home network isn't known from here")).toBeInTheDocument();
    await proceed();
    expect(screen.getByText(/Tick a network or add one/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Range"), "192.168.1.0");
    await proceed();
    expect(screen.getByText(/Add the network you typed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText(/Type the range with its size/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Range"), "/24");
    await userEvent.type(screen.getByLabelText("Name (optional)"), "Home Wi-Fi");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("Home Wi-Fi")).toBeInTheDocument();
    await proceed();
    expect(screen.getByRole("heading", { name: "What phones are told" })).toBeInTheDocument();
  });

  it("adds and removes other networks, each with its name", async () => {
    await openNetworks();
    const add = async (range: string, name = "") => {
      await userEvent.type(screen.getByLabelText("Range"), range);
      if (name) await userEvent.type(screen.getByLabelText("Name (optional)"), name);
      await userEvent.click(screen.getByRole("button", { name: "Add" }));
    };
    await add("10.20.0.0/24", "VPN");
    await add("172.16.5.0/24", "Cabin");
    await userEvent.click(screen.getByRole("button", { name: "Remove 172.16.5.0/24" }));
    expect(screen.queryByText("Cabin")).toBeNull();
    await proceed();
    await proceed();
    await userEvent.click(screen.getByRole("button", { name: "Turn on phone backup" }));
    await waitFor(() => expect(writes.filter((write) => write.path === "/api/photo-sync/networks")).toEqual([
      { path: "/api/photo-sync/networks", method: "POST", body: { cidr: "192.168.2.0/24", label: "Home network" } },
      { path: "/api/photo-sync/networks", method: "POST", body: { cidr: "10.20.0.0/24", label: "VPN" } }
    ]));
  });

  it("never offers the same network twice", async () => {
    // The trusted list holds the home network (written another way), a copy of
    // another range, and a range inside the home network.
    trusted = [
      { cidr: "192.168.2.1/24", label: "LAN" },
      { cidr: "10.8.0.0/24", label: "WireGuard" },
      { cidr: "10.8.0.0/24", label: "WireGuard again" },
      { cidr: "192.168.2.128/25", label: "Upstairs" }
    ];
    await openNetworks();
    expect(screen.queryByLabelText(/LAN/)).toBeNull();
    expect(screen.queryByLabelText(/WireGuard again/)).toBeNull();
    // Inside the ticked home network: shown as included, not a second pick.
    expect(screen.getByLabelText(/Upstairs/)).toBeDisabled();
    expect(screen.getByText("Already included in Home network · 192.168.2.0/24")).toBeInTheDocument();

    // Typed again: refused, with what already covers it.
    await userEvent.type(screen.getByLabelText("Range"), "192.168.2.0/26");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("192.168.2.0/26 is already covered by Home network · 192.168.2.0/24.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Range"));
    await userEvent.type(screen.getByLabelText("Range"), "10.8.0.0/24");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("10.8.0.0/24 is WireGuard · 10.8.0.0/24 above: tick it there.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Range"));

    // A wider range added later takes the narrower ones in: only it is saved.
    await userEvent.type(screen.getByLabelText("Range"), "192.168.0.0/16");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByLabelText(/Your home network/)).toBeDisabled();
    await proceed();
    await proceed();
    await userEvent.click(screen.getByRole("button", { name: "Turn on phone backup" }));
    await waitFor(() => expect(writes.filter((write) => write.path === "/api/photo-sync/networks")).toEqual([
      { path: "/api/photo-sync/networks", method: "POST", body: { cidr: "192.168.0.0/16", label: "" } }
    ]));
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
