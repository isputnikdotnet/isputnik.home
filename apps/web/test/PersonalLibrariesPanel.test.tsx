import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn() }));

const { api } = await import("../src/api");
const { PersonalLibrariesPanel } = await import("../src/features/control/sections/storage/PersonalLibrariesPanel");
const mockApi = vi.mocked(api);

// Where personal libraries are made is ONE folder, said as a path; choosing a location
// and a folder name inside it is a dialog that shows the path before saving.

const roots = [
  { id: "media", name: "Demo media", path: String.raw`D:\Demo\media`, libraryCount: 9, createdAt: "", updatedAt: "" },
  { id: "restore", name: "Test", path: String.raw`D:\Restore`, libraryCount: 0, createdAt: "", updatedAt: "" }
];

let puts: unknown[] = [];

function view(settings: Record<string, unknown>) {
  const root = roots.find((r) => r.id === settings.storageRootId);
  return {
    settings: { enabled: true, storageRootId: "media", folder: "Personal", sizeLimitGB: null, ...settings },
    parentFolder: root ? `${root.path}\\${String(settings.folder ?? "Personal")}` : null,
    libraries: [{ id: "l1", name: "A", ownerId: "u1", ownerName: "Ann", orphanedAt: null, adoptedAt: null, pausedAt: null, createdAt: "", sizeBytes: 10, phones: 1 }]
  };
}

beforeEach(() => {
  puts = [];
  mockApi.mockReset();
  mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      puts.push(body);
      return view(body);
    }
    if (path === "/api/storage/personal-libraries") return view({ storageRootId: "media" });
    if (path === "/api/users") return { users: [] };
    if (path === "/api/groups") return { groups: [] };
    if (path.startsWith("/api/library/gallery-libraries")) return { libraries: [] };
    throw new Error(`unexpected ${path}`);
  });
});

describe("switching them on", () => {
  // The location and the switch are separate (owner, 2026-11-18): with no location
  // the row says so, as Allowed networks does, and the switch waits for one.
  it("says no location is chosen, and keeps the switch off until one is", async () => {
    const user = userEvent.setup();
    mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        puts.push(body);
        return view(body);
      }
      if (path === "/api/storage/personal-libraries") return view({ enabled: false, storageRootId: null });
      if (path === "/api/users") return { users: [] };
      if (path === "/api/groups") return { groups: [] };
      if (path.startsWith("/api/library/gallery-libraries")) return { libraries: [] };
      throw new Error(`unexpected ${path}`);
    });
    render(<PersonalLibrariesPanel storageRoots={roots} />);
    const toggle = await screen.findByRole("switch", { name: /Members may have a personal library/ });
    expect(toggle).toBeDisabled();
    const row = screen.getByRole("button", { name: /^No location yet/ });
    expect(row).toHaveTextContent("Choose");

    // Choosing saves the location only; switching on is the switch's.
    await user.click(row);
    const dialog = await screen.findByRole("dialog", { name: "Where personal libraries are made" });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts).toEqual([expect.objectContaining({ enabled: false, storageRootId: "media", folder: "Personal" })]));
    await waitFor(() => expect(toggle).not.toBeDisabled());
    await user.click(toggle);
    await waitFor(() => expect(puts[1]).toEqual(expect.objectContaining({ enabled: true, storageRootId: "media" })));
  });
});

describe("where personal libraries are made", () => {
  it("shows one folder, and changes it in a dialog that previews the path", async () => {
    const user = userEvent.setup();
    render(<PersonalLibrariesPanel storageRoots={roots} />);
    expect(await screen.findByText(String.raw`D:\Demo\media\Personal`)).toBeInTheDocument();
    const row = screen.getByRole("button", { name: /^Personal libraries location/ });
    expect(row).toHaveTextContent('Inside the library location "Demo media"');
    expect(row).toHaveTextContent("Change");
    // No list of every location on the page any more.
    expect(screen.queryByText(String.raw`D:\Restore`)).not.toBeInTheDocument();

    await user.click(row);
    const dialog = await screen.findByRole("dialog", { name: "Where personal libraries are made" });
    await user.selectOptions(within(dialog).getByLabelText("Library location"), "restore");
    const folder = within(dialog).getByLabelText("Folder name");
    await user.clear(folder);
    await user.type(folder, "Members");
    expect(within(dialog).getByText(String.raw`New personal libraries will be made in D:\Restore\Members.`)).toBeInTheDocument();
    expect(within(dialog).getByText("The 1 personal library already made stays where it is.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts).toEqual([expect.objectContaining({ storageRootId: "restore", folder: "Members" })]));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("links the admin's own library to its Manage page, and someone else's to its owner's page", async () => {
    mockApi.mockImplementation(async (path: string) => {
      if (path === "/api/storage/personal-libraries") {
        return {
          ...view({ storageRootId: "media" }),
          libraries: [
            { id: "mine", name: "Mine", ownerId: "me", ownerName: "Demo Admin", orphanedAt: null, adoptedAt: null, createdAt: "", sizeBytes: 10, phones: 2 },
            { id: "theirs", name: "Theirs", ownerId: "u2", ownerName: "TV Tester", orphanedAt: null, adoptedAt: null, createdAt: "", sizeBytes: 5, phones: 0 }
          ]
        };
      }
      if (path === "/api/users") return { users: [] };
      if (path === "/api/groups") return { groups: [] };
      if (path.startsWith("/api/library/gallery-libraries")) {
        return { libraries: [
          { id: "mine", name: "Mine", role: null, personal: {}, canManageLibrary: true },
          { id: "theirs", name: "Theirs", role: null, personal: {}, canManageLibrary: false }
        ] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<PersonalLibrariesPanel storageRoots={roots} />);
    expect(await screen.findByRole("link", { name: /Personal — Demo Admin/ })).toHaveAttribute("href", "/control/libraries/mine");
    // Private even to an admin: it leads to its owner's page, where it is turned on or paused.
    expect(await screen.findByRole("link", { name: /Personal — TV Tester/ })).toHaveAttribute("href", "/control/members/u2");
  });

  // Owner, 2026-12-10: no "who may have one" setting — an admin turns each member's
  // library on from their page, so the panel leads there.
  it("leads to members' pages to turn libraries on, and says which are paused", async () => {
    const base = view({ storageRootId: "media" });
    mockApi.mockImplementation(async (path: string) => {
      if (path === "/api/storage/personal-libraries") {
        return { ...base, libraries: [...base.libraries,
          { id: "l2", name: "B", ownerId: "u2", ownerName: "Bo", orphanedAt: null, adoptedAt: null, pausedAt: "2026-12-10T00:00:00Z", createdAt: "", sizeBytes: 20, phones: 0 }] };
      }
      if (path === "/api/users") return { users: [] };
      if (path.startsWith("/api/library/gallery-libraries")) return { libraries: [] };
      throw new Error(`unexpected ${path}`);
    });
    render(<PersonalLibrariesPanel storageRoots={roots} />);
    const who = await screen.findByRole("link", { name: /Who has one/ });
    expect(who).toHaveAttribute("href", "/control/members");
    expect(screen.queryByRole("button", { name: /^Access/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ann/ })).toHaveAttribute("href", "/control/members/u1");
    const bo = screen.getByRole("link", { name: /Bo/ });
    expect(bo).toHaveAttribute("href", "/control/members/u2");
    expect(bo).toHaveTextContent("Paused");
  });
});
