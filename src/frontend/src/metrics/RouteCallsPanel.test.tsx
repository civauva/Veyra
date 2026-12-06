import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { RouteCalls } from "../api/types";
import { expectNoDeadMarks } from "../ui/instruments";
import { NPlusOneNote, RouteCallsPanel } from "./RouteCallsPanel";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof client>();

  return { ...actual, api: { thingList: vi.fn() } };
});

/** GET /orders loads each customer one by one and calls the PSP; /health reads one row. */
const routeCalls: RouteCalls = {
  requests: 40,
  maxRequests: 2000,
  routes: [
    {
      route: "/orders",
      method: "GET",
      requests: 30,
      totalMs: 1110,
      nPlusOne: true,
      statements: [
        {
          target: "SELECT customers",
          requests: 30,
          calls: 360,
          callsPerRequest: 12,
          mostPerRequest: 12,
          totalMs: 720,
          p95Ms: 3,
          nPlusOne: true,
        },
      ],
      statementCount: 1,
      hosts: [
        {
          target: "psp.example.com",
          requests: 30,
          calls: 30,
          callsPerRequest: 1,
          mostPerRequest: 1,
          totalMs: 300,
          p95Ms: 12,
          nPlusOne: false,
        },
      ],
      hostCount: 1,
    },
  ],
};

beforeEach(() => {
  vi.mocked(api.thingList).mockResolvedValue({ header: {} as never, items: [], total: 0, next: null });
});

/** The query of an address. */
function queryOf(href: string | null): URLSearchParams {
  return new URLSearchParams((href ?? "").split("?")[1] ?? "");
}

function show(calls: RouteCalls | null, error: string | null = null) {
  return render(
    <MemoryRouter initialEntries={["/services/shop-api?range=1h"]}>
      <RouteCallsPanel service="shop-api" calls={calls} error={error} />
    </MemoryRouter>,
  );
}

describe("RouteCallsPanel", () => {
  it("lists each route's statements and hosts, marks the N+1, and opens the route's own page", () => {
    show(routeCalls);

    const route = screen.getByRole("article", { name: "GET /orders" });
    const link = within(route).getByRole("link", { name: "GET /orders" });
    // A route is an item of the service's Routes area (ADR 0058).
    expect(link).toHaveAttribute("href", "/services/shop-api/routes/GET%20%2Forders?range=1h");

    const statements = within(route).getByRole("table", { name: "Database statements" });
    const customers = within(statements).getByRole("row", { name: /SELECT customers/ });
    expect(customers).toHaveTextContent("N+1");
    expect(customers).toHaveTextContent("12");
    expect(within(route).getByRole("table", { name: "Other hosts" })).toHaveTextContent("psp.example.com");
  });

  it("RouteCallsPanel_Rows_LeadToTheRequestsThatRanOrCalledThem", () => {
    const { container } = show(routeCalls);

    const route = screen.getByRole("article", { name: "GET /orders" });
    const statements = within(route).getByRole("table", { name: "Database statements" });
    const hosts = within(route).getByRole("table", { name: "Other hosts" });
    const statement = within(statements)
      .getByRole("link", { name: /SELECT customers/ })
      .getAttribute("href");
    const host = within(hosts)
      .getByRole("link", { name: /psp\.example\.com/ })
      .getAttribute("href");

    expect(statement).toMatch(/^\/explore\/traces\?/);
    expect([
      queryOf(statement).get("service"),
      queryOf(statement).getAll("attribute"),
      queryOf(statement).get("range"),
    ]).toEqual(["shop-api", ["http.route:/orders", "db.query.summary:SELECT customers"], "1h"]);
    expect(queryOf(host).getAll("attribute")).toEqual(["http.route:/orders", "server.address:psp.example.com"]);
    expectNoDeadMarks(container);
  });

  it("RouteCallsPanel_WatchedHost_OpensItsPage", async () => {
    vi.mocked(api.thingList).mockResolvedValue({
      header: {} as never,
      items: [{ kind: "host", name: "psp.example.com" }] as never,
      total: 1,
      next: null,
    });
    show(routeCalls);

    const hosts = screen.getByRole("table", { name: "Other hosts" });

    expect(await within(hosts).findByRole("link", { name: /psp\.example\.com/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/hosts\/psp\.example\.com\?/),
    );
  });

  it("says what is missing when no traced request called anything", () => {
    show({ requests: 3, maxRequests: 2000, routes: [] });

    expect(screen.getByText(/No traced request called a database or another host/)).toBeInTheDocument();
  });

  it("says why it is empty when the traces could not be read", () => {
    show(null, "The server did not answer");

    expect(screen.getByText("Could not read the traces: The server did not answer")).toBeInTheDocument();
  });
});

describe("NPlusOneNote", () => {
  it("names the route and the statement, and how to fix it", () => {
    render(<NPlusOneNote calls={routeCalls} />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "N+1. On GET /orders, one request ran SELECT customers 12 times. Load what it reads in one query",
    );
  });

  it("says since when a stored finding has found it", () => {
    render(
      <NPlusOneNote
        calls={routeCalls}
        now={new Date("2026-11-30T12:00:00.000Z")}
        findings={[
          {
            environment: "production",
            service: "shop-api",
            method: "GET",
            route: "/orders",
            statement: "SELECT customers",
            firstSeen: "2026-11-29T14:00:00.000Z",
            lastSeen: "2026-11-30T11:55:00.000Z",
            mostCalls: 12,
            latestCalls: 12,
            reads: 260,
            goneAt: null,
            cameBackAt: null,
          },
        ]}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(/12 times\. Found since Yesterday \d\d:00\. Load what/);
  });

  it("says nothing without an N+1", () => {
    const { container } = render(<NPlusOneNote calls={{ requests: 0, maxRequests: 2000, routes: [] }} />);

    expect(container).toBeEmptyDOMElement();
  });
});
