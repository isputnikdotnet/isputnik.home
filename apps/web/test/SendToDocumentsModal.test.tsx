import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/api")>();
  return { ...actual, api: vi.fn() };
});

const { api } = await import("../src/api");
const { SendToDocumentsModal } = await import("../src/features/gallery/SendToDocumentsModal");
const mockApi = vi.mocked(api);

// Photos of paper from Gallery into Documents: the window picks the library (or To
// file, where there is one), what several photos become, a name and a category.
// What it POSTs is the whole contract with the server (document/from-gallery.ts).

type Body = { itemIds: string[]; together: boolean; libraryId?: string; toTray?: boolean; title?: string; categoryId?: string };
const places = {
  available: true,
  libraries: [{ id: "papers", name: "Family papers", encrypted: false }, { id: "vault", name: "Vault", encrypted: true }],
  tray: true
};

function serve() {
  const posts: Body[] = [];
  mockApi.mockImplementation(async (path: string, options?: RequestInit) => {
    if ((options?.method ?? "GET") === "GET" && path === "/api/library/document-categories") {
      return { categories: [{ id: "c1", name: "Insurance" }] } as never;
    }
    if (options?.method === "POST" && path === "/api/library/document-tray/from-gallery") {
      const body = JSON.parse(String(options.body)) as Body;
      posts.push(body);
      return { files: ["x.pdf"], documentIds: body.libraryId ? ["d1"] : [], libraryId: body.libraryId ?? null, moved: body.itemIds.length, kept: 0 } as never;
    }
    throw new Error(`unexpected ${options?.method ?? "GET"} ${path}`);
  });
  return posts;
}

const dialog = () => within(screen.getByRole("dialog", { name: "Send to Documents" }));
const sendButton = () => dialog().getByRole("button", { name: "Send to Documents" });

beforeEach(() => {
  mockApi.mockReset();
  localStorage.clear();
});

describe("Send to Documents", () => {
  it("files into the first library by default, with a name and a category, and needs no scanner's folder", async () => {
    const posts = serve();
    const onSent = vi.fn();
    render(<SendToDocumentsModal photoIds={["p1"]} leftOut={0} places={{ ...places, tray: false }} onClose={() => {}} onSent={onSent} />);
    const where = dialog().getByLabelText("Where to") as HTMLSelectElement;
    expect(where.value).toBe("papers");
    expect([...where.options].map((option) => option.text)).toEqual(["Family papers", "Vault (encrypted)"]);
    await userEvent.type(dialog().getByLabelText("Name of the document (optional)"), "Insurance card");
    await userEvent.selectOptions(await dialog().findByLabelText("Category (optional)"), "c1");
    await userEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(posts).toEqual([{ itemIds: ["p1"], together: false, libraryId: "papers", title: "Insurance card", categoryId: "c1" }]);
    expect(onSent.mock.calls[0]![1]).toBe("Family papers");
  });

  it("asks what several photos become before it sends", async () => {
    const posts = serve();
    render(<SendToDocumentsModal photoIds={["p1", "p2"]} leftOut={1} places={places} onClose={() => {}} onSent={() => {}} />);
    expect(sendButton()).toBeDisabled();
    // No name until there is one document to name.
    expect(dialog().queryByLabelText("Name of the document (optional)")).toBeNull();
    expect(dialog().getByText(/1 video or sound recording/)).toBeTruthy();
    await userEvent.click(dialog().getByLabelText("One document of 2 pages, a page per photo"));
    await userEvent.selectOptions(dialog().getByLabelText("Where to"), "vault");
    await userEvent.click(sendButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ itemIds: ["p1", "p2"], together: true, libraryId: "vault" });
  });

  it("offers To file where there is one, without a category, and remembers the last place", async () => {
    const posts = serve();
    const { unmount } = render(<SendToDocumentsModal photoIds={["p1"]} leftOut={0} places={places} onClose={() => {}} onSent={() => {}} />);
    await userEvent.selectOptions(dialog().getByLabelText("Where to"), "to-file");
    expect(dialog().queryByLabelText("Category (optional)")).toBeNull();
    expect(dialog().getByText(/Everyone who sorts scans sees it there/)).toBeTruthy();
    await userEvent.click(sendButton());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ itemIds: ["p1"], together: false, toTray: true });
    unmount();
    render(<SendToDocumentsModal photoIds={["p2"]} leftOut={0} places={places} onClose={() => {}} onSent={() => {}} />);
    expect((dialog().getByLabelText("Where to") as HTMLSelectElement).value).toBe("to-file");
  });

  it("suggests an encrypted library first for a photo that looks sensitive", () => {
    serve();
    localStorage.setItem("gallery.sendToDocuments.place", "papers");
    render(<SendToDocumentsModal photoIds={["p1"]} leftOut={0} places={places} preferEncrypted onClose={() => {}} onSent={() => {}} />);
    expect((dialog().getByLabelText("Where to") as HTMLSelectElement).value).toBe("vault");
  });
});
