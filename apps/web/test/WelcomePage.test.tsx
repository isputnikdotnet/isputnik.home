import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn(), isAdminSession: () => true }));

const { api } = await import("../src/api");
const { WelcomePage } = await import("../src/pages/WelcomePage");
const { resetSections, currentSections } = await import("../src/app/sections");
const { resetApplicationsCache } = await import("../src/features/control/applications");
const mockApi = vi.mocked(api);

// The first run (docs/application-setup-proposal.md): applications with a folder row
// each, then Backups, then Done. A folder row's Continue approves the folder when no
// container holds it and makes the library; Backups start on the first time through.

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

type Sections = import("../src/app/sections").Sections;

interface Server {
  roots?: { id: string; name: string; path: string }[];
  suggestions?: Record<"gallery" | "ebook" | "audiobook" | "document", string[]>;
  libraryError?: string;
  onboardingPending?: boolean;
  backupEnabled?: boolean;
}

const NO_SUGGESTIONS = { gallery: [], ebook: [], audiobook: [], document: [] };

function serve(server: Server = {}) {
  let sections: Sections = { ...currentSections() };
  const roots = [...(server.roots ?? [])];
  let galleryLibraries: { id: string; name: string }[] = [];
  mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (path === "/api/config" && method === "PATCH") {
      sections = (JSON.parse(String(init!.body)) as { sections: Sections }).sections;
      return { config: { defaultTheme: "orbit", sections } };
    }
    if (path === "/api/config") return { config: { defaultTheme: "orbit", sections } };
    if (path === "/api/apps/admin/status") return { apps: [] };
    if (path === "/api/storage/suggested-folders") return { suggestions: server.suggestions ?? NO_SUGGESTIONS };
    if (path === "/api/storage/roots" && method === "POST") {
      const body = JSON.parse(String(init!.body)) as { name: string; path: string };
      roots.push({ id: `r${roots.length + 1}`, ...body });
      return { root: roots[roots.length - 1] };
    }
    if (path === "/api/storage/roots") return { roots };
    if (path === "/api/library/gallery-libraries" && method === "POST") {
      if (server.libraryError) throw new Error(server.libraryError);
      galleryLibraries = [{ id: "g1", name: "Photos" }];
      return { library: { id: "g1" } };
    }
    if (path.startsWith("/api/library/") && path.endsWith("-libraries?manage=1")) {
      return { libraries: path.includes("gallery") ? galleryLibraries : [] };
    }
    if (path === "/api/backups") return { settings: { retention: { full: 3, minimal: 7, database: 7 } }, backupPath: "/config/backups" };
    if (path === "/api/scheduled-jobs") {
      return { jobs: [{ key: "backup_full", enabled: server.backupEnabled ?? false, time: "03:30", dayOfWeek: 0, dayOfMonth: 1 }] };
    }
    if (path === "/api/setup/onboarding") return { pending: server.onboardingPending ?? true };
    if (path === "/api/storage/system-data") return { backups: { sameDiskAsDatabase: false } };
    return null;
  });
}

const calls = (path: string, method: string) =>
  mockApi.mock.calls.filter(([called, init]) => called === path && ((init as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;

beforeEach(() => {
  mockApi.mockReset();
  resetSections();
  resetApplicationsCache();
});

describe("a folder row", () => {
  it("offers the suggested folder already chosen, and Continue approves it and makes the library", async () => {
    const actor = userEvent.setup();
    serve({ suggestions: { ...NO_SUGGESTIONS, gallery: ["/media/Photos", "/media/Pictures"] } });
    render(<WelcomePage user={user} onDone={() => {}} />);

    await actor.click(await screen.findByRole("button", { name: /^Gallery/ }));
    const row = await screen.findByRole("group", { name: "Gallery" });
    expect(await within(row).findByRole("button", { name: "/media/Photos" })).toHaveAttribute("aria-pressed", "true");
    expect(within(row).getByRole("button", { name: "/media/Pictures" })).toHaveAttribute("aria-pressed", "false");

    await actor.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByRole("heading", { name: "A copy to go back to" })).toBeInTheDocument();
    expect(calls("/api/storage/roots", "POST").map(bodyOf)).toEqual([{ name: "Photos", path: "/media/Photos" }]);
    expect(calls("/api/library/gallery-libraries", "POST").map(bodyOf)).toEqual([{ name: "Photos", sourcePath: "/media/Photos" }]);

    // Done says what is scanning, and opens the photos just added.
    await actor.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("Photos is being scanned: it fills in while you look around.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Open Gallery" })).toBeInTheDocument();
  });

  it("uses the container that already holds the folder", async () => {
    const actor = userEvent.setup();
    serve({ roots: [{ id: "r1", name: "Media", path: "/media" }], suggestions: { ...NO_SUGGESTIONS, gallery: ["/media/Photos"] } });
    render(<WelcomePage user={user} onDone={() => {}} />);

    await actor.click(await screen.findByRole("button", { name: /^Gallery/ }));
    await screen.findByRole("button", { name: "/media/Photos" });
    await actor.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "A copy to go back to" });
    expect(calls("/api/storage/roots", "POST")).toHaveLength(0);
    expect(calls("/api/library/gallery-libraries", "POST")).toHaveLength(1);
  });

  it("makes nothing when the answer is Add later", async () => {
    const actor = userEvent.setup();
    serve({ suggestions: { ...NO_SUGGESTIONS, gallery: ["/media/Photos"] } });
    render(<WelcomePage user={user} onDone={() => {}} />);

    await actor.click(await screen.findByRole("button", { name: /^Gallery/ }));
    await screen.findByRole("button", { name: "/media/Photos" });
    await actor.click(screen.getByRole("button", { name: "Add later" }));
    await actor.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "A copy to go back to" });
    expect(calls("/api/library/gallery-libraries", "POST")).toHaveLength(0);
  });

  it("says why a folder could not be added, on its row, and stays", async () => {
    const actor = userEvent.setup();
    serve({ suggestions: { ...NO_SUGGESTIONS, gallery: ["/media/Photos"] }, libraryError: "Library source folder is missing or not accessible: /media/Photos" });
    render(<WelcomePage user={user} onDone={() => {}} />);

    await actor.click(await screen.findByRole("button", { name: /^Gallery/ }));
    await screen.findByRole("button", { name: "/media/Photos" });
    await actor.click(screen.getByRole("button", { name: /Continue/ }));
    const row = screen.getByRole("group", { name: "Gallery" });
    expect(await within(row).findByText(/missing or not accessible/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What would you like to use?" })).toBeInTheDocument();
  });
});

describe("the Backups screen", () => {
  it("starts on the first time through — nightly, keeping the last 7 — and Next saves that", async () => {
    const actor = userEvent.setup();
    serve();
    render(<WelcomePage user={user} onDone={() => {}} />);

    await actor.click(await screen.findByRole("button", { name: "Explore first" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Back up every night" })).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByText(/keeping the last 7/)).toBeInTheDocument();

    await actor.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByRole("heading", { name: "You're set", level: 2 })).toBeInTheDocument();
    expect(calls("/api/scheduled-jobs/backup_full", "PATCH").map(bodyOf)).toEqual([
      { enabled: true, frequency: "daily", time: "03:30", dayOfWeek: 0, dayOfMonth: 1 }
    ]);
    expect(calls("/api/backups/settings", "PATCH").map(bodyOf)).toEqual([{ retention: { full: 7 } }]);
  });

  it("shows what is set when opened again later, and saves nothing unchanged", async () => {
    const actor = userEvent.setup();
    serve({ onboardingPending: false, backupEnabled: false });
    render(<WelcomePage user={user} onDone={() => {}} />);

    await actor.click(await screen.findByRole("button", { name: "Explore first" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Back up every night" })).toHaveAttribute("aria-checked", "false"));
    await actor.click(screen.getByRole("button", { name: /Next/ }));
    await screen.findByRole("heading", { name: "You're set", level: 2 });
    expect(calls("/api/scheduled-jobs/backup_full", "PATCH")).toHaveLength(0);
    expect(calls("/api/backups/settings", "PATCH")).toHaveLength(0);
  });
});
