import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { AlertsSection } from "../src/features/control/sections/AlertsSection";
import { AlertBadge } from "../src/features/control/alerts/AlertBadge";
import type { AdminAlert } from "../src/features/control/alerts/useAdminAlerts";

// Admin alerts (docs/admin-alerts-plan.md, A1): the Dashboard's Alerts tab and
// the badge on the Control panel link.
vi.mock("../src/api", () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

const hourAgo = new Date(Date.now() - 3600_000).toISOString();
const base = { firstAt: hourAgo, lastAt: hourAgo, count: 1, closedAt: null, closedByName: null } as const;
let alerts: AdminAlert[];

beforeEach(() => {
  mockApi.mockReset();
  alerts = [
    { ...base, id: "a1", kind: "folderMissing", key: "books", level: "critical", state: "open", params: { libraryId: "books", library: "Books" } },
    { ...base, id: "a2", kind: "ipBlocked", key: "recent", level: "critical", state: "open", count: 3, params: { ips: ["203.0.113.9"], signIns: 7 } },
    { ...base, id: "a3", kind: "appDown", key: "video", level: "warning", state: "cleared", closedAt: hourAgo, params: { app: "video" } }
  ];
  mockApi.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === "/api/admin/alerts") return { alerts, open: { critical: 2, warning: 0, info: 0 } };
    if (path === "/api/admin/alerts/dismiss") {
      const { ids } = JSON.parse(String(options?.body)) as { ids: string[] };
      alerts = alerts.map((alert) => (ids.includes(alert.id) ? { ...alert, state: "dismissed", closedAt: new Date().toISOString(), closedByName: "Dad" } : alert));
      return { dismissed: ids.length, open: { critical: 1, warning: 0, info: 0 } };
    }
    if (path === "/api/admin/alerts/count") return { open: { critical: 1, warning: 0, info: 0 } };
    throw new Error(`unexpected ${path}`);
  });
});

describe("the Alerts tab", () => {
  it("words each alert, with its count and the page that deals with it, open ones apart", async () => {
    render(<AlertsSection />);
    expect(await screen.findByText("The folder of Books cannot be found")).toBeInTheDocument();
    expect(screen.getByText("3 addresses were blocked after repeated failures")).toBeInTheDocument();
    expect(screen.getByText("7 sign-in attempts among them. Latest: 203.0.113.9")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open library/ })).toHaveAttribute("href", expect.stringContaining("books"));
    const closed = screen.getByRole("region", { name: "Cleared or dismissed lately" });
    expect(within(closed).getByText("Video is not answering")).toBeInTheDocument();
    expect(within(closed).queryByRole("button", { name: "Dismiss" })).toBeNull();
  });

  it("dismisses one, which moves it among the closed with who did it", async () => {
    render(<AlertsSection />);
    await screen.findByText("The folder of Books cannot be found");
    const open = screen.getByRole("region", { name: /^Open/ });
    await userEvent.click(within(open).getAllByRole("button", { name: "Dismiss" })[0]);
    expect(mockApi).toHaveBeenCalledWith("/api/admin/alerts/dismiss", { method: "POST", body: JSON.stringify({ ids: ["a1"] }) });
    const closed = await screen.findByRole("region", { name: "Cleared or dismissed lately" });
    expect(await within(closed).findByText("The folder of Books cannot be found")).toBeInTheDocument();
    expect(within(closed).getByText(/Dismissed by Dad/)).toBeInTheDocument();
  });
});

describe("A2's alerts", () => {
  it("words a failing job and papers that look sensitive, with where to deal with them", async () => {
    alerts = [
      { ...base, id: "b1", kind: "jobFailing", key: "nightly", level: "warning", state: "open", params: { job: "nightly", label: "Nightly thing", failed: 3 } },
      { ...base, id: "b2", kind: "sensitiveFound", key: "outstanding", level: "info", state: "open",
        params: { documentCount: 2, photoCount: 1, documents: { payment_card: 1, tax_social: 1 }, photos: { identity: 1 }, fresh: 1 } }
    ];
    render(<AlertsSection />);
    expect(await screen.findByText("The scheduled job “Nightly thing” failed 3 times in a row")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open scheduled jobs/ })).toHaveAttribute("href", "/control/infrastructure/scheduled-jobs");
    expect(screen.getByText("2 papers and 1 photo look sensitive")).toBeInTheDocument();
    expect(screen.getByText("1 new since yesterday. They look like an identity document (1), a bank card (1), a tax or social number (1).")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Show the papers/ })).toHaveAttribute("href", "/documents?sensitive");
  });

  it("words a container refusing its pairing and a new release (A3)", async () => {
    alerts = [
      { ...base, id: "c1", kind: "appSecretRefused", key: "games", level: "warning", state: "open", params: { app: "games" } },
      { ...base, id: "c2", kind: "newRelease", key: "latest", level: "info", state: "open", params: { version: "4.200.0", running: "4.113.0", url: "https://example.test/r" } }
    ];
    render(<AlertsSection />);
    expect(await screen.findByText("Games refuses this server's pairing")).toBeInTheDocument();
    expect(screen.getByText("Version 4.200.0 is available")).toBeInTheDocument();
    expect(screen.getByText("This server runs 4.113.0.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /See what's new/ })).toHaveAttribute("target", "_blank");
  });
});

describe("documents locked", () => {
  it("says why and links to the unlock", async () => {
    alerts = [{ ...base, id: "l1", kind: "documentsLocked", key: "documents", level: "warning", state: "open", params: { reason: "restart" } }];
    render(<AlertsSection />);
    expect(await screen.findByText("Documents are locked")).toBeInTheDocument();
    expect(screen.getByText(/Since the server restarted, nobody can open any document/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Unlock documents/ })).toHaveAttribute("href", "/control/apps/documents/settings#document-encryption");
  });
});

describe("the badge", () => {
  it("counts critical and warnings, red while any is critical, and never info alone", () => {
    const { rerender, container } = render(<AlertBadge counts={{ critical: 1, warning: 2, info: 5 }} />);
    expect(screen.getByLabelText("3 open alerts")).toHaveClass("is-critical");
    rerender(<AlertBadge counts={{ critical: 0, warning: 1, info: 0 }} />);
    expect(screen.getByLabelText("1 open alert")).not.toHaveClass("is-critical");
    rerender(<AlertBadge counts={{ critical: 0, warning: 0, info: 4 }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
