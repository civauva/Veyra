import { describe, expect, it } from "vitest";

import type { RouteFigures, RouteRow, RouteTime, TimePart } from "../api/client";
import { formatPerMinute, grownPart, partDetail, partName, routeSentence, waitingFigure } from "./routeWords";

/** A route row with the figures a test gives. */
function row(values: Partial<RouteRow>): RouteRow {
  return {
    method: "POST",
    route: "/orders",
    requests: 1000,
    requestsPerMinute: 1200,
    errorRatio: 0.002,
    p50Ms: 300,
    p95Ms: 400,
    p99Ms: 900,
    totalSeconds: 500,
    shareOfTime: 0.5,
    usualRequestsPerMinute: 1200,
    usualP95Ms: 400,
    p95: { label: "p95", latest: null, points: [] },
    ...values,
  };
}

/** Figures around a row. */
function figures(values: Partial<RouteRow>, usualErrorRatio: number | null = 0.005): RouteFigures {
  return {
    row: row(values),
    usualErrorRatio,
    latency: [],
    requests: [],
    range: "3h",
    bucketSeconds: 60,
    from: "2026-11-10T11:00:00Z",
    to: "2026-11-10T14:00:00Z",
  };
}

/** A part of a route's time. */
function part(values: Partial<TimePart>): TimePart {
  return {
    kind: "service",
    target: "POST /charges",
    service: "payments-api",
    callsPerRequest: 1,
    msPerRequest: 1180,
    usualMsPerRequest: 280,
    mostPerRequest: 1,
    nPlusOne: false,
    targets: 1,
    ...values,
  };
}

/** Where the time goes, with the parts a test gives. */
function time(parts: TimePart[], averageMs = 1840, usualAverageMs = 400): RouteTime {
  return { requests: 100, usualRequests: 100, maxRequests: 2000, averageMs, usualAverageMs, parts };
}

describe("routeSentence", () => {
  it("routeSentence_SlowerAndOnePartGrew_SaysHowMuchAndWhere", () => {
    const sentence = routeSentence(
      "POST /orders",
      "orders-api",
      figures({ p95Ms: 1840, usualP95Ms: 400 }),
      time([
        part({}),
        part({ kind: "own", target: "orders-api", service: "orders-api", msPerRequest: 160, usualMsPerRequest: 150 }),
      ]),
    );

    expect(sentence).toBe(
      "POST /orders answers in 1.84 s at the 95th percentile, five times its usual 400 ms. Each request waits about 900 ms longer on payments-api · POST /charges.",
    );
  });

  it("routeSentence_AsUsual_SaysSo", () => {
    expect(routeSentence("GET /health", "orders-api", figures({ p95Ms: 4, usualP95Ms: 4 }), null)).toBe(
      "GET /health answers in 4 ms at the 95th percentile, as usual.",
    );
  });

  it("routeSentence_ManyErrors_SaysTheirShareAgainstUsual", () => {
    expect(routeSentence("POST /orders", "orders-api", figures({ errorRatio: 0.04 }), null)).toContain(
      "4% of its requests fail with a 5xx answer, against 0.5% usually.",
    );
  });

  it("routeSentence_NoMetrics_TellsFromTheTraces", () => {
    expect(routeSentence("POST /orders", "orders-api", null, time([], 610, 280))).toBe(
      "POST /orders's traced requests take 610 ms on average, against 280 ms before.",
    );
  });

  it("routeSentence_NothingAtAll_SaysNoRequestWasAnswered", () => {
    expect(routeSentence("POST /orders", "orders-api", null, null)).toBe(
      "POST /orders answered no request in this range.",
    );
  });
});

describe("grownPart", () => {
  it("grownPart_SmallGrowth_IsNone", () => {
    expect(grownPart(time([part({ msPerRequest: 300, usualMsPerRequest: 280 })]))).toBeNull();
  });

  it("grownPart_SeveralGrew_PicksTheLargestGrowth", () => {
    const sql = part({
      kind: "database",
      target: "SELECT invoices",
      service: null,
      msPerRequest: 220,
      usualMsPerRequest: 20,
    });

    expect(grownPart(time([sql, part({})]))?.part.target).toBe("POST /charges");
  });
});

describe("partName and partDetail", () => {
  it("partName_EachKind_ReadsAsPeopleSayIt", () => {
    expect(partName(part({}), "orders-api")).toBe("payments-api · POST /charges");
    expect(partName(part({ kind: "own" }), "orders-api")).toBe("orders-api's own code");
    expect(partName(part({ kind: "others" }), "orders-api")).toBe("Everything else");
    expect(partName(part({ kind: "host", target: "acquirer.example.net", service: null }), "orders-api")).toBe(
      "acquirer.example.net",
    );
  });

  it("partDetail_EachKind_SaysHowOftenARequestCallsIt", () => {
    expect(partDetail(part({ callsPerRequest: 12 }))).toBe("12 calls per request");
    expect(partDetail(part({ callsPerRequest: 1 }))).toBe("1 call per request");
    expect(partDetail(part({ kind: "own" }))).toBe("between calls");
    expect(partDetail(part({ kind: "others", targets: 6 }))).toBe("6 kinds of call");
  });
});

describe("waitingFigure", () => {
  it("waitingFigure_ServiceCalledMost_IsItsShareNowAndUsually", () => {
    expect(waitingFigure(time([part({ msPerRequest: 1178, usualMsPerRequest: 88 })], 1840, 400))).toEqual({
      label: "Waiting on payments-api",
      share: 1178 / 1840,
      usual: 88 / 400,
    });
  });

  it("waitingFigure_OnlyOwnCode_IsNone", () => {
    expect(waitingFigure(time([part({ kind: "own" })]))).toBeNull();
  });
});

describe("formatPerMinute", () => {
  it("formatPerMinute_Values_ReadShort", () => {
    expect(formatPerMinute(1240)).toBe("1.2k");
    expect(formatPerMinute(610.4)).toBe("610");
    expect(formatPerMinute(0.42)).toBe("0.4");
    expect(formatPerMinute(null)).toBe("—");
  });
});
