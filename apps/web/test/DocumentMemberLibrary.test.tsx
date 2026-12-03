import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { MemberLibraryDialog } from "../src/features/control/sections/MemberLibraryDialog";

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
const mockApi = vi.mocked(api);

let encryption: boolean;

beforeEach(() => {
  encryption = true;
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/users") return { users: [{ id: "mum", displayName: "Mum" }, { id: "old", displayName: "Gone", isActive: false }] };
    if (path === "/api/storage/roots") return { roots: [{ id: "r1", name: "Media", path: "/mnt/media", libraryCount: 2 }] };
    if (path === "/api/library/document-libraries/for-member" && options?.method === "POST") return { library: { id: "lib-mum", name: "Mum's papers" } };
    if (path === "/api/library/document-libraries/for-member") return { place: { storageRootId: "r1", folder: "Family" }, encryption };
    throw new Error(`unexpected ${path}`);
  });
});

describe("a library for a member", () => {
  it("is made in one step, private and encrypted, named for the member", async () => {
    const made = vi.fn();
    render(<MemberLibraryDialog onClose={() => undefined} onMade={made} />);
    const dialog = await screen.findByRole("dialog", { name: "Library for a member" });
    const member = await within(dialog).findByLabelText("Member");
    // Members who are no longer active are not offered.
    expect(within(member).queryByRole("option", { name: "Gone" })).toBeNull();
    await userEvent.selectOptions(member, "mum");
    expect(within(dialog).getByLabelText("Library name")).toHaveValue("Mum's papers");
    expect(within(dialog).getByText("Their papers go in a new folder: /mnt/media/Family/Mum")).toBeInTheDocument();
    expect(within(dialog).getByText(/Only Mum can open this library\. You get no access to it\./)).toBeInTheDocument();
    expect(within(dialog).getByRole("switch")).toHaveAttribute("aria-checked", "true");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create library" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/document-libraries/for-member", {
      method: "POST",
      body: JSON.stringify({ userId: "mum", name: "Mum's papers", storageRootId: "r1", folder: "Family", encrypted: true })
    }));
    expect(made).toHaveBeenCalledWith({ id: "lib-mum", name: "Mum's papers", member: "Mum" });
  });

  it("cannot be encrypted while encryption is not open", async () => {
    encryption = false;
    render(<MemberLibraryDialog onClose={() => undefined} onMade={() => undefined} />);
    const dialog = await screen.findByRole("dialog", { name: "Library for a member" });
    expect(await within(dialog).findByText("Set up or unlock document encryption to make it an encrypted library.")).toBeInTheDocument();
    expect(within(dialog).getByRole("switch")).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Create library" })).toBeDisabled();
  });
});
