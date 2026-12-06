import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { AlertListItem } from "../api/types";
import { App } from "../app/App";
import { expectNoDeadMarks } from "../ui/instruments";
import { SessionProvider } from "../session/SessionProvider";
import { focusOf, shopTopology } from "../topology/testTopology";
import {
  durationChart,
  hostMetrics,
  names,
  overview,
  overviewOf,
  overviewWithDatabase,
  serviceMetrics,
} from "./testMetrics";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      alertIgnores: vi.fn(),
      // A thing's page reads its summary for the strip; these tests look at its areas, so it reads none.
      thingSummary: vi.fn(() => new Promise(() => undefined)),
      thingCounts: vi.fn(() =>
        Promise.resolve({ services: 0, databases: 0, hosts: 0, containers: 0, jobs: 0, checks: 0 }),
      ),
      thingStates: vi.fn(() => Promise.resolve([])),
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      metricsOverview: vi.fn(),
      hostMetrics: vi.fn(),
      serviceMetrics: vi.fn(),
      topology: vi.fn(),
      traceRoutes: vi.fn(),
      nPlusOneFindings: vi.fn(),
      metricNames: vi.fn(),
      metricChart: vi.fn(),
      searchLogs: vi.fn(),
      alerts: vi.fn(),
      summarizeLogs: vi.fn(),
    },
  };
});

const viewer = {
  id: "1",
  email: "viewer@example.com",
  displayName: "Dana Kim",
  role: "Viewer" as const,
  timeZone: null,
  look: { chosen: null, default: "forecast", mayChoose: true },
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>,
  );
}

/**
 * Opens an area of a thing's page from its strip (ADR 0058).
 *
 * @param user - The user events.
 * @param name - The area's name.
 */
async function openArea(user: ReturnType<typeof userEvent.setup>, name: string) {
  const strip = await screen.findByRole("navigation", { name: "Areas" });

  await user.click(within(strip).getByRole("link", { name: new RegExp(`^${name}`) }));
}

/** An open disk alert on web-01, as the alerts API lists it. */
const diskAlert: AlertListItem = {
  id: "0193a2b4-0000-7000-8000-000000000042",
  rule: "disk-filling",
  pageArea: "resources",
  environment: "production",
  block: { kind: "host", name: "web-01", part: "/", id: "host:production/web-01" },
  severity: "Caution",
  worst: "Caution",
  value: 9,
  peak: 9,
  peakAt: null,
  threshold: 14,
  windowSeconds: 86400,
  openedAt: "2026-11-10T06:00:00Z",
  updatedAt: "2026-11-10T07:00:00Z",
  resolvedAt: null,
  area: null,
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.alerts).mockResolvedValue({ items: [], next: null });
  vi.mocked(api.alertIgnores).mockResolvedValue([]);
  vi.mocked(api.currentSession).mockResolvedValue(viewer);
  vi.mocked(api.metricsOverview).mockResolvedValue(overview);
  vi.mocked(api.topology).mockImplementation((params) =>
    Promise.resolve(focusOf(shopTopology, params.get("focus") ?? "")),
  );
  vi.mocked(api.hostMetrics).mockResolvedValue(hostMetrics);
  vi.mocked(api.serviceMetrics).mockResolvedValue(serviceMetrics);
  // What the service's requests called, from its traces (VEY-99): nothing yet.
  vi.mocked(api.traceRoutes).mockResolvedValue({ requests: 0, maxRequests: 2000, routes: [] });
  vi.mocked(api.nPlusOneFindings).mockResolvedValue({ kept: true, findings: [] });
  vi.mocked(api.metricNames).mockResolvedValue(names);
  vi.mocked(api.metricChart).mockResolvedValue(durationChart);
});

describe("MetricsScreen", () => {
  it("shows the usage and a card per host and service", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/explore/metrics");

    const hosts = await screen.findByRole("region", { name: "Hosts" });
    expect(within(hosts).getAllByRole("article")).toHaveLength(3);
    const web = within(hosts).getByRole("article", { name: "web-01" });
    expect(web).toHaveClass("hot");
    expect(web).toHaveTextContent("42%CPU");
    expect(web).toHaveTextContent("Disk / full in about 23 days");
    const payments = within(screen.getByRole("region", { name: "Services" })).getByRole("article", {
      name: "payments-gateway",
    });
    expect(payments).toHaveTextContent("Requests118/s");
    expect(payments).toHaveTextContent("p95340 ms");
    expect(payments).toHaveTextContent("5xx2.1%");
    expect(screen.getByText("1,284")).toBeVisible();
    expect(api.metricsOverview).toHaveBeenCalledWith("24h", { search: "", environment: null }, expect.any(AbortSignal));
  });

  it("shows the counts the server makes over the cards", async () => {
    vi.mocked(api.metricsOverview).mockResolvedValue({
      ...overview,
      summary: { ...overview.summary, hosts: 12, fillingDisks: 2, restarting: 4 },
    });

    renderAt("/explore/metrics");

    const hostsFigure = (await screen.findByText("Hosts", { selector: "dt span" })).closest("dt")?.nextSibling;
    expect(hostsFigure).toHaveTextContent("12 2 disks filling");
    expect(screen.getByText("4 restarting")).toBeVisible();
  });

  it("asks the server for the cards the search keeps and lists what it answers", async () => {
    const user = userEvent.setup();
    const webHosts = overview.hosts.filter((host) => host.name.startsWith("web-0"));
    vi.mocked(api.metricsOverview).mockImplementation((_range, choices) =>
      Promise.resolve(
        choices.search === "web-0"
          ? overviewOf({ hosts: webHosts, services: [], databases: [], containers: [] })
          : overview,
      ),
    );
    renderAt("/explore/metrics?range=7d");

    await user.type(await screen.findByRole("searchbox", { name: "Find a host or service" }), "web-0");

    expect(api.metricsOverview).toHaveBeenLastCalledWith(
      "7d",
      { search: "web-0", environment: null },
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(webHosts.length));
    expect(screen.queryByRole("region", { name: "Services" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "7d" })).toHaveAttribute("aria-pressed", "true");
  });

  it("leads from a host card to the host's page", async () => {
    const user = userEvent.setup();
    renderAt("/explore/metrics");

    await user.click(await screen.findByRole("link", { name: /^web-01/ }));

    expect(await screen.findByRole("heading", { level: 1, name: "web-01" })).toBeVisible();
    expect(api.hostMetrics).toHaveBeenCalledWith("web-01", "24h", expect.any(AbortSignal), true);
    // Healthy, the header says so; nothing needs you, so no panel lists alerts (VEY-201).
    expect(await screen.findByText("Healthy")).toBeVisible();
    expect(screen.queryByRole("region", { name: /needs? you/ })).not.toBeInTheDocument();

    // Its disks, CPU, and memory are its Resources (ADR 0058).
    await openArea(user, "Resources");
    const disks = await screen.findByRole("region", { name: "Disks" });
    expect(within(disks).getAllByRole("listitem")).toHaveLength(3);
    expect(within(disks).getByRole("link", { name: /^\/: 81%/ })).toBeInTheDocument();
    expect(disks).toHaveTextContent("full in about 23 days");
    expect(screen.getByRole("img", { name: /^CPU and memory: CPU 4\d%/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Network" })).not.toBeInTheDocument();
    expect(screen.getByText(/in the Advanced view/)).toBeVisible();
  });

  it("puts the way back, the range, and the view toggle in the bar above a host", async () => {
    const user = userEvent.setup();
    renderAt("/hosts/web-01?range=7d");

    expect(await screen.findByRole("heading", { level: 1, name: "web-01" })).toBeVisible();
    const trail = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(trail).getByRole("link", { name: "Metrics" })).toHaveAttribute("href", "/explore/metrics?range=7d");
    expect(within(trail).getByRole("link", { name: "Hosts" })).toHaveAttribute(
      "href",
      "/explore/metrics?range=7d#metrics-hosts",
    );
    expect(within(trail).getByText("web-01")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: "← Metrics" })).not.toBeInTheDocument();

    const bar = trail.parentElement as HTMLElement;
    expect(within(bar).getByRole("group", { name: "View" })).toBeInTheDocument();
    await user.click(within(bar).getByRole("button", { name: "7d" }));
    expect(api.hostMetrics).toHaveBeenLastCalledWith("web-01", "7d", expect.any(AbortSignal), true);
  });

  it("scrolls to the group a trail leads back to", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;

    vi.mocked(api.metricsOverview).mockResolvedValue(overviewWithDatabase);

    try {
      renderAt("/metrics#metrics-databases");

      await screen.findByRole("heading", { name: "Database servers" });
      await vi.waitFor(() => expect(scrolled).toHaveBeenCalled());
      expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById("metrics-databases"));
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("puts the range and the view toggle in the bar above the overview", async () => {
    renderAt("/explore/metrics");

    const trail = await screen.findByRole("navigation", { name: "Where you are" });
    expect(within(trail).getByText("Metrics")).toHaveAttribute("aria-current", "page");
    const bar = trail.parentElement as HTMLElement;
    expect(within(bar).getByRole("group", { name: "Time range" })).toBeInTheDocument();
    expect(within(bar).getByRole("group", { name: "View" })).toBeInTheDocument();
  });

  it("shows every host panel in the Advanced view, with the fundamentals", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/hosts/web-01/resources");

    expect(await screen.findByRole("region", { name: "Network" })).toBeVisible();
    expect(screen.getByRole("img", { name: /^CPU in use: total 4\d%/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Disks" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Now" })).not.toBeInTheDocument();
  });

  it("opens a host on its Now, with the rings and its state, and its areas in the address", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/hosts/web-01?range=7d");

    expect(await screen.findByRole("region", { name: "Now" })).toBeVisible();
    expect(await screen.findByText("Healthy")).toBeVisible();
    const strip = screen.getByRole("navigation", { name: "Areas" });
    expect(within(strip).getByRole("link", { name: "Now" })).toHaveAttribute("aria-current", "page");
    expect(within(strip).getByRole("link", { name: "Containers" })).toHaveAttribute(
      "href",
      "/hosts/web-01/containers?range=7d",
    );
  });

  it("lists the host's recent errors from its own logs, with a way to all of them", async () => {
    vi.mocked(api.searchLogs).mockResolvedValue({
      items: [
        {
          id: 7,
          timestamp: "2026-11-10T06:58:00Z",
          observedTimestamp: "2026-11-10T06:58:01Z",
          severity: "Error",
          severityText: "ERROR",
          body: "The Veyra agent service terminated unexpectedly.",
          serviceName: "web-01",
          environment: "production",
          traceId: null,
          spanId: null,
          attributes: { "windows.event.id": "7034" },
          resourceAttributes: { "host.name": "web-01" },
        },
      ],
      nextCursor: null,
    });
    renderAt("/hosts/web-01");

    const issues = await screen.findByRole("region", { name: "Recent errors" });
    expect(issues).toHaveTextContent("The Veyra agent service terminated unexpectedly.");
    expect(within(issues).getByRole("link", { name: /All of the last day/ })).toHaveAttribute(
      "href",
      expect.stringContaining("q=service%3Aweb-01+AND+level%3E%3Derror"),
    );
    const [params] = vi.mocked(api.searchLogs).mock.lastCall ?? [new URLSearchParams()];
    expect([params.get("service"), params.get("severity")]).toEqual(["web-01", "Error"]);
  });

  it("says what the open alert of a host is, with a way to it", async () => {
    vi.mocked(api.alerts).mockResolvedValue({ items: [diskAlert], next: null });

    renderAt("/hosts/web-01");

    // What needs you lists it under the header, with the way to what it means and how to fix it (VEY-201).
    const needs = await screen.findByRole("region", { name: "1 needs you" });
    expect(needs).toHaveTextContent(/Disk \//);
    expect(within(needs).getByRole("link", { name: /What it means and how to fix it/ })).toHaveAttribute(
      "href",
      `/alerts/${diskAlert.id}`,
    );
  });

  it("lists the containers with a count, each leading to its page", async () => {
    renderAt("/explore/metrics");

    const containers = await screen.findByRole("region", { name: "Containers" });
    expect(within(containers).getAllByRole("article")).toHaveLength(3);
    const worker = within(containers).getByRole("article", { name: "shop-worker" });
    expect(worker).toHaveClass("hot");
    expect(worker).toHaveTextContent("CPU148%");
    expect(worker).toHaveTextContent("Memory93%");
    expect(worker).toHaveTextContent("Restarts3");
    expect(within(worker).getByRole("link")).toHaveAttribute("href", "/containers/web-01/shop-worker?range=24h");
    expect(within(containers).getByRole("article", { name: "redis" })).not.toHaveClass("hot");
    expect(screen.getByText("Containers", { selector: "dt span" }).closest("dt")?.nextSibling).toHaveTextContent(
      "3 1 restarting",
    );
  });

  it("shows the containers of a host with memory of their limit, restarts, uptime, and logs", async () => {
    renderAt("/hosts/web-01/containers");

    const containers = await screen.findByRole("region", { name: "Containers" });
    const rows = within(containers).getAllByRole("row");
    expect(rows).toHaveLength(3);
    const worker = within(containers).getByRole("row", { name: /shop-worker/ });
    expect(worker).toHaveAttribute("id", "container-shop-worker");
    expect(worker).toHaveTextContent("ghcr.io/example/shop-worker:1.4.2");
    expect(worker).toHaveTextContent("148%");
    expect(within(worker).getByRole("meter", { name: "shop-worker memory of its limit" })).toHaveAttribute(
      "aria-valuenow",
      "93",
    );
    expect(worker).toHaveTextContent("476 MB of 512 MB");
    expect(worker).toHaveTextContent("3 in the last 24 hours");
    expect(worker).toHaveTextContent("7 in all");
    expect(worker).toHaveTextContent("4 min");
    expect(within(worker).getByRole("link", { name: "Logs of shop-worker" })).toHaveAttribute(
      "href",
      "/explore/logs?q=service%3Ashop-worker",
    );
    expect(within(containers).getByRole("row", { name: /shop-api/ })).toHaveTextContent("3 d 4 h");
  });

  it("keeps a container reached by its link in view while the screen around it still changes", async () => {
    // The app's frame never scrolls or grows; the screen scrolls inside it. So what moves the row is the content
    // changing as the panels above it load, not the page's size.
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;

    try {
      renderAt("/hosts/web-01/containers#container-shop-worker");
      const worker = await screen.findByRole("row", { name: /shop-worker/ });
      scrolled.mockClear();

      document.querySelector("main")?.prepend(document.createElement("div"));
      await vi.waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: "center" }));
      expect(scrolled.mock.contexts.at(-1)).toBe(worker);
    } finally {
      // jsdom has no scrollIntoView of its own.
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("marks a container with an open alert and leads to it", async () => {
    vi.mocked(api.alerts).mockResolvedValue({
      items: [
        {
          ...diskAlert,
          id: "0193a2b4-0000-7000-8000-000000000077",
          rule: "container-memory",
          block: { kind: "container", name: "shop-worker", part: "web-01", id: "container:production/shop-worker" },
          severity: "Caution",
          value: 0.93,
          threshold: 0.9,
        },
      ],
      next: null,
    });

    renderAt("/hosts/web-01/containers");

    const containers = await screen.findByRole("region", { name: "Containers" });
    const alert = await within(containers).findByRole("link", { name: /uses 93% of its memory limit/ });
    expect(alert).toHaveAttribute("href", "/alerts/0193a2b4-0000-7000-8000-000000000077");
    expect(within(containers).getByRole("row", { name: /shop-worker/ })).toHaveClass("caution");
  });

  it("shows a service's three figures and slowest routes in the Simple view", async () => {
    renderAt("/services/payments-gateway?environment=production");

    const slowest = await screen.findByRole("region", { name: "Slowest routes" });
    // The server's slowest routes, in its order, including one too quiet to be among the busiest (VEY-68).
    const rows = within(slowest).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent("GET /reports");
    expect(rows[2]).toHaveTextContent("POST /checkout/confirm");
    expect(screen.getByText("Latency p95")).toBeVisible();
    expect(screen.queryByText("Memory")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Latency" })).not.toBeInTheDocument();

    // The figures are the database page's cards (VEY-201): each a whole-card link with its line over the range.
    const now = screen.getByRole("region", { name: "Key figures" });
    expect(now.querySelectorAll(".database-tile .sparkline")).toHaveLength(3);
    expect(within(now).getByRole("link", { name: /^5xx answers: 2.1%./ })).toBeInTheDocument();

    // Simple's Routes lists the busiest first and takes no order, so the 5xx figure asks for none.
    const figures = within(now).getAllByRole("link");
    expect(figures.map((figure) => figure.getAttribute("href"))).toEqual([
      "/services/payments-gateway/routes?environment=production&sort=requests.desc",
      "/services/payments-gateway/routes?environment=production",
      "/services/payments-gateway/routes?environment=production",
    ]);
  });

  it("keeps Simple's routes to the server's short list, without the calls and the findings (ADR 0058)", async () => {
    renderAt("/services/payments-gateway/routes?environment=production");

    expect(await screen.findByRole("region", { name: "Routes" })).toBeVisible();
    expect(api.serviceMetrics).toHaveBeenCalledWith(
      "payments-gateway",
      "production",
      "24h",
      expect.any(AbortSignal),
      true,
    );
    expect(screen.queryByRole("region", { name: "Where requests spend their time" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "N+1 findings" })).not.toBeInTheDocument();
  });

  it("shows a service with its routes and a link into its logs", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/services/payments-gateway?environment=production");

    expect(await screen.findByRole("heading", { level: 1, name: "payments-gateway" })).toBeVisible();
    expect(api.serviceMetrics).toHaveBeenCalledWith(
      "payments-gateway",
      "production",
      "24h",
      expect.any(AbortSignal),
      false,
    );
    const trail = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(trail).getByRole("link", { name: "Metrics" })).toHaveAttribute("href", "/explore/metrics?range=24h");
    expect(within(trail).getByText("payments-gateway")).toHaveAttribute("aria-current", "page");
    expect(within(trail.parentElement as HTMLElement).getByRole("group", { name: "Time range" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open logs" })).toHaveAttribute(
      "href",
      "/explore/logs?q=service%3Apayments-gateway",
    );

    // Its routes are an area of their own (ADR 0058); the trail leads back to the service's Now.
    await openArea(user, "Routes");
    const routes = await screen.findByRole("region", { name: "Routes" });
    const routesTrail = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(routesTrail).getByRole("link", { name: "payments-gateway" })).toHaveAttribute(
      "href",
      "/services/payments-gateway?environment=production",
    );
    expect(within(routesTrail).getByText("Routes")).toHaveAttribute("aria-current", "page");
    const rows = within(routes).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("POST /checkout/confirm58 /s520 ms4.2%");
  });

  it("opens a service's logs in Explore over the range the page shows", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/services/payments-gateway?environment=production&range=6h");

    expect(await screen.findByRole("link", { name: "Open logs" })).toHaveAttribute(
      "href",
      "/explore/logs?q=service%3Apayments-gateway&range=6h",
    );
  });

  it("offers the six ranges of the shared time and none pressed for a window of the address", async () => {
    const window = new URLSearchParams({ from: "2026-11-25T09:00:00.000Z", to: "2026-11-26T09:00:00.000Z" });
    renderAt(`/explore/metrics?${window.toString()}`);

    expect(await screen.findByText(/lines are from 25 Nov 09:00 to 26 Nov 09:00./)).toBeVisible();
    expect(api.metricsOverview).toHaveBeenCalledWith(
      "2026-11-25T09:00:00.000Z~2026-11-26T09:00:00.000Z",
      { search: "", environment: null },
      expect.any(AbortSignal),
    );
    const picker = screen.getByRole("group", { name: "Time range" });
    const presets = within(picker).getAllByRole("button");
    expect(presets.map((button) => button.textContent)).toEqual(["15m", "1h", "6h", "24h", "7d", "30d"]);
    expect(presets.filter((button) => button.getAttribute("aria-pressed") === "true")).toHaveLength(0);
    expect(await screen.findByRole("link", { name: /^web-01/ })).toHaveAttribute(
      "href",
      `/hosts/web-01?${window.toString()}`,
    );
  });

  it("carries a window of the address into a host's trail, and a preset picked replaces it", async () => {
    const user = userEvent.setup();
    const window = new URLSearchParams({ from: "2026-11-25T09:00:00.000Z", to: "2026-11-26T09:00:00.000Z" });
    renderAt(`/hosts/web-01?${window.toString()}`);

    expect(await screen.findByRole("heading", { level: 1, name: "web-01" })).toBeVisible();
    const trail = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(trail).getByRole("link", { name: "Metrics" })).toHaveAttribute(
      "href",
      `/explore/metrics?${window.toString()}`,
    );

    await user.click(screen.getByRole("button", { name: "30d" }));

    expect(api.hostMetrics).toHaveBeenLastCalledWith("web-01", "30d", expect.any(AbortSignal), true);
    expect(within(trail).getByRole("link", { name: "Metrics" })).toHaveAttribute("href", "/explore/metrics?range=30d");
    expect(screen.getByRole("button", { name: "30d" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "24h" }));

    expect(api.hostMetrics).toHaveBeenLastCalledWith("web-01", "24h", expect.any(AbortSignal), true);
    expect(screen.getByRole("button", { name: "24h" })).toHaveAttribute("aria-pressed", "true");
  });

  it("says so when a host sent nothing in the range", async () => {
    vi.mocked(api.hostMetrics).mockRejectedValue(new ApiError(404, "Not Found"));

    renderAt("/hosts/old-box?range=1h");

    expect(await screen.findByText("old-box sent no host metrics within the last hour.")).toBeVisible();
  });

  it("browses metric names and charts the chosen one split by an attribute", async () => {
    const user = userEvent.setup();
    renderAt("/explore/metrics?tab=all");

    const list = await screen.findByRole("list", { name: "Metric names" });
    await user.click(await within(list).findByRole("button", { name: /http.server.request.duration/ }));

    expect(await screen.findByRole("img", { name: /http.server.request.duration p95: checkout-web/ })).toBeVisible();

    // Every mark leads somewhere: a moment zooms to its step, and a service's legend entry keeps the chart to it.
    const chart = screen.getByRole("application", { name: /^http.server.request.duration p95: use the arrow/ });
    expectNoDeadMarks(chart.parentElement as HTMLElement);
    chart.focus();
    await user.keyboard("{Home}");
    expect(within(chart).getByRole("status")).toHaveTextContent("Click to zoom to this step");
    expect(screen.getByRole("link", { name: /^checkout-web .*Click to show only it$/ })).toHaveAttribute(
      "href",
      expect.stringContaining("service=checkout-web"),
    );

    expect(api.metricChart).toHaveBeenLastCalledWith(
      {
        name: "http.server.request.duration",
        show: null,
        split: null,
        service: null,
        host: null,
        environment: null,
        range: "24h",
      },
      expect.any(AbortSignal),
    );

    await user.click(screen.getByRole("button", { name: "http.route" }));

    expect(api.metricChart).toHaveBeenLastCalledWith(
      {
        name: "http.server.request.duration",
        show: null,
        split: "http.route",
        service: null,
        host: null,
        environment: null,
        range: "24h",
      },
      expect.any(AbortSignal),
    );
  });

  it("keeps the overview to the cards in the Simple view", async () => {
    renderAt("/explore/metrics");

    expect(await screen.findByRole("region", { name: "Hosts" })).toBeVisible();
    expect(screen.queryByText("1,284")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /All metrics/ })).not.toBeInTheDocument();
  });

  it("explains every figure of the overview and each kind of card", async () => {
    const user = userEvent.setup();
    vi.mocked(api.metricsOverview).mockResolvedValue(overviewWithDatabase);
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/explore/metrics");

    await screen.findByRole("region", { name: "Hosts" });

    for (const name of [
      "Hosts",
      "Services",
      "Databases",
      "Containers",
      "Series",
      "Points",
      "Storage",
      "a host card",
      "a database server card",
      "a container card",
      "a service card",
    ]) {
      expect(screen.getByRole("button", { name: `What ${name} means` })).toBeVisible();
    }

    await user.click(screen.getByRole("button", { name: "What Series means" }));

    expect(screen.getByRole("tooltip")).toHaveTextContent(/50,000/);
  });

  it("explains every panel of a host in both views", async () => {
    const user = userEvent.setup();
    vi.mocked(api.searchLogs).mockResolvedValue({
      items: [
        {
          id: 7,
          timestamp: "2026-11-10T06:58:00Z",
          observedTimestamp: "2026-11-10T06:58:01Z",
          severity: "Error",
          severityText: "ERROR",
          body: "The disk is full.",
          serviceName: "web-01",
          environment: "production",
          traceId: null,
          spanId: null,
          attributes: {},
          resourceAttributes: { "host.name": "web-01" },
        },
      ],
      nextCursor: null,
    });
    renderAt("/hosts/web-01");

    await screen.findByRole("region", { name: "Recent errors" });

    for (const name of ["Now", "Recent errors"]) {
      expect(screen.getByRole("button", { name: `What ${name} means` })).toBeVisible();
    }

    await user.click(screen.getByRole("button", { name: "What Now means" }));

    expect(screen.getByRole("tooltip")).toHaveTextContent(/last 5 minutes/);

    await openArea(user, "Resources");
    for (const name of ["CPU and memory", "Disks"]) {
      expect(await screen.findByRole("button", { name: `What ${name} means` })).toBeVisible();
    }

    await openArea(user, "Containers");
    expect(await screen.findByRole("button", { name: "What Containers means" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Advanced" }));
    await openArea(user, "Resources");

    for (const name of ["CPU", "Memory", "Disks", "Network", "Disk I/O"]) {
      expect(await screen.findByRole("button", { name: `What ${name} means` })).toBeVisible();
    }
  });

  it("explains every figure and panel of a service in both views", async () => {
    const user = userEvent.setup();
    renderAt("/services/payments-gateway?environment=production");

    await screen.findByRole("region", { name: "Slowest routes" });

    for (const name of ["Requests", "Latency p95", "5xx answers", "Slowest routes"]) {
      expect(screen.getByRole("button", { name: `What ${name} means` })).toBeVisible();
    }

    await user.click(screen.getByRole("button", { name: "Advanced" }));

    for (const name of ["Requests", "Latency p95", "5xx answers", "CPU", "Memory", "Latency", "the Requests chart"]) {
      expect(await screen.findByRole("button", { name: `What ${name} means` })).toBeVisible();
    }

    await openArea(user, "Routes");
    expect(await screen.findByRole("button", { name: "What Routes means" })).toBeVisible();

    await openArea(user, "Runtime");
    for (const name of ["CPU and memory", "Runtime"]) {
      expect(await screen.findByRole("button", { name: `What ${name} means` })).toBeVisible();
    }

    await openArea(user, "Now");

    await user.click(await screen.findByRole("button", { name: "What 5xx answers means" }));

    expect(screen.getByRole("tooltip")).toHaveTextContent(/5xx/);
  });

  it("shows a service's dependencies in the Advanced view only", async () => {
    const user = userEvent.setup();
    renderAt("/services/orders-api?environment=production");

    await screen.findByRole("region", { name: "Slowest routes" });
    const strip = screen.getByRole("navigation", { name: "Areas" });
    expect(within(strip).getByRole("link", { name: "Dependencies" }).closest("li")).toHaveClass("advanced-only");

    await user.click(screen.getByRole("button", { name: "Advanced" }));
    await openArea(user, "Dependencies");

    const dependencies = await screen.findByRole("region", { name: "Dependencies" });
    expect(await within(dependencies).findByRole("group", { name: "Dependencies of orders-api" })).toBeVisible();
    expect(screen.getByRole("region", { name: "What breaks if orders-api fails" })).toBeVisible();
  });

  it("explains what the chart of the chosen metric shows", async () => {
    const user = userEvent.setup();
    renderAt("/explore/metrics?tab=all&metric=http.server.request.duration");

    await user.click(await screen.findByRole("button", { name: "What http.server.request.duration means" }));

    expect(screen.getByRole("tooltip")).toHaveTextContent(/95th percentile/);
  });

  it("explains how to send metrics when there are none", async () => {
    const none = overviewOf({ hosts: [], services: [], databases: [], containers: [] });
    vi.mocked(api.metricsOverview).mockResolvedValue({ ...none, summary: { ...none.summary, anySent: false } });

    renderAt("/explore/metrics");

    expect(await screen.findByText("No metrics yet")).toBeVisible();
  });

  it("says nothing matches when the server keeps no card of what was sent", async () => {
    vi.mocked(api.metricsOverview).mockResolvedValue(
      overviewOf({ hosts: [], services: [], databases: [], containers: [] }),
    );

    renderAt("/explore/metrics?search=nobody");

    expect(await screen.findByText("No host or service matches “nobody”.")).toBeVisible();
    expect(screen.queryByText("No metrics yet")).not.toBeInTheDocument();
  });
  it("marks a service's empty panels, hides them, and says how many (VEY-160)", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.serviceMetrics).mockResolvedValue({
      ...serviceMetrics,
      latency: [],
      requests: [],
      routes: [],
      slowestRoutes: [],
    });
    renderAt("/services/payments-gateway/routes?environment=production");

    const empty = async (name: string) =>
      (await screen.findByRole("region", { name })).closest("[data-panel]")?.querySelector("[data-panel-empty]");

    for (const name of ["Routes", "Where requests spend their time", "N+1 findings"]) {
      await waitFor(async () => expect(await empty(name), name).toBeTruthy());
    }
    expect(screen.getByRole("main")).toHaveAttribute("data-panels", "hide");
    expect(screen.getByRole("group", { name: "Empty panels" })).toBeInTheDocument();
    expect(await screen.findByText(/empty panels hidden/)).toBeInTheDocument();
  });

  it("keeps a service's panels with data unmarked (VEY-160)", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/services/payments-gateway?environment=production");

    const latency = await screen.findByRole("region", { name: "Latency" });

    expect(latency.closest("[data-panel]")?.querySelector("[data-panel-empty]")).toBeNull();
    await openArea(userEvent.setup(), "Routes");
    expect(
      (await screen.findByRole("region", { name: "Routes" }))
        .closest("[data-panel]")
        ?.querySelector("[data-panel-empty]"),
    ).toBeNull();
  });

  it("marks a host's empty panels and hides them (VEY-160)", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.hostMetrics).mockResolvedValue({
      ...hostMetrics,
      cpu: [],
      memory: [],
      disks: [],
      network: [],
      diskIo: [],
      load: [],
      containers: [],
    });
    renderAt("/hosts/web-01/resources");

    const empty = async (name: string) =>
      (await screen.findByRole("region", { name })).closest("[data-panel]")?.querySelector("[data-panel-empty]");

    for (const name of ["CPU", "Memory", "Network", "Disk I/O", "Disks"]) {
      await waitFor(async () => expect(await empty(name), name).toBeTruthy());
    }
    expect(screen.getByRole("main")).toHaveAttribute("data-panels", "hide");
  });
});
