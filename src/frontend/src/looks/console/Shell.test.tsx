import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { historySummary } from "../../alerts/testAlertHistory";
import type * as client from "../../api/client";
import { api } from "../../api/client";
import type { Role } from "../../api/types";
import { App } from "../../app/App";
import { environmentChoicesOf, stormSnapshot } from "../../home/testSnapshots";
import { overview } from "../../metrics/testMetrics";
import { SessionProvider } from "../../session/SessionProvider";
import { shopTopology } from "../../topology/testTopology";
import { forgetWay } from "../../ui/wayBack";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      overviewHeadline: vi.fn(() => new Promise(() => {})),
      overviewSeen: vi.fn(() => Promise.resolve({ seenAt: null })),
      markOverviewSeen: vi.fn(() => Promise.resolve()),
      alertIgnores: vi.fn(),
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      singleSignOnOffer: vi.fn(() => Promise.resolve({ enabled: false, name: "Microsoft" })),
      home: vi.fn(),
      topology: vi.fn(),
      homeEnvironments: vi.fn(),
      searchLogs: vi.fn(),
      summarizeLogs: vi.fn(),
      metricsOverview: vi.fn(),
      alerts: vi.fn(),
      alertSummary: vi.fn(),
      agentsSummary: vi.fn(),
      about: vi.fn(),
      releases: vi.fn(),
      search: vi.fn(),
      savedViews: vi.fn(),
      parseLogQuery: vi.fn(),
      parseExplore: vi.fn(() =>
        Promise.resolve({
          terms: [],
          signals: {
            logs: { usable: true, refusals: [] },
            traces: { usable: true, refusals: [] },
            metrics: { usable: true, refusals: [] },
          },
        }),
      ),
      countLogs: vi.fn(() => Promise.resolve({ count: 0, more: false, bound: null })),
      logEventTypes: vi.fn(() =>
        Promise.resolve({ items: [], more: false, since: null, bucketSeconds: 3600, bucketStarts: [] }),
      ),
      countTraces: vi.fn(() => Promise.resolve({ count: 0, more: false, bound: null })),
      databaseOverview: vi.fn(),
      databaseBackups: vi.fn(),
      thingCounts: vi.fn(),
      thingStates: vi.fn(),
    },
  };
});

/** A person who picked Console. */
function sessionAs(role: Role) {
  return {
    id: "1",
    email: "dana@example.com",
    displayName: "Dana Kim",
    role,
    timeZone: "UTC",
    look: { chosen: "console", default: "forecast", mayChoose: true },
  };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.currentSession).mockResolvedValue(sessionAs("Viewer"));
  vi.mocked(api.home).mockResolvedValue(stormSnapshot);
  vi.mocked(api.topology).mockResolvedValue(shopTopology);
  vi.mocked(api.alertIgnores).mockResolvedValue([]);
  vi.mocked(api.homeEnvironments).mockImplementation((search) =>
    Promise.resolve(environmentChoicesOf(stormSnapshot.environments, search)),
  );
  vi.mocked(api.searchLogs).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.summarizeLogs).mockResolvedValue({
    bucketSeconds: 120,
    buckets: [],
    services: [],
    total: 0,
    errors: 0,
  });
  vi.mocked(api.metricsOverview).mockResolvedValue(overview);
  vi.mocked(api.alerts).mockResolvedValue({ items: [], next: null });
  vi.mocked(api.alertSummary).mockResolvedValue(historySummary);
  vi.mocked(api.savedViews).mockResolvedValue([]);
  vi.mocked(api.about).mockResolvedValue({ version: "0.4.1", build: "aaaaaaaaaaaa" });
  vi.mocked(api.releases).mockResolvedValue([
    {
      version: "0.4.1",
      date: "2026-11-27",
      summary: "Drill-in tiles and release notes.",
      sections: [{ title: "Added", items: ["Tiles open their details."] }],
    },
  ]);
  vi.mocked(api.parseLogQuery).mockResolvedValue({ terms: [] });
  vi.mocked(api.thingCounts).mockResolvedValue({
    services: 12,
    databases: 3,
    hosts: 9,
    containers: 41,
    jobs: 7,
    checks: 4,
  });
  vi.mocked(api.thingStates).mockResolvedValue([]);
  // The server screen's reads stay pending: the menu is what these tests look at.
  vi.mocked(api.databaseOverview).mockReturnValue(new Promise(() => undefined));
  vi.mocked(api.databaseBackups).mockReturnValue(new Promise(() => undefined));
  vi.mocked(api.search).mockImplementation((query) =>
    Promise.resolve({
      query,
      services: {
        items: [{ kind: "service", name: "Payments.API", health: "Warning", detail: "742 ms p95" }],
        partial: false,
      },
      hosts: { items: [], partial: false },
      databases: {
        items: [
          {
            kind: "database",
            name: "PaymentsDB",
            engine: "microsoft.sql_server",
            server: "SQL-PROD-01",
            detail: "22 GB",
          },
        ],
        partial: false,
      },
      traces: { items: [], partial: false },
      logs: { count: 4812, partial: false },
    }),
  );
  vi.mocked(api.agentsSummary).mockResolvedValue({
    sqlServers: 3,
    postgresServers: 1,
    needLook: 0,
    agents: 4,
    agentsOnline: 3,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("The Console shell", () => {
  it("Shell_PersonChoseConsole_ListsOverviewInventoryMapsPinnedExploreAndSettings", async () => {
    vi.mocked(api.currentSession).mockResolvedValue(sessionAs("Admin"));
    renderAt("/explore/logs");

    const main = await screen.findByRole("navigation", { name: "Main" });
    const groups = within(main)
      .getAllByRole("region")
      .map((group) => group.getAttribute("aria-labelledby"));

    expect(groups).toEqual(["cn-group-inventory", "cn-group-maps", "cn-group-pinned"]);
    // The alert counts arrive with the snapshot, after the menu.
    expect(await within(main).findByRole("link", { name: "Overview", description: /warning/ })).toBeVisible();
    expect(within(main).getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/");
    expect(within(main).getByRole("link", { name: "Explore" })).toHaveAttribute("aria-current", "page");
    expect(within(main).getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
    expect(within(main).getByText("Pin a service, host, or database from its page.")).toBeVisible();
  });

  it("Shell_ScreenOfASection_ShowsItsSectionsTabs", async () => {
    renderAt("/explore/logs?range=24h");

    const tabs = await screen.findByRole("navigation", { name: "Explore" });

    // Explore draws its own tabs, each with its count (ADR 0058).
    expect(within(tabs).getByRole("link", { name: /^Logs/ })).toHaveAttribute("aria-current", "page");
    expect(within(tabs).getByRole("link", { name: /^Traces/ })).toHaveAttribute("href", "/explore/traces?range=24h");
    expect(within(tabs).getByRole("link", { name: /^Metrics/ })).toBeVisible();
  });

  it("Shell_ListOutsideTheMenu_LeadsBackToTheOverviewInItsTabs", async () => {
    renderAt("/alerts");

    const tabs = await screen.findByRole("navigation", { name: "Overview" });

    expect(
      within(tabs)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Overview", "Incidents", "Alerts", "Issues", "Advice"]);
    expect(within(tabs).getByRole("link", { name: "Alerts" })).toHaveAttribute("aria-current", "page");
  });

  it("Shell_MenuEntry_OpensItsScreenWithoutAWayBack", async () => {
    const user = userEvent.setup();
    forgetWay();
    renderAt("/explore/logs");

    const main = await screen.findByRole("navigation", { name: "Main" });
    await screen.findByRole("navigation", { name: "Where you are" });
    await user.click(within(main).getByRole("link", { name: "Overview" }));

    // The menu starts afresh; only drilling in leads back (ADR 0058).
    const trail = await screen.findByRole("navigation", { name: "Where you are" });
    await waitFor(() => expect(within(trail).queryByText("Overview")).toBeInTheDocument());
    expect(within(trail).queryByRole("link", { name: /Explore|Logs/ })).not.toBeInTheDocument();
    expect(trail.querySelector(".came-from")).toBeNull();
  });

  it("Shell_Home_HasNoSectionTabs", async () => {
    renderAt("/");

    await screen.findByRole("navigation", { name: "Main" });
    expect(screen.queryByRole("navigation", { name: "Overview" })).not.toBeInTheDocument();
  });

  it("Shell_Inventory_CountsEachKindAndAllOfThem", async () => {
    renderAt("/");

    const main = await screen.findByRole("navigation", { name: "Main" });

    expect(await within(main).findByRole("link", { name: "All 76" })).toHaveAttribute("href", "/inventory");
    expect(within(main).getByRole("link", { name: /^Containers/ })).toHaveTextContent("41");
  });

  it("Shell_Pins_ListThePersonsThingsWithTheirState", async () => {
    vi.mocked(api.currentSession).mockResolvedValue({
      ...sessionAs("Viewer"),
      pins: ["service:production:Orders.API", "database:production:microsoft.sql_server sql-01"],
    });
    vi.mocked(api.thingStates).mockResolvedValue([
      { id: "service:production:Orders.API", health: "Critical" },
      { id: "database:production:microsoft.sql_server sql-01", health: "Ok" },
    ]);
    renderAt("/services/Orders.API");

    const main = await screen.findByRole("navigation", { name: "Main" });
    const pinned = within(main).getByRole("region", { name: "Pinned" });
    const orders = within(pinned).getByRole("link", { name: /Orders.API/ });

    expect(orders).toHaveAttribute("href", "/services/Orders.API");
    expect(orders).toHaveAttribute("aria-current", "page");
    expect(within(main).getByRole("link", { name: /^Services/ })).not.toHaveAttribute("aria-current");
    expect(within(pinned).getByRole("link", { name: /SQL Server sql-01/ })).toBeVisible();
    expect(await within(orders).findByText("critical")).toBeInTheDocument();
  });

  it("Shell_Admin_SaysAtTheFootHowManyAgentsAreConnected", async () => {
    vi.mocked(api.currentSession).mockResolvedValue(sessionAs("Admin"));
    renderAt("/explore/logs");

    const main = await screen.findByRole("navigation", { name: "Main" });

    expect(await within(main).findByText("3 of 4 agents connected")).toBeVisible();
    expect(within(main).getByText("Connected")).toBeVisible();
  });

  it("Shell_Version_AtTheFootOpensTheReleaseNotes", async () => {
    renderAt("/explore/logs");

    const main = await screen.findByRole("navigation", { name: "Main" });
    const version = await within(main).findByRole("button", { name: "Veyra 0.4.1: what's new" });
    expect(within(main).queryByText("Self-hosted")).not.toBeInTheDocument();

    await userEvent.click(version);

    const notes = await screen.findByRole("dialog", { name: "What's new in Veyra" });
    expect(await within(notes).findByText("Tiles open their details.")).toBeVisible();
    expect(within(notes).getByText("in use here")).toBeVisible();
  });

  it("Shell_Viewer_HasNoManageGroupAndAsksNothingOfTheAgents", async () => {
    renderAt("/");

    const main = await screen.findByRole("navigation", { name: "Main" });

    expect(within(main).queryByText("Manage")).not.toBeInTheDocument();
    expect(within(main).queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
    expect(api.agentsSummary).not.toHaveBeenCalled();
  });

  it("Shell_Search_ShowsWhatTheServerFoundInGroups", async () => {
    renderAt("/");

    await userEvent.type(await screen.findByRole("combobox", { name: /^Search logs, traces/ }), "pay");

    const results = await screen.findByRole("listbox", { name: "Search results" });
    expect(await within(results).findByRole("group", { name: "Services" })).toHaveTextContent("Payments.API742 ms p95");
    expect(within(results).getByRole("group", { name: "Databases" })).toHaveTextContent("PaymentsDB on SQL-PROD-01");
    expect(within(results).getByRole("group", { name: "Logs" })).toHaveTextContent("4,812 in the range");
    // The server is asked for the words, in the chosen environment and the shared range.
    expect(vi.mocked(api.search).mock.calls.at(-1)?.[0]).toBe("pay");
  });

  it("Shell_SearchWords_OpenTheLogExplorerWithThem", async () => {
    renderAt("/");

    const search = await screen.findByRole("combobox", { name: /^Search logs, traces/ });
    await userEvent.type(search, "timed out{Enter}");

    // The Log explorer opens with the words as a query, which it sends to the server (ADR 0024).
    expect(await screen.findByDisplayValue('"timed out"')).toBeVisible();
    expect(search).toHaveValue("");
  });

  it("Shell_OpenAlerts_CountsThemOnTheBellAndInWords", async () => {
    renderAt("/explore/logs");

    const bell = await screen.findByRole("link", { name: "Open alerts", description: /warning/ });

    expect(bell).toHaveAttribute("href", "/alerts");
    expect(bell).toHaveTextContent(String(stormSnapshot.counts.critical + stormSnapshot.counts.warning));
  });

  it("Shell_WhileDrawn_SwitchesThePageToConsoleColours", async () => {
    const { unmount } = renderAt("/explore/logs");

    await screen.findByRole("navigation", { name: "Main" });
    expect(document.documentElement.dataset.look).toBe("console");

    unmount();
    expect(document.documentElement.dataset.look).toBeUndefined();
  });

  it("Shell_AccountMenu_OffersAccountThemeAndSignOut", async () => {
    vi.mocked(api.signOut).mockResolvedValue(undefined);
    renderAt("/explore/logs");

    await userEvent.click(await screen.findByRole("button", { name: "Account: Dana Kim" }));
    const menu = screen.getByRole("dialog", { name: "Account" });

    expect(within(menu).getByRole("link", { name: "Your account and look" })).toHaveAttribute("href", "/account");
    await userEvent.click(within(menu).getByRole("button", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");

    await userEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(api.signOut).toHaveBeenCalled());
  });

  it("Shell_Phone_OpensTheMenuAsADrawerAndClosesItWithEscape", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    renderAt("/explore/logs");

    const menuButton = await screen.findByRole("button", { name: "Menu" });
    const main = screen.getByRole("navigation", { name: "Main" });
    expect(main).toHaveAttribute("inert");

    await userEvent.click(menuButton);
    expect(main).not.toHaveAttribute("inert");
    expect(main).toHaveClass("open");
    expect(screen.getByRole("button", { name: "Close the menu" })).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    expect(menuButton).toHaveFocus();
    expect(menuButton).toHaveAttribute("aria-expanded", "false");
  });
  it("Shell_ScreenWithARange_LeavesTheRangeToTheTopBar", async () => {
    renderAt("/explore/metrics");

    await screen.findByRole("heading", { level: 1, name: "Explore" });
    expect(screen.queryByRole("group", { name: "Time range" })).not.toBeInTheDocument();
  });

  it("Shell_ScreenWithViews_PutsSimpleAndAdvancedInTheTopBar", async () => {
    renderAt("/explore/logs");

    // jsdom also counts the panels' headers as banners; the top bar comes first.
    const [top] = await screen.findAllByRole("banner");
    expect(await within(top as HTMLElement).findByRole("button", { name: "Simple view" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^(Simple|Advanced) view$/ })).toHaveLength(1);
    expect(screen.queryByRole("group", { name: "View" })).not.toBeInTheDocument();
  });

  it("Shell_ViewLens_ExplainsEachViewAndSwitchesForEveryScreen", async () => {
    renderAt("/explore/logs");

    await userEvent.click(await screen.findByRole("button", { name: "Simple view" }));
    const menu = screen.getByRole("menu", { name: "View" });
    expect(within(menu).getByRole("menuitemradio", { name: /^Simple/ })).toHaveAttribute("aria-checked", "true");
    expect(within(menu).getByText(/Every counter, wait, column, and setting/)).toBeVisible();

    await userEvent.click(within(menu).getByRole("menuitemradio", { name: /^Advanced/ }));

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Advanced view" })).toHaveFocus();
    localStorage.removeItem("veyra.view");
  });

  it("Shell_PhoneScreenWithViews_KeepsSimpleAndAdvancedInTheScreenBar", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    renderAt("/explore/logs");

    const toggle = await screen.findByRole("button", { name: /^(Simple|Advanced) view$/ });
    expect(
      within(screen.getAllByRole("banner")[0] as HTMLElement).queryByRole("button", {
        name: /^(Simple|Advanced) view$/,
      }),
    ).not.toBeInTheDocument();
    expect(toggle.closest(".screen-bar")).not.toBeNull();
  });

  it("Shell_Alerts_FollowTheTopBarRangeInWholeDays", async () => {
    renderAt("/alerts?range=7d");

    // The Alerts screen loads its code when first opened (VEY-119): the first import in a test takes a while, and the
    // shell may have chosen its environment by then. The range is what this checks.
    await waitFor(() => expect(vi.mocked(api.alertSummary).mock.calls.some(([days]) => days === 7)).toBe(true));
    expect(screen.queryByRole("group", { name: "Period" })).not.toBeInTheDocument();
  });
  it("Shell_ServerPage_MarksDatabasesInTheMenuNotMetrics", async () => {
    renderAt("/databases/microsoft.sql_server/sql-prod-01");

    const main = await screen.findByRole("navigation", { name: "Main" });
    expect(within(main).getByRole("link", { name: /^Databases/ })).toHaveAttribute("aria-current", "page");
    expect(within(main).getByRole("link", { name: "Explore" })).not.toHaveAttribute("aria-current");
  });
});
