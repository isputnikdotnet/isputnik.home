import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { DocumentPage } from "../src/features/documents/DocumentView";
import { DocumentCategoriesSection } from "../src/features/control/sections/DocumentCategoriesSection";
import { DocumentLifecycleCard } from "../src/features/control/sections/DocumentLifecycleCard";
import type { DocumentDetail } from "../src/features/documents/types";
import { controlHref } from "../src/router";

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);

let detail: DocumentDetail;
let settings: { days: number; choices: number[]; autoDisposal: boolean };

beforeEach(() => {
  window.history.replaceState({}, "", "/documents/d1");
  detail = {
    id: "d1", libraryId: "lib", libraryName: "Family papers", title: "Tax return 2018", fileName: "t.pdf", folder: "", format: "pdf", image: false,
    sizeBytes: 100, pageCount: 1, documentDate: "2018-04-15", source: "scan", addedAt: "2026-11-20T10:00:00.000Z", fileUrl: "/api/library/documents/d1/file",
    previewUrl: null, coverUrl: null, match: null, category: null, tags: [], correspondent: null, expiresOn: null, autoArchive: false,
    archivedAt: null, archivedBy: null, note: "", textState: "read", canEdit: true, canDownload: true, canDelete: true, canProtect: true, protected: false,
    retention: { mode: "keep", source: "none", rule: null, disposeDate: null, missing: null, protected: false }
  };
  settings = { days: 30, choices: [7, 30, 90], autoDisposal: false };
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/documents/d1" && options?.method === "PATCH") {
      detail = { ...detail, retention: { mode: "delete", source: "document", rule: { from: "paper", months: 84, days: 0, disposeOn: null }, disposeDate: "2025-04-15", missing: null, protected: false } };
      return { document: detail };
    }
    if (path === "/api/library/documents/d1") return { document: detail };
    if (path === "/api/library/document-categories") return { categories: [] };
    if (path === "/api/library/documents/catalog") return { documents: [], total: 0, facets: { correspondents: [] } };
    if (path === "/api/library/tags") return { tags: [] };
    if (path === "/api/library/manage/document-categories") {
      return { categories: [{ id: "c-tax", name: "Taxes", sortOrder: 0, documents: 3, retention: null }] };
    }
    if (path === "/api/library/manage/document-categories/c-tax/retention/preview") return { documents: 2, earliest: "2025-04-15", dueNow: 1 };
    if (path === "/api/library/document-bin/settings") {
      if (options?.method === "PUT") settings = { ...settings, ...(JSON.parse(String(options.body)) as object) };
      return settings;
    }
    throw new Error(`unexpected ${path}`);
  });
});

describe("a document's retention rule", () => {
  it("says it is kept forever by default", async () => {
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "Keep" }));
    expect(await screen.findByText("This document will never be deleted automatically.")).toBeInTheDocument();
  });

  it("is saved with the rest of the details, and then says when it goes to the bin", async () => {
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "Keep" }));
    await userEvent.selectOptions(await screen.findByLabelText("When it is deleted"), "delete");
    expect(screen.getByLabelText("Counted from")).toHaveValue("paper");
    expect(screen.getByLabelText("After")).toHaveValue("m84");
    expect(screen.getByText("Save to see when this rule sends it to the recycle bin.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ retention: "delete", retentionFrom: "paper", retentionMonths: 84, retentionDays: 0 })
    }));
    expect(await screen.findByText(/Goes to the recycle bin on April 15, 2025, by its own rule\./)).toBeInTheDocument();
  });

  it("asks for a date when the rule counts to a chosen day", async () => {
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "Keep" }));
    await userEvent.selectOptions(await screen.findByLabelText("When it is deleted"), "delete");
    await userEvent.selectOptions(screen.getByLabelText("Counted from"), "date");
    expect(screen.getByLabelText("Delete on")).toBeInTheDocument();
    expect(screen.queryByLabelText("After")).toBeNull();
  });

  it("is shown but not offered to someone who may not delete", async () => {
    detail = { ...detail, canDelete: false, canProtect: false, retention: { mode: "category", source: "category", rule: { from: "paper", months: 84, days: 0, disposeOn: null }, disposeDate: "2025-04-15", missing: null, protected: false } };
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "Keep" }));
    expect(await screen.findByText(/by its category's rule/)).toBeInTheDocument();
    expect(screen.queryByLabelText("When it is deleted")).toBeNull();
  });
});

describe("a category's retention rule", () => {
  beforeEach(() => window.history.replaceState({}, "", controlHref("documentCategories")));

  it("says what it would schedule before it is saved, and saves it", async () => {
    render(<DocumentCategoriesSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Taxes/ }));
    const dialog = await screen.findByRole("dialog", { name: "Taxes" });
    await userEvent.selectOptions(within(dialog).getByLabelText("Retention"), "delete");
    expect(await within(dialog).findByText(/This schedules 2 documents for the recycle bin, the first on April 15, 2025\./)).toBeInTheDocument();
    expect(dialog).toHaveTextContent("1 of them is already due");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-categories/c-tax/retention", {
      method: "PUT", body: JSON.stringify({ rule: { from: "paper", months: 84, days: 0 } })
    }));
  });
});

describe("deletion by retention rules", () => {
  it("is off, and asks before it is turned on", async () => {
    render(<DocumentLifecycleCard />);
    const toggle = await screen.findByRole("switch", { name: /Delete by retention rules/ });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await userEvent.click(toggle);
    const confirm = await screen.findByRole("alertdialog", { name: "Turn on deletion by retention rules?" });
    expect(mockApi).not.toHaveBeenCalledWith("/api/library/document-bin/settings", expect.objectContaining({ method: "PUT" }));
    await userEvent.click(within(confirm).getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/document-bin/settings", { method: "PUT", body: JSON.stringify({ autoDisposal: true }) }));
    await waitFor(() => expect(screen.getByRole("switch", { name: /Delete by retention rules/ })).toHaveAttribute("aria-checked", "true"));
  });
});
