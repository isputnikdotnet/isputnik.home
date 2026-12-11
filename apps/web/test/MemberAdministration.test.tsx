// User management (owner, 2026-12-10): an admin turns a member's personal library on
// or pauses it from their page, and adds people from ONE Add person — an invite link
// by default, or the account made on the spot.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn() }));
const { api } = await import("../src/api");
const { MemberPhonesCard } = await import("../src/features/control/members/MemberPhonesCard");
const { AddPersonDialog } = await import("../src/features/control/members/AddPersonDialog");
const mockApi = vi.mocked(api);

type Library = { id: string; sizeBytes: number; paused: boolean; empty?: boolean } | null;
let library: Library = null;
let cannotTurnOn: "off" | "no_folder" | null = null;
let writes: Array<{ path: string; method: string; body: unknown }> = [];

beforeEach(() => {
  library = null;
  cannotTurnOn = null;
  writes = [];
  mockApi.mockReset();
  mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") {
      const body = JSON.parse(String(init.body ?? "null"));
      writes.push({ path, method: init.method, body });
      if (path.startsWith("/api/storage/personal-libraries/members/")) {
        library = body.on ? { id: "lib", sizeBytes: 2048, paused: false } : { ...library!, paused: true };
        return { ok: true };
      }
      if (path === "/api/storage/personal-libraries/adopt" || path.endsWith("/hand-over")) {
        library = { id: "lib", sizeBytes: 4096, paused: false };
        return {};
      }
      if (path === "/api/invites") return { invite: { url: "https://home.example/join/abc" } };
      if (path === "/api/users") return { restored: false };
      return {};
    }
    if (path.startsWith("/api/photo-sync/members/")) return { library, cannotTurnOn: library ? null : cannotTurnOn, usage: null, phones: [] };
    if (path.startsWith("/api/library/gallery-libraries")) return { libraries: [{ id: "g1", name: "Mia's old phone", role: null, personal: null }, { id: "g2", name: "Family", role: "viewer", personal: null }] };
    if (path === "/api/storage/personal-libraries") return { libraries: [{ id: "o1", ownerName: "Leo", orphanedAt: "2026-11-01T00:00:00Z" }, { id: "p1", ownerName: "Ann", orphanedAt: null }] };
    if (path === "/api/groups") return { groups: [{ id: "grp-everyone", name: "Everyone" }, { id: "kids", name: "Kids" }] };
    throw new Error(`unexpected ${path}`);
  });
});

describe("a member's personal library", () => {
  // Linking a library is on the member's page, the one place (owner, 2026-12-10).
  it("can be an existing library: a gallery one, or a removed member's, confirmed first", async () => {
    const user = userEvent.setup();
    render(<MemberPhonesCard userId="mia" name="Mia" />);
    await user.click(await screen.findByRole("button", { name: /Use an existing library/ }));
    const select = await screen.findByLabelText("Library");
    const options = within(select).getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(["Choose…", "Mia's old phone", "Leo's library (member removed)"]);
    await user.selectOptions(select, "g:g1");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    const confirm = await screen.findByRole("alertdialog", { name: `Make "Mia's old phone" Mia's personal library?` });
    expect(writes).toEqual([]);
    await user.click(within(confirm).getByRole("button", { name: "Make it personal" }));
    await waitFor(() => expect(writes).toEqual([{ path: "/api/storage/personal-libraries/adopt", method: "POST", body: { libraryId: "g1", userId: "mia" } }]));
    await waitFor(() => expect(screen.getByRole("switch", { name: /Personal library/ })).toBeChecked());
  });

  it("offers an existing library instead while theirs is empty, saying it replaces it", async () => {
    library = { id: "lib", sizeBytes: 0, paused: false, empty: true };
    const user = userEvent.setup();
    render(<MemberPhonesCard userId="mia" name="Mia" />);
    await user.click(await screen.findByRole("button", { name: /Use an existing library instead/ }));
    expect(await screen.findByText(/Mia's current library is empty: it is removed/)).toBeInTheDocument();
  });

  it("offers no other library once theirs holds photos", async () => {
    library = { id: "lib", sizeBytes: 2048, paused: false, empty: false };
    render(<MemberPhonesCard userId="mia" name="Mia" />);
    await screen.findByRole("switch", { name: /Personal library/ });
    expect(screen.queryByRole("button", { name: /Use an existing library/ })).toBeNull();
  });

  it("is turned on by the admin with one switch", async () => {
    const user = userEvent.setup();
    render(<MemberPhonesCard userId="mia" name="Mia" />);
    const toggle = await screen.findByRole("switch", { name: /Personal library/ });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(writes).toEqual([{ path: "/api/storage/personal-libraries/members/mia", method: "PUT", body: { on: true } }]));
    await waitFor(() => expect(screen.getByRole("switch", { name: /Personal library/ })).toBeChecked());
  });

  it("is paused only after a confirmation that says nothing is deleted", async () => {
    library = { id: "lib", sizeBytes: 2048, paused: false };
    const user = userEvent.setup();
    render(<MemberPhonesCard userId="mia" name="Mia" />);
    await user.click(await screen.findByRole("switch", { name: /Personal library/ }));
    const confirm = await screen.findByRole("dialog", { name: "Pause Mia's personal library?" });
    expect(confirm).toHaveTextContent("Nothing is deleted");
    expect(writes).toEqual([]);
    await user.click(within(confirm).getByRole("button", { name: "Pause library" }));
    await waitFor(() => expect(writes).toEqual([{ path: "/api/storage/personal-libraries/members/mia", method: "PUT", body: { on: false } }]));
    expect(await screen.findByText(/Paused/)).toBeInTheDocument();
  });

  it("can't be turned on before personal libraries are set up, and says where to do that", async () => {
    cannotTurnOn = "no_folder";
    render(<MemberPhonesCard userId="mia" name="Mia" />);
    expect(await screen.findByRole("switch", { name: /Personal library/ })).toBeDisabled();
    expect(screen.getByRole("link", { name: /Set up personal libraries/ })).toHaveAttribute("href", "/control/apps/gallery/device-sync");
  });
});

describe("Add person", () => {
  it("makes an invite link by default, with the groups ticked", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    render(<AddPersonDialog onClose={() => {}} onCreated={onCreated} />);
    expect(screen.getByRole("button", { name: /Send an invite link/ })).toHaveAttribute("aria-pressed", "true");
    // Everyone is not offered: they are in it anyway.
    await user.click(await screen.findByRole("checkbox", { name: /Kids/ }));
    expect(screen.queryByRole("checkbox", { name: /Everyone/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create link" }));
    await waitFor(() => expect(writes).toEqual([{ path: "/api/invites", method: "POST", body: { role: "member", expiresInDays: 7, groupIds: ["kids"] } }]));
    expect(await screen.findByDisplayValue("https://home.example/join/abc")).toBeInTheDocument();
    expect(onCreated).toHaveBeenCalled();
  });

  it("creates the account itself when asked to", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AddPersonDialog onClose={onClose} onCreated={() => {}} />);
    await user.click(screen.getByRole("button", { name: /Create the account myself/ }));
    const create = screen.getByRole("button", { name: "Create user" });
    expect(create).toBeDisabled();
    await user.type(screen.getByLabelText("Display name"), "Zoe");
    await user.type(screen.getByLabelText("Email"), "zoe@example.com");
    await user.type(screen.getByLabelText("Password"), "longenough");
    await user.click(create);
    await waitFor(() => expect(writes).toEqual([{ path: "/api/users", method: "POST", body: { displayName: "Zoe", email: "zoe@example.com", password: "longenough", role: "member" } }]));
    expect(onClose).toHaveBeenCalled();
  });
});
