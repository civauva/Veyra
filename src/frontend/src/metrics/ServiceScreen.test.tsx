import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { LogSummary, WebVitals } from "../api/types";
import { App } from "../app/App";
import { SessionProvider } from "../session/SessionProvider";
import { inSimple } from "../test/simpleView";
import { serviceMetrics } from "./testMetrics";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      alertIgnores: vi.fn(),
      thingSummary: vi.fn(() => new Promise(() => undefined)),
      thingCounts: vi.fn(() =>
        Promise.resolve({ services: 0, databases: 0, hosts: 0, containers: 0, jobs: 0, checks: 0 }),
      ),
      thingStates: vi.fn(() => Promise.resolve([])),
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      serviceMetrics: vi.fn(),
      webVitals: vi.fn(),
      traceRoutes: vi.fn(),
      nPlusOneFindings: vi.fn(),
      summarizeLogs: vi.fn(),
      searchLogs: vi.fn(),
      alerts: vi.fn(),
      uptimeChecks: vi.fn(() => new Promise(() => undefined)),
      topology: vi.fn(() => new Promise(() => undefined)),
      clickActions: vi.fn(),
      catchRules: vi.fn(),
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

/** A browser app's four vitals (ADR 0042). */
const vitals: WebVitals = {
  app: [
    { name: "LCP", unit: "ms", p75: 1900, rating: "Good", count: 4812 },
    { name: "INP", unit: "ms", p75: 320, rating: "NeedsImprovement", count: 900 },
    { name: "CLS", unit: "1", p75: 0.04, rating: "Good", count: 4700 },
    { name: "TTFB", unit: "ms", p75: 640, rating: "Good", count: 4812 },
  ],
  pages: [],
};

/** A service's logs over the range: a few records, one an error. */
const logs: LogSummary = {
  total: 120,
  errors: 1,
  bucketSeconds: 3600,
  buckets: [
    { start: "2026-11-10T10:00:00Z", total: 60, errors: 0 },
    { start: "2026-11-10T11:00:00Z", total: 60, errors: 1 },
  ],
  services: [],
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

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.alerts).mockResolvedValue({ items: [], next: null });
  vi.mocked(api.alertIgnores).mockResolvedValue([]);
  vi.mocked(api.currentSession).mockResolvedValue(viewer);
  vi.mocked(api.serviceMetrics).mockResolvedValue(serviceMetrics);
  vi.mocked(api.webVitals).mockResolvedValue({ app: [], pages: [] });
  vi.mocked(api.traceRoutes).mockResolvedValue({ requests: 0, maxRequests: 2000, routes: [] });
  vi.mocked(api.nPlusOneFindings).mockResolvedValue({ kept: true, findings: [] });
  vi.mocked(api.summarizeLogs).mockResolvedValue(logs);
  vi.mocked(api.searchLogs).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.clickActions).mockResolvedValue({
    actions: [],
    traces: 0,
    maxTraces: 200,
    sampled: true,
    enoughFor: 20,
  });
  vi.mocked(api.catchRules).mockResolvedValue({ rules: [], active: 0, maxActive: 10, browserApp: true });
});

describe("ServiceScreen", () => {
  it("ServiceScreen_SimpleNow_ShowsAtMostFourFiguresAndOneChart", async () => {
    const { container } = renderAt("/services/payments-gateway");

    expect(await screen.findByRole("region", { name: "Key figures" })).toBeInTheDocument();
    const shown = inSimple(container);
    expect(shown.figures).toHaveLength(3);
    expect(shown.charts.length).toBeLessThanOrEqual(1);
  });

  it("ServiceScreen_SimpleBrowserApp_ShowsWebVitalsInsteadOfTheRequestFigures", async () => {
    vi.mocked(api.webVitals).mockResolvedValue(vitals);
    const { container } = renderAt("/services/payments-gateway");

    expect(await screen.findByRole("region", { name: /Web Vitals/ })).toBeInTheDocument();
    await screen.findByRole("region", { name: "Slowest routes" });
    expect(screen.queryByRole("region", { name: "Key figures" })).not.toBeInTheDocument();
    const shown = inSimple(container);
    expect(shown.figures).toHaveLength(4);
    expect(shown.charts.length).toBeLessThanOrEqual(1);
  });

  it("ServiceScreen_SimpleBrowserAppWithOnlyLogs_KeepsTheLogFiguresAdvanced", async () => {
    vi.mocked(api.webVitals).mockResolvedValue(vitals);
    vi.mocked(api.serviceMetrics).mockRejectedValue(new ApiError(404, "Not found"));
    const { container } = renderAt("/services/shop-web");

    await screen.findByRole("region", { name: /Web Vitals/ });
    const tiles = await screen.findByRole("region", { name: "Key figures" });
    expect(tiles).toHaveClass("advanced-only");
    const shown = inSimple(container);
    expect(shown.figures).toHaveLength(4);
    expect(shown.charts.length).toBeLessThanOrEqual(1);
  });

  it("ServiceScreen_AdvancedBrowserApp_KeepsTheRequestFiguresBesideTheVitals", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.webVitals).mockResolvedValue(vitals);
    renderAt("/services/payments-gateway");

    expect(await screen.findByRole("region", { name: /Web Vitals/ })).toBeInTheDocument();
    const figures = await screen.findByRole("region", { name: "Key figures" });
    expect(within(figures).getByText("Requests")).toBeInTheDocument();
    expect(within(figures).getByText("Memory")).toBeInTheDocument();
  });

  it("ServiceScreen_AreaStrip_MarksLogsAdvancedAndKeepsChecksInSimple", async () => {
    renderAt("/services/payments-gateway");

    const strip = await screen.findByRole("navigation", { name: "Areas" });
    const item = (name: string) =>
      within(strip)
        .getByRole("link", { name: new RegExp(`^${name}`) })
        .closest("li");
    expect(item("Logs")).toHaveClass("advanced-only");
    expect(item("Checks")).not.toHaveClass("advanced-only");
    expect(item("Routes")).not.toHaveClass("advanced-only");
  });

  it("ServiceScreen_BrowserApp_OffersClicksAfterRoutesInSimple", async () => {
    vi.mocked(api.webVitals).mockResolvedValue(vitals);
    renderAt("/services/shop-web/routes");

    const strip = await screen.findByRole("navigation", { name: "Areas" });
    const clicks = await within(strip).findByRole("link", { name: /^Clicks/ });
    expect(clicks).toHaveAttribute("href", "/services/shop-web/clicks");
    expect(clicks.closest("li")).not.toHaveClass("advanced-only");
  });

  it("ServiceScreen_Server_OffersNoClicks", async () => {
    renderAt("/services/payments-gateway");

    const strip = await screen.findByRole("navigation", { name: "Areas" });
    await screen.findByRole("region", { name: "Key figures" });
    expect(within(strip).queryByRole("link", { name: /^Clicks/ })).toBeNull();
  });

  it("ServiceScreen_ClicksArea_ShowsWhereTheTimeWentAndTheCatchList", async () => {
    vi.mocked(api.webVitals).mockResolvedValue(vitals);
    renderAt("/services/shop-web/clicks");

    expect(await screen.findByRole("region", { name: "Where the time went" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Catch list" })).toBeInTheDocument();
    expect(await screen.findByText(/No click was traced/)).toBeInTheDocument();
  });
});
