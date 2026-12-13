import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { AlertSettingsSection } from "../src/features/control/sections/AlertSettingsSection";

// System Settings › Alerts (docs/admin-alerts-plan.md, A3).
vi.mock("../src/api", () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

let saved: Record<string, unknown>;

beforeEach(() => {
  mockApi.mockReset();
  saved = { digest: false, digestTime: "08:00", releaseCheck: true, muted: [] };
  mockApi.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path !== "/api/admin/alerts/settings") throw new Error(`unexpected ${path}`);
    if (options?.method === "PUT") saved = JSON.parse(String(options.body)) as Record<string, unknown>;
    return { settings: saved, mailConfigured: true };
  });
});

describe("the Alerts settings page", () => {
  it("turns the daily summary on, which shows its time", async () => {
    render(<AlertSettingsSection />);
    const toggle = await screen.findByRole("switch", { name: /Email a summary each day/ });
    expect(screen.queryByLabelText("Send at")).toBeNull();
    await userEvent.click(toggle);
    expect(saved).toMatchObject({ digest: true });
    expect(await screen.findByLabelText("Send at")).toHaveValue("08:00");
  });

  it("turns one kind of alert off from the list of them", async () => {
    render(<AlertSettingsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /Alerts to raise/ }));
    const dialog = await screen.findByRole("dialog", { name: "Which alerts to raise" });
    await userEvent.click(within(dialog).getByRole("switch", { name: /A new release/ }));
    expect(saved).toMatchObject({ muted: ["newRelease"] });
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(await screen.findByText("All but 1")).toBeInTheDocument();
  });
});
