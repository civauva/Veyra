import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, matchPath, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { Moved, movedRoutes } from "../app/moved";
import { routeById, routes, type RouteId } from "../app/routes";
import { consoleLook } from "../looks/console";
import { consoleNav } from "../looks/console/nav";
import { forecastNav } from "../looks/forecast/nav";
import { absorbLogFilters, switchTab } from "./exploreAddress";

/*
 * The coverage test of ADR 0058 for Explore: every old screen and tab of Logs, Traces, and Metrics, with the query
 * parameters saved links carry, is mapped to its new address before the old address redirects, and the new address is
 * a screen of the registry. A screen cannot redirect until its content has a place.
 */

/** Every old screen and tab, with a saved link of each, and where it leads now. */
const oldScreens: { name: string; old: string; now: string; route: RouteId }[] = [
  // The Log explorer, Console's and Forecast's, with its query, range, and a record's surroundings.
  { name: "Log explorer", old: "/logs", now: "/explore/logs", route: "logs" },
  {
    name: "Log explorer with a query",
    old: "/logs?q=service%3Aorders",
    now: "/explore/logs?q=service%3Aorders",
    route: "logs",
  },
  {
    name: "Log explorer around a record",
    old: "/logs?traceId=4bf9&around=2026-12-03T10%3A00%3A00.000Z",
    now: "/explore/logs?traceId=4bf9&around=2026-12-03T10%3A00%3A00.000Z",
    route: "logs",
  },
  {
    name: "Log explorer filtered from a tile",
    old: "/logs?severity=Error&service=payments&range=7d",
    now: "/explore/logs?severity=Error&service=payments&range=7d",
    route: "logs",
  },
  // Ctrl K's "open the log explorer with these words".
  { name: "Search's words", old: "/logs?q=timed%20out", now: "/explore/logs?q=timed+out", route: "logs" },
  // The trace list, with its show, order, header filters, and a picked window.
  { name: "Trace list", old: "/traces", now: "/explore/traces", route: "traces" },
  {
    name: "Trace list filtered",
    old: "/traces?show=failed&order=worst&service=checkout&minSpans=100",
    now: "/explore/traces?show=failed&order=worst&service=checkout&minSpans=100",
    route: "traces",
  },
  {
    name: "Trace list by name",
    old: "/traces?name=POST%20%2Forders",
    now: "/explore/traces?name=POST+%2Forders",
    route: "traces",
  },
  // Metrics: the Overview and its search, and the Explorer tab with its metric search, which `find` holds now.
  { name: "Metrics overview", old: "/metrics", now: "/explore/metrics", route: "metrics" },
  { name: "Metrics overview search", old: "/metrics?search=web", now: "/explore/metrics?search=web", route: "metrics" },
  {
    name: "Metrics explorer",
    old: "/metrics?tab=all&q=http&metric=http.server.request.duration&show=p95&split=service.name",
    now: "/explore/metrics?tab=all&metric=http.server.request.duration&show=p95&split=service.name&find=http",
    route: "metrics",
  },
];

/** Says where the router ended up. */
function Where() {
  const location = useLocation();

  return <p>{`${location.pathname}${location.search}${location.hash}`}</p>;
}

function openAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        {movedRoutes.map((moved) => (
          <Route key={moved.from} path={moved.from} element={<Moved to={moved.to} />} />
        ))}
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Explore's coverage of the old screens (ADR 0058)", () => {
  it.each(oldScreens)("Moved_OldAddress_LeadsToItsTab: $name", async ({ old, now, route }) => {
    openAt(old);

    expect(await screen.findByText(now)).toBeInTheDocument();
    expect(matchPath(routeById(route).path, now.split("?")[0] ?? "")).not.toBeNull();
  });

  it("Coverage_EveryOldExploreScreen_HasAnEntry", () => {
    const covered = new Set(oldScreens.map((one) => one.old.split("?")[0]));

    // Console's Explore section and Forecast's menu entries name every screen Explore took in.
    const taken = consoleNav
      .flatMap((group) => group.entries)
      .filter((entry) => entry.label === "Explore")
      .flatMap((entry) => entry.section ?? []);

    expect(taken).toEqual(["logs", "traces", "metrics"]);
    expect([...covered].sort()).toEqual(["/logs", "/metrics", "/traces"]);
    expect(forecastNav.flatMap((group) => group.entries.map((entry) => entry.route))).toEqual(
      expect.arrayContaining(taken),
    );

    for (const id of taken) {
      expect(routeById(id).path.startsWith("/explore/")).toBe(true);
    }
  });

  it("Coverage_ConsoleTabs_AreOneScreenSoSwitchingDoesNotLoadItAgain", () => {
    // One component for the three tabs: React keeps it, and what it read, when the tab changes.
    expect(consoleLook.screens.traces).toBe(consoleLook.screens.logs);
    expect(consoleLook.screens.metrics).toBe(consoleLook.screens.logs);
  });

  it("Coverage_ATracesPage_KeepsItsAddress", () => {
    const trace = routes.find((one) => one.id === "trace");

    expect(trace?.path).toBe("/traces/:traceId");
    expect(movedRoutes.some((moved) => matchPath(moved.from, "/traces/4bf92f3577b34da6a3ce929d0e0e4736"))).toBe(false);
  });

  it("Coverage_TheLogExplorersFilters_BecomeTermsOfTheQuery", () => {
    const params = absorbLogFilters(
      new URLSearchParams(
        "q=timeout&service=payments&service=Orders%20API&severity=Error&text=card%20declined&traceId=4bf9&attribute=http.route%3A%2Fpay&range=7d",
      ),
    );

    expect(params?.get("q")).toBe(
      'timeout AND service:payments AND service:"Orders API" AND level>=error AND card AND declined AND trace:4bf9 AND http.route:/pay',
    );
    expect(params?.get("range")).toBe("7d");
    expect(params?.has("service")).toBe(false);
    expect(absorbLogFilters(new URLSearchParams("q=a&range=1h"))).toBeNull();
  });
});

describe("Switching Explore's tabs (ADR 0058)", () => {
  it("keeps the query, the range, and the environment, and leaves the tab's own choices", () => {
    const params = new URLSearchParams("q=customer.id%3A88412&range=24h&environment=production&around=x&show=failed");

    expect(switchTab("traces", params)).toBe("/explore/traces?q=customer.id%3A88412&range=24h&environment=production");
    expect(switchTab("metrics", new URLSearchParams())).toBe("/explore/metrics");
  });
});
