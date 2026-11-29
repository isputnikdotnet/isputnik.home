import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { DocumentsPage } from "../src/features/documents/DocumentsPage";
import type { DocumentCatalog, DocumentDetail, DocumentItem } from "../src/features/documents/types";
import { getRoute } from "../src/router";
import { routeAllowed, ALL_SECTIONS_ON } from "../src/app/sections";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);

const paper = (over: Partial<DocumentItem>): DocumentItem => ({
  id: "d1", libraryId: "lib", libraryName: "Family papers", title: "Passport", fileName: "Passport.pdf", folder: "",
  format: "pdf", image: false, sizeBytes: 2048, pageCount: null, documentDate: null, source: "scan",
  addedAt: "2026-11-20T10:00:00.000Z", fileUrl: "/api/library/documents/d1/file", ...over
});

let catalog: DocumentCatalog;
let detail: DocumentDetail;
let lastQuery: Record<string, unknown> | null;
let libraries: { id: string; name: string; canUpload: boolean; uploadExtensions: string[]; maxUploadMB: number | null }[];

beforeEach(() => {
  window.history.replaceState({}, "", "/documents");
  catalog = {
    documents: [paper({}), paper({ id: "d2", title: "Tax return 2024", fileName: "2024.pdf", folder: "Taxes", documentDate: "2025-03-28" })],
    total: 2,
    facets: { libraries: [{ id: "lib", name: "Family papers", count: 2 }], formats: [{ id: "pdf", count: 2 }], years: [{ id: "2025", count: 1 }, { id: "none", count: 1 }] }
  };
  detail = { ...paper({}), canEdit: true, canDownload: true };
  lastQuery = null;
  libraries = [{ id: "lib", name: "Family papers", canUpload: true, uploadExtensions: ["pdf", "png"], maxUploadMB: null }];
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/documents/catalog") {
      lastQuery = JSON.parse(String(options?.body)) as Record<string, unknown>;
      return catalog;
    }
    if (path === "/api/library/documents/d1" && options?.method === "PATCH") {
      const body = JSON.parse(String(options.body)) as { title: string; documentDate: string | null };
      detail = { ...detail, title: body.title, documentDate: body.documentDate };
      return { document: detail };
    }
    if (path === "/api/library/documents/d1") return { document: detail };
    if (path === "/api/library/document-libraries") return { libraries };
    throw new Error(`unexpected ${path}`);
  });
});

describe("the Documents page", () => {
  it("lists papers with where they are and the date on them", async () => {
    render(<DocumentsPage />);
    expect(await screen.findByRole("link", { name: /Passport/ })).toHaveAttribute("href", "/documents/d1");
    expect(screen.getByText("2 documents")).toBeInTheDocument();
    expect(screen.getByText("Family papers / Taxes")).toBeInTheDocument();
    expect(screen.getByText(/March 28, 2025/)).toBeInTheDocument();
    expect(lastQuery).toMatchObject({ q: "", sort: "recent", offset: 0 });
  });

  it("asks the server again when the search changes", async () => {
    render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Passport/ });
    await userEvent.type(screen.getByRole("searchbox"), "tax");
    await waitFor(() => expect(lastQuery).toMatchObject({ q: "tax" }));
  });

  it("says so when there is nothing, and differently when a search found nothing", async () => {
    catalog = { documents: [], total: 0, facets: { libraries: [], formats: [], years: [] } };
    render(<DocumentsPage />);
    expect(await screen.findByText("No documents yet")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox"), "zzz");
    expect(await screen.findByText("Nothing matches")).toBeInTheDocument();
  });

  it("opens a paper in a frame of its own address, with what is known beside it", async () => {
    render(<DocumentsPage openId="d1" />);
    const dialog = await screen.findByRole("dialog", { name: "Passport" });
    expect(dialog.querySelector("iframe")).toHaveAttribute("src", "/api/library/documents/d1/file");
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/library/documents/d1/file?download=1");
    expect(screen.getByText("Not set")).toBeInTheDocument();
  });

  it("offers a download instead of a preview for a kind a browser cannot show", async () => {
    detail = { ...paper({ format: "tiff", image: true }), canEdit: false, canDownload: true };
    render(<DocumentsPage openId="d1" />);
    expect(await screen.findByText("No preview in the browser")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit details" })).toBeNull();
  });

  it("saves a title and the date on the paper", async () => {
    render(<DocumentsPage openId="d1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    const title = screen.getByLabelText("Title");
    await userEvent.clear(title);
    await userEvent.type(title, "Mum's passport");
    await userEvent.type(screen.getByLabelText("Date on the paper"), "2019-06-03");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ title: "Mum's passport", documentDate: "2019-06-03" })
    }));
    expect(await screen.findByRole("dialog", { name: "Mum's passport" })).toBeInTheDocument();
  });
});

describe("uploading from the Documents page", () => {
  it("offers Upload only to someone who may add to a library", async () => {
    libraries = [{ ...libraries[0], canUpload: false }];
    render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Passport/ });
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
  });

  it("opens a dialog that says what a document library takes", async () => {
    render(<DocumentsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Upload" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload documents" });
    expect(dialog).toHaveTextContent("Accepted: .pdf, .png. Each file becomes a document.");
  });
});

describe("the documents routes", () => {
  it("has a list and one address per paper", () => {
    window.history.replaceState({}, "", "/documents");
    expect(getRoute()).toEqual({ name: "documents" });
    window.history.replaceState({}, "", "/documents/abc_123");
    expect(getRoute()).toEqual({ name: "document", id: "abc_123" });
  });

  it("goes with the section's switch", () => {
    expect(routeAllowed("documents", ALL_SECTIONS_ON)).toBe(true);
    expect(routeAllowed("document", { ...ALL_SECTIONS_ON, documents: false })).toBe(false);
  });
});
