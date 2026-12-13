import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, type PublicUser } from "../src/api";
import { SessionContext } from "../src/app/SessionContext";
import { DocumentPage } from "../src/features/documents/DocumentView";
import type { DocumentDetail } from "../src/features/documents/types";

// The email reminder set on a paper (docs/documents-plan.md, "Email reminders — per
// paper"): it starts on for the person giving a first date, is saved with the form,
// and says so when this server would send nothing.

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);
// The reminder appears once a date is typed and the people are fetched: past a
// second on a busy CI runner (the 4.97.0 image build), so these waits get longer.
// Each test takes ~100ms alone but well over 5s in a loaded full run (the 4.101.1
// release), so a test's own budget must outlast its waits, or a wait that would
// have succeeded is cut off by the default 5s test timeout first.
const SLOW = { timeout: 5000 };
vi.setConfig({ testTimeout: 20_000 });

const me = { id: "mum", displayName: "Mum", email: "mum@test.local", role: "member" } as PublicUser;
let detail: DocumentDetail;
let saved: unknown;

beforeEach(() => {
  window.history.replaceState({}, "", "/documents/d1");
  saved = null;
  detail = {
    id: "d1", libraryId: "lib", libraryName: "Family papers", title: "Passport", fileName: "p.pdf", folder: "", format: "pdf", image: false,
    sizeBytes: 100, pageCount: 1, documentDate: "2020-04-15", source: "scan", addedAt: "2026-11-20T10:00:00.000Z", fileUrl: "/api/library/documents/d1/file",
    previewUrl: null, coverUrl: null, match: null, category: null, tags: [], correspondent: null, expiresOn: null, autoArchive: false,
    archivedAt: null, archivedBy: null, note: "", textState: "read", canEdit: true, canDownload: true, canDelete: true, canProtect: true, protected: false,
    retention: { mode: "keep", source: "none", rule: null, disposeDate: null, missing: null, protected: false },
    reminder: null, reminderDelivery: "ok"
  };
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/documents/d1" && options?.method === "PATCH") {
      saved = JSON.parse(String(options.body));
      return { document: detail };
    }
    if (path === "/api/library/documents/d1") return { document: detail };
    if (path === "/api/library/documents/d1/reminder-people") {
      return { users: [{ id: "mum", name: "Mum", hasEmail: true }, { id: "dad", name: "Dad", hasEmail: true }, { id: "kid", name: "Kid", hasEmail: false }], groups: [{ id: "parents", name: "Parents" }] };
    }
    if (path === "/api/library/document-categories") return { categories: [] };
    if (path === "/api/library/documents/catalog") return { documents: [], total: 0, facets: { correspondents: [] } };
    if (path === "/api/library/tags") return { tags: [] };
    throw new Error(`unexpected ${path}`);
  });
});

const renderPage = () => render(
  <SessionContext.Provider value={{ user: me, logout: async () => {}, isAdminSession: false }}>
    <DocumentPage id="d1" />
  </SessionContext.Provider>
);

// The page is lazy and heavy: under a full run its first render can take most of
// SLOW, so each test gets room beyond the default 5s to finish after it.
describe("a paper's email reminder", { timeout: 20_000 }, () => {
  it("starts on for the person giving a first date, and is saved with the form", async () => {
    renderPage();
    expect(screen.queryByLabelText("Email a reminder before it expires")).toBeNull();
    fireEvent.change(await screen.findByLabelText("Valid until", undefined, SLOW), { target: { value: "2027-03-01" } });

    expect(await screen.findByLabelText("Email a reminder before it expires", undefined, SLOW)).toBeChecked();
    expect(screen.getByLabelText("When")).toHaveValue("30");
    expect(screen.getByLabelText("And again on the day it expires")).toBeChecked();
    expect(screen.getByRole("button", { name: "Remove Mum" })).toBeInTheDocument();

    // Others can be added; someone with no email address is not offered.
    const add = await screen.findByLabelText("Add a person or group", undefined, SLOW);
    expect([...(add as HTMLSelectElement).options].map((option) => option.text)).toEqual(["Choose…", "Parents (group)", "Dad"]);
    await userEvent.selectOptions(add, "group:parents");
    await userEvent.selectOptions(screen.getByLabelText("When"), "7");

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saved).toEqual({
      expiresOn: "2027-03-01",
      reminder: { leadDays: 7, onDay: true, recipients: [{ type: "user", id: "mum" }, { type: "group", id: "parents" }] }
    }));
  });

  it("is sent as cleared when turned off on a paper that has one", async () => {
    detail = { ...detail, expiresOn: "2027-03-01", reminder: { leadDays: 30, onDay: true, recipients: [{ type: "user", id: "mum", name: "Mum" }] } };
    renderPage();
    await userEvent.click(await screen.findByLabelText("Email a reminder before it expires", undefined, SLOW));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saved).toEqual({ reminder: null }));
  });

  it("says when this server has no email, and starts off then", async () => {
    detail = { ...detail, reminderDelivery: "noMail" };
    renderPage();
    fireEvent.change(await screen.findByLabelText("Valid until", undefined, SLOW), { target: { value: "2027-03-01" } });
    const toggle = await screen.findByLabelText("Email a reminder before it expires", undefined, SLOW);
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(screen.getByText("Email isn't set up")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Set up email" })).toHaveAttribute("href", "/control/settings/email");
  });

  it("is not offered to someone who may not edit the paper", async () => {
    detail = { ...detail, canEdit: false, expiresOn: "2027-03-01", reminder: null, reminderDelivery: null };
    renderPage();
    await screen.findByText("Passport", undefined, SLOW);
    expect(screen.queryByLabelText("Email a reminder before it expires")).toBeNull();
  });
});
