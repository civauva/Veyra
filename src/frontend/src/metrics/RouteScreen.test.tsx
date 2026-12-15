import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError, instrumentsApi } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { expectNoDeadMarks } from "../ui/instruments";
import { RouteScreen } from "./RouteScreen";
import { hourFrom, hourTo, routeFigures, routePoints, routeRequests, routeTime } from "./testRoutes";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { alerts: vi.fn(), thingSummary: vi.fn(), thingList: vi.fn() },
    instrumentsApi: {
      serviceRoute: vi.fn(),
      routeTime: vi.fn(),
      routeRequestPoints: vi.fn(),
      routeRequests: vi.fn(),
    },
  };
});

const person: Session = {
  id: "1",
  email: "dana@example.com",
  displayName: "Dana Kim",
  role: "Viewer",
  timeZone: "UTC",
  look: { chosen: "console", default: "console", mayChoose: true },
};

/** Where the router is, so a test can read the address. */
function Address() {
  const location = useLocation();

  return <output data-testid="address">{`${location.pathname}${location.search}`}</output>;
}

/** `POST /orders` of `checkout` at an address after its path. */
function show(query = `from=${hourFrom}&to=${hourTo}&environment=production`) {
  return render(
    <SignedIn session={person}>
      <MemoryRouter initialEntries={[`/services/checkout/routes/POST%20%2Forders?${query}`]}>
        <Routes>
          <Route
            path="/services/:service/routes/:route"
            element={
              <>
                <RouteScreen />
                <Address />
              </>
            }
          />
          <Route path="*" element={<Address />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

/** Switches every screen to a view, as the toggle does. */
function view(mode: "simple" | "advanced") {
  act(() => localStorage.setItem("veyra.view", mode));
}

beforeEach(() => {
  vi.mocked(api.alerts).mockResolvedValue({ items: [], next: null } as never);
  vi.mocked(api.thingSummary).mockRejectedValue(new ApiError(404, "None"));
  vi.mocked(api.thingList).mockResolvedValue({ header: {} as never, items: [], total: 0, next: null });
  vi.mocked(instrumentsApi.serviceRoute).mockReset().mockResolvedValue(routeFigures);
  vi.mocked(instrumentsApi.routeTime).mockReset().mockResolvedValue(routeTime);
  vi.mocked(instrumentsApi.routeRequestPoints).mockReset().mockResolvedValue(routePoints);
  vi.mocked(instrumentsApi.routeRequests).mockReset().mockResolvedValue(routeRequests);
});

afterEach(() => localStorage.clear());

describe("RouteScreen", () => {
  it("RouteScreen_Simple_SaysTheSentenceAndFourFiguresUnderTheServicesRow", async () => {
    view("simple");
    show();

    expect(await screen.findByRole("heading", { level: 1, name: "checkout" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Routes/, current: "page" })).toBeInTheDocument();
    expect(
      await screen.findByText(/POST \/orders answers in 1\.20 s at the 95th percentile, three times/),
    ).toBeVisible();
    expect(screen.getByText(/waits about 700 ms longer on payments-api · POST \/charges/)).toBeVisible();
    // The route's figures are cards as every thing's are (VEY-201), each against its usual.
    const figures = screen.getByRole("region", { name: "Key figures" });
    expect(figures.querySelectorAll(".database-tile")).toHaveLength(4);
    expect(within(figures).getByText("Waiting on payments-api")).toBeVisible();
    expect(figures).toHaveTextContent("82%");
    expect(figures).toHaveTextContent("usual");
    // Simple has not the instruments they sum up, so each leads to the route's traces, in the same time.
    const leads = within(figures)
      .getAllByRole("link")
      .map((link) => new URLSearchParams((link.getAttribute("href") ?? "").split("?")[1]));

    expect(
      within(figures)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")?.split("?")[0]),
    ).toEqual(["/explore/traces", "/explore/traces", "/explore/traces", "/explore/traces"]);
    expect(
      leads.map((lead) => [lead.get("service"), lead.getAll("attribute"), lead.get("from"), lead.get("to")]),
    ).toEqual(Array(4).fill(["checkout", ["http.route:/orders"], hourFrom, hourTo]));
    expect(leads.map((lead) => lead.get("environment"))).toEqual(Array(4).fill("production"));
    expect(leads.map((lead) => [lead.get("show"), lead.get("order")])).toEqual([
      [null, null],
      ["failed", null],
      [null, "-duration"],
      [null, "-duration"],
    ]);
    expect(screen.queryByRole("region", { name: "Each request" })).not.toBeInTheDocument();
    expect(instrumentsApi.serviceRoute).toHaveBeenCalledWith(
      "checkout",
      "/orders",
      expect.anything(),
      { environment: "production", method: "POST" },
      expect.anything(),
    );
  });

  it("RouteScreen_Trail_LeadsBackToTheServiceAndItsRoutes", async () => {
    view("simple");
    show();

    const trail = await screen.findByRole("navigation", { name: "Where you are" });
    expect(within(trail).getByRole("link", { name: "checkout" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/services\/checkout\?/),
    );
    expect(within(trail).getByRole("link", { name: "Routes" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/services\/checkout\/routes\?/),
    );
    expect(screen.getByRole("link", { name: "← All routes" })).toBeInTheDocument();
  });

  it("RouteScreen_Advanced_DrawsTheDotsTheTimeAndTheRequestsWithNoDeadMarks", async () => {
    view("advanced");
    const { container } = show();

    await screen.findByRole("application", { name: /Each request/ });
    const requests = await screen.findByRole("table", { name: "Requests" });
    await screen.findByText("payments-api · POST /charges");

    // A row opens its trace on its own span, keeping the range.
    const href =
      within(requests)
        .getByRole("link", { name: /11:50:00/ })
        .getAttribute("href") ?? "";
    expect(href).toMatch(new RegExp(`^/traces/a{32}\\?`));
    expect(new URLSearchParams(href.split("?")[1]).get("span")).toBe("a".repeat(16));
    expectNoDeadMarks(container);
  });

  it("RouteScreen_Bars_LeadEveryPartSomewhere", async () => {
    view("advanced");
    show();

    const bars = await screen.findByRole("group", { name: /^Where the time goes/ });
    const statement =
      within(bars)
        .getByRole("link", { name: /SELECT invoices/ })
        .getAttribute("href") ?? "";
    const host =
      within(bars)
        .getByRole("link", { name: /psp\.example\.com/ })
        .getAttribute("href") ?? "";

    expect(new URLSearchParams(statement.split("?")[1]).getAll("attribute")).toEqual([
      "http.route:/orders",
      "db.query.summary:SELECT invoices",
    ]);
    expect(new URLSearchParams(host.split("?")[1]).getAll("attribute")).toContain("server.address:psp.example.com");
    expect(within(bars).getByRole("link", { name: /own code/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/#requests$/),
    );

    await userEvent.click(within(bars).getByRole("button", { name: /Everything else/ }));

    expect(screen.getByTestId("address")).toHaveTextContent("parts=all");
    await waitFor(() =>
      expect(instrumentsApi.routeTime).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), "all"),
    );
  });

  it("RouteScreen_AllItsTraces_OpensExploreWithTheRouteAndTheBox", async () => {
    view("advanced");
    const to = new Date(Date.parse(hourFrom) + 600_000).toISOString();
    show(`from=${hourFrom}&to=${hourTo}&box=${hourFrom}~${to}~1000~3600000`);

    const link = await screen.findByRole("link", { name: "All its traces →" });
    const query = new URLSearchParams((link.getAttribute("href") ?? "").split("?")[1]);

    expect(link.getAttribute("href")).toMatch(/^\/explore\/traces\?/);
    expect([
      query.get("service"),
      query.getAll("attribute"),
      query.get("min"),
      query.get("from"),
      query.get("to"),
    ]).toEqual(["checkout", ["http.route:/orders"], "1000", hourFrom, to]);
  });

  it("RouteScreen_BoxOfAnotherRange_IsIgnored", async () => {
    view("advanced");
    show("range=1h&box=2026-01-01T00:00:00.000Z~2026-01-01T00:10:00.000Z~1000~3600000");

    await screen.findByRole("table", { name: "Requests" });

    expect(instrumentsApi.routeRequests).toHaveBeenCalledWith(
      expect.objectContaining({ minDurationMs: undefined }),
      expect.anything(),
    );
    expect(screen.queryByRole("button", { name: /^Clear the pick/ })).not.toBeInTheDocument();
  });

  it("RouteScreen_Bar_OpensTheCalledServicesRoute", async () => {
    view("advanced");
    show();

    const bars = await screen.findByRole("group", { name: /^Where the time goes/ });
    const charges = within(bars).getByRole("link", { name: /payments-api · POST \/charges/ });

    expect(charges.getAttribute("href")).toMatch(/^\/services\/payments-api\/routes\/POST%20%2Fcharges\?/);
  });

  it("RouteScreen_Box_ListsTheRequestsInIt", async () => {
    view("advanced");
    const to = new Date(Date.parse(hourFrom) + 600_000).toISOString();
    show(`from=${hourFrom}&to=${hourTo}&box=${hourFrom}~${to}~1000~3600000`);

    await screen.findByRole("table", { name: "Requests" });

    expect(instrumentsApi.routeRequests).toHaveBeenCalledWith(
      expect.objectContaining({ from: hourFrom, to, minDurationMs: 1000, maxDurationMs: undefined, order: "slowest" }),
      expect.anything(),
    );
    expect(screen.getByRole("button", { name: /^Clear the pick/ })).toBeInTheDocument();
  });

  it("RouteScreen_Failed_AsksTheServerForTheFailedRequests", async () => {
    view("advanced");
    show();

    await userEvent.click(await screen.findByRole("button", { name: "Failed" }));

    expect(screen.getByTestId("address")).toHaveTextContent("requests=failed");
    await waitFor(() =>
      expect(instrumentsApi.routeRequests).toHaveBeenLastCalledWith(
        expect.objectContaining({ failed: true, order: "slowest" }),
        expect.anything(),
      ),
    );
  });

  it("RouteScreen_NoRequestDurations_TellsFromTheTraces", async () => {
    view("simple");
    vi.mocked(instrumentsApi.serviceRoute).mockRejectedValue(new ApiError(404, "No durations"));
    show();

    expect(await screen.findByText(/checkout sends no request durations for this route/)).toBeInTheDocument();
    expect(screen.getByText(/traced requests take 1\.10 s on average, against 400 ms before/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
