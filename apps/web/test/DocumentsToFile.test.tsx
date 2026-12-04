import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { ToFilePage } from "../src/features/documents/ToFilePage";
import { DocumentSettingsSection } from "../src/features/control/sections/DocumentSettingsSection";
import type { DocumentTray, TrayItem } from "../src/features/documents/types";
import { controlHref, getRoute } from "../src/router";

vi.mock("../src/api", () => ({ api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);

const paper = (over: Partial<TrayItem>): TrayItem => ({
  id: "a".repeat(24), fileName: "scan0001.pdf", folder: "", sizeBytes: 4096, arrivedAt: "2026-11-28T09:30:00.000Z",
  format: "pdf", image: false, fileUrl: `/api/library/document-tray/${"a".repeat(24)}/file`, previewUrl: null, ...over
});

let tray: DocumentTray;
let settings: Record<string, unknown>;

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({}, "", "/documents/to-file");
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  tray = {
    available: true,
    items: [paper({}), paper({ id: "b".repeat(24), fileName: "fake.pdf", format: null, fileUrl: "" })],
    libraries: [{ id: "lib", name: "Family papers" }, { id: "tax", name: "Taxes" }],
    more: false
  };
  settings = {
    path: "/mnt/user/scans", reachable: true, waiting: 2,
    filers: [{ subjectType: "user", subjectId: "mum", name: "Mum", email: "mum@test.local", missing: false }],
    candidates: { users: [{ id: "mum", name: "Mum" }, { id: "dad", name: "Dad" }], groups: [] }
  };
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/document-tray") return tray;
    if (path === "/api/library/document-categories") return { categories: [{ id: "c-tax", name: "Taxes", sortOrder: 0 }] };
    if (path === "/api/library/documents/catalog") return { documents: [], total: 0, facets: { correspondents: [] } };
    if (path === "/api/library/tags") return { tags: [] };
    if (path.endsWith("/file-into")) {
      tray = { ...tray, items: tray.items.slice(1) };
      return { id: "new" };
    }
    if (path.startsWith("/api/library/document-tray/") && options?.method === "DELETE" && !path.includes("filers")) {
      tray = { ...tray, items: tray.items.filter((item) => !path.endsWith(item.id)) };
      return { discarded: true };
    }
    if (path === "/api/library/document-tray/settings") {
      if (options?.method === "PUT") settings = { ...settings, ...(JSON.parse(String(options.body)) as object) };
      return settings;
    }
    throw new Error(`unexpected ${path}`);
  });
});

describe("the To file page", () => {
  it("lists what is waiting, each on its own address, and marks a file that is not what its name says", async () => {
    render(<ToFilePage />);
    expect(await screen.findByRole("link", { name: /scan0001\.pdf/ })).toHaveAttribute("href", `/documents/to-file/${"a".repeat(24)}`);
    expect(screen.getByText("2 papers waiting")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /fake\.pdf/ })).toHaveTextContent("Not what its name says");
  });

  it("says nothing about a tray to someone it is not for", async () => {
    tray = { available: false, items: [], libraries: [], more: false };
    render(<ToFilePage />);
    expect(await screen.findByText("Nothing to file here")).toBeInTheDocument();
    expect(screen.queryByText(/waiting/)).toBeNull();
  });

  it("opens a scan on its own page: the details to file it with beside the page", async () => {
    render(<ToFilePage id={"a".repeat(24)} />);
    expect(await screen.findByRole("heading", { name: "scan0001.pdf" })).toBeInTheDocument();
    expect(document.querySelector(".document-view-page iframe")).toHaveAttribute("src", `${paper({}).fileUrl}#view=FitH&navpanes=0&pagemode=none`);
    // Not a dialog: a page, with the way back to the tray.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("link", { name: "To file" })).toHaveAttribute("href", "/documents/to-file");
    // How many others wait is said in passing.
    expect(screen.getByText(/1 more waiting/)).toBeInTheDocument();
  });

  it("files it with every detail at once, then moves on to the next scan", async () => {
    tray = { ...tray, items: [paper({}), paper({ id: "d".repeat(24), fileName: "scan0002.pdf", fileUrl: `/api/library/document-tray/${"d".repeat(24)}/file` })] };
    render(<ToFilePage id={"a".repeat(24)} />);
    await screen.findByRole("heading", { name: "scan0001.pdf" });
    await userEvent.selectOptions(screen.getByLabelText("File into"), "tax");
    await userEvent.type(screen.getByLabelText("Title"), "Tax return 2025");
    // The category list comes after the page ("Taxes" is a library too).
    await waitFor(() => expect(within(screen.getByLabelText("Category")).getByRole("option", { name: "Taxes" })).toBeInTheDocument());
    await userEvent.selectOptions(screen.getByLabelText("Category"), "c-tax");
    await userEvent.type(screen.getByLabelText("Date on the paper"), "2026-03-28");
    await userEvent.type(screen.getByLabelText("Correspondent"), "IRS");
    await userEvent.type(screen.getByLabelText("Note"), "Paid");
    await userEvent.click(screen.getByRole("button", { name: "File" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith(`/api/library/document-tray/${"a".repeat(24)}/file-into`, {
      method: "POST",
      body: JSON.stringify({ libraryId: "tax", title: "Tax return 2025", categoryId: "c-tax", documentDate: "2026-03-28", correspondent: "IRS", note: "Paid" })
    }));
    // On to the next one, which says what happened to the last.
    await waitFor(() => expect(window.location.pathname).toBe(`/documents/to-file/${"d".repeat(24)}`));
    expect(JSON.parse(sessionStorage.getItem("documents.tray.notice") ?? "null")).toEqual({ message: "Filed into Taxes.", documentId: "new" });
  });

  it("goes back to the list when the last scan is filed, and says where it went with a way to open it", async () => {
    tray = { ...tray, items: [paper({})] };
    render(<ToFilePage id={"a".repeat(24)} />);
    await screen.findByRole("heading", { name: "scan0001.pdf" });
    await userEvent.click(screen.getByRole("button", { name: "File" }));
    await waitFor(() => expect(window.location.pathname).toBe("/documents/to-file"));
    render(<ToFilePage />);
    expect(await screen.findByText("Filed into Family papers.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute("href", "/documents/new");
  });

  it("offers only Discard for a file that is not what it says, and asks first", async () => {
    render(<ToFilePage id={"b".repeat(24)} />);
    await screen.findByRole("heading", { name: "fake.pdf" });
    expect(document.querySelector(".document-view-page iframe")).toBeNull();
    expect(screen.queryByRole("button", { name: "File" })).toBeNull();
    expect(screen.queryByLabelText("File into")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    const confirm = await screen.findByRole("alertdialog", { name: 'Discard "fake.pdf"?' });
    expect(confirm).toHaveTextContent("cannot be brought back");
    await userEvent.click(within(confirm).getByRole("button", { name: "Discard paper" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith(`/api/library/document-tray/${"b".repeat(24)}`, { method: "DELETE" }));
    expect(JSON.parse(sessionStorage.getItem("documents.tray.notice") ?? "null")).toEqual({ message: "Discarded." });
  });

  it("reads the tray again on the next scan, so the one just handled is not counted", async () => {
    const next = "d".repeat(24);
    tray = { ...tray, items: [paper({}), paper({ id: next, fileName: "scan0002.pdf" })] };
    const view = render(<ToFilePage id={"a".repeat(24)} />);
    expect(await screen.findByText(/1 more waiting/)).toBeInTheDocument();
    tray = { ...tray, items: [paper({ id: next, fileName: "scan0002.pdf" })] };
    view.rerender(<ToFilePage id={next} />);
    expect(await screen.findByRole("heading", { name: "scan0002.pdf" })).toBeInTheDocument();
    expect(screen.queryByText(/more waiting/)).toBeNull();
  });

  it("says so when the scan is no longer waiting", async () => {
    render(<ToFilePage id={"e".repeat(24)} />);
    expect(await screen.findByText("Someone may have filed or discarded it already.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to To file" })).toHaveAttribute("href", "/documents/to-file");
  });

  it("shows a phone's HEIC photo as the picture made from it", async () => {
    const id = "c".repeat(24);
    tray = { ...tray, items: [paper({ id, fileName: "IMG_0042.HEIC", format: "heic", image: true,
      fileUrl: `/api/library/document-tray/${id}/file`, previewUrl: `/api/library/document-tray/${id}/preview` })] };
    render(<ToFilePage id={id} />);
    expect(await screen.findByRole("img", { name: "IMG_0042.HEIC" })).toHaveAttribute("src", `/api/library/document-tray/${id}/preview`);
    expect(screen.queryByText(/No preview/)).toBeNull();
  });

  it("has addresses of its own that are not taken for a document's", () => {
    window.history.replaceState({}, "", "/documents/to-file");
    expect(getRoute()).toEqual({ name: "documentsToFile" });
    window.history.replaceState({}, "", `/documents/to-file/${"a".repeat(24)}`);
    expect(getRoute()).toEqual({ name: "documentsToFile", id: "a".repeat(24) });
  });
});

describe("Documents › Settings", () => {
  beforeEach(() => window.history.replaceState({}, "", controlHref("documentSettings")));

  it("shows the scanner's folder, what waits there as a way into the tray, and who files", async () => {
    render(<DocumentSettingsSection />);
    const folder = await screen.findByRole("button", { name: /Scanner folder/ });
    expect(folder).toHaveTextContent("/mnt/user/scans");
    expect(folder).toHaveTextContent("Set");
    const waiting = screen.getByRole("link", { name: /To file/ });
    expect(waiting).toHaveTextContent("2 scans to file");
    expect(waiting).toHaveAttribute("href", "/documents/to-file");
    expect(screen.getByRole("button", { name: /Who sorts new scans/ })).toHaveTextContent("1 added");
  });

  it("saves another folder", async () => {
    render(<DocumentSettingsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Scanner folder/ }));
    const dialog = await screen.findByRole("dialog", { name: "Scanner folder" });
    const field = within(dialog).getByLabelText("Folder on the server");
    await userEvent.clear(field);
    await userEvent.type(field, "/mnt/user/inbox");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/document-tray/settings", { method: "PUT", body: JSON.stringify({ path: "/mnt/user/inbox" }) }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Scanner folder" })).toBeNull());
    expect(screen.getByRole("button", { name: /Scanner folder/ })).toHaveTextContent("/mnt/user/inbox");
  });

  it("warns when the folder cannot be reached", async () => {
    settings = { ...settings, reachable: false, waiting: 0 };
    render(<DocumentSettingsSection />);
    expect(await screen.findByText(/missing or not mounted/)).toBeInTheDocument();
    // Nothing to open while the folder is not there.
    expect(screen.queryByRole("link", { name: /To file/ })).toBeNull();
  });
});
