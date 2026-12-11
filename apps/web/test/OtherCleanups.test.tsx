import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { OtherCleanups } from "../src/features/control/sections/duplicates/OtherCleanups";
import type { OtherCleanup } from "../src/features/control/sections/duplicates/cleanup-types";

const others: OtherCleanup[] = [
  { id: "j1", ownerName: "Mia", status: "review", inbox: false, lastActivityAt: "2026-12-10T10:00:00.000Z", readable: false },
  { id: "j2", ownerName: "Olga", status: "scanning", inbox: false, lastActivityAt: "2026-12-10T11:00:00.000Z", readable: true }
];

describe("other people's running cleanups, for an admin", () => {
  it("offers Open only where the admin may read it, and Cancel everywhere, confirmed", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onCancel = vi.fn(async () => ({ ok: true }));
    render(<OtherCleanups others={others} onOpen={onOpen} onCancel={onCancel} />);

    const mia = screen.getByText("Mia").closest("li")!;
    expect(within(mia).queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
    expect(within(mia).getByText(/theirs alone/)).toBeInTheDocument();

    const olga = screen.getByText("Olga").closest("li")!;
    await user.click(within(olga).getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith("j2");

    await user.click(within(mia).getByRole("button", { name: "Cancel…" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Cancel Mia's cleanup?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel cleanup" }));
    await waitFor(() => expect(onCancel).toHaveBeenCalledWith("j1"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("draws nothing when no one else has a cleanup running", () => {
    const { container } = render(<OtherCleanups others={[]} onOpen={vi.fn()} onCancel={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
