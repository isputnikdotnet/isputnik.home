import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn() }));
const { api } = await import("../src/api");
const { TagsSection } = await import("../src/features/control/sections/TagsSection");
const mockApi = vi.mocked(api);

// The server counts each tag's uses per application (tag-manage-list.ts),
// documents included over the libraries the viewer may open. The page lists
// where each tag is used, filters by application, and counts a tag as unused
// only when nothing it can see wears it — once it read only library items, so a
// tag on a story or a person counted toward "Remove unused".

const none = { gallery: 0, ebooks: 0, audiobooks: 0, videos: 0, documents: 0, stories: 0, quotes: 0, familyTree: 0, other: 0 };
const TAGS = [
  { id: "t-book", name: "Fiction", uses: { ...none, ebooks: 3 } },
  { id: "t-story", name: "Grandpa", uses: { ...none, stories: 2 } },
  { id: "t-both", name: "Summer", uses: { ...none, gallery: 1, stories: 1 } },
  { id: "document:passport", name: "Passport", uses: { ...none, documents: 4 } },
  { id: "t-none", name: "Leftover", uses: none }
];

beforeEach(() => {
  window.history.replaceState({}, "", "/control/apps/shared/tags");
  mockApi.mockReset();
  mockApi.mockImplementation(async () => ({ tags: TAGS, documentsLocked: false }));
});

const rowOf = (name: string) => screen.getByText(name).closest("tr")!;

describe("tags tab", () => {
  it("says where every tag is used", async () => {
    render(<TagsSection />);
    await screen.findByText("Summer");
    const cells = within(rowOf("Summer")).getAllByRole("cell").map((cell) => cell.textContent);
    expect(cells.slice(1, 3)).toEqual(["Gallery 1 · Stories 1", "2"]);
    expect(within(rowOf("Passport")).getAllByRole("cell")[1].textContent).toBe("Documents 4");
  });

  it("filters by the application a tag is used in", async () => {
    render(<TagsSection />);
    await screen.findByText("Summer");
    await userEvent.click(screen.getByRole("button", { name: /Used anywhere/ }));
    await userEvent.click(screen.getByRole("option", { name: "Stories" }));
    expect(screen.getByText("Grandpa")).toBeInTheDocument();
    expect(screen.getByText("Summer")).toBeInTheDocument();
    expect(screen.queryByText("Fiction")).not.toBeInTheDocument();
    expect(screen.queryByText("Passport")).not.toBeInTheDocument();
  });

  it("opens on an application's tags when opened from its workspace", async () => {
    window.history.replaceState({}, "", "/control/apps/shared/tags?from=documents");
    render(<TagsSection />);
    await screen.findByText("Passport");
    expect(screen.queryByText("Fiction")).not.toBeInTheDocument();
  });

  it("counts only tags used nowhere as unused", async () => {
    render(<TagsSection />);
    await screen.findByText("Grandpa");
    expect(screen.getByRole("button", { name: "Remove unused (1)" })).toBeEnabled();
  });

  it("states every use of a tag before deleting it", async () => {
    render(<TagsSection />);
    await screen.findByText("Summer");
    await userEvent.click(within(rowOf("Summer")).getByTitle("Delete tag"));
    expect(screen.getByText(/removes the tag from 2 items/)).toBeInTheDocument();
  });

  it("says when a tag about to be deleted is not used anywhere", async () => {
    render(<TagsSection />);
    await screen.findByText("Leftover");
    await userEvent.click(within(rowOf("Leftover")).getByTitle("Delete tag"));
    expect(screen.getByText(/isn't used anywhere/)).toBeInTheDocument();
  });

  it("says when documents are locked", async () => {
    mockApi.mockImplementation(async () => ({ tags: TAGS, documentsLocked: true }));
    render(<TagsSection />);
    expect(await screen.findByText("Documents are locked")).toBeInTheDocument();
  });
});
