import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import { shopCity } from "../../../city/testCity";
import { productionMap, productionView, summaryOf } from "../../../topomaps/testTopologyMaps";
import type { TopologyMapView } from "../../../api/types";
import { overview as overviewRead } from "../../../overview/testOverview";
import { supportAccess } from "../../../users/testAccess";
import { inSimple } from "../../../test/simpleView";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      overviewHeadline: vi.fn(() => new Promise(() => {})),
      overviewSeen: vi.fn(() => Promise.resolve({ seenAt: null })),
      markOverviewSeen: vi.fn(() => Promise.resolve()),
      alertIgnores: vi.fn(),
      thingCounts: vi.fn(() =>
        Promise.resolve({ services: 0, databases: 0, hosts: 0, containers: 0, jobs: 0, checks: 0 }),
      ),
      thingStates: vi.fn(() => Promise.resolve([])),
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      singleSignOnOffer: vi.fn(() => Promise.resolve({ enabled: false, name: "Microsoft" })),
      home: vi.fn(),
      topology: vi.fn(),
      city: vi.fn(),
      overview: vi.fn(),
      topologyMaps: vi.fn(),
      topologyMap: vi.fn(),
      saveTopologyMap: vi.fn(),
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
      databaseOverview: vi.fn(),
      databaseBackups: vi.fn(),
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
  vi.mocked(api.topologyMaps).mockResolvedValue([summaryOf(productionMap), summaryOf(paymentsMap)]);
  vi.mocked(api.topologyMap).mockImplementation((id) =>
    Promise.resolve(id === paymentsMap.id ? { ...productionView, map: paymentsMap } : productionView),
  );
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

/** A second map, for choosing between maps. */
const paymentsMap = { ...productionMap, id: "payments", name: "Payments", zones: [], blocks: [], lines: [] };

/** The sample map with payments-api linked to the payments gateway, which the storm's first alert is about. */
const gatewayView: TopologyMapView = {
  ...productionView,
  map: {
    ...productionMap,
    blocks: productionMap.blocks.map((one) =>
      one.id === "payments" ? { ...one, link: "service:production:payments-gateway" } : one,
    ),
    lines: [
      ...productionMap.lines,
      { id: "l9", from: "lb", to: "payments", kind: "calls", criticality: null, note: null },
    ],
  },
};

/** The ID of the map read last. */
function lastMapRead(): string | undefined {
  return vi.mocked(api.topologyMap).mock.calls.at(-1)?.[0];
}

describe("City home", () => {
  it("CityHome_Header_SaysHowManyBlocksOfTheMapBurnGlowAndAreCalm_WithTheFigures", async () => {
    const { container } = renderAt("/");

    const heading = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(heading).toHaveTextContent("1 on fire"));
    expect(heading).toHaveTextContent("1 glowing");
    expect(heading).toHaveTextContent(/\d+ calm/);
    expect(await screen.findByRole("region", { name: "Figures" })).toBeVisible();
    expect(container.querySelector(".ch-where")).toHaveTextContent("Production platform");
  });

  it("CityHome_Map_DrawsTheFirstMap_AndAnotherWhenChosen_KeptForThePerson", async () => {
    renderAt("/?range=1h");

    expect(await screen.findByRole("group", { name: /^The city of Production platform:/ })).toBeVisible();
    expect(lastMapRead()).toBe("production");
    // Each zone a district and each block a building; a block only drawn stands as glass.
    expect(screen.getByRole("button", { name: /^App tier, / })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open its page/ })).toHaveAttribute(
      "href",
      "/topology/production?range=1h",
    );

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Which topology map" }), "payments");

    await waitFor(() => expect(lastMapRead()).toBe("payments"));
    expect(localStorage.getItem("veyra.city.topologyMap")).toBe("payments");
    expect(await screen.findByRole("region", { name: "Nothing on the map" })).toBeInTheDocument();
  });

  it("CityHome_NeedsYou_DrawsTheWayOfTheChosenAlertAlongTheMapsLines", async () => {
    vi.mocked(api.topologyMap).mockResolvedValue(gatewayView);
    const { container } = renderAt("/");

    const needs = await screen.findByRole("region", { name: "Needs you" });
    // The storm's first alert is the payments gateway's, linked on this map: its way from the customers is red.
    await waitFor(() => expect(container.querySelector(".cm-path-line")).not.toBeNull());
    expect(within(needs).getByRole("link", { name: "What it means and how to fix it" })).toHaveTextContent(
      "How to fix",
    );
    expect(
      within(needs)
        .getAllByRole("listitem")
        .every((line) => line.querySelector(".level-mark") !== null),
    ).toBe(true);

    // billing-worker is on no block of the map: no way to draw.
    await userEvent.click(within(needs).getByRole("button", { name: /^billing-worker/ }));
    expect(within(needs).getByRole("button", { name: /^billing-worker/ })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(container.querySelector(".cm-path-line")).toBeNull());
  });

  it("CityHome_Building_OpensItsDrawerWithTheMapsLines_AndEscapeClosesIt", async () => {
    renderAt("/");

    await userEvent.click(await screen.findByRole("button", { name: /^orders-api, Service/ }));
    const drawer = await screen.findByRole("dialog", { name: /^orders-api/ });

    expect(within(drawer).getByRole("region", { name: "Depends on" })).toHaveTextContent("orders-db");
    expect(within(drawer).getByRole("region", { name: "Called by" })).toHaveTextContent("shop-web");
    // What breaks with it, from the map's lines two hops up.
    expect(within(drawer).getByRole("region", { name: "If it fails" })).toHaveTextContent("shop-web, lb-01");
    expect(within(drawer).getByRole("link", { name: "Open orders-api" })).toHaveAttribute(
      "href",
      "/services/orders-api?environment=production",
    );

    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /^orders-api/ })).not.toBeInTheDocument();
  });

  it("CityHome_District_OpensItsDrawerWithItsBlocks_AndABlockOpensItsOwn", async () => {
    renderAt("/");

    await userEvent.click(await screen.findByRole("button", { name: /^App tier, / }));
    const drawer = await screen.findByRole("dialog", { name: /^App tier/ });
    const blocks = within(drawer).getByRole("region", { name: "Blocks" });
    await userEvent.click(within(blocks).getByRole("button", { name: "payments-api" }));

    expect(await screen.findByRole("dialog", { name: /^payments-api/ })).toBeInTheDocument();
  });

  it("CityHome_Simple_MarksTheAdvancedParts_AndHasNoGroupingChoice", async () => {
    const { container } = renderAt("/");

    await screen.findByRole("group", { name: /^The city of Production platform:/ });
    expect(container.querySelector(".ch")).toHaveAttribute("data-view", "simple");
    expect(screen.queryByRole("group", { name: "Districts by" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^Districts/ })).toHaveClass("advanced-only");
  });

  it("CityHome_Simple_SaysTheStateInOneSentence_WithAtMostFourFiguresAndOneChart", async () => {
    const { container } = renderAt("/");

    await screen.findByRole("group", { name: /^The city of Production platform:/ });
    const heading = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(heading).toHaveTextContent("1 on fire"));

    // The counts are one sentence of state, not three more figures beside the strip's four.
    expect(heading).toHaveTextContent(/^\d+ blocks? on the map: 1 on fire, 1 glowing, and \d+ calm\.$/);
    expect(container.querySelectorAll(".ch-count")).toHaveLength(0);
    await screen.findByRole("region", { name: "Figures" });

    const shown = inSimple(container);

    expect(shown.figures.length).toBeLessThanOrEqual(4);
    expect(shown.charts.length).toBeLessThanOrEqual(1);
    expect(screen.getByRole("region", { name: /^Districts/ })).toHaveClass("advanced-only");
  });

  it("CityHome_Admin_MovesABuildingInEditMode_AndSaveWritesTheTopologyMap", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.currentSession).mockResolvedValue(sessionAs("Admin"));
    vi.mocked(api.saveTopologyMap).mockImplementation((map) => Promise.resolve({ ...map, version: map.version + 1 }));
    renderAt("/");

    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.getByRole("group", { name: "Arrange the map" })).toBeInTheDocument();
    // The arrow keys move the focused building, as on the map's page.
    const building = await screen.findByRole("button", { name: /^orders-api, Service/ });
    building.focus();
    await userEvent.keyboard("{ArrowRight}");
    const reads = vi.mocked(api.topologyMap).mock.calls.length;

    await userEvent.click(screen.getByRole("button", { name: "Save the map" }));

    await waitFor(() => expect(api.saveTopologyMap).toHaveBeenCalled());
    const saved = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    const orders = saved?.blocks.find((one) => one.id === "orders");
    expect(saved?.id).toBe("production");
    expect(orders?.x).toBeGreaterThan(552);
    expect(orders?.y).toBe(200);
    await waitFor(() => expect(vi.mocked(api.topologyMap).mock.calls.length).toBeGreaterThan(reads));
    expect(screen.queryByRole("group", { name: "Arrange the map" })).not.toBeInTheDocument();
  });

  it("CityHome_Viewer_HasNoEdit", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/");

    await screen.findByRole("group", { name: /^The city of Production platform:/ });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("CityHome_NoMap_SaysHowToMakeOne_ToThoseWhoMay", async () => {
    vi.mocked(api.topologyMaps).mockResolvedValue([]);
    vi.mocked(api.currentSession).mockResolvedValue(sessionAs("Admin"));
    renderAt("/");

    const none = await screen.findByRole("region", { name: "No topology map" });

    expect(within(none).getByRole("link", { name: "Make one from the dependency map" })).toHaveAttribute(
      "href",
      "/dependencies",
    );
    expect(within(none).getByRole("link", { name: "Draw one by hand" })).toHaveAttribute("href", "/topology");
    expect(api.topologyMap).not.toHaveBeenCalled();
  });

  it("CityHome_NoMap_AsksAViewerToHaveOneMade", async () => {
    vi.mocked(api.topologyMaps).mockResolvedValue([]);
    renderAt("/");

    const none = await screen.findByRole("region", { name: "No topology map" });

    expect(within(none).queryByRole("link")).not.toBeInTheDocument();
    expect(none).toHaveTextContent("Ask an Admin");
  });

  it("CityHome_NoTopologyMapsArea_SaysSo_WithoutReadingTheMaps", async () => {
    // ADR 0079: the City draws topology maps, an area of its own; a team without it is told so, not refused.
    vi.mocked(api.currentSession).mockResolvedValue({
      ...sessionAs("Viewer"),
      access: { ...supportAccess, areas: { ...supportAccess.areas, "topology-maps": "none", topology: "none" } },
    });
    renderAt("/");

    const none = await screen.findByRole("region", { name: "No topology map" });

    expect(none).toHaveTextContent("Your teams do not open the topology maps");
    expect(within(none).queryByRole("link")).not.toBeInTheDocument();
    expect(api.topologyMaps).not.toHaveBeenCalled();
  });

  it("CityHome_NoMap_EditorWithoutTheDependencyMap_IsOfferedOnlyToDrawOne", async () => {
    vi.mocked(api.topologyMaps).mockResolvedValue([]);
    vi.mocked(api.currentSession).mockResolvedValue({
      ...sessionAs("Editor"),
      access: { ...supportAccess, areas: { ...supportAccess.areas, "topology-maps": "edit", topology: "none" } },
    });
    renderAt("/");

    const none = await screen.findByRole("region", { name: "No topology map" });

    expect(within(none).queryByRole("link", { name: "Make one from the dependency map" })).not.toBeInTheDocument();
    expect(within(none).getByRole("link", { name: "Draw one by hand" })).toHaveAttribute("href", "/topology");
  });

  it("CityHome_NoZones_MarksTheDistrictsPanelEmpty_AndNeedsYouNever", async () => {
    // Hide empty panels (ADR 0054): an empty Districts panel hides; Needs you is an answer, never hidden.
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.topologyMap).mockResolvedValue({ ...productionView, map: { ...productionMap, zones: [] } });
    const { container } = renderAt("/");

    const districts = await screen.findByRole("region", { name: /Districts/ });

    expect(districts.closest("[data-panel]")?.querySelector("[data-panel-empty]")).not.toBeNull();
    expect(screen.getByRole("region", { name: /Needs you/ }).closest("[data-panel]")).toBeNull();
    expect(container.querySelector(".ch")).toHaveAttribute("data-panels", "hide");
    expect(screen.getByRole("group", { name: "Empty panels" })).toBeInTheDocument();
  });

  it("CityHome_Districts_AreNotEmpty", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/");

    const districts = await screen.findByRole("region", { name: /Districts/ });

    expect(districts.closest("[data-panel]")?.querySelector("[data-panel-empty]")).toBeNull();
  });
});
