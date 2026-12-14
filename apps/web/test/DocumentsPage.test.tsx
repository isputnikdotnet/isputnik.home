import { render, screen, waitFor, within } from "@testing-library/react";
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
  addedAt: "2026-11-20T10:00:00.000Z", fileUrl: "/api/library/documents/d1/file", previewUrl: null, coverUrl: null, match: null, category: null, tags: [], correspondent: null,
  expiresOn: null, autoArchive: false, archivedAt: null, archivedBy: null, ...over
});

/** Opens the header's ⋯ menu and finds one of its actions. */
async function action(name: string): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole("button", { name: "More actions" }));
  return screen.findByRole("menuitem", { name });
}

/** What the header's ⋯ menu offers: nothing when there is no menu. */
async function actions(): Promise<string[]> {
  await screen.findByRole("heading", { level: 1, name: "Passport" });
  const more = screen.queryByRole("button", { name: "More actions" });
  if (!more) return [];
  await userEvent.click(more);
  const names = screen.getAllByRole("menuitem").map((item) => item.textContent ?? "");
  await userEvent.keyboard("{Escape}");
  return names;
}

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
      tags: [{ name: "2024", count: 1 }], correspondents: [{ name: "Passport Office", count: 1 }],
      status: [{ id: "active", count: 2 }, { id: "expiring", count: 0 }, { id: "expired", count: 0 }, { id: "archived", count: 0 }]
    }
  };
  detail = { ...paper({}), note: "", textState: "read", canEdit: true, canDownload: true };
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
      const body = JSON.parse(String(options.body)) as { title?: string; documentDate?: string | null; categoryId?: string | null; tags?: string[]; correspondent?: string | null; note?: string | null; expiresOn?: string | null; autoArchive?: boolean };
      detail = {
        ...detail,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.documentDate !== undefined ? { documentDate: body.documentDate } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(body.categoryId !== undefined ? { category: body.categoryId ? { id: body.categoryId, name: "Taxes" } : null } : {}),
        ...(body.correspondent !== undefined ? { correspondent: body.correspondent } : {}),
        ...(body.note !== undefined ? { note: body.note ?? "" } : {}),
        ...(body.expiresOn !== undefined ? { expiresOn: body.expiresOn } : {}),
        ...(body.autoArchive !== undefined ? { autoArchive: body.autoArchive } : {})
      };
      return { document: detail };
    }
    if (path === "/api/library/documents/d1") return { document: detail };
    if (path === "/api/library/document-libraries") return { libraries };
    if (path === "/api/library/document-categories") return { categories: [{ id: "c-tax", name: "Taxes", sortOrder: 0 }, { id: "c-med", name: "Medical", sortOrder: 1 }] };
    if (path === "/api/library/tags") return { tags: [] };
    if (path === "/api/library/documents/d1/text") return text;
    if (path === "/api/library/documents/d1/archive") {
      const archived = (JSON.parse(String(options?.body)) as { archived: boolean }).archived;
      detail = { ...detail, archivedAt: archived ? "2026-12-02T10:00:00.000Z" : null, archivedBy: archived ? "Mum" : null };
      return { document: detail };
    }
    if (path === "/api/library/documents/d1/read-text") { detail = { ...detail, textState: "waiting" }; return { document: detail }; }
    if (path === "/api/library/documents/d1/history") {
      return {
        events: [
          { event: "downloaded", at: "2026-11-30T09:00:00.000Z", who: "Mum", outside: true },
          { event: "viewed", at: "2026-11-29T09:00:00.000Z", who: null, outside: false }
        ],
        more: false, addedAt: "2026-11-20T10:00:00.000Z", source: "upload"
      };
    }
    throw new Error(`unexpected ${path}`);
  });
});

describe("the Documents page", () => {
  it("lists papers with where they are and the date on them", async () => {
    render(<DocumentsPage />);
    expect(await screen.findByRole("link", { name: /Passport/ })).toHaveAttribute("href", "/documents/d1");
    expect(screen.getByText("2 documents")).toBeInTheDocument();
    expect(screen.getByText("Family papers / Taxes")).toBeInTheDocument();
    expect(screen.getByText(/Mar 28, 2025/)).toBeInTheDocument();
    expect(lastQuery).toMatchObject({ q: "", sort: "recent", offset: 0 });
  });

  it("names the paper on a sensitive one when its title named it, else its kind", async () => {
    catalog.documents = [
      paper({ sensitive: [{ kind: "tax_social", confidence: "likely", paper: "w2" }] }),
      paper({ id: "d2", title: "Receipt", sensitive: [{ kind: "identity", confidence: "likely" }] })
    ];
    render(<DocumentsPage />);
    expect(await screen.findByText("Looks like a W-2")).toBeInTheDocument();
    expect(screen.getByText("Looks like an identity document")).toBeInTheDocument();
  });

  it("puts who a paper is from beside its date on the card", async () => {
    catalog.documents = [paper({ correspondent: "Tax Office", documentDate: "2025-03-28" }), paper({ id: "d2", title: "Receipt" })];
    const { container } = render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Passport/ });
    const lines = [...container.querySelectorAll(".document-card-meta")].map((line) => line.textContent);
    expect(lines).toEqual(["Tax Office·Mar 28, 2025", "Added Nov 20, 2026"]);
  });

  it("sorts by valid until when asked", async () => {
    render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Passport/ });
    await userEvent.click(screen.getByRole("button", { name: /Recently added/ }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Valid until (soonest first)" }));
    await waitFor(() => expect(lastQuery).toMatchObject({ sort: "expires" }));
  });

  it("keeps a ticked status in the Filters box when nothing is in it any more, so it can be unticked", async () => {
    // Kept from earlier in the session; nothing is expiring or expired now.
    sessionStorage.setItem("documents.list", JSON.stringify({ filters: { status: ["expiring", "expired"] } }));
    catalog = { ...catalog, documents: [], total: 0 };
    render(<DocumentsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Filters" }));
    await userEvent.click(await screen.findByRole("button", { name: /^Status/ }));
    const expiring = await screen.findByRole("checkbox", { name: "Expiring soon" });
    expect(expiring).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Expired" })).toBeChecked();
    // Archived is in nothing and not ticked: still left out.
    expect(screen.queryByRole("checkbox", { name: "Archived" })).toBeNull();
    await userEvent.click(expiring);
    await waitFor(() => expect(lastQuery).toMatchObject({ filters: { status: ["expired"] } }));
  });

  it("asks the server again when the search changes", async () => {
    render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Passport/ });
    await userEvent.type(screen.getByRole("searchbox"), "tax");
    await waitFor(() => expect(lastQuery).toMatchObject({ q: "tax" }));
  });

  it("says so when there is nothing, and differently when a search found nothing", async () => {
    catalog = { documents: [], total: 0, facets: { libraries: [], formats: [], years: [], categories: [], tags: [], correspondents: [], status: [] } };
    render(<DocumentsPage />);
    expect(await screen.findByText("No documents yet")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox"), "zzz");
    expect(await screen.findByText("Nothing matches")).toBeInTheDocument();
  });

  it("opens a paper in a frame of its own address, with its details beside it", async () => {
    render(<DocumentPage id="d1" />);
    await screen.findByRole("heading", { name: "Passport" });
    expect(document.querySelector(".document-view-page iframe")).toHaveAttribute("src", "/api/library/documents/d1/file#view=FitH&navpanes=0&pagemode=none");
    // Its own page: nothing of it is a dialog, and the way back is a link to the list.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("link", { name: "Documents" })).toHaveAttribute("href", "/documents");
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/library/documents/d1/file?download=1");
    // Edited in place: the details are fields, not a dialog behind a button.
    expect(screen.getByLabelText("Title")).toHaveValue("Passport");
    expect(screen.queryByRole("button", { name: "Edit details" })).toBeNull();
  });

  it("shows a HEIC photo through the picture the server makes of it", async () => {
    detail = { ...paper({ format: "heic", image: true, previewUrl: "/api/library/documents/d1/preview" }), note: "", textState: "read", canEdit: false, canDownload: true };
    render(<DocumentPage id="d1" />);
    await screen.findByRole("heading", { name: "Passport" });
    expect(document.querySelector(".document-view-page img")).toHaveAttribute("src", "/api/library/documents/d1/preview");
    expect(screen.queryByText("No preview in the browser")).toBeNull();
    // Download still gives the original file.
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/library/documents/d1/file?download=1");
  });

  it("offers a download instead of a preview for a kind a browser cannot show", async () => {
    detail = { ...paper({ format: "tiff", image: true }), note: "", textState: "read", canEdit: false, canDownload: true };
    render(<DocumentPage id="d1" />);
    expect(await screen.findByText("No preview in the browser")).toBeInTheDocument();
    // Someone who may only read sees the details as text, and nothing to save.
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  it("saves a title and the date on the paper, sending only what changed", async () => {
    render(<DocumentPage id="d1" />);
    const title = await screen.findByLabelText("Title");
    // Nothing changed yet: nothing to save.
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await userEvent.clear(title);
    await userEvent.type(title, "Mum's passport");
    await userEvent.type(screen.getByLabelText("Date on the paper"), "2019-06-03");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ title: "Mum's passport", documentDate: "2019-06-03" })
    }));
    expect(await screen.findByRole("heading", { name: "Mum's passport" })).toBeInTheDocument();
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });
  it("puts back what is saved on Cancel, without sending anything", async () => {
    render(<DocumentPage id="d1" />);
    const title = await screen.findByLabelText("Title");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.type(title, " (old)");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(title).toHaveValue("Passport");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(mockApi).not.toHaveBeenCalledWith("/api/library/documents/d1", expect.objectContaining({ method: "PATCH" }));
  });
});

describe("categories and tags on documents", () => {
  it("shows a paper's category and tags on its card", async () => {
    const { container } = render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Tax return 2024/ });
    expect(container.querySelector(".document-card-category")).toHaveTextContent("Category: Taxes");
    expect(container.querySelector(".document-card-tags")).toHaveTextContent("Tags: 2024 · irs");
    // Library first, then category, then tags, a line each.
    const lines = [...container.querySelector(".document-card-category")!.parentElement!.querySelectorAll(".document-card-place")];
    expect(lines.map((line) => line.classList.contains("document-card-category") ? "category" : line.classList.contains("document-card-tags") ? "tags" : "library"))
      .toEqual(["library", "category", "tags"]);
    // A paper with neither has no empty lines.
    expect(container.querySelectorAll(".document-card-category")).toHaveLength(1);
    expect(container.querySelectorAll(".document-card-tags")).toHaveLength(1);
  });

  it("files a paper under a category from its details", async () => {
    render(<DocumentPage id="d1" />);
    await screen.findByRole("option", { name: "Medical" });
    await userEvent.selectOptions(screen.getByLabelText("Category"), "c-tax");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ categoryId: "c-tax" })
    }));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(screen.getByLabelText("Category")).toHaveValue("c-tax");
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
    await userEvent.click(await screen.findByRole("tab", { name: "File" }));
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
    await userEvent.click(await screen.findByRole("tab", { name: "File" }));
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

  it("marks an encrypted paper's card with a lock, and only that one", async () => {
    catalog.documents = [paper({ encrypted: true }), paper({ id: "d2", title: "Receipt" })];
    const { container } = render(<DocumentsPage />);
    expect(await screen.findByRole("link", { name: /Passport.*Encrypted:/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Receipt/ })).not.toHaveAccessibleName(/Encrypted/);
    expect(container.querySelectorAll(".document-card-lock")).toHaveLength(1);
    expect(container.querySelectorAll(".document-card-place.is-encrypted")).toHaveLength(1);
  });

  it("says of a document that it is kept encrypted", async () => {
    detail = { ...detail, encrypted: true };
    render(<DocumentPage id="d1" />);
    expect(within(await screen.findByRole("list", { name: "About this document" })).getByText("Encrypted")).toBeInTheDocument();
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
    expect(await actions()).not.toContain("Move");
  });

  it("moves the open document from the viewer", async () => {
    detail = { ...detail, canMove: true };
    render(<DocumentPage id="d1" />);
    await userEvent.click(await action("Move"));
    await screen.findByRole("dialog", { name: "Move this document" });
    await userEvent.click(screen.getByRole("button", { name: "Move document" }));
    expect(await screen.findByText("1 document moved to Vault.")).toBeInTheDocument();
  });
});

describe("deleting documents", () => {
  beforeEach(() => {
    const serve = mockApi.getMockImplementation()!;
    mockApi.mockImplementation(async (path, options) => {
      if (path === "/api/library/documents/delete") return { binned: (JSON.parse(String(options?.body)) as { ids: string[] }).ids.length, forbidden: 0, protected: 0, failed: 0, days: 30 };
      return serve(path, options);
    });
  });

  it("asks first, saying it goes to the recycle bin, then moves what was ticked there", async () => {
    render(<DocumentsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Select" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Passport/ }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete 1 document?")).toBeInTheDocument();
    expect(screen.getByText(/goes to the recycle bin/)).toBeInTheDocument();
    // Nothing has been sent yet.
    expect(mockApi).not.toHaveBeenCalledWith("/api/library/documents/delete", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Delete document" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/delete", { method: "POST", body: JSON.stringify({ ids: ["d1"] }) }));
    expect(await screen.findByText("1 document moved to the recycle bin.")).toBeInTheDocument();
    // …with a way to it.
    expect(screen.getByRole("link", { name: "Open the recycle bin" })).toHaveAttribute("href", "/documents/bin");
  });

  it("shows the recycle bin in the toolbar only when something is in it", async () => {
    const first = render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Passport/ });
    expect(screen.queryByRole("link", { name: /Recycle bin/ })).toBeNull();
    first.unmount();
    catalog = { ...catalog, binned: 2 };
    render(<DocumentsPage />);
    expect(await screen.findByRole("link", { name: "Recycle bin · 2" })).toHaveAttribute("href", "/documents/bin");
  });

  it("does not offer Delete on a protected document, and says why", async () => {
    detail = { ...detail, canDelete: true, protected: true, canProtect: true };
    render(<DocumentPage id="d1" />);
    const remove = await action("Delete");
    expect(remove).toBeDisabled();
    expect(remove).toHaveAttribute("title", expect.stringContaining("Protected from deletion"));
  });

  it("protects a document from its panel", async () => {
    detail = { ...detail, canDelete: true, canProtect: true, protected: false };
    const serve = mockApi.getMockImplementation()!;
    mockApi.mockImplementation(async (path, options) => {
      if (path === "/api/library/documents/d1/protect") { detail = { ...detail, protected: true }; return { document: detail }; }
      return serve(path, options);
    });
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "Keep" }));
    await userEvent.click(await screen.findByRole("switch", { name: "Protect from deletion" }));
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1/protect", { method: "POST", body: JSON.stringify({ protected: true }) });
    await waitFor(() => expect(screen.getByRole("switch", { name: "Protect from deletion" })).toBeChecked());
    expect(await action("Delete")).toBeDisabled();
  });

  it("offers Delete in the viewer only to someone who may delete there, and names the document", async () => {
    render(<DocumentPage id="d1" />);
    expect(await actions()).not.toContain("Delete");
  });

  it("names the document it is about to delete", async () => {
    detail = { ...detail, canDelete: true };
    render(<DocumentPage id="d1" />);
    await userEvent.click(await action("Delete"));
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

describe("away from home", () => {
  it("says documents open only at home, not that there are none", async () => {
    catalog = { ...catalog, documents: [], total: 0, outside: true };
    render(<DocumentsPage />);
    expect(await screen.findByText("Documents open only at home")).toBeInTheDocument();
    expect(screen.queryByText("No documents yet")).toBeNull();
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

describe("a document's correspondent, note, history and text", () => {
  it("saves who it is from, offering names already in use, and a note", async () => {
    render(<DocumentPage id="d1" />);
    const from = await screen.findByLabelText("Correspondent");
    await userEvent.type(from, "Pass");
    await userEvent.click(await screen.findByRole("button", { name: "Passport Office" }));
    await userEvent.type(screen.getByLabelText("Note"), "Renew in 2030");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ correspondent: "Passport Office", note: "Renew in 2030" })
    }));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("shows the correspondent and note as text to someone who may only read", async () => {
    detail = { ...detail, canEdit: false, correspondent: "Tax Office", note: "Paid" };
    render(<DocumentPage id="d1" />);
    expect(await screen.findByText("Tax Office")).toBeInTheDocument();
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(await actions()).not.toContain("Read again");
    expect(screen.queryByRole("button", { name: /Read the text again/ })).toBeNull();
  });

  it("names every part of the panel as a tab, and keeps unsaved changes in reach", async () => {
    render(<DocumentPage id="d1" />);
    const tabs = await screen.findByRole("tablist", { name: "Document details" });
    expect(within(tabs).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Details", "Access", "Keep", "File"]);
    await userEvent.clear(screen.getByLabelText("Title"));
    await userEvent.type(screen.getByLabelText("Title"), "Old passport");
    await userEvent.click(within(tabs).getByRole("tab", { name: "File" }));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("offers History to an administrator only", async () => {
    render(<DocumentPage id="d1" />);
    await screen.findByRole("heading", { name: "Passport" });
    expect(screen.queryByRole("tab", { name: "Activity" })).toBeNull();
  });

  it("opens the history: newest first, from outside said, and how it came in last", async () => {
    detail = { ...detail, canSeeHistory: true };
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "Activity" }));
    const dialog = document.querySelector(".document-panel") as HTMLElement;
    await waitFor(() => expect(dialog.querySelectorAll(".document-history li")).toHaveLength(3));
    expect([...dialog.querySelectorAll(".document-history strong")].map((row) => row.textContent)).toEqual(["Downloaded", "Opened", "Uploaded"]);
    expect(dialog).toHaveTextContent("from outside the home network");
    expect(dialog).toHaveTextContent("A member who is no longer here");
  });

  it("folds repeated opens by the same person into one line, and names filing from the tray", async () => {
    detail = { ...detail, canSeeHistory: true };
    const serve = mockApi.getMockImplementation()!;
    mockApi.mockImplementation(async (path, options) => {
      if (path === "/api/library/documents/d1/history") {
        return {
          events: [
            { event: "viewed", at: "2026-12-02T10:09:00.000Z", who: "Mum", outside: false },
            { event: "viewed", at: "2026-12-02T10:05:00.000Z", who: "Mum", outside: false },
            { event: "viewed", at: "2026-12-02T10:01:00.000Z", who: "Mum", outside: false },
            { event: "viewed", at: "2026-12-02T09:00:00.000Z", who: "Mum", outside: false },
            { event: "filed", at: "2026-12-02T08:00:00.000Z", who: "Mum", outside: false }
          ],
          more: false, addedAt: "2026-12-02T08:00:00.000Z", source: "drop"
        };
      }
      return serve(path, options);
    });
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "Activity" }));
    const dialog = document.querySelector(".document-panel") as HTMLElement;
    await waitFor(() => expect(dialog.querySelectorAll(".document-history li")).toHaveLength(3));
    expect([...dialog.querySelectorAll(".document-history strong")].map((row) => row.textContent))
      .toEqual(["Opened · 3 times", "Opened", "Filed from To file"]);
  });

  it("opens the text from the OCR badge, and the page again on a second click", async () => {
    render(<DocumentPage id="d1" />);
    const badge = await screen.findByRole("button", { name: "OCR: Available. Show the text" });
    await userEvent.click(badge);
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1/text");
    expect(mockApi).not.toHaveBeenCalledWith("/api/library/documents/d1/read-text", { method: "POST" });
    expect(screen.getByRole("button", { name: "OCR: Available. Show the page" })).toHaveAttribute("aria-pressed", "true");
    // Reading again is its own button, above the text, for an editor.
    expect(within(document.querySelector(".document-view-text") as HTMLElement).getByRole("button", { name: "Read the text again" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "OCR: Available. Show the page" }));
    expect(document.querySelector(".document-view-text")).toBeNull();
    expect(await actions()).not.toContain("Read again");
  });

  it("opens the text from the OCR badge for a reader too, with no Read again", async () => {
    detail = { ...detail, canEdit: false };
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("button", { name: "OCR: Available. Show the text" }));
    expect(document.querySelector(".document-view-text")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Read the text again" })).toBeNull();
  });

  it("sends it to be read again from the File tab, beside Show text, and says so", async () => {
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "File" }));
    await userEvent.click(within(document.querySelector(".document-panel") as HTMLElement).getByRole("button", { name: "Read the text again" }));
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1/read-text", { method: "POST" });
    expect(await screen.findByText("It will be read again in the background.")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("tab", { name: "File" }));
    expect(within(document.querySelector(".document-panel") as HTMLElement).getByText("Waiting")).toBeInTheDocument();
  });

  it("shows the new reading when it is done, without a reload", async () => {
    render(<DocumentPage id="d1" />);
    await userEvent.click(await screen.findByRole("tab", { name: "File" }));
    await userEvent.click(within(document.querySelector(".document-panel") as HTMLElement).getByRole("button", { name: "Read the text again" }));
    const panel = document.querySelector(".document-panel") as HTMLElement;
    expect(await within(panel).findByText("Waiting")).toBeInTheDocument();
    // The background read finishes.
    detail = { ...detail, textState: "read" };
    expect(await within(panel).findByText("Available", {}, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.queryByText("It will be read again in the background.")).toBeNull();
  }, 10000);
});

describe("expiry and archiving (lifecycle L1)", () => {
  const ymd = (offset: number) => {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };

  it("saves a valid-until date, and offers to archive by itself only once there is one", async () => {
    render(<DocumentPage id="d1" />);
    await screen.findByLabelText("Valid until");
    expect(screen.queryByLabelText("Archive it by itself when it expires")).toBeNull();
    await userEvent.type(screen.getByLabelText("Valid until"), "2030-05-01");
    await userEvent.click(screen.getByLabelText("Archive it by itself when it expires"));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", {
      method: "PATCH", body: JSON.stringify({ expiresOn: "2030-05-01", autoArchive: true })
    }));
  });

  it("archives the open document and says so, and restores it", async () => {
    render(<DocumentPage id="d1" />);
    await userEvent.click(await action("Archive"));
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1/archive", { method: "POST", body: JSON.stringify({ archived: true }) });
    expect(await screen.findByText(/Archived on .* by Mum\./)).toBeInTheDocument();
    await userEvent.click(await action("Restore"));
    await waitFor(() => expect(screen.queryByText(/Archived on/)).toBeNull());
  });

  it("does not offer Archive to someone who may only read", async () => {
    detail = { ...detail, canEdit: false, expiresOn: "2031-01-02" };
    render(<DocumentPage id="d1" />);
    expect(await actions()).not.toContain("Archive");
    expect(screen.getByText("Valid until")).toBeInTheDocument();
  });

  it("marks cards that have expired, expire soon, or are archived", async () => {
    catalog.documents = [
      paper({ id: "a", title: "Old passport", expiresOn: ymd(-1) }),
      paper({ id: "b", title: "Insurance", expiresOn: ymd(10) }),
      paper({ id: "c", title: "Lease", expiresOn: ymd(400) }),
      paper({ id: "d", title: "Receipt", archivedAt: "2026-12-01T00:00:00.000Z" })
    ];
    const { container } = render(<DocumentsPage />);
    await screen.findByRole("link", { name: /Old passport/ });
    expect([...container.querySelectorAll(".document-card-life")].map((badge) => badge.className.replace("document-card-life ", "")))
      .toEqual(["is-expired", "is-expiring", "is-archived"]);
  });

  it("says when papers need attention and shows them on one click", async () => {
    catalog = { ...catalog, due: { expiring: 2, expired: 1 } };
    render(<DocumentsPage />);
    expect(await screen.findByText("2 expire within 60 days · 1 has expired")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show them" }));
    await waitFor(() => expect(lastQuery).toMatchObject({ filters: { status: ["expiring", "expired"] } }));
    // Once those are what is shown, the note has said its piece.
    await waitFor(() => expect(screen.queryByText("Papers that need attention")).toBeNull());
  });
});
