import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { DocumentPage } from "../src/features/documents/DocumentView";
import { DocumentsOverviewBody } from "../src/features/control/sections/AppOverviews";
import type { DocumentDetail, DocumentSuggestions } from "../src/features/documents/types";

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);

let detail: DocumentDetail;
let offers: DocumentSuggestions;

beforeEach(() => {
  window.history.replaceState({}, "", "/documents/d1");
  detail = {
    id: "d1", libraryId: "lib", libraryName: "Family papers", title: "Letter", fileName: "letter.pdf", folder: "", format: "pdf", image: false,
    sizeBytes: 100, pageCount: 1, documentDate: "2024-03-15", source: "scan", addedAt: "2026-11-20T10:00:00.000Z", fileUrl: "/api/library/documents/d1/file",
    previewUrl: null, coverUrl: null, match: null, category: null, tags: [], correspondent: "Barclays Bank", expiresOn: null, autoArchive: false,
    archivedAt: null, archivedBy: null, note: "", textState: "read", canEdit: true, canDownload: true, canDelete: true, canProtect: true, protected: false,
    retention: { mode: "keep", source: "none", rule: null, disposeDate: null, missing: null, protected: false },
    autoFilled: ["correspondent", "date"]
  };
  offers = { dates: ["2024-03-20"], correspondents: ["HMRC"], tags: ["Flat on Linden St"], categoryId: "c-bank", autoFilled: ["correspondent", "date"] };
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/documents/d1" && options?.method === "PATCH") {
      const body = JSON.parse(String(options.body)) as { documentDate?: string };
      detail = { ...detail, documentDate: body.documentDate ?? detail.documentDate, autoFilled: ["correspondent"] };
      return { document: detail };
    }
    if (path === "/api/library/documents/d1") return { document: detail };
    if (path === "/api/library/documents/d1/suggestions") return offers;
    if (path === "/api/library/document-categories") return { categories: [{ id: "c-bank", name: "Banking", sortOrder: 0, icon: "piggy-bank" }] };
    if (path === "/api/library/documents/catalog") return { documents: [], total: 0, facets: { correspondents: [] } };
    if (path === "/api/library/tags") return { tags: [] };
    if (path === "/api/library/document-text/status") return { documents: 3, read: 3, failed: 0, engine: { available: true, reason: null } };
    if (path === "/api/library/manage/documents/fill-from-text") return { dates: 2, correspondents: 1, categories: 0 };
    throw new Error(`unexpected ${path}`);
  });
});

describe("filing help in a document's details", () => {
  it("marks what the app filled in and offers the rest the paper says", async () => {
    render(<DocumentPage id="d1" />);
    expect(await screen.findAllByText("From the text — check it")).toHaveLength(2);
    const dates = await screen.findByRole("group", { name: "Found on the paper: Date on the paper" });
    await userEvent.click(within(dates).getByRole("button", { name: /Use Mar 20, 2024/ }));
    expect(screen.getByLabelText("Date on the paper")).toHaveValue("2024-03-20");
    // Changed by hand: no longer the app's guess.
    expect(screen.getAllByText("From the text — check it")).toHaveLength(1);
    const categories = screen.getByRole("group", { name: "Found on the paper: Category" });
    expect(within(categories).getByRole("button", { name: "Use Banking" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Found on the paper: Correspondent" })).getByRole("button", { name: "Use HMRC" })).toBeInTheDocument();

    // A tag the library uses, named in the text: one click puts it on, nothing before.
    await userEvent.click(within(screen.getByRole("group", { name: "Found on the paper: Tags" })).getByRole("button", { name: "Use Flat on Linden St" }));
    expect(screen.queryByRole("group", { name: "Found on the paper: Tags" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ documentDate: "2024-03-20", tags: ["Flat on Linden St"] })
    }));
  });

  it("offers nothing to someone who may only read", async () => {
    detail = { ...detail, canEdit: false };
    render(<DocumentPage id="d1" />);
    expect(await screen.findByText("Barclays Bank")).toBeInTheDocument();
    expect(screen.queryByText("From the text — check it")).toBeNull();
    expect(mockApi).not.toHaveBeenCalledWith("/api/library/documents/d1/suggestions");
  });
});

describe("tags for several documents", () => {
  it("are added to every chosen document from the selection", async () => {
    const { TagDocuments } = await import("../src/features/documents/TagDocuments");
    const done = vi.fn();
    mockApi.mockImplementation(async (path, options) => {
      if (path === "/api/library/documents/tags/current") return { items: 2, tags: [{ name: "Old", count: 1 }] };
      if (path === "/api/library/documents/tags") {
        expect(JSON.parse(String(options?.body))).toEqual({ ids: ["a", "b"], add: [], remove: ["Old"] });
        return { changed: 1, forbidden: 1, failed: 0 };
      }
      if (path === "/api/library/tags") return { tags: [] };
      throw new Error(`unexpected ${path}`);
    });
    render(<TagDocuments ids={["a", "b"]} onClose={() => undefined} onDone={done} />);
    const dialog = await screen.findByRole("dialog", { name: "Tags of 2 documents" });
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeDisabled();
    await userEvent.click(await within(dialog).findByRole("button", { name: /Old/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(done).toHaveBeenCalledWith({ changed: 1, forbidden: 1, failed: 0 }));
  });
});

describe("filling in from the text", () => {
  it("runs from the Documents overview and says how many", async () => {
    render(<DocumentsOverviewBody data={{} as never} state={{ libraries: [] } as never} visibility={null} side={null} />);
    await userEvent.click(await screen.findByRole("button", { name: /Fill in from the text/ }));
    expect(await screen.findByText("Filled in 2 dates, 1 correspondent and 0 categories.")).toBeInTheDocument();
  });
});
