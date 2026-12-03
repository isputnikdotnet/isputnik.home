import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../src/api";
import { DocumentCategoriesSection } from "../src/features/control/sections/DocumentCategoriesSection";
import { controlHref } from "../src/router";

vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: vi.fn() }));
vi.mock("../src/app/DashboardShell", () => ({ DashboardShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const mockApi = vi.mocked(api);

let keywords: { id: string; categoryId: string; keyword: string; priority: number }[];
let locked: boolean;

beforeEach(() => {
  window.history.replaceState({}, "", controlHref("documentCategories"));
  keywords = [{ id: "k1", categoryId: "c-tax", keyword: "tax", priority: 20 }];
  locked = false;
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === "/api/library/manage/document-categories") {
      return { categories: [{ id: "c-tax", name: "Taxes", sortOrder: 0, icon: "landmark", documents: 3, retention: null }, { id: "c-id", name: "Identity", sortOrder: 1, icon: null, documents: 0, retention: null }] };
    }
    if (path === "/api/library/manage/document-keywords" && options?.method === "POST") {
      const body = JSON.parse(String(options.body)) as { categoryId: string; keywords: string[]; priority: number };
      const added = body.keywords.map((word) => word.toLowerCase()).filter((word) => word !== "hmrc");
      keywords = [...keywords, ...added.map((keyword, at) => ({ id: `n${at}`, categoryId: body.categoryId, keyword, priority: body.priority }))];
      return { keywords, added, taken: body.keywords.length > added.length ? ["hmrc"] : [] };
    }
    if (path === "/api/library/manage/document-keywords") {
      if (locked) throw new ApiError("Unlock documents to manage category keywords.", 423);
      return { keywords };
    }
    if (path === "/api/library/manage/document-keywords/k1" && options?.method === "DELETE") {
      keywords = keywords.filter((keyword) => keyword.id !== "k1");
      return { keywords };
    }
    if (path === "/api/library/manage/document-keywords/apply") return { categorized: 2 };
    if (path === "/api/library/manage/document-categories/c-tax/icon") return { categories: [] };
    throw new Error(`unexpected ${path}`);
  });
});

describe("document category keywords", () => {
  it("are listed in the category's window, added and removed there", async () => {
    render(<DocumentCategoriesSection />);
    expect(await screen.findByText(/1 keyword/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Taxes/ }));
    const dialog = await screen.findByRole("dialog", { name: "Taxes" });
    expect(within(dialog).getByLabelText('Keyword "tax"')).toHaveValue("tax");
    await userEvent.type(within(dialog).getByLabelText("Add keywords"), "Tax return, HMRC{Enter}");
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-keywords", {
      method: "POST", body: JSON.stringify({ categoryId: "c-tax", keywords: ["Tax return", "HMRC"], priority: 20 })
    }));
    expect(await within(dialog).findByLabelText('Keyword "tax return"')).toBeInTheDocument();
    expect(within(dialog).getByText("Already a keyword of another category: hmrc.")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete tax" }));
    await waitFor(() => expect(within(dialog).queryByLabelText('Keyword "tax"')).toBeNull());
  });

  it("are applied to documents without a category from the page", async () => {
    render(<DocumentCategoriesSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Apply keywords/ }));
    expect(await screen.findByText("2 documents got a category from their keywords.")).toBeInTheDocument();
  });

  it("wait for documents to be unlocked", async () => {
    locked = true;
    render(<DocumentCategoriesSection />);
    expect(await screen.findByText(/Unlock documents to see and change category keywords/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apply keywords/ })).toBeDisabled();
  });
});

describe("a document category's icon", () => {
  it("is picked in the category's window and saved with it", async () => {
    render(<DocumentCategoriesSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Taxes/ }));
    const dialog = await screen.findByRole("dialog", { name: "Taxes" });
    const icons = within(dialog).getByRole("group", { name: "Icon" });
    expect(within(icons).getByRole("button", { name: "Government" })).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.click(within(icons).getByRole("button", { name: "Savings" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-categories/c-tax/icon", {
      method: "PUT", body: JSON.stringify({ icon: "piggy-bank" })
    }));
  });
});
