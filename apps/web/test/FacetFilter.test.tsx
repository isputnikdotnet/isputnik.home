import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FacetFilterButton, withChosen } from "../src/shared/FacetFilter";

// The shared Filters box: whatever a page still applies must stay in the box, so
// it can be unticked there — even when the page's list no longer has it.

type Key = "tags" | "libraries";
const EMPTY: Record<Key, string[]> = { tags: [], libraries: [] };
const ORDER = [
  { key: "tags" as const, title: "Tags", searchable: true },
  { key: "libraries" as const, title: "Library", searchable: false, fixed: [{ value: "lib1", label: "Papers" }] }
];

describe("the Filters box", () => {
  it("keeps a ticked value its list no longer has, from the server or a fixed list", async () => {
    const onChange = vi.fn();
    render(
      <FacetFilterButton<Key>
        order={ORDER}
        facets={{ tags: ["travel"] }}
        labels={{ libraries: { gone: "Old papers" } }}
        value={{ tags: ["taxes"], libraries: ["gone"] }}
        onChange={onChange}
        empty={EMPTY}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));

    await userEvent.click(screen.getByRole("button", { name: /^Tags/ }));
    expect(screen.getByRole("checkbox", { name: "travel" })).not.toBeChecked();
    const taxes = screen.getByRole("checkbox", { name: "taxes" });
    expect(taxes).toBeChecked();
    await userEvent.click(taxes);
    expect(onChange).toHaveBeenLastCalledWith({ tags: [], libraries: ["gone"] });

    // A fixed list too: a library that is gone keeps its name from the page's labels.
    await userEvent.click(screen.getByRole("button", { name: /^Library/ }));
    expect(screen.getByRole("checkbox", { name: "Old papers" })).toBeChecked();
  });

  it("adds nothing when every ticked value is listed", () => {
    const options = [{ value: "a", label: "A" }];
    expect(withChosen(options, ["a"], (value) => value)).toBe(options);
    expect(withChosen(options, ["b"], (value) => value.toUpperCase())).toEqual([...options, { value: "b", label: "B" }]);
  });
});
