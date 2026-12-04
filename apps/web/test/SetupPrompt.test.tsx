import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn(), isAdminSession: () => true }));

const { api } = await import("../src/api");
const { EmailSetupPrompt } = await import("../src/features/control/sections/EmailSetupPrompt");
const { EncryptionPrompt } = await import("../src/features/documents/EncryptionPrompt");
const mockApi = vi.mocked(api);

// Settings asked where they start to matter (docs/application-setup-proposal.md):
// email where members are added, Documents encryption on the Documents page. "Not
// now" is kept with the Dashboard card's dismissals, under the same key.

function serve({ mail = false, encryption = "off", dismissed = [] as string[] } = {}) {
  mockApi.mockImplementation(async (path: string) => {
    if (path === "/api/config/mail") return { configured: mail };
    if (path === "/api/library/manage/document-encryption") return { state: encryption };
    if (path === "/api/setup/reminders") return { dismissed };
    if (path === "/api/setup/reminders/dismiss") return { dismissed: [...dismissed, "x"] };
    return null;
  });
}

beforeEach(() => { mockApi.mockReset(); });

describe("the email prompt", () => {
  it("asks while email is unset, and Not now answers for the Dashboard too", async () => {
    const actor = userEvent.setup();
    serve();
    render(<EmailSetupPrompt />);

    expect(await screen.findByText("Email isn't set up")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Set up email/ })).toHaveAttribute("href", "/control/settings/email");
    await actor.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText("Email isn't set up")).toBeNull();
    expect(mockApi).toHaveBeenCalledWith("/api/setup/reminders/dismiss", { method: "POST", body: JSON.stringify({ key: "email" }) });
  });

  it("says nothing once email works, or once dismissed", async () => {
    serve({ mail: true });
    const { unmount } = render(<EmailSetupPrompt />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/config/mail"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Email isn't set up")).toBeNull();
    unmount();

    serve({ dismissed: ["email"] });
    render(<EmailSetupPrompt />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/setup/reminders"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Email isn't set up")).toBeNull();
  });
});

describe("the encryption prompt", () => {
  it("offers encryption while it is off", async () => {
    serve();
    render(<EncryptionPrompt />);
    expect(await screen.findByText("Keep new papers encrypted?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Set up encryption/ })).toHaveAttribute("href", "/control/apps/documents/settings#document-encryption");
  });

  it("says nothing once encryption is set up", async () => {
    serve({ encryption: "unlocked" });
    render(<EncryptionPrompt />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-encryption"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Keep new papers encrypted?")).toBeNull();
  });
});
