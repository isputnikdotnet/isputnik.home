import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The address phones use is one real address, saved (owner, 2026-12-10): this page's
// home-network address is offered and recommended, another can be typed, and nothing
// is saved without a click.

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
let proxy: "none" | "trusted" | "untrusted";

beforeEach(() => {
  here = "http://192.168.2.10:4000";
  address = null;
  proxy = "none";
  window.history.replaceState({}, "", "/control/apps/gallery/device-sync");
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/photo-sync/address") {
      address = (JSON.parse(String(options?.body)) as { address: string | null }).address;
      return { ok: true };
    }
    if (path === "/api/photo-sync/phones") return { phones: [] };
    if (path === "/api/photo-sync/networks") return { networks: [{ id: "n1", cidr: "192.168.2.0/24", label: "Home" }], address, addressOutsideNetworks: false, proxy };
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
  // ONE saved address, shown as itself (owner, 2026-12-10).
  it("says Not set until an address is saved", async () => {
    render(<PhoneSyncSection />);
    expect(await screen.findByRole("button", { name: /Not set.*Set/ })).toBeInTheDocument();
    expect(screen.getByText("On")).toBeInTheDocument();
  });

  it("shows the saved address itself", async () => {
    address = "http://192.168.2.10:4000";
    render(<PhoneSyncSection />);
    expect(await screen.findByRole("button", { name: /http:\/\/192\.168\.2\.10:4000.*Change/ })).toBeInTheDocument();
  });

  it("offers this page's address, recommended, and saves it only on Save", async () => {
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Not set/ }));
    const recommended = screen.getByRole("radio", { name: /http:\/\/192\.168\.2\.10:4000.*Recommended/ });
    expect(recommended).toBeChecked();
    expect(address).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save address" }));
    await waitFor(() => expect(address).toBe("http://192.168.2.10:4000"));
  });

  it("saves another address typed instead", async () => {
    address = "http://192.168.2.10:4000";
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Change/ }));
    const save = screen.getByRole("button", { name: "Save address" });
    expect(save).toBeDisabled();
    await userEvent.click(screen.getByRole("radio", { name: /Another address/ }));
    await userEvent.type(screen.getByLabelText("Address"), "http://10.0.0.5:4000");
    await userEvent.click(save);
    await waitFor(() => expect(address).toBe("http://10.0.0.5:4000"));
  });
});

// Opened by a domain behind a proxy (owner, 2026-12-10): the domain is never offered or
// handed to phones by itself; typed, it is warned about, never refused.
describe("behind a proxy", () => {
  it("says nobody gets an address while none is set and the page is at a name", async () => {
    here = null;
    render(<PhoneSyncSection />);
    expect(await screen.findByText(/are given no address until you set one/)).toBeInTheDocument();
  });

  it("warns that phones are refused through a proxy the server doesn't trust, and still saves", async () => {
    here = null;
    proxy = "untrusted";
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Not set/ }));
    expect(screen.queryByText(/Recommended/)).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: /Another address/ }));
    await userEvent.type(screen.getByLabelText("Address"), "https://hub.example.com");
    expect(screen.getByText("Phones can't back up through your proxy")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save address" }));
    await waitFor(() => expect(address).toBe("https://hub.example.com"));
  });

  it("only cautions about the internet when the proxy is trusted, and says nothing for a home address", async () => {
    here = null;
    proxy = "trusted";
    render(<PhoneSyncSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Not set/ }));
    await userEvent.click(screen.getByRole("radio", { name: /Another address/ }));
    const field = screen.getByLabelText("Address");
    await userEvent.type(field, "https://hub.example.com");
    expect(screen.getByText("Keep it off the internet")).toBeInTheDocument();
    expect(screen.queryByText("Phones can't back up through your proxy")).toBeNull();
    await userEvent.clear(field);
    await userEvent.type(field, "http://192.168.2.10:4000");
    expect(screen.queryByText("Keep it off the internet")).toBeNull();
  });

  it("flags a saved name the server can't see phones through", async () => {
    address = "https://hub.example.com";
    proxy = "untrusted";
    render(<PhoneSyncSection />);
    expect(await screen.findByText(/Phones going through your proxy are refused/)).toBeInTheDocument();
  });
});
