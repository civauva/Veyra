import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { AgentActivityTotals, AgentCall, AgentKey, SettingsPage } from "../api/types";
import { inSimple } from "../test/simpleView";
import { everyoneTeam, teams } from "../users/testAccess";
import { AiAccess } from "./AiAccess";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      settings: vi.fn(),
      saveSettings: vi.fn(),
      listTeams: vi.fn(),
      agentKeys: vi.fn(),
      createAgentKey: vi.fn(),
      revokeAgentKey: vi.fn(),
      agentActivityTotals: vi.fn(),
      agentCalls: vi.fn(),
      agentCall: vi.fn(),
    },
  };
});

const claude: AgentKey = {
  id: "k1",
  name: "Claude Code",
  teamId: everyoneTeam.id,
  showSqlText: true,
  showLogBodies: false,
  showRequestDetails: false,
  showSourceCode: false,
  allowedNetworks: [],
  expiresAt: "2027-01-14T09:00:00Z",
  displayPrefix: "vya_Qm3kT9xW",
  createdAt: "2026-12-15T09:00:00Z",
  lastUsedAt: "2026-12-15T09:30:00Z",
  revokedAt: null,
  state: "active",
};

const call: AgentCall = {
  id: "c1",
  at: "2026-12-15T09:30:00Z",
  keyId: "k1",
  keyName: "Claude Code",
  tool: "search_logs",
  arguments: '{"query":"service:checkout"}',
  outcome: "answered",
  status: 200,
  rows: 200,
  bytes: 65_536,
  masked: 7,
  truncated: true,
  durationMs: 132,
  answer: null,
};

const totals: AgentActivityTotals = {
  calls: 412,
  refused: 6,
  failed: 0,
  rows: 18_240,
  bytes: 3_250_000,
  masked: 57,
  agents: [{ key: "k1", name: "Claude Code", calls: 412, refused: 6, bytes: 3_250_000, masked: 57, lastAt: call.at }],
  tools: [{ key: "search_logs", name: "search_logs", calls: 121, refused: 0, bytes: 1, masked: 7, lastAt: call.at }],
  hours: [{ hour: "2026-12-15T09:00:00Z", calls: 52, refused: 3 }],
};

const page = (on: boolean): SettingsPage =>
  ({
    version: 3,
    settings: [{ key: "Veyra:Access:AiAccessEnabled", value: on ? "true" : "false" }],
    system: [],
    rules: 0,
    rulesOn: 0,
  }) as unknown as SettingsPage; // Only the switch matters here; the rest of a setting is not read.

function show(address = "/settings?section=AiAccess") {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <AiAccess />
    </MemoryRouter>,
  );
}

describe("AiAccess", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.settings).mockResolvedValue(page(true));
    vi.mocked(api.saveSettings).mockResolvedValue(page(false));
    vi.mocked(api.listTeams).mockResolvedValue(teams);
    vi.mocked(api.agentKeys).mockResolvedValue([claude]);
    vi.mocked(api.createAgentKey).mockResolvedValue({ key: { ...claude, id: "k2" }, secret: "vya_SECRET" });
    vi.mocked(api.revokeAgentKey).mockResolvedValue(undefined);
    vi.mocked(api.agentActivityTotals).mockResolvedValue(totals);
    vi.mocked(api.agentCalls).mockResolvedValue({ items: [call], nextCursor: null });
    vi.mocked(api.agentCall).mockResolvedValue({ ...call, answer: '{"veyra":{"tool":"search_logs"}}' });
  });

  it("AiAccess_Keys_ListsEachKeyWithItsTeamWhatItMaySeeAndItsCalls", async () => {
    show();

    const row = await screen.findByRole("row", { name: /Claude Code/ });
    expect(row).toHaveTextContent(everyoneTeam.name);
    expect(row).toHaveTextContent("SQL text");
    expect(row).toHaveTextContent("412");
    expect(screen.getByRole("switch", { name: "Let AI agents read Veyra" })).toBeChecked();
  });

  it("AiAccess_Switch_SavesTheSetting", async () => {
    show();

    await userEvent.click(await screen.findByRole("switch", { name: "Let AI agents read Veyra" }));

    expect(api.saveSettings).toHaveBeenCalledWith(3, [{ key: "Veyra:Access:AiAccessEnabled", value: "false" }], true);
  });

  it("AiAccess_NewKey_SendsWhatWasChosenAndShowsTheSecretOnce", async () => {
    show();

    await userEvent.click(await screen.findByRole("button", { name: "+ New key" }));
    const sheet = screen.getByRole("dialog", { name: "New AI agent key" });
    await userEvent.type(within(sheet).getByLabelText("Name"), "Triage bot");
    await userEvent.click(within(sheet).getByRole("checkbox", { name: /Log message bodies/ }));
    await userEvent.type(within(sheet).getByLabelText(/Only from networks/), "10.0.0.0/8");
    await userEvent.click(within(sheet).getByRole("button", { name: "Create key" }));

    expect(api.createAgentKey).toHaveBeenCalledWith({
      name: "Triage bot",
      teamId: everyoneTeam.id,
      showSqlText: false,
      showLogBodies: true,
      showRequestDetails: false,
      showSourceCode: false,
      expiresInDays: 30,
      allowedNetworks: ["10.0.0.0/8"],
    });
    expect(await screen.findByText("vya_SECRET", { exact: false })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "I copied it" }));
    expect(screen.queryByText("vya_SECRET", { exact: false })).not.toBeInTheDocument();
  });

  it("AiAccess_Revoke_AsksFirst", async () => {
    show();

    await userEvent.click(await screen.findByRole("button", { name: "Revoke Claude Code" }));
    await userEvent.click(screen.getByRole("button", { name: "Revoke it" }));

    expect(api.revokeAgentKey).toHaveBeenCalledWith("k1");
  });

  it("AiAccess_Activity_ShowsTotalsCallsAndAsksTheServerWithTheFilters", async () => {
    show("/settings?section=AiAccess&tab=activity&days=7&outcome=refused");

    const calls = await screen.findByRole("table", { name: "Calls" });
    expect(within(calls).getByRole("row", { name: /search_logs/ })).toHaveTextContent("64 KB");
    expect(screen.getByRole("button", { name: /Calls\s*412/ })).toBeInTheDocument();
    const asked = vi.mocked(api.agentCalls).mock.calls[0]?.[0];
    expect(asked?.get("days")).toBe("7");
    expect(asked?.get("outcome")).toBe("refused");
  });

  it("AiAccess_OpenedCall_ShowsExactlyWhatTheAgentGot", async () => {
    show("/settings?section=AiAccess&tab=activity");

    await userEvent.click(await screen.findByRole("button", { name: /Open the call to search_logs/ }));

    const sheet = await screen.findByRole("dialog", { name: /search_logs/ });
    await waitFor(() => expect(sheet).toHaveTextContent('"tool": "search_logs"'));
    expect(api.agentCall).toHaveBeenCalledWith("c1", expect.anything());
  });

  it("AiAccess_Simple_ShowsAtMostFourFiguresAndNoChart", async () => {
    localStorage.clear();
    const { container } = show("/settings?section=AiAccess&tab=activity");

    await screen.findByRole("table", { name: "Calls" });
    const counts = inSimple(container);

    expect(counts.figures).toHaveLength(4);
    expect(counts.charts).toHaveLength(0);
  });
});
