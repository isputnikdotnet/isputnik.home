import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../src/api";
import { DocumentEncryptionCard, type EncryptionStatus } from "../src/features/control/sections/DocumentEncryptionCard";

// Documents › Settings › Encryption: the key over encrypted libraries and its
// lock. What the card offers follows the state, the recovery key is shown once,
// and from outside the home network it only reports and locks.
vi.mock("../src/api", () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

const URL = "/api/library/manage/document-encryption";
const base: EncryptionStatus = {
  state: "off", mode: "passphrase", setUpAt: null, unlockedAt: null, passphraseChangedAt: null, recoveryKeyMadeAt: null,
  here: true, available: true, passphraseMin: 12
};
let status: EncryptionStatus;

beforeEach(() => {
  status = { ...base };
  mockApi.mockReset();
  mockApi.mockImplementation(async (path, options) => {
    if (path === URL) return status;
    if (path === `${URL}/setup`) {
      status = { ...status, state: "unlocked", setUpAt: "2026-11-30T10:00:00.000Z", unlockedAt: "2026-11-30T10:00:00.000Z" };
      return { ...status, recoveryKey: "AAAA-BBBB-CCCC-DDDD" };
    }
    if (path === `${URL}/unlock`) {
      if ((JSON.parse(String(options?.body)) as { passphrase?: string }).passphrase !== "the right passphrase") throw new Error("That is not the passphrase.");
      status = { ...status, state: "unlocked", unlockedAt: "2026-11-30T11:00:00.000Z" };
      return status;
    }
    if (path === `${URL}/key-files`) { status = { ...status, keyFilesBehind: [] }; return status; }
    if (path === `${URL}/lock`) { status = { ...status, state: "locked", unlockedAt: null }; return status; }
    if (path === `${URL}/mode`) { status = { ...status, mode: (JSON.parse(String(options?.body)) as { mode: "remembered" }).mode }; return status; }
    throw new Error(`unexpected ${path}`);
  });
});

describe("the Encryption card", () => {
  it("says when a library's own key file is out of date, and writes it again", async () => {
    status = { ...base, state: "unlocked", setUpAt: "2026-11-30T10:00:00.000Z", unlockedAt: "2026-11-30T10:00:00.000Z", keyFilesBehind: ["Vault"] };
    render(<DocumentEncryptionCard />);
    expect(await screen.findByText("A library's own copy of the keys is out of date")).toBeInTheDocument();
    expect(screen.getByText(/The key file in the folder of Vault could not be written/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText("A library's own copy of the keys is out of date")).toBeNull());
  });

  it("sets encryption up and shows the recovery key once", async () => {
    render(<DocumentEncryptionCard />);
    expect(await screen.findByText("Not set up")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Set up encryption"));
    const submit = screen.getByRole("button", { name: "Set up encryption" });
    await userEvent.type(screen.getByLabelText("Passphrase"), "four plain words here");
    await userEvent.type(screen.getByLabelText("Passphrase again"), "four plain words her");
    // Not until both fields say the same thing.
    expect(submit).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Passphrase again"), "e");
    await userEvent.click(submit);

    expect(await screen.findByText("AAAA-BBBB-CCCC-DDDD")).toBeInTheDocument();
    expect(mockApi).toHaveBeenCalledWith(`${URL}/setup`, { method: "POST", body: JSON.stringify({ passphrase: "four plain words here" }) });
    await userEvent.click(screen.getByRole("button", { name: "I have saved it" }));
    expect(screen.queryByText("AAAA-BBBB-CCCC-DDDD")).toBeNull();
    expect(screen.getByText("Unlocked")).toBeInTheDocument();
    expect(screen.getByText("Lock now")).toBeInTheDocument();
  }, 20_000);

  it("says documents are locked, keeps a wrong passphrase out, and unlocks with the right one", async () => {
    status = { ...base, state: "locked", setUpAt: "2026-11-01T10:00:00.000Z" };
    render(<DocumentEncryptionCard />);
    expect(await screen.findByText("Documents are locked")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Unlock documents"));
    await userEvent.type(screen.getByLabelText("Passphrase"), "a wrong passphrase");
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByText("That is not the passphrase.")).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Passphrase"));
    await userEvent.type(screen.getByLabelText("Passphrase"), "the right passphrase");
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(screen.queryByText("Documents are locked")).toBeNull());
    expect(screen.getByText("Unlocked")).toBeInTheDocument();
  }, 20_000);

  it("offers the recovery key in place of the passphrase", async () => {
    status = { ...base, state: "locked", setUpAt: "2026-11-01T10:00:00.000Z" };
    render(<DocumentEncryptionCard />);
    await userEvent.click(await screen.findByText("Unlock documents"));
    await userEvent.click(screen.getByRole("button", { name: "Use the recovery key" }));
    expect(screen.getByLabelText("Recovery key")).toBeInTheDocument();
    expect(screen.queryByLabelText("Passphrase")).toBeNull();
  });

  it("asks before locking, and says what locking cannot take back", async () => {
    status = { ...base, state: "unlocked", setUpAt: "2026-11-01T10:00:00.000Z", unlockedAt: "2026-11-30T10:00:00.000Z" };
    render(<DocumentEncryptionCard />);
    await userEvent.click(await screen.findByText("Lock now"));
    expect(screen.getByRole("dialog", { name: "Lock documents now?" })).toHaveTextContent(/already downloaded/);
    await userEvent.click(screen.getByRole("button", { name: "Lock documents" }));
    expect(await screen.findByText("Documents are locked")).toBeInTheDocument();
  });

  it("warns what remembering on this server gives up before switching to it", async () => {
    status = { ...base, state: "unlocked", setUpAt: "2026-11-01T10:00:00.000Z", unlockedAt: "2026-11-30T10:00:00.000Z" };
    render(<DocumentEncryptionCard />);
    await userEvent.click(await screen.findByText("After a restart"));
    expect(screen.getByText("Let this server unlock documents by itself?")).toBeInTheDocument();
    expect(screen.getByText(/copies the whole server/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remember on this server" }));
    expect(await screen.findByText("Unlock by itself")).toBeInTheDocument();
    expect(mockApi).toHaveBeenCalledWith(`${URL}/mode`, { method: "PUT", body: JSON.stringify({ mode: "remembered" }) });
  });

  it("only reports and locks from outside the home network", async () => {
    status = { ...base, state: "locked", setUpAt: "2026-11-01T10:00:00.000Z", here: false };
    render(<DocumentEncryptionCard />);
    expect(await screen.findByText(/managed from the home network only/)).toBeInTheDocument();
    expect(screen.getByText("Unlock documents").closest("button")).toBeDisabled();
    expect(screen.getByText("Change passphrase").closest("button")).toBeDisabled();
  });
});
