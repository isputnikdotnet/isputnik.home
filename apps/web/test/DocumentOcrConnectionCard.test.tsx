import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../src/api";
import { DocumentOcrConnectionCard } from "../src/features/control/sections/DocumentOcrConnectionCard";

vi.mock("../src/api", () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);
const URL = "/api/library/manage/document-ocr-connection";
const base = { upstream: "http://192.168.2.133:8000", transport: "http", allowHttp: false, here: true };

beforeEach(() => { mockApi.mockReset(); });

it("shows the address and unencrypted-traffic explanation before saving consent for that address", async () => {
  mockApi.mockResolvedValueOnce(base).mockResolvedValueOnce({ ...base, allowHttp: true });
  render(<DocumentOcrConnectionCard />);
  const toggle = await screen.findByRole("switch");
  expect(screen.getByText(base.upstream)).toBeInTheDocument();
  expect(screen.getByText(/The shared secret does not encrypt the traffic/)).toBeInTheDocument();
  expect(toggle).toHaveAttribute("aria-checked", "false");
  await userEvent.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
  expect(mockApi).toHaveBeenLastCalledWith(URL, { method: "PUT", body: JSON.stringify({ upstream: base.upstream, allowHttp: true }) });
});

it("keeps HTTP off and shows the error when the server rejects stale consent", async () => {
  mockApi.mockResolvedValueOnce(base).mockRejectedValueOnce(new Error("The engine address changed. Reload this page."));
  render(<DocumentOcrConnectionCard />);
  await userEvent.click(await screen.findByRole("switch"));
  expect(await screen.findByText("The engine address changed. Reload this page.")).toBeInTheDocument();
  expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
});

it("disables permission changes from outside the home network", async () => {
  mockApi.mockResolvedValue({ ...base, here: false });
  render(<DocumentOcrConnectionCard />);
  expect(await screen.findByRole("switch")).toBeDisabled();
  expect(screen.getByText("Change this setting from the home network.")).toBeInTheDocument();
});

it("shows HTTPS certificate verification without offering an HTTP exception", async () => {
  mockApi.mockResolvedValue({ ...base, upstream: "https://ocr.example.test", transport: "https" });
  render(<DocumentOcrConnectionCard />);
  expect(await screen.findByText(/the server certificate is checked/)).toBeInTheDocument();
  expect(screen.queryByRole("switch")).toBeNull();
});
