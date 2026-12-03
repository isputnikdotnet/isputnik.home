import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { DocumentUpload, NO_UPLOAD_DETAILS, uploadDetailsBody } from "../src/features/documents/DocumentUpload";
import type { DocumentLibrary } from "../src/features/documents/types";

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
// The drop zone itself is tested elsewhere: here it only says the files are in.
vi.mock("../src/shared/FileUpload", () => ({
  FileUpload: ({ onUploaded }: { onUploaded: (response: unknown) => void }) => (
    <button type="button" onClick={() => onUploaded({ uploaded: 2, ids: ["d1", "d2"] })}>Pretend upload</button>
  )
}));
vi.mock("../src/shared/tags/useTagSuggestions", () => ({ useTagSuggestions: () => [] }));
const mockApi = vi.mocked(api);

const library = { id: "lib", name: "Family papers", uploadExtensions: ["pdf"], maxUploadMB: null } as unknown as DocumentLibrary;

beforeEach(() => {
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/document-categories") return { categories: [{ id: "tax", name: "Tax" }] };
    if (path === "/api/library/documents/catalog") return { documents: [], total: 0, facets: { correspondents: [{ name: "Tax Office", count: 1 }] } };
    if (path === "/api/library/documents/d2" && options?.method === "PATCH") throw new Error("no");
    if (path.startsWith("/api/library/documents/") && options?.method === "PATCH") return {};
    throw new Error(`unexpected ${path}`);
  });
});

describe("details at upload", () => {
  it("are sent only when chosen", () => {
    expect(uploadDetailsBody(NO_UPLOAD_DETAILS)).toBeNull();
    expect(uploadDetailsBody({ categoryId: "tax", correspondent: "  Tax Office ", tags: [] })).toEqual({ categoryId: "tax", correspondent: "Tax Office" });
  });

  it("are given to every uploaded file, and failures are counted", async () => {
    const uploaded = vi.fn();
    render(<DocumentUpload libraries={[library]} onClose={() => undefined} onUploaded={uploaded} />);
    const dialog = await screen.findByRole("dialog", { name: "Upload documents" });
    await userEvent.click(within(dialog).getByText("Details for these documents (optional)"));
    await waitFor(() => expect(within(dialog).getByRole("option", { name: "Tax" })).toBeInTheDocument());
    await userEvent.selectOptions(within(dialog).getByLabelText("Category"), "tax");
    await userEvent.type(within(dialog).getByLabelText("Correspondent"), "Tax Office");
    await userEvent.click(within(dialog).getByRole("button", { name: "Pretend upload" }));
    await waitFor(() => expect(uploaded).toHaveBeenCalledWith(2, "Family papers", 1));
    expect(mockApi).toHaveBeenCalledWith("/api/library/documents/d1", { method: "PATCH", body: JSON.stringify({ categoryId: "tax", correspondent: "Tax Office" }) });
  });
});
