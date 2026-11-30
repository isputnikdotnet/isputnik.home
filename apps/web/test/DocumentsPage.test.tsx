import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { DocumentsPage } from "../src/features/documents/DocumentsPage";
import { DocumentPage } from "../src/features/documents/DocumentView";
import { SessionContext, type Session } from "../src/app/SessionContext";
import type { DocumentCatalog, DocumentDetail, DocumentItem } from "../src/features/documents/types";
import { getRoute } from "../src/router";
import { routeAllowed, ALL_SECTIONS_ON } from "../src/app/sections";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);

const paper = (over: Partial<DocumentItem>): DocumentItem => ({
  id: "d1", libraryId: "lib", libraryName: "Family papers", title: "Passport", fileName: "Passport.pdf", folder: "",
  format: "pdf", image: false, sizeBytes: 2048, pageCount: null, documentDate: null, source: "scan",
  addedAt: "2026-11-20T10:00:00.000Z", fileUrl: "/api/library/documents/d1/file", previewUrl: null, coverUrl: null, match: null, category: null, tags: [], ...over
});

let catalog: DocumentCatalog;
let detail: DocumentDetail;
let lastQuery: Record<string, unknown> | null;
let text: { state: string; pages: { page: number; source: string; text: string }[] };
let libraries: { id: string; name: string; canUpload: boolean; uploadExtensions: string[]; maxUploadMB: number | null }[];

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({}, "", "/documents");
  catalog = {
    documents: [paper({}), paper({ id: "d2", title: "Tax return 2024", fileName: "2024.pdf", folder: "Taxes", documentDate: "2025-03-28", category: { id: "c-tax", name: "Taxes" }, tags: ["2024", "irs"] })],
    total: 2,
    facets: { libraries: [{ id: "lib", name: "Family papers", count: 2 }], formats: [{ id: "pdf", count: 2 }], years: [{ id: "2025", count: 1 }, { id: "none", count: 1 }],
      categories: [{ id: "c-tax", name: "Taxes", count: 1 }, { id: "c-med", name: "Medical", count: 0 }, { id: "none", name: "", count: 1 }],
      tags: [{ name: "2024", count: 1 }]
    }
  };
  detail = { ...paper({}), canEdit: true, canDownload: true };
  lastQuery = null;
  text = { state: "read", pages: [{ page: 1, source: "ocr", text: "Passport of the bearer" }, { page: 2, source: "ocr", text: "Visas and stamps" }] };
  libraries = [{ id: "lib", name: "Family papers", canUpload: true, uploadExtensions: ["pdf", "png"], maxUploadMB: null }];
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/documents/catalog") {
      lastQuery = JSON.parse(String(options?.body)) as Record<string, unknown>;
      return catalog;
    }
    if (path === "/api/library/documents/d1" && options?.method === "PATCH") {
      const body = JSON.parse(String(options.body)) as { title: string; documentDate: string | null; categoryId: string | null; tags: string[] };
      detail = {
        ...detail, title: body.title, documentDate: body.documentDate, tags: body.tags,
        category: body.categoryId ? { id: body.categoryId, name: "Taxes" } : null
      };
      return { document: detail };
    }
    if (path === "/api/library/documents/d1") return { document: detail };
    if (path === "/api/library/document-libraries") return { libraries };
    if (path === "/api/library/document-categories") return { categories: [{ id: "c-tax", name: "Taxes", sortOrder: 0 }, { id: "c-med", name: "Medical", sortOrder: 1 }] };
    if (path === "/api/library/tags") return { tags: [] };
    if (path === "/api/library/documents/d1/text") return text;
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
    catalog = { documents: [], total: 0, facets: { libraries: [], formats: [], years: [], categories: [], tags: [] } };
    render(<DocumentsPage />);
    expect(await screen.findByText("No documents yet")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox"), "zzz");
    expect(await screen.findByText("Nothing matches")).toBeInTheDocument();
  });

  it("opens a paper in a frame of its own address, with what is known beside it", async () => {
    render(<DocumentPage id="d1" />);
    await screen.findByRole("heading", { name: "Passport" });
    expect(document.querySelector(".document-view-page iframe")).toHaveAttribute("src", "/api/library/documents/d1/file");
    // Its own page: nothing of it is a dialog, and the way back is a link to the list.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("link", { name: "Documents" })).toHaveAttribute("href", "/documents");
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/library/documents/d1/file?download=1");
    expect(screen.getByText("Not set")).toBeInTheDocument();
  });

  it("shows a HEIC photo through the picture the server makes of it", async () => {
    detail = { ...paper({ format: "heic", image: true, previewUrl: "/api/library/documents/d1/preview" }), canEdit: false, canDownload: true };
    render(<DocumentPage id="d1" />);
    await screen.findByRole("heading", { name: "Passport" });
    expect(document.querySelector(".document-view-page img")).toHaveAttribute("src", "/api/library/documents/d1/preview");
    expect(screen.queryByText("No preview in the browser")).toBeNull();
    // Download still gives the original file.
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/library/documents/d1/file?download=1");
  });

  it("offers a download instead of a preview for a kind a browser cannot show", async () => {
    detail = { ...paper({ format: "tiff", image: true }), canEdit: false, canDownload: true };
    render(<DocumentPage id="d1" />);
    expect(await screen.findByText("No preview in the browser")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit details" })).toBeNull();
  });

  it("saves a title and the date on the paper", async () => {
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    const title = screen.getByLabelText("Title");
    await userEvent.clear(title);
    await userEvent.type(title, "Mum's passport");
    await userEvent.type(screen.getByLabelText("Date on the paper"), "2019-06-03");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ title: "Mum's passport", documentDate: "2019-06-03", categoryId: null, tags: [] })
    }));
    expect(await screen.findByRole("heading", { name: "Mum's passport" })).toBeInTheDocument();
  });
});

describe("categories and tags on documents", () => {
  it("shows a paper's category and tags on its card", async () => {
    const { container } = render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Tax return 2024/ });
    expect(container.querySelector(".document-card-category")).toHaveTextContent("Taxes");
    expect(container.querySelector(".document-card-tags")).toHaveTextContent("2024 · irs");
    // A paper with neither has no empty row.
    expect(container.querySelectorAll(".document-card-labels")).toHaveLength(1);
  });

  it("files a paper under a category from Edit details", async () => {
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    await screen.findByRole("option", { name: "Medical" });
    await userEvent.selectOptions(screen.getByLabelText("Category"), "c-tax");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ title: "Passport", documentDate: null, categoryId: "c-tax", tags: [] })
    }));
    await waitFor(() => expect(document.querySelector(".document-view-details dd")).toHaveTextContent("Taxes"));
  });
});

describe("what documents say", () => {
  it("shows the first page on a card, and where a search found its words", async () => {
    catalog.documents[0] = paper({ coverUrl: "/api/library/covers/lib/aa/bb/d1-cover.jpg?v=1", pageCount: 2, match: { page: 2, snippet: "Visas and ‹stamps› of entry" } });
    const { container } = render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Passport/ });
    expect(container.querySelector(".document-card-sheet img")).toHaveAttribute("src", "/api/library/covers/lib/aa/bb/d1-cover.jpg?v=1");
    expect(screen.getByText("p. 2")).toBeInTheDocument();
    expect(container.querySelector(".document-card-match mark")).toHaveTextContent("stamps");
    // The marks are text, never markup.
    expect(container.querySelector(".document-card-match")).toHaveTextContent("Visas and stamps of entry");
  });

  it("shows the text in place of the page, page by page, and back", async () => {
    render(<DocumentPage id="d1" />);
    await screen.findByRole("heading", { name: "Passport" });
    const page = () => document.querySelector(".document-view-page")!;
    await userEvent.click(screen.getByRole("button", { name: "Show text" }));
    expect(await screen.findByText("Passport of the bearer")).toBeInTheDocument();
    expect(screen.getByText("Visas and stamps")).toBeInTheDocument();
    expect(page().querySelector("iframe")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show page" }));
    expect(page().querySelector("iframe")).not.toBeNull();
  });

  it("says so when a document has not been read yet", async () => {
    text = { state: "waiting", pages: [] };
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Show text" }));
    expect(await screen.findByText(/has not been read yet/)).toBeInTheDocument();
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

describe("encrypted libraries", () => {
  it("says when encrypted documents are locked, and still lists the rest", async () => {
    catalog = { ...catalog, locked: true };
    render(<DocumentsPage />);
    expect(await screen.findByText("Documents are locked")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Passport/ })).toBeInTheDocument();
  });

  it("says of a document that it is kept encrypted", async () => {
    detail = { ...detail, encrypted: true };
    render(<DocumentPage id="d1" />);
    expect(await screen.findByText("Encrypted on this server")).toBeInTheDocument();
  });
});

describe("moving documents to another library", () => {
  beforeEach(() => {
    libraries = [
      { id: "lib", name: "Family papers", canUpload: true, uploadExtensions: ["pdf"], maxUploadMB: null },
      { id: "vault", name: "Vault", canUpload: true, uploadExtensions: ["pdf"], maxUploadMB: null, encrypted: true } as (typeof libraries)[number]
    ];
    const serve = mockApi.getMockImplementation()!;
    mockApi.mockImplementation(async (path, options) => {
      if (path === "/api/library/documents/move") return { moved: (JSON.parse(String(options?.body)) as { ids: string[] }).ids.length, forbidden: 0, failed: 0, encrypted: true };
      return serve(path, options);
    });
  });

  it("ticks documents in Select mode and moves them, saying what happens to the files", async () => {
    render(<DocumentsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Select" }));
    // A card is a tick box now, not a link.
    await userEvent.click(screen.getByRole("checkbox", { name: /Passport/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Tax return 2024/ }));
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Move to library…" }));

    const dialog = await screen.findByRole("dialog", { name: "Move 2 documents" });
    // The library they are all in is not offered; the encrypted one is, and says so.
    expect(screen.getByRole("option", { name: "Vault (encrypted)" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Family papers" })).toBeNull();
    expect(dialog).toHaveTextContent(/original is then deleted from its folder/);
    await userEvent.click(screen.getByRole("button", { name: "Move 2 documents" }));

    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/move", {
      method: "POST", body: JSON.stringify({ ids: ["d1", "d2"], libraryId: "vault" })
    }));
    expect(await screen.findByText("2 documents moved to Vault.")).toBeInTheDocument();
    // Selecting is over.
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("offers Move in the viewer only to someone who may take the document out", async () => {
    render(<DocumentPage id="d1" />);
    await screen.findByRole("heading", { name: "Passport" });
    expect(screen.queryByRole("button", { name: "Move to library…" })).toBeNull();
  });

  it("moves the open document from the viewer", async () => {
    detail = { ...detail, canMove: true };
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Move to library…" }));
    await screen.findByRole("dialog", { name: "Move this document" });
    await userEvent.click(screen.getByRole("button", { name: "Move document" }));
    expect(await screen.findByText("1 document moved to Vault.")).toBeInTheDocument();
  });
});

describe("deleting documents", () => {
  beforeEach(() => {
    const serve = mockApi.getMockImplementation()!;
    mockApi.mockImplementation(async (path, options) => {
      if (path === "/api/library/documents/delete") return { deleted: (JSON.parse(String(options?.body)) as { ids: string[] }).ids.length, forbidden: 0, failed: 0 };
      return serve(path, options);
    });
  });

  it("asks first, saying it is for good, then deletes what was ticked", async () => {
    render(<DocumentsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Select" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Passport/ }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete 1 document?")).toBeInTheDocument();
    expect(screen.getByText(/deleted for good/)).toBeInTheDocument();
    // Nothing has been sent yet.
    expect(mockApi).not.toHaveBeenCalledWith("/api/library/documents/delete", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Delete document" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/delete", { method: "POST", body: JSON.stringify({ ids: ["d1"] }) }));
    expect(await screen.findByText("1 document deleted.")).toBeInTheDocument();
  });

  it("offers Delete in the viewer only to someone who may delete there, and names the document", async () => {
    render(<DocumentPage id="d1" />);
    await screen.findByRole("heading", { name: "Passport" });
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("names the document it is about to delete", async () => {
    detail = { ...detail, canDelete: true };
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete \"Passport\"?")).toBeInTheDocument();
  });
});

describe("a document on a page of its own", () => {
  it("keeps the search and sort for when the reader comes back to the list", async () => {
    const first = render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Passport/ });
    await userEvent.type(screen.getByRole("searchbox"), "tax");
    await waitFor(() => expect(lastQuery).toMatchObject({ q: "tax" }));
    first.unmount();

    // Away to a document's page and back: the list is as it was left.
    render(<DocumentsPage />);
    expect(await screen.findByRole("searchbox")).toHaveValue("tax");
    await waitFor(() => expect(lastQuery).toMatchObject({ q: "tax" }));
  });
});

describe("when documents are locked", () => {
  const as = (isAdminSession: boolean) => ({ user: { id: "u" }, logout: async () => undefined, isAdminSession }) as unknown as Session;

  it("sends an administrator to where they unlock", async () => {
    catalog = { ...catalog, documents: [], total: 0, locked: true };
    render(<SessionContext.Provider value={as(true)}><DocumentsPage /></SessionContext.Provider>);
    expect(await screen.findByText("Documents are locked")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Unlock" })).toHaveAttribute("href", "/control/apps/documents/settings#document-encryption");
    // "No documents yet" would be untrue.
    expect(screen.queryByText("No documents yet")).toBeNull();
  });

  it("tells a member to ask, with no link to a page they cannot open", async () => {
    catalog = { ...catalog, documents: [], total: 0, locked: true };
    render(<SessionContext.Provider value={as(false)}><DocumentsPage /></SessionContext.Provider>);
    expect(await screen.findByText(/until an administrator enters the passphrase/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Unlock" })).toBeNull();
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
