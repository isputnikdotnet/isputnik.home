import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { useShareWarning, type ShareWarningRequest } from "../src/features/share/useShareWarning";

// Before sharing (docs/sensitive-info-plan.md, P3): photos that look like a
// sensitive paper are named first, with "Share anyway" — and nothing is asked
// when none do, or when the question cannot be answered.

vi.mock("../src/api", () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

function Sharer({ request }: { request: ShareWarningRequest }) {
  const { confirmShare, shareWarning } = useShareWarning();
  const [outcome, setOutcome] = useState("");
  return (
    <>
      <button type="button" onClick={() => { void confirmShare(request).then((go) => setOutcome(go ? "shared" : "kept")); }}>Share</button>
      <output>{outcome}</output>
      {shareWarning}
    </>
  );
}

beforeEach(() => mockApi.mockReset());

describe("the warning before sharing", () => {
  it("names one photo and what it looks like, and shares on Share anyway", async () => {
    mockApi.mockResolvedValue({ count: 1, kinds: [{ kind: "identity", count: 1 }], shared: true });
    render(<Sharer request={{ itemIds: ["p1"], audience: "link", name: "IMG_2041" }} />);
    await userEvent.click(screen.getByRole("button", { name: "Share" }));

    expect(await screen.findByText("Share “IMG_2041”?")).toBeTruthy();
    expect(screen.getByText(/It looks like an identity document\. Anyone with the link can see it\./)).toBeTruthy();
    expect(mockApi).toHaveBeenCalledWith("/api/library/gallery/sensitive/before-share", expect.objectContaining({ method: "POST" }));
    await userEvent.click(screen.getByRole("button", { name: "Share anyway" }));
    expect(await screen.findByText("shared")).toBeTruthy();
  });

  it("counts several by kind, and Cancel keeps them", async () => {
    mockApi.mockResolvedValue({ count: 3, kinds: [{ kind: "payment_card", count: 2 }, { kind: "medical", count: 1 }], shared: true });
    render(<Sharer request={{ itemIds: ["a", "b", "c", "d"], audience: "people" }} />);
    await userEvent.click(screen.getByRole("button", { name: "Share" }));

    expect(await screen.findByText("Share photos that look sensitive?")).toBeTruthy();
    expect(screen.getByText(/3 of these photos look like sensitive papers: a bank card \(2\), a medical paper \(1\)\./)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("kept")).toBeTruthy();
  });

  it("asks nothing when none look sensitive, or when the question fails", async () => {
    mockApi.mockResolvedValueOnce({ count: 0, kinds: [], shared: true });
    render(<Sharer request={{ itemIds: ["p1"], audience: "link" }} />);
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(await screen.findByText("shared")).toBeTruthy();

    mockApi.mockRejectedValueOnce(new Error("offline"));
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(await screen.findByText("shared")).toBeTruthy();
    expect(screen.queryByText("Share anyway")).toBeNull();
  });
});
