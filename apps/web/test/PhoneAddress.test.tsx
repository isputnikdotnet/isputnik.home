import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The server a phone is told (docs/photo-sync-plan.md, decision 2): the admin's
// address when one is set, else the address the member has iSputnik open at — only
// from home, only a home-network address (never a domain: a proxy hides the phone,
// owner 2026-12-10), never localhost. Home never guesses its own LAN address.

vi.mock("../src/api", () => ({ api: vi.fn() }));
let here = { protocol: "http:", hostname: "192.168.2.10", port: "4000" };
const actual = await vi.importActual<typeof import("../src/features/profile/phoneAddress")>("../src/features/profile/phoneAddress");
vi.mock("../src/features/profile/phoneAddress", async (original) => {
  const real = await original<typeof import("../src/features/profile/phoneAddress")>();
  return { ...real, phoneAddress: (setup: Parameters<typeof real.phoneAddress>[0]) => real.phoneAddress(setup, here) };
});
const { api } = await import("../src/api");
const { PhonesSection } = await import("../src/features/profile/PhonesSection");
const mockApi = vi.mocked(api);
const { phoneAddress } = actual;

const unset = { address: null, host: null, port: null, path: "/dav/", ssl: false, username: "mia@test.local" };

describe("which address a phone is told", () => {
  it("is the administrator's when one is set, wherever the member is", () => {
    const saved = { host: "192.168.1.10", port: 4000, ssl: false };
    expect(phoneAddress({ ...saved, atHome: false }, here)).toEqual({ ...saved, fromBrowser: false });
  });

  it("is the page's own address from home, when it is a home-network one", () => {
    expect(phoneAddress({ ...unset, atHome: true }, { protocol: "https:", hostname: "tower.local", port: "" }))
      .toEqual({ host: "tower.local", port: 443, ssl: true, fromBrowser: true });
    expect(phoneAddress({ ...unset, atHome: true }, { protocol: "http:", hostname: "192.168.2.10", port: "4000" }))
      .toEqual({ host: "192.168.2.10", port: 4000, ssl: false, fromBrowser: true });
    expect(phoneAddress({ ...unset, atHome: true }, { protocol: "http:", hostname: "[fd00::5]", port: "8080" }))
      .toMatchObject({ host: "fd00::5", port: 8080 });
  });

  it("is nothing at a domain name, which is usually a proxy the phone can't back up through", () => {
    expect(phoneAddress({ ...unset, atHome: true }, { protocol: "https:", hostname: "hub.example.com", port: "" })).toBeNull();
  });

  it("is nothing away from home, or at localhost", () => {
    expect(phoneAddress({ ...unset, atHome: false }, here)).toBeNull();
    for (const hostname of ["localhost", "127.0.0.1", "app.localhost", "[::1]"]) {
      expect(phoneAddress({ ...unset, atHome: true }, { protocol: "http:", hostname, port: "4000" }), hostname).toBeNull();
    }
  });
});

describe("the Phones setup card", () => {
  beforeEach(() => {
    here = { protocol: "http:", hostname: "192.168.2.10", port: "4000" };
    mockApi.mockReset();
  });

  const addPhone = async (atHome: boolean) => {
    const empty = { unavailable: null, maxPhones: 20, phones: [] as unknown[], setup: { ...unset, atHome } };
    mockApi.mockResolvedValueOnce(empty);
    mockApi.mockResolvedValue({ ...empty, added: { id: "p2", label: "Pixel", token: "isp_photo-sync_secret", setup: { ...unset, atHome } } });
    render(<PhonesSection />);
    return empty;
  };

  it("shows the address it is open at, from home, before and after adding a phone", async () => {
    await addPhone(true);
    expect(await screen.findByText("PhotoSync server: 192.168.2.10, port 4000, SSL off.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add a phone" }));
    fireEvent.change(screen.getByLabelText("Phone name"), { target: { value: "Pixel" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Add a phone" }).at(-1)!);
    expect(await screen.findByText("192.168.2.10")).toBeInTheDocument();
    expect(screen.getByText("4000")).toBeInTheDocument();
    expect(screen.queryByText(/No server address/)).toBeNull();
  });

  it("says to open it at home when the member is away", async () => {
    await addPhone(false);
    fireEvent.click(await screen.findByRole("button", { name: "Add a phone" }));
    fireEvent.change(screen.getByLabelText("Phone name"), { target: { value: "Pixel" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Add a phone" }).at(-1)!);
    expect(await screen.findByText("Open this at home to see the server")).toBeInTheDocument();
    expect(screen.queryByText("192.168.2.10")).toBeNull();
  });
});
