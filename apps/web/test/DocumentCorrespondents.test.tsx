import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../src/api";
import { DocumentCorrespondentsSection } from "../src/features/control/sections/DocumentCorrespondentsSection";
import { controlHref, getRoute } from "../src/router";

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
const mockApi = vi.mocked(api);

let list: { key: string; name: string; documents: number; words: string[] }[];
let locked: boolean;

beforeEach(() => {
  window.history.replaceState({}, "", controlHref("documentCorrespondents"));
  list = [{ key: "acme landlord", name: "Acme Landlord", documents: 3, words: [] }, { key: "acme landlords", name: "ACME Landlords", documents: 1, words: [] }];
  locked = false;
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (locked) throw new ApiError("Unlock documents to manage correspondents.", 423);
    if (path === "/api/library/manage/document-correspondents") return { correspondents: list };
    if (path.endsWith("/rename")) {
      const body = JSON.parse(String(options?.body)) as { key: string; name: string };
      list = [{ key: "acme landlord", name: body.name, documents: 4, words: [] }];
      return { correspondents: list };
    }
    if (path.endsWith("/words")) {
      const body = JSON.parse(String(options?.body)) as { key: string; words: string[] };
      list = list.map((entry) => (entry.key === body.key ? { ...entry, words: body.words.filter((word) => word !== "Acme").map((word) => word.toLowerCase()) } : entry));
      return { correspondents: list, taken: body.words.includes("Acme") ? ["acme"] : [] };
    }
    if (path.endsWith("/remove")) {
      list = list.filter((entry) => entry.key !== (JSON.parse(String(options?.body)) as { key: string }).key);
      return { correspondents: list };
    }
    throw new Error(`unexpected ${path}`);
  });
});

describe("Documents › Correspondents", () => {
  it("has an address of its own", () => {
    expect(getRoute()).toMatchObject({ name: "control", section: "documentCorrespondents" });
  });

  it("lists each name with how many documents it is on", async () => {
    render(<DocumentCorrespondentsSection />);
    expect(await screen.findByRole("button", { name: /Acme Landlord.*3 documents/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ACME Landlords.*1 document/ })).toBeInTheDocument();
  });

  it("merges by renaming to a name already in use, and says so first, sending the name in the body", async () => {
    render(<DocumentCorrespondentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /ACME Landlords/ }));
    const dialog = await screen.findByRole("dialog", { name: "ACME Landlords" });
    const field = within(dialog).getByLabelText("Name");
    await userEvent.clear(field);
    await userEvent.type(field, "acme landlord");
    expect(dialog).toHaveTextContent("This merges two correspondents");
    await userEvent.click(within(dialog).getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-correspondents/rename", {
      method: "POST", body: JSON.stringify({ key: "acme landlords", name: "acme landlord" })
    }));
    expect(await screen.findByRole("button", { name: /acme landlord.*4 documents/ })).toBeInTheDocument();
  });

  it("keeps match words for a name, and says which belong to another", async () => {
    render(<DocumentCorrespondentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /^Acme Landlord/ }));
    const dialog = await screen.findByRole("dialog", { name: "Acme Landlord" });
    await userEvent.type(within(dialog).getByLabelText("Match words"), "ACME Lettings, Acme");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-correspondents/words", {
      method: "POST", body: JSON.stringify({ key: "acme landlord", name: "Acme Landlord", words: ["ACME Lettings", "Acme"] })
    }));
    expect(await screen.findByText("Kept for the correspondent that has them: acme.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Acme Landlord.*1 match word/ })).toBeInTheDocument();
  });

  it("removes a name from its documents after asking", async () => {
    render(<DocumentCorrespondentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /ACME Landlords/ }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "ACME Landlords" })).getByRole("button", { name: "Remove from documents" }));
    const confirm = await screen.findByRole("alertdialog", { name: 'Remove "ACME Landlords" from documents?' });
    await userEvent.click(within(confirm).getByRole("button", { name: "Remove correspondent" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /ACME Landlords/ })).toBeNull());
  });

  it("says documents are locked rather than showing an empty list", async () => {
    locked = true;
    render(<DocumentCorrespondentsSection />);
    expect(await screen.findByText("Documents are locked")).toBeInTheDocument();
    expect(screen.queryByText("No document has a correspondent yet.")).toBeNull();
  });
});
