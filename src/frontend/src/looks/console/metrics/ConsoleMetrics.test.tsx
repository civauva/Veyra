import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import { durationChart, names, overviewWithDatabase } from "../../../metrics/testMetrics";
import type { MetricScope } from "../../../metrics/useMetricExplorer";
import { inSimple } from "../../../test/simpleView";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { ConsoleMetrics } from "./ConsoleMetrics";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      metricsOverview: vi.fn(),
      metricNames: vi.fn(),
      metricChart: vi.fn(),
      resourceHosts: vi.fn(),
      resourceServices: vi.fn(),
      resourceDatabases: vi.fn(),
      thingCounts: vi.fn(),
    },
  };
});

/** Shows the address, so a test can check what the screen keeps in it. */
function Address() {
  const location = useLocation();

  return <output aria-label="Address">{location.search}</output>;
}

function renderAt(path: string, scope: MetricScope | null = null) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/metrics"
          element={
            <>
              <ConsoleMetrics embedded={scope !== null} scope={scope} />
              <Address />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const explorer = "/metrics?tab=all&metric=http.server.request.duration&show=p95&split=service.name";

beforeEach(() => {
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.metricsOverview).mockResolvedValue(overviewWithDatabase);
  vi.mocked(api.metricNames).mockResolvedValue(names);
  vi.mocked(api.metricChart).mockResolvedValue(durationChart);
  vi.mocked(api.thingCounts).mockResolvedValue({
    services: 7,
    databases: 1,
    hosts: 4,
    containers: 2,
    jobs: 0,
    checks: null,
  });
  vi.mocked(api.resourceHosts).mockResolvedValue({
    header: {
      known: 1,
      online: 0,
      containers: 0,
      cpuAverage: null,
      cpuBusiest: null,
      memoryAverage: null,
      memoryFullest: null,
      disksFilling: 0,
      disksFillingFirst: null,
    },
    items: [
      {
        name: "branch-01",
        kind: "host",
        os: "Linux",
        parent: null,
        health: "Ok",
        silent: true,
        cpuRatio: null,
        memoryRatio: null,
        fullestDiskRatio: 0.4,
        runs: [],
        runsCount: 0,
        lastSeenAt: "2026-11-26T08:54:00Z",
      },
    ],
    total: 1,
    next: null,
  });
  vi.mocked(api.resourceServices).mockResolvedValue({
    header: {
      total: 0,
      healthy: 0,
      critical: 0,
      warning: 0,
      silent: 0,
      requests: null,
      requestsChange: null,
      errorRatio: null,
      errorRatioChange: null,
      p95Seconds: null,
      p95Change: null,
      instances: 0,
      hosts: 0,
    },
    items: [],
    total: 0,
    next: null,
  });
  vi.mocked(api.resourceDatabases).mockResolvedValue({
    // The Simple table reads only the rows; the header's figures belong to the Databases list, not tested here.
    header: {} as never,
    items: [
      {
        engine: "sqlserver",
        server: "sql-01",
        version: null,
        health: "Critical",
        silent: false,
        databases: 4,
        sizeBytes: null,
        growthBytesPerDay: null,
        lastFullBackupAgeSeconds: null,
        lateBackups: 1,
        blockingChains: 2,
        cpuRatio: 0.5,
      },
    ],
    total: 1,
    next: null,
  });
});

describe("ConsoleMetrics in Simple (VEY-242)", () => {
  beforeEach(() => {
    localStorage.setItem("veyra.view", "simple");
  });

  it("ConsoleMetrics_Simple_AsksForTheHostsAndServicesThatNeedYou", async () => {
    const { container } = renderAt("/metrics");

    const hosts = await screen.findByRole("region", { name: "Hosts that need you" });
    expect(await within(hosts).findByText(/^3 more are fine/)).toBeVisible();
    expect(within(hosts).getByRole("link", { name: "branch-01" })).toHaveAttribute("href", "/hosts/branch-01");
    const services = screen.getByRole("region", { name: "Services that need you" });
    expect(await within(services).findByText(/^7 more are fine/)).toBeVisible();
    expect(within(services).getByText("Nothing needs you.")).toBeVisible();
    expect(vi.mocked(api.resourceHosts).mock.calls[0]?.[0].filters).toEqual({
      health: "critical,warning,silent",
      kind: "host",
    });
    expect(vi.mocked(api.resourceServices).mock.calls[0]?.[0].filters).toEqual({ health: "critical,warning,silent" });
    expect(inSimple(container).figures.length).toBeLessThanOrEqual(4);
  });

  it("ConsoleMetrics_Simple_ListsTheDatabaseServersThatNeedYouAndLeavesTheFullTablesToAdvanced", async () => {
    renderAt("/metrics");

    const databases = await screen.findByRole("region", { name: "Database servers that need you" });
    expect(await within(databases).findByRole("link", { name: "sql-01" })).toBeVisible();
    expect(vi.mocked(api.resourceDatabases).mock.calls[0]?.[0].filters).toEqual({ health: "critical,warning,silent" });
    expect(screen.queryByRole("region", { name: "Database servers" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Containers" })).not.toBeInTheDocument();
    // Simple draws no containers table, so its figure opens their own list.
    expect(screen.getByRole("link", { name: "Containers" })).toHaveAttribute("href", "/containers");
  });

  it("ConsoleMetrics_Advanced_ShowsEveryHostAndServiceFromTheOverview", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/metrics");

    expect(await screen.findByRole("region", { name: "Hosts" })).toHaveTextContent("web-01");
    expect(api.resourceHosts).not.toHaveBeenCalled();
    expect(api.resourceServices).not.toHaveBeenCalled();
    expect(screen.queryByText(/more are fine/)).not.toBeInTheDocument();
  });
});

describe("ConsoleMetrics", () => {
  it("ConsoleMetrics_Overview_ShowsTheServersFiguresAndEachKindOfBlock", async () => {
    renderAt("/metrics");

    const figures = await screen.findByRole("region", { name: "Figures" });
    expect(within(figures).getByText("Hosts")).toBeVisible();
    expect(screen.getByRole("region", { name: "Hosts" })).toHaveTextContent("web-01");
    expect(screen.getByRole("region", { name: "Services" })).toHaveTextContent("payments-gateway");
    expect(screen.getByRole("region", { name: "Database servers" })).toHaveTextContent("sql-prod-01");
    expect(screen.getByRole("region", { name: "Containers" })).toHaveTextContent("redis");
  });

  it("ConsoleMetrics_OverviewSearch_IsSentToTheServer", async () => {
    const user = userEvent.setup();
    renderAt("/metrics");

    await user.type(await screen.findByRole("searchbox", { name: "Find a host or service" }), "web");

    await waitFor(() =>
      expect(api.metricsOverview).toHaveBeenLastCalledWith(
        "24h",
        { search: "web", environment: null },
        expect.anything(),
      ),
    );
  });

  it("ConsoleMetrics_ExploreScope_SendsTheExactServiceHostAndEnvironmentToTheOverview", async () => {
    renderAt("/metrics", { service: "orders", host: "web-01", environment: "staging" });

    await waitFor(() =>
      expect(api.metricsOverview).toHaveBeenLastCalledWith(
        "24h",
        { search: "", environment: "staging", service: "orders", host: "web-01" },
        expect.anything(),
      ),
    );
  });

  it("ConsoleMetrics_ExploreScope_SendsTheEnvironmentToTheNamesAndTheChart", async () => {
    renderAt(explorer, { service: null, host: null, environment: "staging" });

    await waitFor(() =>
      expect(api.metricChart).toHaveBeenLastCalledWith(
        expect.objectContaining({ environment: "staging" }),
        expect.anything(),
      ),
    );
    expect(api.metricNames).toHaveBeenLastCalledWith("", "24h", "staging", expect.anything());
  });

  it("ConsoleMetrics_Explorer_ShowsTheChartAndEachLinesFiguresFromTheServer", async () => {
    renderAt(explorer);

    const series = await screen.findByRole("table", { name: "Series" });
    const row = within(series).getByRole("row", { name: /checkout-web/ });

    expect(within(row).getByText("742 ms")).toBeVisible();
    expect(within(row).getByText("512 ms")).toBeVisible();
    expect(within(row).getByText("1.2 s")).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "service.name" })).toBeVisible();
  });

  it("ConsoleMetrics_ServiceAndHostChosen_AreSentToTheChartRead", async () => {
    const user = userEvent.setup();
    renderAt(explorer);

    const service = await screen.findByRole("combobox", { name: "Service" });
    await user.type(service, "checkout-web{Enter}");
    await user.type(screen.getByRole("combobox", { name: "Host" }), "web-01{Enter}");

    await waitFor(() =>
      expect(api.metricChart).toHaveBeenLastCalledWith(
        expect.objectContaining({ service: "checkout-web", host: "web-01" }),
        expect.anything(),
      ),
    );
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("service=checkout-web");
  });

  it("ConsoleMetrics_NextChartLoading_KeepsTheChoicesAndWhatIsTypedInThem", async () => {
    const user = userEvent.setup();
    renderAt(explorer);
    const service = await screen.findByRole("combobox", { name: "Service" });
    const host = screen.getByRole("combobox", { name: "Host" });
    let answer: (chart: typeof durationChart) => void = () => {};
    vi.mocked(api.metricChart).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));

    await user.type(service, "checkout-web{Enter}");
    await user.type(host, "web");

    // While the next chart is read, the same boxes stay, with the last chart dimmed behind them.
    expect(screen.getByRole("combobox", { name: "Host" })).toBe(host);
    expect(host).toHaveValue("web");
    expect(screen.getByRole("table", { name: "Series" })).toBeVisible();
    expect(host.closest("[aria-busy]")).toHaveAttribute("aria-busy", "true");

    answer(durationChart);
    await waitFor(() => expect(host.closest("[aria-busy]")).toHaveAttribute("aria-busy", "false"));
    expect(screen.getByRole("combobox", { name: "Host" })).toHaveValue("web");
  });

  it("ConsoleMetrics_ShowPicked_KeepsItInTheAddress", async () => {
    const user = userEvent.setup();
    renderAt(explorer);

    await user.click(await screen.findByRole("button", { name: "p99" }));

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("show=p99");
  });

  it("ConsoleMetrics_Chart_AMomentZoomsToItsStepAndALegendEntryShowsOnlyItsService", async () => {
    const user = userEvent.setup();
    const { container } = renderAt(`${explorer}&range=24h`);

    const chart = await screen.findByRole("application", { name: /^http.server.request.duration p95: use the arrow/ });
    expectNoDeadMarks(container);

    // A legend entry shows only its line: the chart kept to that service, with the rest of the view (ADR 0058).
    const entry = screen.getByRole("link", { name: /^checkout-web .*Click to show only it$/ });
    const href = entry.getAttribute("href") ?? "";
    const kept = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    expect(href.startsWith("/metrics?")).toBe(true);
    expect(kept.get("service")).toBe("checkout-web");
    expect(kept.get("split")).toBeNull();
    expect(kept.get("metric")).toBe("http.server.request.duration");
    expect(kept.get("range")).toBe("24h");

    // A moment zooms to its step, keeping the metric and what it shows.
    chart.focus();
    await user.keyboard("{Home}");
    expect(within(chart).getByRole("status")).toHaveTextContent("Click to zoom to this step");
    await user.keyboard("{Enter}");
    const address = new URLSearchParams(screen.getByRole("status", { name: "Address" }).textContent ?? "");
    expect(address.get("from")).toBe(durationChart.lines[0]?.points[0]?.at);
    expect(address.get("range")).toBeNull();
    expect(address.get("metric")).toBe("http.server.request.duration");
    expect(address.get("split")).toBe("service.name");
  });

  it("ConsoleMetrics_SplitTheReadCannotKeepTo_LeavesTheLegendPlain", async () => {
    vi.mocked(api.metricChart).mockResolvedValue({ ...durationChart, split: "http.route" });
    renderAt(explorer.replace("service.name", "http.route"));

    await screen.findByRole("application", { name: /^http.server.request.duration p95/ });
    expect(screen.queryByRole("link", { name: /Click to show only it$/ })).not.toBeInTheDocument();
  });
});
