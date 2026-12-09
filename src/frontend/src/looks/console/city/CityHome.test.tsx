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
import { shopCatalog } from "../../../topology/testTopology";
import { overview as overviewRead } from "../../../overview/testOverview";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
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
      topologyCatalog: vi.fn(),
      saveTopologyCatalog: vi.fn(),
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

/** The last City read asked for, as its query. */
function lastCityRead(): URLSearchParams {
  const calls = vi.mocked(api.city).mock.calls;

  return calls[calls.length - 1]?.[0] ?? new URLSearchParams();
}

describe("City home", () => {
  it("CityHome_Header_SaysHowManyBurnGlowAndAreCalm_WithTheFigures", async () => {
    renderAt("/");

    const heading = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(heading).toHaveTextContent("2 on fire"));
    expect(heading).toHaveTextContent("2 glowing");
    expect(heading).toHaveTextContent(/\d+ calm/);
    expect(await screen.findByRole("region", { name: "Figures" })).toBeVisible();
  });

  it("CityHome_NeedsYou_DrawsTheWayOfTheFirstAlert_AndAnotherWhenChosen", async () => {
    renderAt("/");

    const needs = await screen.findByRole("region", { name: "Needs you" });
    await waitFor(() => expect(lastCityRead().get("path")).toBe("service:production:payments-gateway"));
    expect(within(needs).getByRole("link", { name: "What it means and how to fix it" })).toHaveTextContent(
      "How to fix",
    );
    // One look for every list of open alerts (VEY-218): each line starts with its level mark and number.
    expect(
      within(needs)
        .getAllByRole("listitem")
        .every((line) => line.querySelector(".level-mark") !== null),
    ).toBe(true);

    await userEvent.click(within(needs).getByRole("button", { name: /^billing-worker/ }));
    await waitFor(() => expect(lastCityRead().get("path")).toBe("service:production:billing-worker"));
    expect(within(needs).getByRole("button", { name: /^billing-worker/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("CityHome_Building_OpensItsDrawerWithItsDependencies_AndEscapeClosesIt", async () => {
    renderAt("/");

    await userEvent.click(await screen.findByRole("button", { name: /^orders-api, Service/ }));
    const drawer = await screen.findByRole("dialog", { name: /^orders-api/ });

    expect(within(drawer).getByRole("region", { name: "Depends on" })).toHaveTextContent("payments-api");
    expect(within(drawer).getByRole("region", { name: "Called by" })).toHaveTextContent("shop-web");
    expect(within(drawer).getByRole("link", { name: "Open orders-api" })).toHaveAttribute(
      "href",
      "/services/orders-api?environment=production",
    );
    await waitFor(() => expect(lastCityRead().get("focus")).toBe("service:production:orders-api"));

    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /^orders-api/ })).not.toBeInTheDocument();
  });

  it("CityHome_District_OpensItsDrawerWithItsBlocks_AndABlockOpensItsOwn", async () => {
    renderAt("/");

    await userEvent.click(await screen.findByRole("button", { name: "Billing, system district" }));
    const drawer = await screen.findByRole("dialog", { name: /^Billing/ });

    expect(within(drawer).getByText("System district")).toBeInTheDocument();
    await waitFor(() => expect(lastCityRead().get("focus")).toBe("sys-2"));

    const blocks = within(drawer).getByRole("region", { name: "Blocks" });
    await userEvent.click(within(blocks).getByRole("button", { name: "payments-api" }));

    expect(await screen.findByRole("dialog", { name: /^payments-api/ })).toBeInTheDocument();
  });

  it("CityHome_Simple_ReadsTheSimpleCity_AndMarksTheAdvancedParts", async () => {
    const { container } = renderAt("/");

    await screen.findByRole("group", { name: /^The city by system:/ });
    expect(lastCityRead().get("view")).toBe("simple");
    expect(container.querySelector(".ch")).toHaveAttribute("data-view", "simple");
    expect(screen.getByRole("group", { name: "Districts by" })).toHaveClass("advanced-only");
    expect(screen.getByRole("region", { name: /^Districts/ })).toHaveClass("advanced-only");
  });

  it("CityHome_Advanced_GroupsByHost_ForTheMapToo", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/");

    await userEvent.click(await screen.findByRole("button", { name: "Host" }));

    await waitFor(() => expect(lastCityRead().get("group")).toBe("host"));
    expect(lastCityRead().get("view")).toBe("advanced");
    expect(localStorage.getItem("veyra.topology.groupBy")).toBe("host");
  });

  it("CityHome_Admin_MovesABuildingInEditMode_AndSaveWritesTheArrangementForMapAndCity", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.currentSession).mockResolvedValue(sessionAs("Admin"));
    vi.mocked(api.topologyCatalog).mockResolvedValue({ ...shopCatalog, version: 3 });
    vi.mocked(api.saveTopologyCatalog).mockImplementation((catalog) => Promise.resolve(catalog));
    renderAt("/");

    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const building = await screen.findByRole("button", { name: /^orders-api, Service/ });
    await userEvent.click(building);
    expect(screen.getByRole("complementary", { name: "Edit the city" })).toBeInTheDocument();
    // The arrow keys move the focused building, as on the map (VEY-224).
    building.focus();
    await userEvent.keyboard("{ArrowRight}");
    const reads = vi.mocked(api.city).mock.calls.length;

    await userEvent.click(screen.getByRole("button", { name: /^Save/ }));

    await waitFor(() => expect(api.saveTopologyCatalog).toHaveBeenCalled());
    const saved = vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0];
    // One arrangement for both pictures: every group and block of the grouping is kept, the moved one included.
    expect(saved?.blockPlaces).toContainEqual(
      expect.objectContaining({ grouping: "system", id: "service:production:orders-api", group: "sys-1" }),
    );
    expect(saved?.groupPlaces?.map((one) => one.id)).toEqual(expect.arrayContaining(["sys-1", "sys-2"]));
    await waitFor(() => expect(vi.mocked(api.city).mock.calls.length).toBeGreaterThan(reads));
    expect(screen.queryByRole("complementary", { name: "Edit the city" })).not.toBeInTheDocument();
  });

  it("CityHome_Viewer_HasNoEdit", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/");

    await screen.findByRole("group", { name: /^The city by system:/ });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });
  it("CityHome_NoDistricts_MarksTheDistrictsPanelEmpty_AndNeedsYouNever", async () => {
    // Hide empty panels (ADR 0054): an empty Districts panel hides; Needs you is an answer, never hidden.
    localStorage.setItem("veyra.view", "advanced");
    // The districts come from the arrangement of the model (VEY-224), so a city with no blocks or groups has none.
    vi.mocked(api.city).mockResolvedValue({
      ...shopCity,
      districts: [],
      buildings: [],
      model: { ...shopCity.model, nodes: [], edges: [], groups: [] },
    });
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
