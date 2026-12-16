import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicUser } from "../src/api";
import { renderSignedIn } from "./helpers/session";

// The games' presence in the home app (docs/games-platform-plan.md, phase A):
// the count and cards come from the games server through the gateway, and
// the admin's tab reads status.

vi.mock("../src/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/api")>();
  return { ...actual, api: vi.fn() };
});
const gamesAvailable = vi.fn(() => true);
vi.mock("../src/app/useGamesAvailable", () => ({ useGamesAvailable: () => gamesAvailable() }));

const { api } = await import("../src/api");
const { InvitationRow, YourMoveRow } = await import("../src/features/games/GameRows");
const { useGamesSummary, gamesWaiting } = await import("../src/features/games/useGamesSummary");
const { AppsAccessSection } = await import("../src/features/control/sections/AppsSection");
const { PairingSection } = await import("../src/features/control/sections/PairingSection");
const { LogsSection } = await import("../src/features/control/sections/LogsSection");
const mockApi = vi.mocked(api);

const member = (over: Partial<PublicUser> = {}): PublicUser =>
  ({ id: "mum", displayName: "Mum", role: "member", theme: "minimalist", ...over }) as PublicUser;

function Waiting() {
  const summary = useGamesSummary();
  return <output>{gamesWaiting(summary)}</output>;
}

beforeEach(() => {
  mockApi.mockReset();
  gamesAvailable.mockReturnValue(true);
});

describe("useGamesSummary", () => {
  it("asks the games server through the gateway and adds up what waits", async () => {
    mockApi.mockResolvedValue({
      invitations: [{ id: "i1", game: "dots", from: { id: "dad", name: "Dad" }, createdAt: "2026-10-22T10:00:00.000Z" }],
      yourMove: [
        { id: "m1", game: "dots", opponent: { id: "dad", name: "Dad" }, updatedAt: "2026-10-22T10:00:00.000Z" },
        { id: "m2", game: "dots", opponent: { id: "kid", name: "Kid" }, updatedAt: "2026-10-22T09:00:00.000Z" }
      ],
      counts: { invitations: 1, yourMove: 2 }
    });
    renderSignedIn(<Waiting />, { user: member() });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("3"));
    expect(mockApi).toHaveBeenCalledWith("/games/api/summary");
  });

  it("never asks on an install without the games", async () => {
    gamesAvailable.mockReturnValue(false);
    renderSignedIn(<Waiting />, { user: member() });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockApi).not.toHaveBeenCalled();
  });
});

describe("the games' cards on For you", () => {
  it("answers an invitation with the row's own buttons", async () => {
    const onAnswer = vi.fn(async () => undefined);
    render(
      <ul>
        <InvitationRow
          card={{ id: "i1", game: "dots", from: { id: "dad", name: "Dad" }, createdAt: "2026-10-22T10:00:00.000Z" }}
          onAnswer={onAnswer}
        />
      </ul>
    );
    expect(screen.getByText("Dad invited you to play")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dots" })).toHaveAttribute("href", "/games/");
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: "i1" }), "accept");
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(onAnswer).toHaveBeenLastCalledWith(expect.objectContaining({ id: "i1" }), "decline");
  });

  it("opens the match where it is your move, as a full navigation into the games", () => {
    render(
      <ul>
        <YourMoveRow card={{ id: "m1", game: "dots", opponent: { id: "dad", name: "Dad" }, updatedAt: "2026-10-22T10:00:00.000Z" }} />
      </ul>
    );
    expect(screen.getByText("Your move against Dad")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Play" })).toHaveAttribute("href", "/games/dots/m/m1");
  });
});

// The admin's window into the games container (docs/apps-platform-plan.md →
// Control panel): status from this server on Apps → Installed, events and the
// log tail from the games server through the gateway on Events and Logs.
const gamesOn = {
  id: "games", kind: "app", prefix: "/games",
  configured: true, reason: null, url: "http://isputnik-games:4200", urlSource: "environment", exampleUrl: "http://isputnik-games:4200",
  secretSet: true, secretAccepted: true, secretSource: "environment", pairing: null,
  variables: { url: "GAMES_URL", secret: "GAMES_GATEWAY_SECRET", container: "GATEWAY_SECRET" },
  server: { ok: true, version: "0.3.0", error: null }
};
const gamesOff = { ...gamesOn, configured: false, url: null, secretSet: false, secretAccepted: null, server: null };
const appsAnswer = (games: object) => Promise.resolve({ apps: [games] });
const eventsPage = {
  events: [
    { id: 2, at: "2026-10-22T18:09:35.000Z", level: "warn", event: "gateway.rejected", actorId: null, actorName: null, matchId: null, ip: "172.18.0.9", requestId: "req-7", detail: "GET /games/api/me: no gateway header" },
    { id: 1, at: "2026-10-22T18:00:00.000Z", level: "info", event: "match.created", actorId: "mum", actorName: "Мама", matchId: "m1", ip: "192.168.2.10", requestId: "home-3", detail: "dots: invited Dad (dad), plays first" }
  ],
  total: 2, page: 1, totalPages: 1, retentionDays: 90, rejected24h: 1
};
const logTail = {
  lines: [
    JSON.stringify({ level: 40, time: Date.UTC(2026, 9, 22, 18, 9, 35), reqId: "req-7", user: null, ip: "172.18.0.9", reason: "no gateway header", msg: "Request refused at the gateway check" }),
    "not json at all"
  ],
  capacity: 500,
  available: true
};
const answerByPath = (path: string) => {
  if (path === "/api/apps/admin/status") return appsAnswer(gamesOn);
  if (path.startsWith("/api/games/guest-invites")) return Promise.resolve({ invites: [] });
  if (path.startsWith("/games/api/admin/events")) return Promise.resolve(eventsPage);
  if (path.startsWith("/games/api/admin/log")) return Promise.resolve(logTail);
  if (path.startsWith("/api/admin/log?")) return Promise.resolve({ lines: [JSON.stringify({ level: 50, time: 1_763_114_400_000, msg: "this server's own trouble" })], capacity: 500, available: true });
  return Promise.reject(new Error(`unexpected ${path}`));
};

describe("Security → App access", () => {
  const accessPayload = {
    app: "games",
    everyone: "member",
    grants: [{ subjectType: "group", subjectId: "grp-kids", role: "deny", name: "Kids", email: null, missing: false }],
    capabilities: [
      { id: "manage", rule: "anywhere", defaultRule: "anywhere" },
      { id: "play", rule: "anywhere", defaultRule: "anywhere" }
    ]
  };
  const answer = (path: string, init?: RequestInit) => {
    if (path === "/api/apps/admin/status") return appsAnswer(gamesOn);
    if (path === "/api/users") return Promise.resolve({ users: [{ id: "mum", displayName: "Mum", email: "mum@example.com" }] });
    if (path === "/api/groups") return Promise.resolve({ groups: [{ id: "grp-kids", name: "Kids" }] });
    if (path.startsWith("/api/apps/admin/access/games/rules") && init?.method === "PUT") {
      return Promise.resolve({ ...accessPayload, capabilities: [accessPayload.capabilities[0], { id: "play", rule: "home", defaultRule: "anywhere" }] });
    }
    if (path === "/api/apps/admin/access/games") return Promise.resolve(accessPayload);
    return Promise.reject(new Error(`unexpected ${path}`));
  };

  it("shows who may use the games and from where", async () => {
    mockApi.mockImplementation(answer as never);
    render(<AppsAccessSection />);
    expect(await screen.findByText("Access to Games")).toBeInTheDocument();
    // Who may: one row saying it, the standard access window behind Change.
    expect(screen.getByRole("button", { name: /^Access/ })).toHaveTextContent("Everyone (Member) · 1 blocked");
    expect(screen.getByText("The lobby, the games and matches, and guests' play")).toBeInTheDocument();
    expect(mockApi).toHaveBeenCalledWith("/api/apps/admin/access/games");
  });

  it("saves a network rule for one capability", async () => {
    mockApi.mockImplementation(answer as never);
    render(<AppsAccessSection />);
    const select = await screen.findByLabelText("Where Play is allowed from");
    await userEvent.selectOptions(select, "home");
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith(
      "/api/apps/admin/access/games/rules",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ play: "home" }) })
    ));
    await waitFor(() => expect(screen.getByLabelText("Where Play is allowed from")).toHaveValue("home"));
  });

  it("removes a group in the access window with Remove access", async () => {
    mockApi.mockImplementation(((path: string, init?: RequestInit) => {
      if (path === "/api/apps/admin/access/games/grants/group/grp-kids" && init?.method === "DELETE") return Promise.resolve({ ...accessPayload, grants: [] });
      return answer(path, init);
    }) as never);
    render(<AppsAccessSection />);
    await userEvent.click(await screen.findByRole("button", { name: /^Access/ }));
    const dialog = await screen.findByRole("dialog", { name: "Access to Games" });
    await userEvent.click(within(dialog).getByRole("button", { name: /^Role for Kids: Denied/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Remove access" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/api/apps/admin/access/games/grants/group/grp-kids", { method: "DELETE" }));
  });

  it("gives a member access in the access window", async () => {
    mockApi.mockImplementation(((path: string, init?: RequestInit) => {
      if (path === "/api/apps/admin/access/games/grants" && init?.method === "POST") {
        return Promise.resolve({ ...accessPayload, grants: [...accessPayload.grants, { subjectType: "user", subjectId: "mum", role: "member", name: "Mum", email: "mum@example.com", missing: false }] });
      }
      return answer(path, init);
    }) as never);
    render(<AppsAccessSection />);
    await userEvent.click(await screen.findByRole("button", { name: /^Access/ }));
    const dialog = await screen.findByRole("dialog", { name: "Access to Games" });
    // Everyone is listed: Mum has no access yet.
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Add people or groups" }));
    await userEvent.click(within(dialog).getByRole("option", { name: /^Mum/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: /^Role to give/ }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: /^Member/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith(
      "/api/apps/admin/access/games/grants",
      { method: "POST", body: JSON.stringify({ subjectType: "user", subjectId: "mum", role: "member" }) }
    ));
    expect(await within(dialog).findByRole("button", { name: /^Role for Mum: Member/ })).toBeInTheDocument();
  });
});

describe("Settings → Apps", () => {
  it("keeps pairing and the address off while the environment sets them", async () => {
    mockApi.mockImplementation((() => appsAnswer(gamesOn)) as never);
    render(<PairingSection />);
    // The summary: both say where they come from, and neither can be changed here.
    expect(await screen.findAllByText(/in this container's environment$/)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Generate secret" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save address" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change secret" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More pairing actions" })).not.toBeInTheDocument();
  });

  it("saves the address typed in, and offers the usual one", async () => {
    const noAddress = { ...gamesOff, urlSource: "none", secretSource: "none" };
    mockApi.mockImplementation(((path: string, init?: RequestInit) => {
      if (path === "/api/apps/admin/address/games" && init?.method === "PUT") return Promise.resolve({ url: "http://10.0.0.5:4200" });
      if (path === "/api/apps/admin/status") return appsAnswer(noAddress);
      return Promise.reject(new Error(`unexpected ${path}`));
    }) as never);
    render(<PairingSection />);
    const field = await screen.findByLabelText("Address");
    expect(field).toHaveAttribute("placeholder", "http://isputnik-games:4200");
    const save = screen.getByRole("button", { name: "Save address" });
    expect(save).toBeDisabled();
    await userEvent.type(field, "http://10.0.0.5:4200");
    await userEvent.click(save);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith(
      "/api/apps/admin/address/games",
      { method: "PUT", body: JSON.stringify({ url: "http://10.0.0.5:4200" }) }
    ));
  });

  it("makes a secret and shows it once", async () => {
    const unpaired = { ...gamesOn, configured: false, secretSet: false, secretSource: "none", secretAccepted: null, server: null };
    mockApi.mockImplementation(((path: string, init?: RequestInit) => {
      if (path === "/api/apps/admin/pairing/games" && init?.method === "POST") return Promise.resolve({ secret: "ab".repeat(32), variable: "GATEWAY_SECRET" });
      if (path === "/api/apps/admin/status") return appsAnswer(unpaired);
      return Promise.reject(new Error(`unexpected ${path}`));
    }) as never);
    render(<PairingSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Generate secret" }));
    expect(await screen.findByText("ab".repeat(32))).toBeInTheDocument();
    expect(screen.getByText("Copy it now — it is not shown again.")).toBeInTheDocument();
    expect(mockApi).toHaveBeenCalledWith("/api/apps/admin/pairing/games", { method: "POST" });
  });

  it("asks before replacing a paired secret", async () => {
    const paired = { ...gamesOn, secretSource: "paired", pairing: { pairedAt: "2026-10-12T10:00:00.000Z", pairedBy: "Demo Admin" } };
    mockApi.mockImplementation((() => appsAnswer(paired)) as never);
    render(<PairingSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Change secret" }));
    expect(screen.getByText("Replace the secret for Games?")).toBeInTheDocument();
    expect(mockApi).not.toHaveBeenCalledWith("/api/apps/admin/pairing/games", expect.anything());
  });
});

// A container's events and server log are a source of Overview › Logs since the
// Apps group was folded in (docs/dashboard-and-backups-plan.md); ?app= picks it.
describe("Overview → Logs, a container as the source", () => {
  const openLogs = (query: string) => window.history.replaceState(null, "", `/control/overview/logs?${query}`);

  it("shows the games container's events, asked through the gateway", async () => {
    openLogs("app=games");
    mockApi.mockImplementation(answerByPath as never);
    render(<LogsSection />);
    expect(await screen.findByText("1 caller was refused at the gateway check in the last 24 hours.")).toBeInTheDocument();
    expect(screen.getByText("gateway.rejected")).toBeInTheDocument();
    expect(screen.getByText("dots: invited Dad (dad), plays first")).toBeInTheDocument();
    expect(screen.getByText("Мама")).toBeInTheDocument();
    expect(screen.getByText("192.168.2.10")).toBeInTheDocument();
    expect(mockApi).toHaveBeenCalledWith("/games/api/admin/events?page=1&pageSize=25");
    // Home's own log is not asked while a container is the source.
    expect(mockApi).not.toHaveBeenCalledWith(expect.stringMatching(/^\/api\/logs/));
    // The level filter asks again with the level.
    await userEvent.selectOptions(screen.getByLabelText("Level"), "warn");
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/games/api/admin/events?page=1&pageSize=25&level=warn"));
  });

  it("opens on one level when the address names it", async () => {
    openLogs("app=games&level=error");
    mockApi.mockImplementation(answerByPath as never);
    render(<LogsSection />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledWith("/games/api/admin/events?page=1&pageSize=25&level=error"));
  });

  it("shows the server log with pino's JSON made readable", async () => {
    openLogs("app=games&log=server");
    mockApi.mockImplementation(answerByPath as never);
    render(<LogsSection />);
    const log = await screen.findByLabelText("Server log");
    expect(mockApi).toHaveBeenCalledWith("/games/api/admin/log?lines=200");
    expect(log.textContent).toContain("WARN   [req-7] 172.18.0.9  Request refused at the gateway check — no gateway header");
    expect(log.textContent).toContain("not json at all");
  });

  // Every source has the same two views; this server's Server log is its own lines.
  it("shows this server's own server log the same way", async () => {
    openLogs("log=server");
    mockApi.mockImplementation(answerByPath as never);
    render(<LogsSection />);
    expect(screen.getByRole("tab", { name: "Server log" })).toHaveAttribute("aria-selected", "true");
    const log = await screen.findByLabelText("Server log");
    expect(mockApi).toHaveBeenCalledWith("/api/admin/log?lines=200");
    expect(log.textContent).toContain("ERROR  this server's own trouble");
  });

  it("asks nothing of a container that is not answering, and says so", async () => {
    openLogs("app=games");
    mockApi.mockImplementation((() => appsAnswer({ ...gamesOn, server: { ok: false, version: null, error: "fetch failed" } })) as never);
    render(<LogsSection />);
    expect(await screen.findByText("Games isn't answering")).toBeInTheDocument();
    expect(mockApi).toHaveBeenCalledTimes(1);
  });
});

describe("game invitations on Home", () => {
  const invitation = (id: string, name: string, game = "chess") =>
    ({ id, game, from: { id: name.toLowerCase(), name }, createdAt: "2026-12-15T10:00:00.000Z" });
  const summaryWith = (invitations: ReturnType<typeof invitation>[]) =>
    ({ invitations, yourMove: [], counts: { invitations: invitations.length, yourMove: 0 } });

  it("draws an invitation as a box to accept or decline, and sends the answer", async () => {
    const { GameInviteNote } = await import("../src/features/games/GameInviteNote");
    mockApi.mockImplementation(async (path: string) => (path === "/games/api/summary" ? summaryWith([invitation("i1", "Dad")]) : {}));
    renderSignedIn(<GameInviteNote />, { user: member() });
    expect(await screen.findByText("Dad invites you to play Chess")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Decline/ }));
    expect(mockApi).toHaveBeenCalledWith("/games/api/matches/i1/decline", { method: "POST" });
    await waitFor(() => expect(screen.queryByText("Dad invites you to play Chess")).toBeNull());
  });

  it("shows two and links to For you for the rest", async () => {
    const { GameInviteNote } = await import("../src/features/games/GameInviteNote");
    mockApi.mockResolvedValue(summaryWith([invitation("i1", "Dad"), invitation("i2", "Kid", "dots"), invitation("i3", "Gran")]));
    renderSignedIn(<GameInviteNote />, { user: member() });
    expect(await screen.findByText("Kid invites you to play Dots")).toBeInTheDocument();
    expect(screen.queryByText(/Gran invites you/)).toBeNull();
    expect(screen.getByRole("link", { name: /and 1 more invitation/ })).toHaveAttribute("href", "/for-you");
  });

  it("draws nothing with no invitation", async () => {
    const { GameInviteNote } = await import("../src/features/games/GameInviteNote");
    mockApi.mockResolvedValue(summaryWith([]));
    const { container } = renderSignedIn(<GameInviteNote />, { user: member() });
    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    expect(container.querySelector(".home-game-invite")).toBeNull();
  });
});
