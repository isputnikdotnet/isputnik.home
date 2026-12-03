import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { MoveLibraryDocuments } from "../src/features/control/libraries/MoveLibraryDocuments";

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
const mockApi = vi.mocked(api);

beforeEach(() => {
  mockApi.mockReset();
  mockApi.mockImplementation(async (path) => {
    if (path === "/api/library/document-libraries") {
      return { libraries: [
        { id: "papers", name: "Papers", canUpload: true },
        { id: "archive", name: "Archive", canUpload: true },
        { id: "vault", name: "Vault", encrypted: true, canUpload: true },
        { id: "theirs", name: "Theirs", canUpload: false }
      ] };
    }
    if (path === "/api/library/document-libraries/papers/move-all") return { job: { id: "j1" } };
    throw new Error(`unexpected ${path}`);
  });
});

describe("moving every document of a library", () => {
  it("offers the libraries it can add to, an encrypted one first, and starts a task", async () => {
    render(<MoveLibraryDocuments libraryId="papers" encrypted={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Move…" }));
    const dialog = await screen.findByRole("dialog", { name: "Move all documents" });
    const select = await within(dialog).findByLabelText("Move to");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["Archive", "Vault (encrypted)"]);
    expect(select).toHaveValue("vault");
    expect(dialog).toHaveTextContent("Kept encrypted from now on");
    expect(dialog).toHaveTextContent("Documents in the recycle bin stay with this library.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Move all documents" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/document-libraries/papers/move-all", { method: "POST", body: JSON.stringify({ libraryId: "vault" }) }));
    expect(await screen.findByRole("link", { name: "Moving · Tasks" })).toBeInTheDocument();
  });
});
