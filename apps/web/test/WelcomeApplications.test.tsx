import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn(), isAdminSession: () => true }));

const { api } = await import("../src/api");
const { WelcomePage } = await import("../src/pages/WelcomePage");
const { rememberSections, resetSections, currentSections, ALL_SECTIONS_ON } = await import("../src/app/sections");
const { resetApplicationsCache } = await import("../src/features/control/applications");
const { controlHref } = await import("../src/router");
const mockApi = vi.mocked(api);

// The setup guide's first and last steps (docs/application-setup-proposal.md,
// phase 1). Choosing applications is the Sections switches and nothing else; the
// last step lists what was chosen, with each one's status, and leaves for the first
// that still needs setup.

const user = {
  id: "u1",
  email: "admin@example.com",
  displayName: "Demo Admin",
  role: "admin" as const,
  theme: "dark" as const,
  protectedFromDelete: false,
  isActive: true,
  createdAt: "2026-09-01T00:00:00.000Z",
  deletedAt: null
};

type Sections = typeof ALL_SECTIONS_ON;
const NONE: Sections = Object.fromEntries(Object.keys(ALL_SECTIONS_ON).map((key) => [key, false])) as Sections;

/** A server with these sections and, optionally, a gallery library already there. */
function serve({ galleryLibrary = false }: { galleryLibrary?: boolean } = {}) {
  let sections: Sections = { ...currentSections() };
  mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/config" && init?.method === "PATCH") {
      sections = (JSON.parse(String(init.body)) as { sections: Sections }).sections;
      return { config: { defaultTheme: "orbit", sections } };
    }
    if (path === "/api/config") return { config: { defaultTheme: "orbit", sections } };
    if (path === "/api/apps/admin/status") return { apps: [] };
    if (path.startsWith("/api/library/") && path.endsWith("-libraries?manage=1")) {
      const rows = galleryLibrary && path.includes("gallery") ? [{ id: "g1", name: "Photos" }] : [];
      return { libraries: rows };
    }
    return null;
  });
}

const patches = () => mockApi.mock.calls.filter(([path, init]) => path === "/api/config" && (init as RequestInit | undefined)?.method === "PATCH");
const tile = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

beforeEach(() => {
  mockApi.mockReset();
  resetSections();
  resetApplicationsCache();
});

describe("choosing applications", () => {
  it("opens with nothing chosen, and Explore first changes nothing", async () => {
    const actor = userEvent.setup();
    serve();
    render(<WelcomePage user={user} onDone={() => {}} />);

    expect(await screen.findByRole("heading", { name: "What would you like to use?" })).toBeInTheDocument();
    expect(tile("Documents")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /Continue/ })).toBeDisabled();

    await actor.click(screen.getByRole("button", { name: "Explore first" }));
    expect(await screen.findByRole("heading", { name: /files/i, level: 2 })).toBeInTheDocument();
    expect(patches()).toHaveLength(0);
  });

  it("turns on what was chosen and off the rest — Documents alone included", async () => {
    const actor = userEvent.setup();
    serve();
    render(<WelcomePage user={user} onDone={() => {}} />);

    await actor.click(await screen.findByRole("button", { name: /^Documents/ }));
    expect(tile("Documents")).toHaveAttribute("aria-pressed", "true");
    await actor.click(screen.getByRole("button", { name: /Continue/ }));

    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(JSON.parse(String((patches()[0][1] as RequestInit).body))).toEqual({ sections: { ...NONE, documents: true } });
    expect(currentSections()).toEqual({ ...NONE, documents: true });
  });

  it("keeps an application that is already in use, ticked and on", async () => {
    const actor = userEvent.setup();
    serve({ galleryLibrary: true });
    render(<WelcomePage user={user} onDone={() => {}} />);

    await waitFor(() => expect(tile("Gallery")).toBeDisabled());
    expect(tile("Gallery")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/already have libraries or a connection stay on/)).toBeInTheDocument();

    await actor.click(tile("Documents"));
    await actor.click(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(JSON.parse(String((patches()[0][1] as RequestInit).body))).toEqual({ sections: { ...NONE, documents: true, gallery: true } });
  });

  it("starts from the sections when opened again", async () => {
    rememberSections({ ...NONE, stories: true, ebooks: true });
    serve();
    render(<WelcomePage user={user} onDone={() => {}} />);

    await screen.findByRole("heading", { name: "What would you like to use?" });
    expect(tile("Stories")).toHaveAttribute("aria-pressed", "true");
    expect(tile("Ebooks")).toHaveAttribute("aria-pressed", "true");
    expect(tile("Gallery")).toHaveAttribute("aria-pressed", "false");
  });
});

describe("the steps after the choice", () => {
  it("says Maps is not needed for Documents, and still shows it on request", async () => {
    const actor = userEvent.setup();
    rememberSections({ ...NONE, documents: true });
    serve();
    render(<WelcomePage user={user} onDone={() => {}} />);

    const maps = await screen.findByRole("button", { name: /^Maps/ });
    expect(maps).toHaveTextContent("Not needed for your choice");
    await actor.click(maps);
    expect(await screen.findByText("Not needed for Documents")).toBeInTheDocument();
    await actor.click(screen.getByRole("button", { name: "Show map settings" }));
    expect(screen.queryByText("Not needed for Documents")).toBeNull();
  });

  it("asks about Maps as before when an application that uses them is chosen", async () => {
    rememberSections({ ...NONE, documents: true, stories: true });
    serve();
    render(<WelcomePage user={user} onDone={() => {}} />);
    expect(await screen.findByRole("button", { name: /^Maps/ })).toHaveTextContent("What maps keep here");
  });

  it("ends on the chosen applications, and leaves for the first that needs setup", async () => {
    const actor = userEvent.setup();
    rememberSections({ ...NONE, documents: true, stories: true });
    serve();
    const onDone = vi.fn();
    render(<WelcomePage user={user} onDone={onDone} />);

    await actor.click(await screen.findByRole("button", { name: /^Where to start/ }));
    const list = (await screen.findByRole("heading", { name: "Where to start", level: 2 })).parentElement as HTMLElement;
    await waitFor(() => expect(within(list).getAllByRole("button").map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Documents/), expect.stringMatching(/^Stories/)
    ]));

    // Documents has no library yet, so it is the one to set up.
    await actor.click(await screen.findByRole("button", { name: "Set up Documents" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(controlHref("documentsSetup")));
  });
});
