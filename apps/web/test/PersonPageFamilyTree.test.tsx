import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicUser } from "../src/api";
import { renderSignedIn } from "./helpers/session";

// An author who is a relative (docs/family-tree.md, "Relatives who wrote books"):
// the author page names them in the tree to whoever may see it, and lets an
// administrator make the link from here.

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
const { api } = await import("../src/api");
const { PersonPage } = await import("../src/features/audiobooks/PersonPage");
const mockApi = vi.mocked(api);

const admin = { id: "u-admin", role: "admin" } as unknown as PublicUser;
const member = { id: "u-member", role: "user" } as unknown as PublicUser;
let tree: { person: { id: string; name: string } | null; canLink: boolean };
let linked: unknown;

beforeEach(() => {
  linked = null;
  tree = { person: null, canLink: false };
  window.history.replaceState({}, "", "/people/Vladimir%20Posse");
  mockApi.mockReset();
  mockApi.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path.startsWith("/api/library/people/by-name/items?")) return { items: [] } as never;
    if (path.startsWith("/api/library/people/by-name?")) return { person: null } as never;
    if (path === "/api/library/people/names") return { names: [] } as never;
    if (path.startsWith("/api/family-tree/authors/by-name?name=Vladimir%20Posse")) return tree as never;
    if (path === "/api/family-tree/persons") return { persons: [{ id: "vp", name: "Владимир Посс", otherNames: [], tags: [] }] } as never;
    if (path === "/api/family-tree/persons/vp/authors" && options?.method === "POST") {
      linked = JSON.parse(String(options.body));
      return { authors: [{ id: "a", name: "Vladimir Posse" }] } as never;
    }
    throw new Error(`unexpected ${path}`);
  });
});

describe("the author page and the family tree", () => {
  it("names the relative this author is, linking to their profile", async () => {
    tree = { person: { id: "vp", name: "Владимир Посс" }, canLink: false };
    renderSignedIn(<PersonPage personName="Vladimir Posse" />, { user: member });
    expect(await screen.findByRole("link", { name: "Владимир Посс" })).toHaveAttribute("href", "/family/people/vp");
    expect(screen.getByText(/In the family tree:/)).toBeInTheDocument();
  });

  it("says nothing when the author is nobody in the tree, or the tree is not the reader's", async () => {
    renderSignedIn(<PersonPage personName="Vladimir Posse" />, { user: member });
    await screen.findByRole("heading", { level: 1, name: "Vladimir Posse" });
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/family-tree/authors/by-name?name=Vladimir%20Posse"));
    expect(screen.queryByText(/In the family tree:/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Link to family tree" })).toBeNull();
  });

  it("lets an administrator link the author to a person in the tree", async () => {
    tree = { person: null, canLink: true };
    renderSignedIn(<PersonPage personName="Vladimir Posse" />, { user: admin });
    await userEvent.click(await screen.findByRole("button", { name: "Link to family tree" }));
    const dialog = await screen.findByRole("dialog", { name: "Who is Vladimir Posse in the family tree?" });
    await userEvent.click(await within(dialog).findByRole("button", { name: /Владимир Посс/ }));
    await waitFor(() => expect(linked).toEqual({ authorName: "Vladimir Posse" }));
    expect(await screen.findByRole("link", { name: "Владимир Посс" })).toHaveAttribute("href", "/family/people/vp");
    expect(screen.queryByRole("button", { name: "Link to family tree" })).toBeNull();
  });
});
