import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api", () => ({ api: vi.fn(), isAdminSession: () => true }));

const { api } = await import("../src/api");
const { EmailSetupPrompt } = await import("../src/features/control/sections/EmailSetupPrompt");
const { EncryptionPrompt } = await import("../src/features/documents/EncryptionPrompt");
const { PairingReadingNote, ReadingPrompt } = await import("../src/features/documents/ReadingPrompt");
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

describe("the reading prompt", () => {
  const paused = { upstream: "http://192.168.1.5:4400", transport: "http", allowHttp: false, here: true };

  it("trusts the engine's HTTP connection in place, and then says nothing", async () => {
    const actor = userEvent.setup();
    mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/setup/reminders") return { dismissed: [] };
      if (path === "/api/library/manage/document-ocr-connection") return init?.method === "PUT" ? { ...paused, allowHttp: true } : paused;
      return null;
    });
    render(<ReadingPrompt />);

    await actor.click(await screen.findByRole("button", { name: "Trust this connection" }));
    expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-ocr-connection", {
      method: "PUT", body: JSON.stringify({ upstream: paused.upstream, allowHttp: true })
    });
    await waitFor(() => expect(screen.queryByText("Papers aren't being read")).toBeNull());
  });

  it("links to the OCR connection away from home, and stays quiet over HTTPS", async () => {
    mockApi.mockImplementation(async (path: string) => {
      if (path === "/api/setup/reminders") return { dismissed: [] };
      if (path === "/api/library/manage/document-ocr-connection") return { ...paused, here: false };
      return null;
    });
    const { unmount } = render(<ReadingPrompt />);
    expect(await screen.findByRole("link", { name: /Open the OCR connection/ })).toHaveAttribute("href", "/control/apps/documents/settings#document-ocr-connection");
    expect(screen.queryByRole("button", { name: "Trust this connection" })).toBeNull();
    unmount();

    mockApi.mockImplementation(async (path: string) => {
      if (path === "/api/setup/reminders") return { dismissed: [] };
      if (path === "/api/library/manage/document-ocr-connection") return { ...paused, transport: "https" };
      return null;
    });
    render(<ReadingPrompt />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-ocr-connection"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Papers aren't being read")).toBeNull();
  });

  it("keeps the prompt and says why when trusting fails", async () => {
    const actor = userEvent.setup();
    mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/setup/reminders") return { dismissed: [] };
      if (path === "/api/library/manage/document-ocr-connection") {
        if (init?.method === "PUT") throw new Error("The engine address changed. Reload this page before choosing whether to trust it.");
        return paused;
      }
      return null;
    });
    render(<ReadingPrompt />);
    await actor.click(await screen.findByRole("button", { name: "Trust this connection" }));
    expect(await screen.findByText("Unable to trust the connection")).toBeInTheDocument();
    expect(screen.getByText(/The engine address changed/)).toBeInTheDocument();
    expect(screen.getByText("Papers aren't being read")).toBeInTheDocument();
  });
});

describe("the note on the faces pairing page", () => {
  function serveNote({ libraries, connection }: { libraries: number; connection: Record<string, unknown> }) {
    mockApi.mockImplementation(async (path: string) => {
      if (path === "/api/library/manage/document-ocr-connection") return connection;
      if (path === "/api/library/document-libraries?manage=1") return { libraries: Array.from({ length: libraries }, (_, index) => ({ id: `d${index}` })) };
      return null;
    });
  }
  const http = { upstream: "http://faces:4400", transport: "http", allowHttp: false, here: true };

  it("says Documents waits for an untrusted HTTP address, and links to the switch", async () => {
    serveNote({ libraries: 1, connection: http });
    render(<PairingReadingNote upstream="http://faces:4400" />);
    expect(await screen.findByText("Documents won't send papers over this connection yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open the OCR connection/ })).toHaveAttribute("href", "/control/apps/documents/settings#document-ocr-connection");
  });

  it("says nothing without a document library, or once the address is trusted", async () => {
    serveNote({ libraries: 0, connection: http });
    const { unmount } = render(<PairingReadingNote upstream="http://faces:4400" />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/document-libraries?manage=1"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Documents won't send papers over this connection yet")).toBeNull();
    unmount();

    serveNote({ libraries: 1, connection: { ...http, allowHttp: true } });
    render(<PairingReadingNote upstream="http://faces:4400" />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/library/manage/document-ocr-connection"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Documents won't send papers over this connection yet")).toBeNull();
  });
});
