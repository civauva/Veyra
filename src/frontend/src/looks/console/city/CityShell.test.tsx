import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { historySummary } from "../../../alerts/testAlertHistory";
import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { Role } from "../../../api/types";
import { App } from "../../../app/App";
import { environmentChoicesOf, stormSnapshot } from "../../../home/testSnapshots";
import { overview } from "../../../metrics/testMetrics";
import { SessionProvider } from "../../../session/SessionProvider";
import { shopTopology } from "../../../topology/testTopology";
import { productionMap, productionView, summaryOf } from "../../../topomaps/testTopologyMaps";
import { shopCity } from "../../../city/testCity";
import { overview as overviewRead } from "../../../overview/testOverview";

vi.mock("../../../api/client", async (importOriginal) => {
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
      city: vi.fn(),
      topologyMaps: vi.fn(),
      topologyMap: vi.fn(),
      overview: vi.fn(),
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
      countTraces: vi.fn(() => Promise.resolve({ count: 0, more: false, bound: null })),
      databaseOverview: vi.fn(),
      databaseBackups: vi.fn(),
      thingCounts: vi.fn(),
      thingStates: vi.fn(),
    },
  };
});

/** A person who picked City. */
function sessionAs(role: Role) {
  return {
    id: "1",
    email: "dana@example.com",
    displayName: "Dana Kim",
    role,
    timeZone: "UTC",
    look: { chosen: "city", default: "console", mayChoose: true },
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
  vi.mocked(api.city).mockResolvedValue(shopCity);
  vi.mocked(api.topologyMaps).mockResolvedValue([summaryOf(productionMap)]);
  vi.mocked(api.topologyMap).mockResolvedValue(productionView);
  vi.mocked(api.overview).mockResolvedValue(overviewRead);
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

describe("The City shell", () => {
  it("CityShell_Desktop_PutsTheCityAndTheMenusPartsAcrossTheTopBar", async () => {
    vi.mocked(api.currentSession).mockResolvedValue(sessionAs("Admin"));
    renderAt("/explore/logs");

    const main = await screen.findByRole("navigation", { name: "Main" });
    expect(within(main).getByRole("link", { name: /^City/ })).toHaveAttribute("href", "/");
    expect(
      within(main)
        .getAllByRole("button")
        .map((button) => button.firstChild?.textContent),
    ).toEqual(["Inventory", "Maps", "Pinned", "Explore", "Settings"]);

    await userEvent.click(within(main).getByRole("button", { name: "Explore" }));
    const explore = screen.getByRole("dialog", { name: "Explore" });
    expect(within(explore).getByRole("link", { name: "Logs" })).toHaveAttribute("aria-current", "page");
    expect(within(explore).getByRole("link", { name: "Traces" })).toHaveAttribute("href", "/explore/traces");
  });

  it("CityShell_Inventory_ListsEachKindWithItsCountAndAll", async () => {
    renderAt("/explore/logs");

    const main = await screen.findByRole("navigation", { name: "Main" });
    await userEvent.click(within(main).getByRole("button", { name: "Inventory" }));
    const inventory = screen.getByRole("dialog", { name: "Inventory" });

    expect(await within(inventory).findByRole("link", { name: "All 76" })).toHaveAttribute("href", "/inventory");
    expect(within(inventory).getByRole("link", { name: /^Containers/ })).toHaveTextContent("41");
  });

  it("CityShell_OpenScreen_MarksItsPartOnTheBar", async () => {
    renderAt("/databases/microsoft.sql_server/sql-prod-01");

    const main = await screen.findByRole("navigation", { name: "Main" });
    expect(within(main).getByRole("button", { name: "Inventory" }).closest(".ct-group")).toHaveClass("on");
    expect(within(main).getByRole("button", { name: "Explore" }).closest(".ct-group")).not.toHaveClass("on");
  });

  it("CityShell_OpenAlerts_CountsThemOnTheCity", async () => {
    renderAt("/explore/logs");

    const main = await screen.findByRole("navigation", { name: "Main" });
    const city = await within(main).findByRole("link", { name: /^City/ });
    expect(city).toHaveAccessibleName("City, 1 critical, 1 warning");
    expect(city.querySelector(".cn-count.critical")).toHaveTextContent("1");
    expect(city.querySelector(".cn-count.warning")).toHaveTextContent("1");
    expect(within(main).getByRole("button", { name: "Explore" })).not.toHaveTextContent(/d/);
  });

  it("CityShell_LastMenu_EndsWithTheVersionWhichOpensTheReleaseNotes", async () => {
    vi.mocked(api.currentSession).mockResolvedValue(sessionAs("Admin"));
    renderAt("/explore/logs");

    const main = await screen.findByRole("navigation", { name: "Main" });
    await userEvent.click(within(main).getByRole("button", { name: "Settings" }));
    await userEvent.click(await screen.findByRole("button", { name: "Veyra 0.4.1: what's new" }));

    expect(await screen.findByRole("dialog", { name: /What's new/ })).toBeVisible();
  });

  it("CityShell_EveryScreenButTheCity_ShowsTheSkylineLeadingHome", async () => {
    renderAt("/explore/logs");

    const skyline = await screen.findByRole("link", { name: /^The city: 2 on fire · 2 glowing/ });
    expect(skyline).toHaveAttribute("href", "/");
  });

  it("CityShell_TheCityItself_DrawsTheCityWithoutTheSkyline", async () => {
    renderAt("/");

    expect(await screen.findByRole("group", { name: /^The city of Production platform:/ })).toBeVisible();
    expect(screen.queryByRole("link", { name: /^The city:/ })).not.toBeInTheDocument();
  });

  it("CityShell_WhileDrawn_SwitchesThePageToTheCitysColours", async () => {
    const { unmount } = renderAt("/explore/logs");

    await screen.findByRole("navigation", { name: "Main" });
    expect(document.documentElement.dataset.look).toBe("city");

    unmount();
    expect(document.documentElement.dataset.look).toBeUndefined();
  });

  it("CityShell_Phone_OpensConsolesSidebarAsADrawerWithTheCityFirst", async () => {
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
    expect(main).toHaveClass("open");
    expect(within(main).getByRole("link", { name: "City" })).toHaveAttribute("href", "/");

    await userEvent.keyboard("{Escape}");
    expect(menuButton).toHaveFocus();
  });
});
