import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The address phones use is optional (members are shown the one they open the app at,
// from home); an override can be typed, with this page's address offered in the window
// when it is plainly a home-network one — and never saved without a click.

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
  it("is optional: phone backup is on with a network alone, and members are shown their own address", async () => {
    render(<PhoneSyncSection />);
    expect(await screen.findByRole("button", { name: /The address each member uses.*Set address/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Use it/ })).toBeNull();
    expect(screen.getByText("On")).toBeInTheDocument();
  });

  it("still lets an override be typed, offering this page's address in the window", async () => {
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Set address/ }));
    const field = await screen.findByLabelText("Address");
    await userEvent.click(screen.getByRole("button", { name: "Use http://192.168.2.10:4000" }));
    expect(field).toHaveValue("http://192.168.2.10:4000");
    // Filled, not saved.
    expect(address).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save address" }));
    await waitFor(() => expect(address).toBe("http://192.168.2.10:4000"));
  });
});
