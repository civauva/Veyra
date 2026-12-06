import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { ApiError, instrumentsApi } from "../api/client";
import { expectNoDeadMarks } from "../ui/instruments";
import { RoutesInstruments, ShortRoutes } from "./RoutesArea";
import { hourFrom, hourTo, latencyMap, routeTable } from "./testRoutes";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    instrumentsApi: { serviceRoutes: vi.fn(), latencyMap: vi.fn() },
  };
});

/** Where the router is, so a test can read the address. */
function Address() {
  const location = useLocation();

  return <output data-testid="address">{`${location.pathname}${location.search}`}</output>;
}

/** The Routes area's Advanced instruments of `checkout`, at an address. */
function show(at: string) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route
          path="/services/:service/routes"
          element={
            <>
              <RoutesInstruments service="checkout" environment="production" range="1h" />
              <Address />
            </>
          }
        />
        <Route path="*" element={<Address />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  // The page opens at the end of the fixtures' hour, so "the last hour" holds their picks.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(hourTo) });
  vi.mocked(instrumentsApi.serviceRoutes).mockReset().mockResolvedValue(routeTable);
  vi.mocked(instrumentsApi.latencyMap).mockReset().mockResolvedValue(latencyMap);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("RoutesInstruments", () => {
  it("RoutesInstruments_Read_DrawsTheHeatMapAndEveryRouteWithNoDeadMarks", async () => {
    const { container } = show("/services/checkout/routes?range=1h&environment=production");

    await screen.findByRole("application", { name: /Every request's time/ });
    const table = await screen.findByRole("table", { name: "Routes of checkout" });

    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByRole("region", { name: "All 2 routes" })).toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("RoutesInstruments_DefaultOrder_AsksTheServerForTheSlowestFirst", async () => {
    show("/services/checkout/routes?range=1h");

    await screen.findByRole("table", { name: "Routes of checkout" });

    expect(instrumentsApi.serviceRoutes).toHaveBeenCalledWith(
      "checkout",
      "1h",
      expect.objectContaining({ environment: "production", sort: "-p95" }),
      expect.anything(),
    );
  });

  it("RoutesInstruments_Heading_KeepsTheOrderInTheAddressAndAsksTheServer", async () => {
    show("/services/checkout/routes?range=1h");
    const table = await screen.findByRole("table", { name: "Routes of checkout" });

    await userEvent.click(within(table).getByRole("link", { name: "Calls/min" }));

    expect(screen.getByTestId("address")).toHaveTextContent("sort=requests.desc");
    await waitFor(() =>
      expect(instrumentsApi.serviceRoutes).toHaveBeenLastCalledWith(
        "checkout",
        "1h",
        expect.objectContaining({ sort: "-requests" }),
        expect.anything(),
      ),
    );
  });

  it("RoutesInstruments_Row_OpensTheRoutesOwnPageInTheSameRange", async () => {
    show("/services/checkout/routes?range=1h&environment=production");
    const table = await screen.findByRole("table", { name: "Routes of checkout" });

    expect(within(table).getByRole("link", { name: /POST \/orders/ })).toHaveAttribute(
      "href",
      "/services/checkout/routes/POST%20%2Forders?range=1h&environment=production",
    );
  });

  it("RoutesInstruments_Pick_FiltersTheTableAndGoesAlongAsTheRoutesBox", async () => {
    const to = new Date(Date.parse(hourFrom) + 300_000).toISOString();

    show(`/services/checkout/routes?range=1h&pick=${hourFrom}~${to}~2`);
    const table = await screen.findByRole("table", { name: "Routes of checkout" });

    expect(instrumentsApi.serviceRoutes).toHaveBeenCalledWith(
      "checkout",
      "1h",
      expect.objectContaining({ pickFrom: hourFrom, pickTo: to, pickLowMs: 1000, pickHighMs: undefined }),
      expect.anything(),
    );
    expect(screen.getByRole("region", { name: "All 2 routes" })).toHaveTextContent("in the picked cells");
    expect(await screen.findByText(/11:00–11:05 · over 1 s · 0 requests/)).toBeInTheDocument();

    // The pick's window and its durations become the box of requests on the route's page.
    const href =
      within(table)
        .getByRole("link", { name: /POST \/orders/ })
        .getAttribute("href") ?? "";
    const box = new URLSearchParams(href.split("?")[1]).get("box");
    expect(box).toBe(`${hourFrom}~${to}~1000~3600000`);
  });

  it("RoutesInstruments_CellPicked_AsksForTheRoutesOfItsDurationsOnly", async () => {
    const to = new Date(Date.parse(hourFrom) + 300_000).toISOString();

    show(`/services/checkout/routes?range=1h&pick=${hourFrom}~${to}~1`);
    await screen.findByRole("table", { name: "Routes of checkout" });

    // Row 1 of the map holds the requests from 100 ms to 1 s.
    await waitFor(() =>
      expect(instrumentsApi.serviceRoutes).toHaveBeenLastCalledWith(
        "checkout",
        "1h",
        expect.objectContaining({ pickFrom: hourFrom, pickTo: to, pickLowMs: 100, pickHighMs: 1000 }),
        expect.anything(),
      ),
    );
  });

  it("RoutesInstruments_UnknownOrder_AsksForTheServersDefault", async () => {
    show("/services/checkout/routes?range=1h&sort=colour.desc");
    await screen.findByRole("table", { name: "Routes of checkout" });

    expect(instrumentsApi.serviceRoutes).toHaveBeenCalledWith(
      "checkout",
      "1h",
      expect.objectContaining({ sort: undefined }),
      expect.anything(),
    );
  });

  it("RoutesInstruments_PickOfAnotherRange_IsIgnored", async () => {
    // A pick made yesterday, left in the address after the range moved on.
    show("/services/checkout/routes?range=1h&pick=2026-11-09T11:00:00.000Z~2026-11-09T11:05:00.000Z~2");
    await screen.findByRole("table", { name: "Routes of checkout" });

    expect(instrumentsApi.serviceRoutes).toHaveBeenCalledWith(
      "checkout",
      "1h",
      expect.objectContaining({ pickFrom: undefined, pickTo: undefined, pickLowMs: undefined }),
      expect.anything(),
    );
    expect(screen.queryByRole("button", { name: /^Clear the pick/ })).not.toBeInTheDocument();
  });

  it("RoutesInstruments_ClearingThePick_ShowsTheWholeRangeAgain", async () => {
    const to = new Date(Date.parse(hourFrom) + 300_000).toISOString();

    show(`/services/checkout/routes?range=1h&pick=${hourFrom}~${to}`);
    await userEvent.click(await screen.findByRole("button", { name: /^Clear the pick/ }));

    expect(screen.getByTestId("address")).not.toHaveTextContent("pick=");
  });

  it("RoutesInstruments_UseAsRange_MakesThePickTheRange", async () => {
    const to = new Date(Date.parse(hourFrom) + 300_000).toISOString();

    show(`/services/checkout/routes?range=1h&pick=${hourFrom}~${to}`);
    await userEvent.click(await screen.findByRole("button", { name: "Use as range" }));

    const address = screen.getByTestId("address").textContent ?? "";
    expect(address).not.toContain("pick=");
    expect(address).not.toContain("range=1h");
    expect(new URLSearchParams(address.split("?")[1]).get("from")).toBe(hourFrom);
  });

  it("RoutesInstruments_NoRequestDurations_SaysWhyInsteadOfAnError", async () => {
    vi.mocked(instrumentsApi.serviceRoutes).mockRejectedValue(new ApiError(404, "No durations"));
    vi.mocked(instrumentsApi.latencyMap).mockRejectedValue(new ApiError(404, "No durations"));

    show("/services/checkout/routes?range=1h");

    expect(await screen.findByText(/checkout sends no request durations/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("ShortRoutes", () => {
  it("ShortRoutes_Route_OpensItsOwnPage", () => {
    render(
      <MemoryRouter initialEntries={["/services/checkout?range=6h"]}>
        <ShortRoutes
          service="checkout"
          label="Slowest routes"
          routes={[
            { method: null, route: "/health", requestsPerSecond: 1, p95Seconds: 0.004, serverErrorRatio: 0, marks: [] },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: /\/health/ })).toHaveAttribute(
      "href",
      "/services/checkout/routes/%2Fhealth?range=6h",
    );
    expectNoDeadMarks(document.body);
  });

  it("ShortRoutes_RouteBehindAnAlert_SaysWhyInItsRow", () => {
    render(
      <MemoryRouter initialEntries={["/services/checkout"]}>
        <ShortRoutes
          service="checkout"
          label="Busiest routes"
          routes={[
            {
              method: "POST",
              route: "/pay",
              requestsPerSecond: 0.1,
              p95Seconds: 9.8,
              serverErrorRatio: 0.06,
              marks: ["errors", "slow"],
            },
            {
              method: "GET",
              route: "/health",
              requestsPerSecond: 1,
              p95Seconds: 0.004,
              serverErrorRatio: 0,
              marks: [],
            },
          ]}
        />
      </MemoryRouter>,
    );

    // The server lists the routes behind an open alert first and says why (VEY-201); the table only draws it.
    const [pay, health] = screen.getAllByRole("row").slice(1);
    expect(pay).toHaveClass("route-marked");
    expect(pay).toHaveTextContent("5xx");
    expect(pay).toHaveTextContent("slow");
    expect(health).not.toHaveClass("route-marked");
    expect(health).not.toHaveTextContent("slow");
  });
});
