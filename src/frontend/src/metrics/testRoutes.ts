import type {
  LatencyMap,
  RequestPoints,
  RouteFigures,
  RouteRequests,
  RouteRow,
  RouteTable,
  RouteTime,
} from "../api/client";

/*
 * A service's routes as the instruments' reads answer them (ADR 0058), for the tests of the Routes area and a route's
 * page: `checkout`, with `POST /orders` slower than usual in the last quarter of a fixed hour.
 */

/** The start of the fixed hour. */
export const hourFrom = "2026-11-10T11:00:00.000Z";

/** The end of the fixed hour. */
export const hourTo = "2026-11-10T12:00:00.000Z";

/** The starts of the hour's twelve 5-minute steps. */
const steps = Array.from({ length: 12 }, (_, step) => new Date(Date.parse(hourFrom) + step * 300_000).toISOString());

/** A route row with the figures given. */
function routeRow(method: string, route: string, p95Ms: number, share: number): RouteRow {
  return {
    method,
    route,
    requests: 600,
    requestsPerMinute: 10,
    errorRatio: route === "/orders" ? 0.02 : 0,
    p50Ms: p95Ms / 3,
    p95Ms,
    p99Ms: p95Ms * 2,
    totalSeconds: share * 100,
    shareOfTime: share,
    usualRequestsPerMinute: 9,
    usualP95Ms: route === "/orders" ? p95Ms / 3 : p95Ms,
    p95: { label: "p95", latest: p95Ms, points: steps.map((at) => ({ at, value: p95Ms })) },
  };
}

/** `checkout`'s routes, slowest first. */
export const routeTable: RouteTable = {
  range: "1h",
  bucketSeconds: 300,
  sort: "-p95",
  total: 2,
  routes: [routeRow("POST", "/orders", 1200, 0.7), routeRow("GET", "/health", 4, 0.01)],
  from: hourFrom,
  to: hourTo,
  pickFrom: hourFrom,
  pickTo: hourTo,
};

/** `checkout`'s latency map: fast, with a slow band in the last quarter. */
export const latencyMap: LatencyMap = {
  range: "1h",
  bucketSeconds: 300,
  boundsMs: [100, 1000],
  columns: steps.map((at, step) => ({
    at,
    counts: step >= 9 ? [20, 10, 6] : [40, 5, 0],
    requests: step >= 9 ? 36 : 45,
    p95Ms: step >= 9 ? 1400 : 300,
  })),
  requests: 516,
  maxCount: 40,
  from: hourFrom,
  to: hourTo,
};

/** `POST /orders`: its figures. */
export const routeFigures: RouteFigures = {
  row: routeRow("POST", "/orders", 1200, 0.7),
  usualErrorRatio: 0.01,
  latency: [],
  requests: [],
  range: "1h",
  bucketSeconds: 300,
  from: hourFrom,
  to: hourTo,
};

/** `POST /orders`: where its time goes, payments-api grown. */
export const routeTime: RouteTime = {
  requests: 600,
  usualRequests: 540,
  maxRequests: 2000,
  averageMs: 1100,
  usualAverageMs: 400,
  parts: [
    {
      kind: "service",
      target: "POST /charges",
      service: "payments-api",
      callsPerRequest: 1,
      msPerRequest: 900,
      usualMsPerRequest: 200,
      mostPerRequest: 1,
      nPlusOne: false,
      targets: 1,
    },
    {
      kind: "database",
      target: "SELECT invoices",
      service: null,
      callsPerRequest: 12,
      msPerRequest: 150,
      usualMsPerRequest: 140,
      mostPerRequest: 12,
      nPlusOne: true,
      targets: 1,
      summarized: true,
    },
    {
      kind: "host",
      target: "psp.example.com",
      service: null,
      callsPerRequest: 1,
      msPerRequest: 40,
      usualMsPerRequest: 40,
      mostPerRequest: 1,
      nPlusOne: false,
      targets: 1,
    },
    {
      kind: "own",
      target: "checkout",
      service: "checkout",
      callsPerRequest: 0,
      msPerRequest: 50,
      usualMsPerRequest: 60,
      mostPerRequest: 0,
      nPlusOne: false,
      targets: 1,
    },
    {
      kind: "others",
      target: "",
      service: null,
      callsPerRequest: 3,
      msPerRequest: 10,
      usualMsPerRequest: 9,
      mostPerRequest: 1,
      nPlusOne: false,
      targets: 4,
    },
  ],
};

/** The dots of `POST /orders`. */
export const routePoints: RequestPoints = {
  points: [
    { traceId: "a".repeat(32), spanId: "a".repeat(16), start: steps[10] ?? hourFrom, durationMs: 1400, failed: true },
    { traceId: "b".repeat(32), spanId: "b".repeat(16), start: steps[2] ?? hourFrom, durationMs: 200, failed: false },
  ],
  read: 600,
  maxRead: 20_000,
  p95Ms: 1200,
  failed: 1,
  slow: 1,
};

/** The slowest requests of `POST /orders`. */
export const routeRequests: RouteRequests = {
  read: 600,
  maxRead: 20_000,
  order: "slowest",
  requests: [
    {
      traceId: "a".repeat(32),
      spanId: "a".repeat(16),
      start: steps[10] ?? hourFrom,
      durationMs: 1400,
      failed: true,
      statusCode: 500,
      instance: "checkout-1",
      environment: "production",
      spans: 46,
      waitingOn: { kind: "service", target: "POST /charges", service: "payments-api", calls: 1, ms: 1100 },
    },
  ],
};
