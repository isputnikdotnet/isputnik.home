import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn(), isAdminSession: () => true }));

const { api } = await import("../src/api");
const { FinishSetup, setupReminders } = await import("../src/features/control/sections/dashboard/FinishSetup");
const { rememberSections, resetSections, currentSections, ALL_SECTIONS_ON } = await import("../src/app/sections");
const { resetApplicationsCache } = await import("../src/features/control/applications");
const mockApi = vi.mocked(api);

// The Dashboard's "Finish setting up" card (docs/application-setup-proposal.md):
// read from real settings, at most five items, each dismissable, gone when done.

type Sections = typeof ALL_SECTIONS_ON;
const NONE = Object.fromEntries(Object.keys(ALL_SECTIONS_ON).map((key) => [key, false])) as Sections;

interface Server {
  galleryLibrary?: boolean;
  documentsLibrary?: boolean;
  backupsOn?: boolean;
  mailConfigured?: boolean;
  members?: number;
  encryption?: "off" | "locked" | "unlocked";
  /** The OCR engine's connection; HTTPS (reading) unless a test says otherwise. */
  ocr?: { transport: "http" | "https"; allowHttp: boolean };
  dismissed?: string[];
}

function serve(server: Server = {}) {
  let dismissed = [...(server.dismissed ?? [])];
  mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/config") return { config: { defaultTheme: "orbit", sections: currentSections() } };
    if (path === "/api/apps/admin/status") return { apps: [] };
    if (path.startsWith("/api/library/") && path.endsWith("-libraries?manage=1")) {
      if (path.includes("gallery") && server.galleryLibrary) return { libraries: [{ id: "g1", name: "Photos" }] };
      if (path.includes("document") && server.documentsLibrary) return { libraries: [{ id: "d1", name: "Papers" }] };
      return { libraries: [] };
    }
    if (path === "/api/scheduled-jobs") return { jobs: [{ key: "backup_full", enabled: server.backupsOn ?? false }, { key: "backup_minimal", enabled: false }] };
    if (path === "/api/config/mail") return { configured: server.mailConfigured ?? false };
    if (path === "/api/users") return { users: Array.from({ length: server.members ?? 1 }, (_, index) => ({ id: `u${index}` })) };
    if (path === "/api/library/manage/document-encryption") return { state: server.encryption ?? "off" };
    if (path === "/api/library/manage/document-ocr-connection") return server.ocr ?? { transport: "https", allowHttp: false };
    if (path === "/api/setup/reminders/dismiss") {
      dismissed = [...dismissed, (JSON.parse(String(init!.body)) as { key: string }).key];
      return { dismissed };
    }
    if (path === "/api/setup/reminders") return { dismissed };
    return null;
  });
}

beforeEach(() => {
  mockApi.mockReset();
  resetSections();
  resetApplicationsCache();
});

describe("Finish setting up", () => {
  it("lists what the chosen applications and the install still need, and links each to its page", async () => {
    rememberSections({ ...NONE, gallery: true, documents: true });
    serve({ documentsLibrary: true, members: 3 });
    render(<FinishSetup />);

    expect(await screen.findByRole("heading", { name: /Finish setting up/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("listitem").map((row) => row.querySelector("strong")?.textContent)).toEqual([
      "Finish setting up Gallery", "Backups are off", "Email isn't set up", "Documents aren't encrypted"
    ]));
    expect(screen.getByText("It has no library yet.")).toBeInTheDocument();
  });

  it("says when papers aren't being read because the engine's HTTP connection isn't trusted", async () => {
    rememberSections({ ...NONE, gallery: true, documents: true });
    serve({ documentsLibrary: true, members: 3, ocr: { transport: "http", allowHttp: false } });
    render(<FinishSetup />);

    await waitFor(() => expect(screen.getAllByRole("listitem").map((row) => row.querySelector("strong")?.textContent)).toEqual([
      "Finish setting up Gallery", "Papers aren't being read", "Backups are off", "Email isn't set up", "Documents aren't encrypted"
    ]));
    expect(screen.getAllByRole("link", { name: /Set up/ })[1]).toHaveAttribute("href", "/control/apps/documents/settings#document-ocr-connection");
  });

  it("lists reading only while it is paused", () => {
    const base = { sections: { ...ALL_SECTIONS_ON }, backupsOn: true, mailConfigured: true, members: 1, documentsEncryption: "unlocked" as const, dismissed: [] };
    const apps = { sections: { ...ALL_SECTIONS_ON }, containers: [], libraries: { document: [{ id: "d1", name: "Papers" }] } } as never;
    const keys = (paused: boolean) => setupReminders({ ...base, apps, documentsReadingPaused: paused }).map((item) => item.key);
    expect(keys(true)).toContain("documentsReading");
    expect(keys(false)).not.toContain("documentsReading");
  });

  it("says nothing once everything is set", async () => {
    rememberSections({ ...NONE, gallery: true });
    serve({ galleryLibrary: true, backupsOn: true, mailConfigured: true });
    render(<FinishSetup />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/setup/reminders"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("heading", { name: /Finish setting up/ })).toBeNull();
  });

  it("remembers a dismissal, and leaves it out from then on", async () => {
    const actor = userEvent.setup();
    rememberSections({ ...NONE, gallery: true });
    serve({ galleryLibrary: true, mailConfigured: true });
    render(<FinishSetup />);

    await actor.click(await screen.findByRole("button", { name: "Dismiss: Backups are off" }));
    expect(mockApi).toHaveBeenCalledWith("/api/setup/reminders/dismiss", { method: "POST", body: JSON.stringify({ key: "backups" }) });
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Finish setting up/ })).toBeNull());
  });
});

describe("setupReminders", () => {
  const facts = {
    sections: { ...ALL_SECTIONS_ON },
    apps: null,
    backupsOn: true,
    mailConfigured: false,
    members: 1,
    documentsEncryption: null,
    documentsReadingPaused: null,
    dismissed: []
  };

  it("lists no application after Explore first, and no email for a household of one", () => {
    expect(setupReminders(facts)).toEqual([]);
  });
});
