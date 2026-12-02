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
  it("lists what is waiting, and marks a file that is not what its name says", async () => {
    render(<ToFilePage />);
    expect(await screen.findByRole("button", { name: /scan0001\.pdf/ })).toBeInTheDocument();
    expect(screen.getByText("2 papers waiting")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /fake\.pdf/ })).toHaveTextContent("Not what its name says");
  });

  it("says nothing about a tray to someone it is not for", async () => {
    tray = { available: false, items: [], libraries: [], more: false };
    render(<ToFilePage />);
    expect(await screen.findByText("Nothing to file here")).toBeInTheDocument();
    expect(screen.queryByText(/waiting/)).toBeNull();
  });

  it("files a paper into a chosen library under a title, then shows what is left", async () => {
    render(<ToFilePage />);
    await userEvent.click(await screen.findByRole("button", { name: /scan0001\.pdf/ }));
    const dialog = await screen.findByRole("dialog", { name: "scan0001.pdf" });
    expect(dialog.querySelector("iframe")).toHaveAttribute("src", paper({}).fileUrl);
    await userEvent.selectOptions(within(dialog).getByLabelText("File into"), "tax");
    await userEvent.type(within(dialog).getByLabelText("Title"), "Tax return 2025");
    await userEvent.click(within(dialog).getByRole("button", { name: "File" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith(`/api/library/document-tray/${"a".repeat(24)}/file-into`, {
      method: "POST", body: JSON.stringify({ libraryId: "tax", title: "Tax return 2025" })
    }));
    expect(await screen.findByText("Filed into Taxes.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /scan0001\.pdf/ })).toBeNull();
  });

  it("offers only Discard for a file that is not what it says, and asks first", async () => {
    render(<ToFilePage />);
    await userEvent.click(await screen.findByRole("button", { name: /fake\.pdf/ }));
    const dialog = await screen.findByRole("dialog", { name: "fake.pdf" });
    expect(dialog.querySelector("iframe")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "File" })).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    const confirm = await screen.findByRole("alertdialog", { name: 'Discard "fake.pdf"?' });
    expect(confirm).toHaveTextContent("cannot be brought back");
    await userEvent.click(within(confirm).getByRole("button", { name: "Discard paper" }));
    expect(await screen.findByText("Discarded.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /fake\.pdf/ })).toBeNull();
  });

  it("shows a phone's HEIC photo as the picture made from it", async () => {
    const id = "c".repeat(24);
    tray = { ...tray, items: [paper({ id, fileName: "IMG_0042.HEIC", format: "heic", image: true,
      fileUrl: `/api/library/document-tray/${id}/file`, previewUrl: `/api/library/document-tray/${id}/preview` })] };
    render(<ToFilePage />);
    await userEvent.click(await screen.findByRole("button", { name: /IMG_0042\.HEIC/ }));
    const dialog = await screen.findByRole("dialog", { name: "IMG_0042.HEIC" });
    expect(within(dialog).getByRole("img", { name: "IMG_0042.HEIC" })).toHaveAttribute("src", `/api/library/document-tray/${id}/preview`);
    expect(within(dialog).queryByText(/No preview/)).toBeNull();
  });

  it("has an address of its own that is not taken for a document's", () => {
    window.history.replaceState({}, "", "/documents/to-file");
    expect(getRoute()).toEqual({ name: "documentsToFile" });
  });
});

describe("Documents › Settings", () => {
  beforeEach(() => window.history.replaceState({}, "", controlHref("documentSettings")));

  it("shows the scanner's folder, how many wait, and who files", async () => {
    render(<DocumentSettingsSection />);
    const folder = await screen.findByRole("button", { name: /Scanner folder/ });
    expect(folder).toHaveTextContent("/mnt/user/scans");
    expect(folder).toHaveTextContent("2 waiting");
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
  });
});
