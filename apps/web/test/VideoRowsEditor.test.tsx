import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VideoLayout } from "../src/features/video/rows";

vi.mock("../src/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/api")>();
  return { ...actual, api: vi.fn() };
});

const { api } = await import("../src/api");
const { VideoRowsEditor } = await import("../src/features/video/VideoRowsEditor");
const mockApi = vi.mocked(api);

// A Recently added row keeps to the last 30 days, and the page draws no row with
// nothing in it (VideoRows): a row saved for a library with nothing new seemed
// not to have been saved at all. The editor says the window where it names the order.

const layout: VideoLayout = {
  rows: [
    { id: "concerts", type: "titles", kind: "all", libraries: ["lib-concerts"], genres: [], sort: "added" },
    { id: "classics", type: "titles", kind: "movies", libraries: [], genres: [], sort: "title" }
  ],
  custom: true,
  mine: false,
  editable: true
};

beforeEach(() => {
  mockApi.mockReset();
  mockApi.mockImplementation(async (path: string) => {
    if (path.startsWith("/api/collections")) return { collections: [] } as never;
    if (path.includes("profiles")) return { editable: false, profiles: [] } as never;
    if (path.includes("/genres")) return { genres: [] } as never;
    return { ...layout } as never;
  });
});

describe("VideoRowsEditor", () => {
  it("names the Recently added window in the row list", () => {
    render(<VideoRowsEditor layout={layout} libraries={[{ id: "lib-concerts", name: "Concerts" }] as never} onClose={() => undefined} onSaved={() => undefined} />);
    expect(screen.getByText(/Concerts · Added in the last 30 days/)).toBeTruthy();
    expect(screen.queryByText(/Movies · every library · Added in the last/)).toBeNull();
  });

  it("explains under the order that an empty Recently added row is not shown", async () => {
    render(<VideoRowsEditor layout={layout} libraries={[{ id: "lib-concerts", name: "Concerts" }] as never} onClose={() => undefined} onSaved={() => undefined} />);
    await userEvent.click(screen.getAllByRole("button", { name: /^Change / })[0]);
    expect(await screen.findByText(/Only what arrived in the last 30 days\. When nothing did, the row is not shown/)).toBeTruthy();
  });

  it("gives no window hint to a row in title order", async () => {
    render(<VideoRowsEditor layout={layout} libraries={[{ id: "lib-concerts", name: "Concerts" }] as never} onClose={() => undefined} onSaved={() => undefined} />);
    await userEvent.click(screen.getAllByRole("button", { name: /^Change / })[1]);
    await screen.findByText(/Row name/);
    expect(screen.queryByText(/Only what arrived in the last/)).toBeNull();
  });
});
