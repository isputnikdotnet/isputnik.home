import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { SensitivePhrasesRow } from "../src/features/control/sections/SensitivePhrases";

// Applications › Documents › Overview: the household's own phrases that name a
// sensitive paper (detector v4).
vi.mock("../src/api", () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);
let phrases: { paper: string; phrase: string }[];

beforeEach(() => {
  phrases = [];
  mockApi.mockReset();
  mockApi.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path !== "/api/library/document-sensitive/phrases") throw new Error(`unexpected ${path}`);
    if (options?.method === "PUT") phrases = (JSON.parse(String(options.body)) as { phrases: typeof phrases }).phrases;
    return { phrases, builtIn: { w2: ["wage and tax statement", "form w 2"] } };
  });
});

describe("phrases that name a paper", () => {
  it("adds one for a paper, shows it with the built-in titles, and removes it", async () => {
    render(<SensitivePhrasesRow />);
    await userEvent.click(await screen.findByRole("button", { name: /Phrases that name a paper/ }));
    const dialog = await screen.findByRole("dialog", { name: "Phrases that name a paper" });
    expect(within(dialog).getByText("Built in: wage and tax statement, form w 2")).toBeInTheDocument();
    await userEvent.click(within(dialog).getAllByRole("button", { name: "Add a phrase" })[0]);
    await userEvent.type(within(dialog).getByLabelText("Phrase"), "Payroll summary");
    await userEvent.selectOptions(within(dialog).getByLabelText("Paper"), "w2");
    await userEvent.click(within(dialog).getAllByRole("button", { name: "Add a phrase" }).at(-1)!);
    expect(phrases).toEqual([{ paper: "w2", phrase: "Payroll summary" }]);
    await userEvent.click(await within(dialog).findByRole("button", { name: /Payroll summary/ }));
    expect(phrases).toEqual([]);
  });
});
