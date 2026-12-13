import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { DuplicatesPage } from "../src/features/documents/DuplicatesPage";
import type { DuplicateDocument, DuplicateGroup } from "../src/features/documents/types";
import { getRoute } from "../src/router";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);

const paper = (id: string, title: string, extra: Partial<DuplicateDocument> = {}): DuplicateDocument => ({
  id, title, libraryId: "lib", libraryName: "Family papers", fileName: `${title}.pdf`, folder: "", format: "pdf", image: false,
  sizeBytes: 2048, pageCount: 1, documentDate: null, category: null, tags: [], correspondent: null, expiresOn: null,
  autoArchive: false, archivedAt: null, archivedBy: null, archivedAutomatically: false, source: "scan", addedAt: "2026-12-01T10:00:00.000Z",
  fileUrl: "", encrypted: false, previewUrl: null, coverUrl: null, match: null, sensitive: [],
  note: "", named: false, reminder: null, protected: false, canEdit: true, canDelete: true, ...extra
} as DuplicateDocument);

let groups: DuplicateGroup[];

beforeEach(() => {
  groups = [{
    level: "file",
    documents: [paper("a", "Bill"), paper("b", "Bill copy", { tags: ["tax 2025"] })],
    pairs: [{ a: "a", b: "b", level: "file" }]
  }];
  mockApi.mockReset();
  mockApi.mockImplementation(async (path) => {
    if (path === "/api/library/documents/duplicates") return { groups };
    if (path === "/api/library/documents/duplicates/preview") {
      return { others: [{ id: "b", carried: { tags: ["tax 2025"], category: false, correspondent: false, date: false, expiry: false, note: false, reminder: false, title: false, notSensitive: false }, conflicts: { date: null, expiry: null }, protected: false }] };
    }
    if (path === "/api/library/documents/duplicates/keep" || path === "/api/library/documents/duplicates/dismiss") {
      groups = [];
      return {};
    }
    throw new Error(`unexpected ${path}`);
  });
});

describe("Documents › Possible duplicates", () => {
  it("has an address of its own, not taken for a document's", () => {
    window.history.replaceState({}, "", "/documents/duplicates");
    expect(getRoute()).toEqual({ name: "documentsDuplicates" });
  });

  it("shows the copies side by side and marks what differs", async () => {
    render(<DuplicatesPage />);
    expect(await screen.findByText("Bill copy")).toBeInTheDocument();
    expect(screen.getAllByText("The same file").length).toBeGreaterThan(0);
    expect(screen.getByRole("rowheader", { name: "Tags" }).closest("tr")).toHaveClass("is-different");
    expect(screen.getByRole("rowheader", { name: "Library" }).closest("tr")).not.toHaveClass("is-different");
  });

  it("says what is carried over before keeping one", async () => {
    render(<DuplicatesPage />);
    await screen.findByText("Bill copy");
    await userEvent.click(screen.getAllByRole("button", { name: "Keep this one" })[0]);
    const dialog = await screen.findByRole("alertdialog");
    expect(await within(dialog).findByText("Tags: tax 2025")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep this one" }));
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/duplicates/keep", { method: "POST", body: JSON.stringify({ keep: "a", go: ["b"], date: "keep", expiry: "keep" }) });
    expect(await screen.findByText(/Kept “Bill”/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("No duplicates found")).toBeInTheDocument());
  });

  it("remembers Not duplicates", async () => {
    render(<DuplicatesPage />);
    await screen.findByText("Bill copy");
    await userEvent.click(screen.getByRole("button", { name: "Not duplicates" }));
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/duplicates/dismiss", { method: "POST", body: JSON.stringify({ ids: ["a", "b"] }) });
    expect(await screen.findByText(/Marked as different papers/)).toBeInTheDocument();
  });
});
