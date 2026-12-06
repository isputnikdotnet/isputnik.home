import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The address phones use, offered from where the control panel is open — only when
// that is plainly a home-network address — and never saved without a click.

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
let here: string | null = "http://192.168.2.10:4000";
vi.mock("../src/features/control/sections/homeAddress", async (original) => ({
  ...(await original<typeof import("../src/features/control/sections/homeAddress")>()),
  homeNetworkAddress: () => here
}));

// The rule itself, unmocked.
const { homeNetworkAddress, isHomeNetworkHost } = await vi.importActual<typeof import("../src/features/control/sections/homeAddress")>("../src/features/control/sections/homeAddress");
const { api } = await import("../src/api");
const { PhoneSyncSection } = await import("../src/features/control/sections/PhoneSyncSection");
const mockApi = vi.mocked(api);
let address: string | null;

beforeEach(() => {
  here = "http://192.168.2.10:4000";
  address = null;
  window.history.replaceState({}, "", "/control/apps/gallery/device-sync");
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/photo-sync/address") {
      address = (JSON.parse(String(options?.body)) as { address: string | null }).address;
      return { ok: true };
    }
    if (path === "/api/photo-sync/phones") return { phones: [] };
    if (path === "/api/photo-sync/networks") return { networks: [{ id: "n1", cidr: "192.168.2.0/24", label: "Home" }], address, addressOutsideNetworks: false };
    if (path === "/api/storage/personal-libraries") return null;
    if (path === "/api/storage/roots") return { roots: [] };
    return null;
  });
});

describe("which address is offered", () => {
  it("offers private and home-network names, with their port", () => {
    for (const host of ["192.168.2.10", "10.0.0.5", "172.20.1.4", "tower", "tower.local", "nas.lan", "box.home.arpa", "[fd12:3456::1]"]) {
      expect(isHomeNetworkHost(host), host).toBe(true);
    }
    expect(homeNetworkAddress({ protocol: "http:", hostname: "192.168.2.10", origin: "http://192.168.2.10:4000" })).toBe("http://192.168.2.10:4000");
  });

  it("never offers a public name, a public IP or localhost", () => {
    for (const host of ["home.example.com", "8.8.8.8", "172.32.0.1", "localhost", "127.0.0.1", "app.localhost", "[2001:db8::1]"]) {
      expect(isHomeNetworkHost(host), host).toBe(false);
    }
    expect(homeNetworkAddress({ protocol: "https:", hostname: "home.example.com", origin: "https://home.example.com" })).toBeNull();
  });
});

describe("Device Sync's address card", () => {
  it("saves the address this page is open at with one click", async () => {
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: /http:\/\/192\.168\.2\.10:4000.*Use it/ }));
    await waitFor(() => expect(address).toBe("http://192.168.2.10:4000"));
    expect(mockApi).toHaveBeenCalledWith("/api/photo-sync/address", { method: "PUT", body: JSON.stringify({ address: "http://192.168.2.10:4000" }) });
  });

  it("still lets another address be typed, offering this one in the window too", async () => {
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Use a different address/ }));
    const field = await screen.findByLabelText("Address");
    await userEvent.click(screen.getByRole("button", { name: "Use http://192.168.2.10:4000" }));
    expect(field).toHaveValue("http://192.168.2.10:4000");
    // Filled, not saved.
    expect(address).toBeNull();
  });

  it("asks as before when the page is open at a public name", async () => {
    here = null;
    render(<PhoneSyncSection />);
    expect(await screen.findByRole("button", { name: /Not set.*Set address/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Use it/ })).toBeNull();
  });
});
