import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import type { Session } from "../api/types";
import { api } from "../api/client";
import { hostsList, servicesList } from "../resources/testResources";
import { focusOf, shopCatalog, shopTopology } from "../topology/testTopology";
import { busyFlow } from "../dataflow/testDataFlow";
import { availabilityWords, OverviewScreen } from "./OverviewScreen";
import { overview, overviewLayout } from "./testOverview";
import { SignedIn } from "../test/signedIn";
import { adminAccess, sessionWith, supportAccess } from "../users/testAccess";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      overview: vi.fn(),
      overviewLayout: vi.fn(),
      saveOverviewLayout: vi.fn(),
      resetOverviewLayout: vi.fn(),
      saveOverviewDefault: vi.fn(),
      resourceServices: vi.fn(),
      resourceHosts: vi.fn(),
      topology: vi.fn(),
      topologyCatalog: vi.fn(),
      dataFlow: vi.fn(),
    },
  };
});

function renderOverview(path = "/", session: Session = sessionWith("Admin", adminAccess)) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SignedIn session={session}>
        <OverviewScreen />
      </SignedIn>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.overview).mockResolvedValue(overview);
  vi.mocked(api.overviewLayout).mockResolvedValue(overviewLayout());
  vi.mocked(api.resourceServices).mockResolvedValue(servicesList);
  vi.mocked(api.resourceHosts).mockResolvedValue(hostsList);
  vi.mocked(api.topology).mockImplementation((params) => {
    const focus = params.get("focus");

    return Promise.resolve(focus ? focusOf(shopTopology, focus) : shopTopology);
  });
  vi.mocked(api.dataFlow).mockResolvedValue(busyFlow);
  localStorage.clear();
});

describe("OverviewScreen", () => {
  it("OverviewScreen_Figures_ShowTheServersFiguresAndChanges", async () => {
    renderOverview();

    const figures = await screen.findByRole("region", { name: "Figures" });
    expect(await within(figures).findByText("1.24M")).toBeVisible();
    expect(within(figures).getByText("↑ 12% vs before")).toBeVisible();
    expect(within(figures).getByText("5 of 180 runs failed")).toBeVisible();
    expect(within(figures).getByText("99.95%")).toBeVisible();
  });

  it("OverviewScreen_Tables_ListEachSetWorstFirstAsTheServerOrdersIt", async () => {
    renderOverview();

    const applications = await screen.findByRole("region", { name: "Applications" });
    expect((await within(applications).findAllByRole("row"))[1]).toHaveTextContent("payments-gateway");
    const databases = screen.getByRole("region", { name: "SQL Server databases" });
    expect(within(databases).getAllByRole("row")[1]).toHaveTextContent("ReportingBackup late");
    expect(within(databases).getByRole("link", { name: "Reporting" })).toHaveAttribute(
      "href",
      "/metrics/databases/microsoft.sql_server/SQL-PROD-01?tab=databases",
    );
  });

  it("OverviewScreen_Pipelines_FailedFirstAndCollectorsWithoutAnInventedQueue", async () => {
    // Veyra's plumbing is on the Advanced board only (ADR 0046).
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    const pipelines = await screen.findByRole("region", { name: "Pipeline executions" });
    expect((await within(pipelines).findAllByRole("row"))[1]).toHaveTextContent("CustomerSync");
    expect(within(pipelines).getByText("Failed")).toBeVisible();
    // A run the server knows as a job opens the job's own screen (ADR 0027); others keep the server's Jobs tab.
    expect(within(pipelines).getByRole("link", { name: "CustomerSync" })).toHaveAttribute(
      "href",
      "/jobs/job-customersync",
    );
    expect(within(pipelines).getByRole("link", { name: "OrderExport" })).toHaveAttribute(
      "href",
      "/metrics/databases/microsoft.sql_server/SQL-PROD-01?tab=jobs",
    );
    const collectors = screen.getByRole("region", { name: "Collector health" });
    expect(within(collectors).getAllByRole("row")[1]).toHaveTextContent("Built-in");
    expect(within(collectors).getAllByTitle("Agents do not report their queue yet")[0]).toHaveTextContent("—");
  });

  it("OverviewScreen_Collectors_ShowEachStateInItsOwnColour", async () => {
    // Veyra's plumbing is on the Advanced board only (ADR 0046).
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    const collectors = await screen.findByRole("region", { name: "Collector health" });
    // An online agent is fine; the server says "Online", which the tile once showed in red (VEY-82).
    expect(await within(collectors).findByText("Online")).toHaveClass("ov-pill", "ok");
    expect(within(collectors).getByText("Offline")).toHaveClass("ov-pill", "bad");
  });

  it("OverviewScreen_Figures_OpenTheirDetails", async () => {
    renderOverview();

    const figures = await screen.findByRole("region", { name: "Figures" });
    await within(figures).findByText("1.24M");
    const opens = (name: string) => within(figures).getByRole("link", { name }).getAttribute("href");

    expect(opens("Services healthy")).toBe("/resources/services");
    expect(opens("Hosts online")).toBe("/resources/hosts");
    expect(opens("Database instances")).toBe("/resources/databases");
    expect(opens("Request volume")).toBe("/traces");
    expect(opens("Error rate")).toBe("/traces?show=failed");
    expect(opens("Open alerts")).toBe("/alerts");
    // Five runs failed in the fixture, so the tile opens the failing jobs.
    expect(opens("Jobs succeeded")).toBe("/jobs?status=failing");
    expect(opens("Availability")).toBe("/alerts");
  });

  it("OverviewScreen_Panels_OpenTheirFullScreensFromTheirTitles", async () => {
    // Veyra's plumbing is on the Advanced board only (ADR 0046).
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    await screen.findByText("1.24M");
    const opens = (panel: string) =>
      within(screen.getByRole("region", { name: panel }))
        .getByRole("link", { name: panel })
        .getAttribute("href");

    expect(opens("Needs attention")).toBe("/alerts");
    expect(opens("Request activity")).toBe("/traces");
    expect(opens("Telemetry ingestion")).toBe("/logs");
    expect(opens("Applications")).toBe("/resources/services");
    expect(opens("Infrastructure")).toBe("/resources/hosts");
    expect(opens("SQL Server databases")).toBe("/resources/databases");
    expect(opens("Pipeline executions")).toBe("/jobs");
    expect(opens("Host resource trends")).toBe("/resources/hosts");
    expect(opens("Collector health")).toBe("/settings?section=Agents");
  });

  it("OverviewScreen_Collectors_EachRowOpensTheAgents", async () => {
    // Veyra's plumbing is on the Advanced board only (ADR 0046).
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    const collectors = await screen.findByRole("region", { name: "Collector health" });
    expect(await within(collectors).findByRole("link", { name: "branch-office" })).toHaveAttribute(
      "href",
      "/settings?section=Agents",
    );
  });

  it("availabilityWords_NearTheTop_KeepsTwoDecimalsWithoutRoundingUp", () => {
    expect(availabilityWords(0.99995)).toBe("99.99%");
    expect(availabilityWords(0.9995)).toBe("99.95%");
    expect(availabilityWords(1)).toBe("100%");
    expect(availabilityWords(0.92)).toBe("92%");
    expect(availabilityWords(null)).toBe("—");
  });

  it("OverviewScreen_NotAnAdmin_SaysWhereAgentsAreListed", async () => {
    // Veyra's plumbing is on the Advanced board only (ADR 0046).
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.overview).mockResolvedValue({ ...overview, collectors: null });
    renderOverview();

    expect(await screen.findByText("Agents are listed for Admins, on Settings → Agents.")).toBeVisible();
  });

  it("OverviewScreen_IngestionLeftOut_SaysWhyInItsTile", async () => {
    // Ingestion is counted per environment, so the server leaves it out for someone who sees some blocks (ADR 0047);
    // the tile keeps its place on the Advanced board (ADR 0046) and says why it is empty.
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.overview).mockResolvedValue({ ...overview, ingestion: null });
    renderOverview();

    await screen.findByText("1.24M");
    const tile = screen.getByRole("region", { name: "Telemetry ingestion" });

    expect(tile).toHaveTextContent("not shown to teams that see only some blocks");
  });

  it("OverviewScreen_EveryTile_ExplainsItself", async () => {
    // Veyra's plumbing is on the Advanced board only (ADR 0046).
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    await screen.findByText("1.24M");
    for (const name of [
      "Services healthy",
      "Availability",
      "Request activity",
      "Telemetry ingestion",
      "Collector health",
    ]) {
      expect(screen.getByRole("button", { name: `What ${name} means` })).toBeInTheDocument();
    }
  });

  it("OverviewScreen_Simple_ShowsNoTopologyAndReadsNoMap", async () => {
    renderOverview();

    expect(await screen.findByRole("region", { name: "Figures" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Topology" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Open the map/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(api.topology).not.toHaveBeenCalled();
  });

  it("OverviewScreen_Advanced_IsOnePageWithTheMapAndTheFlowAsTiles", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    expect(await screen.findByRole("region", { name: "Dependency map" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Data flow" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Figures" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(vi.mocked(api.overview).mock.calls.at(-1)?.[4]).toContain("topology");
  });

  it("OverviewScreen_ExpandTheMap_GrowsItOverTheBoardAndCloseReturns", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    renderOverview("/?range=1h");

    await user.click(await screen.findByRole("button", { name: "Expand Dependency map" }));

    expect(await screen.findByRole("region", { name: "Topology map" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^orders-api,/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Figures" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));

    expect(await screen.findByRole("region", { name: "Figures" })).toBeInTheDocument();
  });

  it("OverviewScreen_EscapeInTheExpandedView_ReturnsToTheBoard", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    renderOverview("/?expand=dataFlow");
    await screen.findByRole("button", { name: "Pause" });

    await user.keyboard("{Escape}");

    expect(await screen.findByRole("region", { name: "Figures" })).toBeInTheDocument();
  });

  it("OverviewScreen_TabAddressOfBefore_OpensTheMapExpanded", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview("/?tab=topology&range=1h");

    expect(await screen.findByRole("button", { name: /^orders-api,/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Dependency map" })).toBeInTheDocument();
  });

  it("OverviewScreen_EditingTheExpandedMap_MarksTheHeaderAndKeepsItOpen", async () => {
    vi.mocked(api.topologyCatalog).mockResolvedValue(shopCatalog);
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    renderOverview("/?expand=topology&range=1h");

    expect(screen.queryByText("Editing")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Edit topology" }));

    expect(await screen.findByText("Editing")).toBeInTheDocument();
    expect(screen.getByText("Only Admins can edit · Save applies it for everyone")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByText("Editing")).not.toBeInTheDocument();
  });

  it("OverviewScreen_ExpandedDataFlow_ShowsTheFlowWithItsTools", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview("/?expand=dataFlow&range=1h");

    expect(await screen.findByRole("region", { name: "Data flow" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.getByText("How telemetry moves through Veyra itself.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Figures" })).not.toBeInTheDocument();
  });

  it("OverviewScreen_SimpleView_KeepsNoDataFlow", async () => {
    renderOverview("/?expand=dataFlow");

    expect(await screen.findByRole("region", { name: "Figures" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Data flow" })).not.toBeInTheDocument();
    expect(api.dataFlow).not.toHaveBeenCalled();
  });
});

describe("OverviewScreen and teams (ADR 0047)", () => {
  it("OverviewScreen_TopologyAndDataFlowClosed_LeavesOutTheirTilesAndTheStrip", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const closed = { ...supportAccess, simpleOnly: false };
    renderOverview("/?expand=topology&range=1h", sessionWith("Viewer", closed));

    expect(await screen.findByRole("region", { name: "Figures" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Dependency map" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Data flow" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Topology map" })).not.toBeInTheDocument();
    expect(api.topology).not.toHaveBeenCalled();
    expect(api.dataFlow).not.toHaveBeenCalled();
  });

  it("OverviewScreen_OnlyTheDataFlowClosed_KeepsTheMapTile", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const access = { ...adminAccess, isAdmin: false, areas: { ...adminAccess.areas, "data-flow": "none" as const } };
    renderOverview("/", sessionWith("Editor", access));

    expect(await screen.findByRole("region", { name: "Dependency map" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Data flow" })).not.toBeInTheDocument();
    expect(api.dataFlow).not.toHaveBeenCalled();
  });

  it("OverviewScreen_MetricsClosed_LeavesOutTheLists", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const access = { ...adminAccess, isAdmin: false, areas: { ...adminAccess.areas, metrics: "none" as const } };
    renderOverview("/", sessionWith("Viewer", access));

    expect(await screen.findByRole("region", { name: "Figures" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Applications" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Infrastructure" })).not.toBeInTheDocument();
    expect(api.resourceServices).not.toHaveBeenCalled();
  });
});

describe("OverviewScreen tiles (ADR 0046)", () => {
  it("OverviewScreen_Simple_ShowsVeyrasShortBoardAndReadsOnlyItsTiles", async () => {
    renderOverview();

    expect(await screen.findByRole("region", { name: "Applications" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Collector health" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Pipeline executions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Customize" })).not.toBeInTheDocument();
    expect(api.overviewLayout).not.toHaveBeenCalled();
    expect(vi.mocked(api.overview).mock.calls.at(-1)?.[4]).toEqual([
      "figures",
      "needs",
      "activity",
      "applications",
      "infrastructure",
      "databases",
    ]);
  });

  it("OverviewScreen_Advanced_ShowsThePersonsOwnBoardAtItsSizes", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.overviewLayout).mockResolvedValue(
      overviewLayout(
        [
          { tile: "activity", size: "wide" },
          { tile: "pipelines", size: "small" },
        ],
        "own",
      ),
    );
    const { container } = renderOverview();

    expect(await screen.findByRole("region", { name: "Pipeline executions" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Applications" })).not.toBeInTheDocument();
    expect(container.querySelector('[data-tile="activity"]')).toHaveAttribute("data-size", "wide");
    expect(vi.mocked(api.overview).mock.calls.at(-1)?.[4]).toEqual(["activity", "pipelines"]);
  });

  it("OverviewScreen_Customize_ResizesMovesRemovesAddsAndSaves", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    vi.mocked(api.overviewLayout).mockResolvedValue(
      overviewLayout(
        [
          { tile: "figures", size: "full" },
          { tile: "needs", size: "small" },
          { tile: "activity", size: "small" },
        ],
        "own",
      ),
    );
    vi.mocked(api.saveOverviewLayout).mockImplementation((tiles) => Promise.resolve(overviewLayout(tiles, "own")));
    renderOverview();
    await screen.findByRole("region", { name: "Request activity" });

    await user.click(screen.getByRole("button", { name: "Customize" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Size of Request activity" }), "wide");
    await user.click(screen.getByRole("button", { name: "Move Needs attention later" }));
    await user.click(screen.getByRole("button", { name: "Remove Figures" }));
    await user.click(
      within(screen.getByRole("region", { name: "Add a tile" })).getByRole("button", { name: /Collector health/ }),
    );
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(api.saveOverviewLayout).toHaveBeenCalledWith([
      { tile: "activity", size: "wide" },
      { tile: "needs", size: "small" },
      { tile: "collectors", size: "small" },
    ]);
    expect(await screen.findByRole("button", { name: "Customize" })).toBeInTheDocument();
    expect(screen.queryByRole("toolbar", { name: "Customize the Overview" })).not.toBeInTheDocument();
  });

  it("OverviewScreen_Customize_SetsATilesHeightAsAShareOfThePageAndSaves", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    vi.mocked(api.overviewLayout).mockResolvedValue(
      overviewLayout(
        [
          { tile: "figures", size: "full" },
          { tile: "needs", size: "small", height: null },
          { tile: "activity", size: "wide" },
        ],
        "own",
      ),
    );
    vi.mocked(api.saveOverviewLayout).mockImplementation((tiles) => Promise.resolve(overviewLayout(tiles, "own")));
    renderOverview();
    await screen.findByRole("region", { name: "Request activity" });

    await user.click(screen.getByRole("button", { name: "Customize" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Height of Request activity" }), "half");
    await user.selectOptions(screen.getByRole("combobox", { name: "Height of Needs attention" }), "page");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(api.saveOverviewLayout).toHaveBeenCalledWith([
      { tile: "figures", size: "full" },
      { tile: "needs", size: "small", height: "page" },
      { tile: "activity", size: "wide", height: "half" },
    ]);
    const activity = (await screen.findByRole("region", { name: "Request activity" })).closest(".ov-tile");
    expect(activity).toHaveAttribute("data-height", "half");
  });

  it("OverviewScreen_Customize_OffersEveryHeightButNoneForTheFigures", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    renderOverview();
    await screen.findByRole("region", { name: "Figures" });

    await user.click(screen.getByRole("button", { name: "Customize" }));

    expect(screen.queryByRole("combobox", { name: "Height of Figures" })).not.toBeInTheDocument();
    const heights = within(screen.getByRole("combobox", { name: "Height of Needs attention" })).getAllByRole("option");
    expect(heights.map((option) => option.textContent)).toEqual([
      "Row height",
      "A quarter of the page",
      "A third of the page",
      "Half the page",
      "Two thirds of the page",
      "Three quarters of the page",
      "The whole page",
    ]);
    expect(screen.getByRole("combobox", { name: "Height of Needs attention" })).toHaveValue("");
  });

  it("OverviewScreen_CustomizeCancel_KeepsTheSavedBoard", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    renderOverview();
    await screen.findByRole("region", { name: "Collector health" });

    await user.click(screen.getByRole("button", { name: "Customize" }));
    await user.click(screen.getByRole("button", { name: "Remove Collector health" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByRole("region", { name: "Collector health" })).toBeInTheDocument();
    expect(api.saveOverviewLayout).not.toHaveBeenCalled();
  });

  it("OverviewScreen_Customize_OffersOnlyTheSizesATileIsMadeFor", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    renderOverview();
    await screen.findByRole("region", { name: "Figures" });

    await user.click(screen.getByRole("button", { name: "Customize" }));

    const sizes = within(screen.getByRole("combobox", { name: "Size of Figures" })).getAllByRole("option");
    expect(sizes.map((option) => option.getAttribute("value"))).toEqual(["full", "medium"]);
    expect(screen.getByRole("button", { name: "Move Figures earlier" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });
  it("OverviewScreen_NothingInTheRange_MarksTheEmptyTilesAndHidesThem", async () => {
    // Hide empty panels is the default (ADR 0054): a tile whose read has nothing says so, and the board hides it.
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.overview).mockResolvedValue({
      ...overview,
      activity: { stepSeconds: 60, points: [{ at: overview.from, requests: null, errors: null }] },
      ingestion: { stepSeconds: 60, points: [{ at: overview.from, logs: 0, spans: 0, points: 0 }] },
      hostTrends: { stepSeconds: 60, points: [{ at: overview.from, cpu: null, memory: null, disk: null }] },
      pipelines: [],
      collectors: [],
      databases: { items: [], total: 0 },
    });
    vi.mocked(api.resourceServices).mockResolvedValue({ ...servicesList, items: [], total: 0 });
    vi.mocked(api.resourceHosts).mockResolvedValue({ ...hostsList, items: [], total: 0 });
    const { container } = renderOverview();

    await screen.findByText("1.24M");
    const empty = (name: string) =>
      screen.getByRole("region", { name }).closest("[data-panel]")?.querySelector("[data-panel-empty]") ?? null;

    for (const name of [
      "Request activity",
      "Telemetry ingestion",
      "Applications",
      "Infrastructure",
      "SQL Server databases",
      "Pipeline executions",
      "Host resource trends",
      "Collector health",
    ]) {
      expect(await screen.findByRole("region", { name })).toBeInTheDocument();
      await vi.waitFor(() => expect(empty(name), name).not.toBeNull());
    }

    expect(screen.getByRole("region", { name: "Figures" }).closest("[data-panel]")).not.toBeNull();
    expect(container.querySelector(".ov-board")?.closest("[data-panels]")).toHaveAttribute("data-panels", "hide");
    expect(await screen.findByText(/empty panels hidden/)).toBeInTheDocument();
  });

  it("OverviewScreen_TilesWithData_SayNothingIsEmpty", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderOverview();

    await screen.findByText("1.24M");
    await screen.findAllByText("payments-gateway");

    expect(container.querySelectorAll("[data-panel-empty]")).toHaveLength(0);
  });

  it("OverviewScreen_Customize_ShowsEveryTileToArrange", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.overview).mockResolvedValue({ ...overview, pipelines: [] });
    const { container } = renderOverview();

    await screen.findByText("1.24M");
    const root = () => container.querySelector(".ov-board")?.closest("[data-panels]");

    await user.click(screen.getByRole("button", { name: "Customize" }));
    expect(root()).toHaveAttribute("data-panels", "all");
  });
});
