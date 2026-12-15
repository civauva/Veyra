import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import type { Session } from "../api/types";
import { api } from "../api/client";
import { hostsList, servicesList } from "../resources/testResources";
import { focusOf, shopTopology } from "../topology/testTopology";
import { busyFlow } from "../dataflow/testDataFlow";
import { availabilityWords, OverviewScreen } from "./OverviewScreen";
import { everyTileBoard, needsYou, overview, overviewLayout, quietHeadline } from "./testOverview";
import { SignedIn } from "../test/signedIn";
import { inSimple } from "../test/simpleView";
import { expectNoDeadMarks } from "../ui/instruments";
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
      overviewHeadline: vi.fn(),
      overviewSeen: vi.fn(),
      markOverviewSeen: vi.fn(),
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
  vi.mocked(api.topology).mockImplementation((params) => {
    const focus = params.get("focus");

    return Promise.resolve(focus ? focusOf(shopTopology, focus) : shopTopology);
  });
  vi.mocked(api.dataFlow).mockResolvedValue(busyFlow);
  vi.mocked(api.overviewHeadline).mockResolvedValue(quietHeadline());
  vi.mocked(api.overviewSeen).mockResolvedValue({ seenAt: null });
  vi.mocked(api.markOverviewSeen).mockResolvedValue(undefined);
  localStorage.clear();
});

/** Says where the router is, for a mark that opens another screen. */
function Where() {
  const location = useLocation();

  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>;
}

/** The query of an address. */
function queryOf(href: string | null): URLSearchParams {
  return new URLSearchParams((href ?? "").slice((href ?? "").indexOf("?") + 1));
}

/** The trail at the top of the screen. */
function trail(): HTMLElement {
  return screen.getByRole("navigation", { name: "Where you are" });
}

describe("OverviewScreen", () => {
  it("OverviewScreen_Figures_ShowTheServersFiguresAndChanges", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    const figures = await screen.findByRole("region", { name: "Figures" });
    expect(await within(figures).findByText("1.24M")).toBeVisible();
    expect(within(figures).getByText("↑ 12% vs before")).toBeVisible();
    expect(within(figures).getByText("5 of 180 runs failed")).toBeVisible();
    expect(within(figures).getByText("99.95%")).toBeVisible();
  });

  it("OverviewScreen_Tables_ListEachSetWorstFirstAsTheServerOrdersIt", async () => {
    // The three tables are on the Advanced board; Simple lists what needs you instead (ADR 0082).
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    const applications = await screen.findByRole("region", { name: "Services" });
    expect((await within(applications).findAllByRole("row"))[1]).toHaveTextContent("payments-gateway");
    const infrastructure = screen.getByRole("region", { name: "Infrastructure" });
    expect(within(infrastructure).getAllByRole("row")[1]).toHaveTextContent(hostsList.items[0]?.name ?? "");
    const databases = screen.getByRole("region", { name: "SQL Server databases" });
    expect(within(databases).getAllByRole("row")[1]).toHaveTextContent("ReportingBackup late");
    // A database opens its server's page (ADR 0058): a late backup at Backups, any other at Storage.
    expect(within(databases).getByRole("link", { name: "Reporting" })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/SQL-PROD-01/backups",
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
      "/databases/microsoft.sql_server/SQL-PROD-01/jobs",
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

  it("OverviewScreen_ServicesAndHosts_SayWhichNumberIsWhich", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    const figures = await screen.findByRole("region", { name: "Figures" });
    await within(figures).findByText("1.24M");
    const tile = (name: string) => within(figures).getByRole("link", { name }).closest<HTMLElement>(".ov-figure");

    // "4 / 6" read as two numbers; the figure says which is which, splits them by state, and names the worst (VEY-201).
    const services = tile("Services");
    expect(services).toHaveTextContent("4 of 6 healthy");
    expect(within(services as HTMLElement).getByRole("img", { name: "4 healthy, 1 critical, 1 silent" })).toBeVisible();
    expect(services).toHaveTextContent("1 critical");
    expect(services).toHaveTextContent("0 warning");
    expect(services).toHaveTextContent("1 silent");
    expect(services).toHaveTextContent("Worst: payments-gateway");

    const hosts = tile("Hosts");
    expect(hosts).toHaveTextContent("6 of 7 online");
    expect(hosts).toHaveTextContent("1 silent");
    expect(hosts).toHaveTextContent("Worst: branch-01");
  });

  it("OverviewScreen_Figures_OpenTheWorstThingWhenRedOrTheirListWhenFine", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    const figures = await screen.findByRole("region", { name: "Figures" });
    await within(figures).findByText("1.24M");
    const opens = (name: string) => within(figures).getByRole("link", { name }).getAttribute("href");

    // A red or amber figure opens the worst thing the server names behind it, never a list (ADR 0058).
    expect(opens("Services")).toBe("/services/payments-gateway?environment=production");
    expect(opens("Hosts")).toBe("/hosts/branch-01");
    expect(opens("Database instances")).toBe("/databases");
    expect(opens("Request volume")).toBe("/explore/traces");
    expect(opens("Error rate")).toBe("/services/payments-gateway?environment=production");
    expect(opens("Open alerts")).toBe("/services/checkout?environment=production");
    // Five runs failed in the fixture, so the tile opens the job that failed.
    expect(opens("Jobs succeeded")).toBe("/jobs/job-customersync");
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
    expect(opens("Request activity")).toBe("/explore/traces");
    expect(opens("Telemetry ingestion")).toBe("/explore/logs");
    expect(opens("Services")).toBe("/services");
    expect(opens("Infrastructure")).toBe("/hosts");
    expect(opens("SQL Server databases")).toBe("/databases");
    expect(opens("Pipeline executions")).toBe("/jobs");
    expect(opens("Host resource trends")).toBe("/hosts");
    expect(opens("Collector health")).toBe("/settings?section=Agents");
  });

  it("OverviewScreen_Charts_EveryMomentAndBarLeadsToItsSlice", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const points = overview.ingestion?.points ?? [];
    render(
      <MemoryRouter initialEntries={["/?range=24h"]}>
        <SignedIn session={sessionWith("Admin", adminAccess)}>
          <OverviewScreen />
          <Where />
        </SignedIn>
      </MemoryRouter>,
    );
    await screen.findByText("1.24M");

    // Each bar of the ingestion is a link to the logs of its step; each signal in the legend opens its own tab.
    const ingestion = screen.getByRole("region", { name: "Telemetry ingestion" });
    const bars = within(ingestion).getAllByRole("link", { name: /Click to read the logs of this step$/ });
    expect(bars).toHaveLength(points.length);
    expect(bars[0]?.getAttribute("href")?.startsWith("/explore/logs?")).toBe(true);
    expect(queryOf(bars[0]?.getAttribute("href") ?? null).get("from")).toBe(points[0]?.at);
    expect(queryOf(bars[0]?.getAttribute("href") ?? null).get("to")).toBe(points[1]?.at);
    expect(within(ingestion).getByRole("link", { name: /^Spans/ })).toHaveAttribute(
      "href",
      "/explore/traces?range=24h",
    );
    expect(within(ingestion).getByRole("link", { name: /^Metric points/ })).toHaveAttribute(
      "href",
      "/explore/metrics?range=24h",
    );
    expectNoDeadMarks(ingestion);

    // A moment of the hosts' trends lists the hosts of that step; the keyboard reads it and Enter opens it.
    const hosts = screen.getByRole("region", { name: "Host resource trends" });
    expectNoDeadMarks(hosts);
    within(hosts).getByRole("application").focus();
    await userEvent.setup().keyboard("{Home}");
    expect(within(hosts).getByRole("status")).toHaveTextContent("Click to list the hosts of this step");

    // A moment of the request activity lists the requests of that step.
    const activity = screen.getByRole("region", { name: "Request activity" });
    expectNoDeadMarks(activity);
    within(activity).getByRole("application").focus();
    await userEvent.setup().keyboard("{Home}{Enter}");
    const address = screen.getByRole("status", { name: "Address" }).textContent ?? "";
    expect(address.startsWith("/explore/traces?")).toBe(true);
    expect(queryOf(address).get("from")).toBe(overview.activity?.points[0]?.at);
    expect(queryOf(address).get("range")).toBeNull();

    // A click on a chart opens its moment, not the panel's screen over the whole range.
    await userEvent.setup().click(within(hosts).getByRole("application"));
    expect(screen.getByRole("status", { name: "Address" }).textContent).toMatch(/^\/hosts\?from=/);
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
    const figures = screen.getByRole("region", { name: "Figures" });
    for (const name of ["Services", "Availability"]) {
      expect(within(figures).getByRole("button", { name: `What ${name} means` })).toBeInTheDocument();
    }
    // The Services figure counts them; the Services tile lists them. Each explains itself (ADR 0051 names both).
    for (const name of ["Services", "Request activity", "Telemetry ingestion", "Collector health"]) {
      const tile = screen.getByRole("region", { name });
      expect(within(tile).getByRole("button", { name: `What ${name} means` })).toBeInTheDocument();
    }
  });

  it("OverviewScreen_Simple_ShowsNoTopologyAndReadsNoMap", async () => {
    renderOverview();

    expect(await screen.findByRole("region", { name: "What needs you" })).toBeInTheDocument();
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

  it("OverviewScreen_ExpandedMap_IsObservedOnly_WithNothingToEdit", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview("/?expand=topology&range=1h");

    // The dependency map is laid out from telemetry (ADR 0078): what people draw is on the topology maps.
    expect(await screen.findByText("Laid out from telemetry")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit topology" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeEnabled();
  });

  it.each(["topology", "dataFlow"])(
    "OverviewScreen_Expanded_%s_OverviewInTheTrailGoesBackInTheSameRange",
    async (tile) => {
      localStorage.setItem("veyra.view", "advanced");
      renderOverview(`/?expand=${tile}&range=1h`);

      // The trail's Overview is a link to the board, as Close is (VEY-169).
      const link = await within(trail()).findByRole("link", { name: "Overview" });
      expect(link).toHaveAttribute("href", "/?range=1h");
    },
  );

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

    expect(await screen.findByRole("region", { name: "What needs you" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Data flow" })).not.toBeInTheDocument();
    expect(api.dataFlow).not.toHaveBeenCalled();
  });
});

describe("OverviewScreen opens with the answer (ADR 0081)", () => {
  it("OverviewScreen_Opens_WithTheVerdictAboveEverything", async () => {
    renderOverview();

    expect(await screen.findByRole("heading", { level: 1, name: "All 14 are healthy." })).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Everything" })).toBeVisible();
    expect(vi.mocked(api.overviewHeadline).mock.calls.at(-1)?.[0]).toEqual({
      environment: null,
      since: null,
      view: "simple",
    });
  });

  it("OverviewScreen_LookedBefore_AsksForWhatChangedSinceThen", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.overviewSeen).mockResolvedValue({ seenAt: "2026-05-11T18:40:00Z" });
    renderOverview();

    await vi.waitFor(() =>
      expect(vi.mocked(api.overviewHeadline).mock.calls.at(-1)?.[0]).toEqual({
        environment: null,
        since: "2026-05-11T18:40:00Z",
        view: "advanced",
      }),
    );
  });

  it("OverviewScreen_ComingUp_ComesAfterEverything", async () => {
    vi.mocked(api.overviewHeadline).mockResolvedValue(
      quietHeadline({
        comingUp: [
          {
            kind: "disk",
            thingKind: "host",
            name: "sql-prod-01",
            environment: null,
            checkId: null,
            title: "Disk D: on sql-prod-01",
            detail: "full in about 6 days at this pace",
            days: 6,
          },
        ],
      }),
    );
    renderOverview();

    const coming = await screen.findByRole("region", { name: /Coming up/ });
    const everything = screen.getByRole("heading", { level: 2, name: "Everything" });
    expect(everything.compareDocumentPosition(coming) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("OverviewScreen_StayedHalfAMinute_MarksTheLook", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    try {
      renderOverview();
      await screen.findByRole("heading", { level: 1, name: "All 14 are healthy." });
      expect(api.markOverviewSeen).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(31_000);
      });

      expect(api.markOverviewSeen).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("OverviewScreen_Advanced_OffersVeyraItselfAsOneRow", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.overviewLayout).mockResolvedValue(overviewLayout(veyraBoardOf()));
    const user = userEvent.setup();
    renderOverview();

    await user.click(await screen.findByRole("button", { name: /Veyra itself/ }));

    expect(await screen.findByRole("region", { name: "Data flow" })).toBeInTheDocument();
  });
});

/** Veyra's own Advanced board, without the plumbing tiles the other tests read. */
function veyraBoardOf() {
  return everyTileBoard.filter((tile) => tile.tile === "databases");
}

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
    expect(screen.queryByRole("region", { name: "Services" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Infrastructure" })).not.toBeInTheDocument();
    expect(vi.mocked(api.overview).mock.calls.at(-1)?.[4]).not.toContain("applications");
  });

  it("OverviewScreen_ListTiles_TakeTheirRowsFromTheOverviewsOneRead", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    const applications = await screen.findByRole("region", { name: "Services" });
    expect((await within(applications).findAllByRole("row"))[1]).toHaveTextContent("payments-gateway");

    // One read answers the board (ADR 0023, VEY-173): the lists are not read again, and the rows that fit are asked.
    expect(api.resourceServices).not.toHaveBeenCalled();
    expect(api.resourceHosts).not.toHaveBeenCalled();
    const [, , , rows, tiles] = vi.mocked(api.overview).mock.calls.at(-1) ?? [];
    expect(tiles).toEqual(expect.arrayContaining(["applications", "infrastructure"]));
    expect(rows).toMatchObject({ services: expect.any(Number), hosts: expect.any(Number) });
  });
});

describe("OverviewScreen tiles (ADR 0046)", () => {
  it("OverviewScreen_Simple_ShowsVeyrasShortBoardAndReadsOnlyItsTiles", async () => {
    renderOverview();

    expect(await screen.findByRole("region", { name: "What needs you" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Collector health" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Pipeline executions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Customize" })).not.toBeInTheDocument();
    expect(api.overviewLayout).not.toHaveBeenCalled();
    expect(vi.mocked(api.overview).mock.calls.at(-1)?.[4]).toEqual(["needsYou"]);
  });

  it("OverviewScreen_Simple_ListsWhatNeedsYouInsteadOfTheThreeTables (ADR 0082)", async () => {
    const { container } = renderOverview();

    const list = await screen.findByRole("region", { name: "What needs you" });
    // One list across every kind, the inventory tables left to Advanced.
    for (const table of ["Services", "Infrastructure", "SQL Server databases"]) {
      expect(screen.queryByRole("region", { name: table })).not.toBeInTheDocument();
    }
    expect(within(list).getByRole("button", { name: "What What needs you means" })).toBeInTheDocument();
    const rows = within(list).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0]?.textContent)).toEqual([
      "payments-gateway",
      "sql-prod-01",
      "web-03",
    ]);
    expect(rows[0]).toHaveTextContent("Error rate");
    expect(rows[2]).toHaveTextContent("Silent");
    // Simple asks the server for the rows that fit; it filters nothing itself.
    expect(vi.mocked(api.overview).mock.calls.at(-1)?.[3]).toMatchObject({ things: expect.any(Number) });
    expect(inSimple(container).charts).toEqual([]);
  });

  it("OverviewScreen_WhatNeedsYou_EachRowOpensItsThingInTheRange (ADR 0082)", async () => {
    renderOverview("/?range=7d");

    const list = await screen.findByRole("region", { name: "What needs you" });
    const href = (name: string) => within(list).getByRole("link", { name }).getAttribute("href");

    expect(href("payments-gateway")).toBe("/services/payments-gateway?environment=production&range=7d");
    expect(href("sql-prod-01")).toBe("/databases/microsoft.sql_server/sql-prod-01?range=7d");
    expect(href("web-03")).toBe("/hosts/web-03?range=7d");
    // What is wrong opens the area of the thing's page it lights, with what it means and how to fix it.
    expect(href("Error rate")).toBe("/services/payments-gateway/routes?environment=production&range=7d");
  });

  it("OverviewScreen_WhatNeedsYou_SaysHowManyMoreAreFineAndLeadsToTheirLists (ADR 0082)", async () => {
    renderOverview("/?range=7d");

    const list = await screen.findByRole("region", { name: "What needs you" });

    expect(list).toHaveTextContent("1 more needs you");
    expect(within(list).getByRole("link", { name: /1 more needs you/ })).toHaveAttribute("href", "/inventory?range=7d");
    expect(list).toHaveTextContent("15 more are fine");
    expect(within(list).getByRole("link", { name: "5 services" })).toHaveAttribute("href", "/services?range=7d");
    expect(within(list).getByRole("link", { name: "1 database server" })).toHaveAttribute(
      "href",
      "/databases?range=7d",
    );
    expect(within(list).getByRole("link", { name: "5 hosts and containers" })).toHaveAttribute(
      "href",
      "/hosts?range=7d",
    );
    expect(within(list).getByRole("link", { name: "4 jobs" })).toHaveAttribute("href", "/jobs?range=7d");
    // A kind the person's teams do not open is neither counted nor offered.
    expect(within(list).queryByRole("link", { name: /check/ })).not.toBeInTheDocument();
  });

  it("OverviewScreen_NothingNeedsYou_SaysSoAndHowManyAreFine (ADR 0082)", async () => {
    vi.mocked(api.overview).mockResolvedValue({
      ...overview,
      needsYou: { total: 0, items: [], fine: { ...needsYou.fine, checks: 3 } },
    });
    renderOverview();

    const list = await screen.findByRole("region", { name: "What needs you" });

    expect(list).toHaveTextContent("Nothing needs you.");
    expect(list).toHaveTextContent("All 18 are fine");
    expect(within(list).queryByRole("table")).not.toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "3 uptime checks" })).toHaveAttribute("href", "/uptime");
  });

  it("OverviewScreen_Advanced_KeepsTheThreeTablesAndNoNeedsYouList (ADR 0082)", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderOverview();

    expect(await screen.findByRole("region", { name: "Services" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Infrastructure" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "SQL Server databases" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "What needs you" })).not.toBeInTheDocument();
    expect(vi.mocked(api.overview).mock.calls.at(-1)?.[4]).not.toContain("needsYou");
  });

  it("OverviewScreen_FirstLoad_NeverDrawsVeyrasBoardBeforeThePersons (VEY-171)", async () => {
    localStorage.setItem("veyra.view", "advanced");
    let answer: (layout: ReturnType<typeof overviewLayout>) => void = () => {};
    vi.mocked(api.overviewLayout).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { container } = renderOverview();

    // Until the person's board is known, no board is drawn and nothing is read for one.
    expect(screen.getByText("Opening the overview…")).toBeInTheDocument();
    expect(container.querySelector(".ov-board")).toBeNull();
    expect(api.overview).not.toHaveBeenCalled();

    await act(async () => answer(overviewLayout([{ tile: "pipelines", size: "small" }], "own")));

    expect(await screen.findByRole("region", { name: "Pipeline executions" })).toBeInTheDocument();
    expect(vi.mocked(api.overview).mock.calls.map((call) => call[4])).toEqual([["pipelines"]]);
  });

  it("OverviewScreen_LaterLoad_DrawsTheRememberedBoardAtOnce (VEY-171)", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const own = overviewLayout([{ tile: "pipelines", size: "small" }], "own");
    vi.mocked(api.overviewLayout).mockResolvedValue(own);
    const first = renderOverview();
    expect(await screen.findByRole("region", { name: "Pipeline executions" })).toBeInTheDocument();
    first.unmount();
    vi.mocked(api.overview).mockClear();
    vi.mocked(api.overviewLayout).mockReturnValue(new Promise(() => {}));

    renderOverview();

    // The board kept from the last visit reads at once, without waiting for the server's copy.
    expect(await screen.findByRole("region", { name: "Pipeline executions" })).toBeInTheDocument();
    expect(vi.mocked(api.overview).mock.calls.map((call) => call[4])).toEqual([["pipelines"]]);
  });

  it("OverviewScreen_FirstReads_ShowTheBoardOnlyOnceTheyAnswer (VEY-171)", async () => {
    let answer: (value: typeof overview) => void = () => {};
    vi.mocked(api.overview).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { container } = renderOverview();

    // The board is laid out out of sight, so nothing moves when its parts arrive one by one.
    await vi.waitFor(() => expect(container.querySelector(".ov-board")).not.toBeNull());
    const board = container.querySelector(".ov-board");
    expect(board).toHaveAttribute("data-waiting", "true");
    expect(board).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Reading the overview…")).toBeInTheDocument();

    await act(async () => answer(overview));

    await vi.waitFor(() => expect(board).not.toHaveAttribute("data-waiting"));
    expect(board).not.toHaveAttribute("aria-hidden");
    expect(screen.queryByText("Reading the overview…")).toBeNull();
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
    expect(screen.queryByRole("region", { name: "Services" })).not.toBeInTheDocument();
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
      applications: { ...servicesList, items: [], total: 0 },
      infrastructure: { ...hostsList, items: [], total: 0 },
    });
    const { container } = renderOverview();

    await screen.findByText("1.24M");
    const empty = (name: string) =>
      screen.getByRole("region", { name }).closest("[data-panel]")?.querySelector("[data-panel-empty]") ?? null;

    for (const name of [
      "Request activity",
      "Telemetry ingestion",
      "Services",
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
