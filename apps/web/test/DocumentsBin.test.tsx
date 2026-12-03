import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { DocumentsBinPage } from "../src/features/documents/DocumentsBinPage";
import type { BinEntry } from "../src/features/documents/types";
import { getRoute } from "../src/router";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);

let entries: BinEntry[];

beforeEach(() => {
  entries = [
    { id: "d1", title: "Old lease", fileName: "Old lease.pdf", libraryId: "lib", libraryName: "Family papers", binnedAt: "2026-12-01T10:00:00.000Z", binnedBy: "Mum", purgeAfter: "2026-12-31T10:00:00.000Z", reason: "manual" },
    { id: "d2", title: "Receipt 2018", fileName: "r.pdf", libraryId: "lib", libraryName: "Family papers", binnedAt: "2026-12-02T10:00:00.000Z", binnedBy: null, purgeAfter: "2027-01-01T10:00:00.000Z", reason: "retention" }
  ];
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/documents/bin") return { documents: entries, days: 30 };
    const ids = path.startsWith("/api/library/documents/bin/") ? (JSON.parse(String(options?.body)) as { ids: string[] }).ids : [];
    if (path === "/api/library/documents/bin/restore" || path === "/api/library/documents/bin/purge") {
      entries = entries.filter((entry) => !ids.includes(entry.id));
      return { restored: ids.length, deleted: ids.length, failed: 0 };
    }
    throw new Error(`unexpected ${path}`);
  });
});

describe("Documents › Recycle bin", () => {
  it("has an address of its own, not taken for a document's", () => {
    window.history.replaceState({}, "", "/documents/bin");
    expect(getRoute()).toEqual({ name: "documentsBin" });
  });

  it("lists what was deleted, by whom or by a rule, and when it goes for good", async () => {
    render(<DocumentsBinPage />);
    expect(await screen.findByText("Old lease")).toBeInTheDocument();
    expect(screen.getByText(/Deleted .* by Mum/)).toBeInTheDocument();
    expect(screen.getByText(/by a retention rule/)).toBeInTheDocument();
    expect(screen.getAllByText(/Deleted for good on/)).toHaveLength(2);
    expect(screen.getByText("Deleted documents wait here 30 days, then go for good.")).toBeInTheDocument();
  });

  it("restores a document", async () => {
    render(<DocumentsBinPage />);
    await screen.findByText("Old lease");
    await userEvent.click(screen.getAllByRole("button", { name: "Restore" })[0]);
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/bin/restore", { method: "POST", body: JSON.stringify({ ids: ["d1"] }) });
    expect(await screen.findByText("\"Old lease\" is back where it was.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Old lease")).toBeNull());
  });

  it("deletes for good only after asking", async () => {
    render(<DocumentsBinPage />);
    await screen.findByText("Old lease");
    await userEvent.click(screen.getAllByRole("button", { name: "Delete now" })[0]);
    expect(mockApi).not.toHaveBeenCalledWith("/api/library/documents/bin/purge", expect.anything());
    const confirm = await screen.findByRole("alertdialog", { name: "Delete \"Old lease\" for good?" });
    expect(confirm).toHaveTextContent("cannot be brought back");
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete for good" }));
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/bin/purge", { method: "POST", body: JSON.stringify({ ids: ["d1"] }) });
    expect(await screen.findByText("\"Old lease\" was deleted for good.")).toBeInTheDocument();
  });

  it("says when it is empty", async () => {
    entries = [];
    render(<DocumentsBinPage />);
    expect(await screen.findByText("The recycle bin is empty")).toBeInTheDocument();
  });
});
