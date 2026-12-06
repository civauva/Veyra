import { describe, expect, it } from "vitest";

import {
  defaultTraceFilters,
  filtersFromSearch,
  filtersToApiParams,
  filtersToSearch,
  isTraceId,
  narrowToBox,
  nextOrder,
  orderColumn,
  traceWindow,
} from "./traceFilters";

const now = new Date("2026-11-09T12:00:00Z");

describe("trace filters in the address", () => {
  it("round-trip every filter", () => {
    const filters = {
      ...defaultTraceFilters,
      range: "24h" as const,
      show: "failed" as const,
      services: ["payments", "orders"],
      minMs: 900,
      maxMs: null,
      name: "checkout",
      attributes: [{ key: "http.route", value: "/payments" }],
      minSpans: 2,
      maxSpans: 900,
      query: "service:payments checkout",
    };

    expect(filtersFromSearch(filtersToSearch(filters))).toEqual(filters);
  });

  it("send Explore's query to the server as it is, for the server to parse (ADR 0058)", () => {
    const filters = { ...defaultTraceFilters, query: "service:payments customer.id:88412" };

    expect(filtersToApiParams(filters, now, null).get("q")).toBe("service:payments customer.id:88412");
    expect(filtersToApiParams(defaultTraceFilters, now, null).has("q")).toBe(false);
  });

  it("leave defaults out of the address and fall back to them for nonsense", () => {
    expect(filtersToSearch(defaultTraceFilters).toString()).toBe("");
    expect(filtersFromSearch(new URLSearchParams("range=2w&show=odd&min=-5"))).toEqual(defaultTraceFilters);
  });
});

describe("traceWindow", () => {
  it("counts the range back from now, or uses the picked window", () => {
    expect(traceWindow({ ...defaultTraceFilters, range: "6h" }, now).from.toISOString()).toBe(
      "2026-11-09T06:00:00.000Z",
    );

    const picked = { ...defaultTraceFilters, from: "2026-11-09T09:10:00.000Z", to: "2026-11-09T09:20:00.000Z" };
    expect(traceWindow(picked, now)).toEqual({ from: new Date(picked.from), to: new Date(picked.to) });
  });
});

describe("filtersToApiParams", () => {
  it("asks the API for exactly what the person chose, in the chosen environment", () => {
    const filters = {
      ...defaultTraceFilters,
      show: "slow" as const,
      services: ["payments"],
      minMs: 900,
      name: "checkout",
      attributes: [{ key: "http.route", value: "/payments" }],
    };

    const params = filtersToApiParams(filters, now, "production", "next-page");

    expect(Object.fromEntries(params)).toEqual({
      from: "2026-11-08T12:00:00.000Z",
      to: "2026-11-09T12:00:00.000Z",
      service: "payments",
      environment: "production",
      slow: "true",
      minDurationMs: "900",
      name: "checkout",
      attribute: "http.route:/payments",
      cursor: "next-page",
    });
  });
});

describe("the order and failed-and-slow (ADR 0029)", () => {
  it("keep the screen's own default order out of the address, and any other in it", () => {
    const worst = { ...defaultTraceFilters, order: "worst" as const };

    expect(filtersToSearch(worst, "worst").toString()).toBe("");
    expect(filtersToSearch(defaultTraceFilters, "worst").toString()).toBe("order=newest");
    expect(filtersFromSearch(new URLSearchParams(""), "worst").order).toBe("worst");
    expect(filtersFromSearch(new URLSearchParams("order=newest"), "worst").order).toBe("newest");
    expect(filtersFromSearch(new URLSearchParams("order=odd")).order).toBe("newest");
  });

  it("read and write failed and slow", () => {
    const both = { ...defaultTraceFilters, show: "failed-slow" as const };

    expect(filtersToSearch(both).toString()).toBe("show=failed-slow");
    expect(filtersFromSearch(filtersToSearch(both))).toEqual(both);
  });

  it("ask the list for worst first, and for failed and slow traces with both filters", () => {
    const filters = { ...defaultTraceFilters, show: "failed-slow" as const, order: "worst" as const };
    const params = filtersToApiParams(filters, now, null);

    expect(params.get("order")).toBe("worst");
    expect(params.get("failed")).toBe("true");
    expect(params.get("slow")).toBe("true");
    expect(filtersToApiParams(defaultTraceFilters, now, null).has("order")).toBe(false);
  });
});

describe("sorting and filtering from the column headers (VEY-165)", () => {
  it("read and write every column's order both ways, and nothing else", () => {
    for (const order of ["start", "-duration", "duration", "status", "-name", "name", "service", "-spans"] as const) {
      const filters = { ...defaultTraceFilters, order };

      expect(filtersToSearch(filters).get("order")).toBe(order);
      expect(filtersFromSearch(filtersToSearch(filters)).order).toBe(order);
    }

    expect(filtersFromSearch(new URLSearchParams("order=-worst")).order).toBe("newest");
    expect(filtersFromSearch(new URLSearchParams("order=--name")).order).toBe("newest");
  });

  it("name newest and worst by their columns", () => {
    expect(orderColumn("newest")).toEqual({ column: "start", descending: true });
    expect(orderColumn("worst")).toEqual({ column: "status", descending: true });
    expect(orderColumn("name")).toEqual({ column: "name", descending: false });
    expect(orderColumn("-spans")).toEqual({ column: "spans", descending: true });
  });

  it("sort a column first the way people look at it, and reverse it on the next click", () => {
    expect(nextOrder("worst", "duration")).toBe("-duration");
    expect(nextOrder("-duration", "duration")).toBe("duration");
    expect(nextOrder("worst", "name")).toBe("name");
    expect(nextOrder("name", "name")).toBe("-name");
    expect(nextOrder("worst", "service")).toBe("service");
    expect(nextOrder("worst", "spans")).toBe("-spans");
    expect(nextOrder("worst", "start")).toBe("newest");
    expect(nextOrder("newest", "start")).toBe("start");
    expect(nextOrder("start", "start")).toBe("newest");
    expect(nextOrder("newest", "status")).toBe("worst");
    expect(nextOrder("worst", "status")).toBe("status");
  });

  it("ask the server for the order, the span counts, and OK traces", () => {
    const filters = {
      ...defaultTraceFilters,
      order: "-spans" as const,
      minSpans: 100,
      maxSpans: null,
      show: "ok" as const,
    };
    const params = filtersToApiParams(filters, now, null);

    expect(params.get("order")).toBe("-spans");
    expect(params.get("minSpans")).toBe("100");
    expect(params.has("maxSpans")).toBe(false);
    expect(params.get("ok")).toBe("true");
    expect(params.has("failed")).toBe(false);
    expect(params.has("slow")).toBe(false);
    expect(filtersFromSearch(filtersToSearch(filters))).toEqual(filters);
  });

  it("drop span counts that are not whole numbers of at least one", () => {
    expect(filtersFromSearch(new URLSearchParams("minSpans=0&maxSpans=2.5"))).toEqual(defaultTraceFilters);
  });

  it("narrow the list to a box drawn on the chart, inside the window and the duration filter", () => {
    const filters = { ...defaultTraceFilters, range: "1h" as const, minMs: 300, maxMs: null };
    const params = narrowToBox(filtersToApiParams(filters, now, null), {
      from: "2026-11-09T11:10:00.000Z",
      to: "2026-11-09T11:20:00.000Z",
      low: 120.4,
      high: 899.6,
    });

    expect(params.get("from")).toBe("2026-11-09T11:10:00.000Z");
    expect(params.get("to")).toBe("2026-11-09T11:20:00.000Z");
    // The stricter bound of the two wins, so the box never widens a filter.
    expect(params.get("minDurationMs")).toBe("300");
    expect(params.get("maxDurationMs")).toBe("900");
  });

  it("keep the list's window where a box reaches outside it, and leave the list alone without one", () => {
    const filters = { ...defaultTraceFilters, range: "1h" as const };
    const params = narrowToBox(filtersToApiParams(filters, now, null), {
      from: "2026-11-09T10:30:00.000Z",
      to: "2026-11-09T12:30:00.000Z",
      low: 0,
      high: 50,
    });

    expect(params.get("from")).toBe("2026-11-09T11:00:00.000Z");
    expect(params.get("to")).toBe("2026-11-09T12:00:00.000Z");
    expect(params.has("minDurationMs")).toBe(false);
    expect(params.get("maxDurationMs")).toBe("50");
    expect(narrowToBox(filtersToApiParams(filters, now, null), null).toString()).toBe(
      filtersToApiParams(filters, now, null).toString(),
    );
  });
});

describe("isTraceId", () => {
  it("knows a pasted trace ID from an operation's name", () => {
    expect(isTraceId(" 5B8EFFF798038103D269B633813FC60C ")).toBe(true);
    expect(isTraceId("POST /checkout")).toBe(false);
  });
});
