import type { LogEntry, Trace, TraceDurations, TraceSpan, TracesPage } from "../api/types";

/** The trace ID of the failed checkout the tests use. */
export const checkoutId = "4bf92f3577b34da6a3ce929d0e0e4736";

/** A span of the failed checkout; times in milliseconds after 12:00:00 UTC on 9 November 2026. */
export function testSpan(
  id: string,
  parent: string | null,
  service: string,
  name: string,
  start: number,
  duration: number,
  extra: Partial<TraceSpan> = {},
): TraceSpan {
  return {
    spanId: id,
    parentSpanId: parent,
    name,
    kind: parent === null ? "Server" : "Client",
    start: new Date(Date.UTC(2026, 10, 9, 12, 0, 0, start)).toISOString(),
    durationMs: duration,
    status: "Unset",
    statusMessage: null,
    service,
    environment: "production",
    host: "web-02",
    attributes: {},
    resourceAttributes: { "service.name": service },
    events: [],
    links: [],
    dropped: { attributes: 0, events: 0, links: 0 },
    depth: 0,
    children: 0,
    missingParent: false,
    ...extra,
  };
}

/**
 * A checkout that failed because psp-client timed out, with one span whose parent never arrived. The spans come in the
 * server's tree order, each with its depth (VEY-68).
 */
export const checkoutTrace: Trace = {
  traceId: checkoutId,
  spans: [
    testSpan("0000000000000001", null, "checkout-web", "POST /api/checkout", 0, 1840, {
      status: "Error",
      children: 1,
    }),
    testSpan("0000000000000002", "0000000000000001", "payments-gateway", "POST /payments", 52, 1774, {
      status: "Error",
      depth: 1,
      children: 2,
    }),
    testSpan("0000000000000004", "0000000000000002", "postgres", "SELECT payments.customer", 63, 14, { depth: 2 }),
    testSpan("0000000000000003", "0000000000000002", "psp-client", "POST /authorize", 110, 1606, {
      status: "Error",
      depth: 2,
      attributes: { "http.route": "/authorize", "http.response.status_code": "504" },
      events: [
        {
          timestamp: new Date(Date.UTC(2026, 10, 9, 12, 0, 1, 712)).toISOString(),
          name: "exception",
          attributes: {
            "exception.type": "System.TimeoutException",
            "exception.message": "The PSP did not answer within 1.5 s",
          },
        },
      ],
    }),
    testSpan("0000000000000005", "00000000000000ff", "inventory", "reserve stock", 84, 14, { missingParent: true }),
  ],
  summary: {
    start: "2026-11-09T12:00:00.000Z",
    durationMs: 1840,
    spans: 5,
    failed: 3,
    missingParents: 1,
    missingParentServices: ["inventory"],
    services: [
      { service: "checkout-web", spans: 1 },
      { service: "inventory", spans: 1 },
      { service: "payments-gateway", spans: 1 },
      { service: "postgres", spans: 1 },
      { service: "psp-client", spans: 1 },
    ],
    criticalPath: ["0000000000000001", "0000000000000002", "0000000000000003", "0000000000000004"],
    cause: "0000000000000003",
    repeats: [],
  },
};

/**
 * The checkout with an N+1 (VEY-99): its customer read ran twelve times under POST /payments. The server folds the runs
 * into the first one's row (VEY-166), which says what it stands for; the others are read when the row is opened.
 */
export const checkoutWithRepeat: Trace = {
  ...checkoutTrace,
  spans: checkoutTrace.spans.map((span) =>
    span.spanId === "0000000000000004"
      ? {
          ...span,
          fold: {
            count: 12,
            totalMs: 168,
            medianMs: 12,
            maxMs: 31,
            slowestSpanId: "00000000000000a7",
            failed: 0,
            until: "2026-11-09T12:00:00.400Z",
          },
        }
      : span,
  ),
  summary: {
    ...checkoutTrace.summary,
    spans: 16,
    repeats: [
      {
        parentSpanId: "0000000000000002",
        statement: "SELECT c.Name FROM Billing.Customer c WHERE c.Id = @p0",
        count: 12,
        totalMs: 168,
        medianMs: 12,
        maxMs: 31,
        firstSpanId: "0000000000000004",
        slowestSpanId: "00000000000000a7",
        language: "dotnet",
        dbSystem: "postgresql",
      },
    ],
  },
};

/** The runs the folded customer read stands for, as the server pages them by start (VEY-166). */
export function customerRuns(order: "start" | "slowest", offset: number, limit: number): TraceSpan[] {
  const runs = [
    ...checkoutTrace.spans.slice(2, 3),
    ...Array.from({ length: 11 }, (_, at) =>
      testSpan(
        `00000000000000a${at.toString(16)}`,
        "0000000000000002",
        "postgres",
        "SELECT payments.customer",
        80 + at * 25,
        at === 7 ? 31 : 12,
        {
          depth: 2,
        },
      ),
    ),
  ];
  const ordered = order === "slowest" ? [...runs].sort((a, b) => b.durationMs - a.durationMs) : runs;

  return ordered.slice(offset, offset + limit);
}

/** The failed checkout as the server answers with `errorsOnly`: the failed spans and the spans above them. */
export const checkoutErrors: Trace = {
  ...checkoutTrace,
  spans: checkoutTrace.spans
    .filter((span) => span.status === "Error")
    .map((span) => (span.spanId === "0000000000000002" ? { ...span, children: 1 } : span)),
};

/** A page of the trace list with the failed checkout and a quick one. */
export const tracesPage: TracesPage = {
  items: [
    {
      traceId: checkoutId,
      rootSpanId: "0000000000000001",
      name: "POST /api/checkout",
      service: "checkout-web",
      environment: "production",
      start: "2026-11-09T12:00:00.000Z",
      durationMs: 1840,
      failed: true,
      spans: 27,
      failedSpans: 4,
      cause: { service: "psp-client", spanName: "POST /authorize", message: "The PSP did not answer" },
      services: [
        { service: "payments-gateway", spans: 12 },
        { service: "psp-client", spans: 8 },
      ],
    },
    {
      traceId: "00000000000000000000000000000abc",
      rootSpanId: "0000000000000009",
      name: "GET /health",
      service: "orders-api",
      environment: "production",
      start: "2026-11-09T11:59:00.000Z",
      durationMs: 3,
      failed: false,
      spans: 1,
      failedSpans: 0,
      cause: null,
      services: [{ service: "orders-api", spans: 1 }],
    },
  ],
  nextCursor: null,
};

/** The chart's points: one failed trace, one slow, one quick. */
export const durations: TraceDurations = {
  points: [
    { traceId: checkoutId, start: "2026-11-09T12:00:00.000Z", durationMs: 1840, failed: true },
    { traceId: "00000000000000000000000000000def", start: "2026-11-09T11:30:00.000Z", durationMs: 900, failed: false },
    { traceId: "00000000000000000000000000000abc", start: "2026-11-09T11:59:00.000Z", durationMs: 3, failed: false },
  ],
  read: 3,
  maxRead: 20000,
  p95Ms: 900,
  failed: 1,
  slow: 1,
};

/** A log record of the psp-client span. */
export const pspLog: LogEntry = {
  id: 7,
  timestamp: "2026-11-09T12:00:01.726Z",
  observedTimestamp: "2026-11-09T12:00:01.726Z",
  severity: "Error",
  severityText: "Error",
  body: "Authorization failed: TimeoutException after 1500 ms",
  serviceName: "psp-client",
  environment: "production",
  traceId: checkoutId,
  spanId: "0000000000000003",
  attributes: {},
  resourceAttributes: {},
};

/** The trace ID of the cancelled search the tests use (VEY-217). */
export const searchId = "d8b31ab3c0ffee00d8b31ab3c0ffee00";

/** The German message of SQL Server error 3980, as the cancelled search's query recorded it. */
const batchAborted =
  "Fehler beim Ausführen der Anforderung, weil der Batch abgebrochen wurde. Möglicherweise wurde ein Abbruchsignal " +
  "vom Client gesendet, oder eine andere Anforderung wird in derselben Sitzung ausgeführt, sodass die Sitzung " +
  "ausgelastet ist.\r\nDer Vorgang wurde vom Benutzer abgebrochen.";

/**
 * A search a browser cancelled by typing on (VEY-217): the API waited on a query, the browser went away, the query was
 * cancelled with SQL error 3980, nothing handled it, and the error page answered 500. The database ran on the API's own
 * machine, reached as 127.0.0.1.
 */
export const cancelledSearch: Trace = {
  traceId: searchId,
  spans: [
    testSpan("1000000000000001", null, "vpower2-api", "GET Error", 0, 302, {
      status: "Error",
      host: "VPowerWeb",
      children: 1,
      attributes: {
        "http.route": "Error",
        "http.request.method": "GET",
        "url.path": "/api/global-search",
        "http.response.status_code": "500",
        "user_agent.original": "Mozilla/5.0",
      },
      resourceAttributes: { "service.name": "vpower2-api", "host.name": "VPowerWeb" },
    }),
    testSpan("1000000000000002", "1000000000000001", "vpower2-api", "VPower2_0", 209, 78, {
      status: "Error",
      statusMessage: batchAborted,
      host: "VPowerWeb",
      depth: 1,
      attributes: {
        "db.system.name": "microsoft.sql_server",
        "db.namespace": "VPower2_0",
        "db.query.summary": "SELECT Users",
        "server.address": "127.0.0.1",
      },
    }),
  ],
  summary: {
    start: new Date(Date.UTC(2026, 10, 9, 12, 0, 0, 0)).toISOString(),
    durationMs: 302,
    spans: 2,
    failed: 2,
    missingParents: 0,
    missingParentServices: [],
    services: [{ service: "vpower2-api", spans: 2 }],
    criticalPath: ["1000000000000001", "1000000000000002"],
    cause: "1000000000000002",
    repeats: [],
    diagnosis: {
      id: "sqlserver-request-cancelled",
      headline: "The caller cancelled the request, so SQL Server stopped its query.",
      meaning:
        "The client went away or gave up before the answer was ready: a browser that sent a newer request, a closed " +
        "tab, or a caller timeout. The application passed the request's cancellation on to the query, and SQL Server " +
        "aborted the batch with error 3980. The database itself is fine; the request failed only because nothing " +
        "handled the cancellation.",
      fix: [
        "Treat a cancelled request as cancelled: when HttpContext.RequestAborted has fired, catch " +
          "OperationCanceledException and SQL error 3980, answer 499, and log nothing.",
        "If people type into a search box, wait until they pause before sending a request, so fewer requests are " +
          "cancelled.",
        "Ignore a hint to add EnableRetryOnFailure: a retry would run the query again for a caller that has already " +
          "gone.",
      ],
      spanId: "1000000000000002",
    },
  },
};

/** The unhandled error the cancelled search's API wrote, with its stack (VEY-217). */
export const searchErrorLog: LogEntry = {
  id: 9001,
  timestamp: "2026-11-09T12:00:00.300Z",
  observedTimestamp: "2026-11-09T12:00:00.300Z",
  severity: "Error",
  severityText: "Error",
  body: "An unhandled exception has occurred while executing the request.",
  serviceName: "vpower2-api",
  environment: "production",
  traceId: searchId,
  spanId: "1000000000000001",
  attributes: {
    "exception.type": "System.InvalidOperationException",
    "exception.message": "An exception has been raised that is likely due to a transient failure.",
    "exception.stacktrace": [
      "System.InvalidOperationException: An exception has been raised that is likely due to a transient failure.",
      "   at Microsoft.EntityFrameworkCore.Query.Internal.SingleQueryingEnumerable`1.AsyncEnumerator.MoveNextAsync()",
      "   at VPower.Api.Services.AccessControlService.CanSeeAsync(Int32 id) in D:\\Src\\AccessControlService.cs:line 120",
      "   at VPower.Api.Controllers.GlobalSearchController.Search(String q) in D:\\Src\\GlobalSearchController.cs:line 56",
    ].join("\n"),
  },
  resourceAttributes: {},
};

/** A span of the order request, `at` and `ms` in milliseconds from its start. */
export function orderSpan(
  spanId: string,
  parentSpanId: string | null,
  name: string,
  at: number,
  ms: number,
  more: Partial<TraceSpan> = {},
): TraceSpan {
  return {
    spanId,
    parentSpanId,
    name,
    kind: "Internal",
    start: new Date(Date.UTC(2026, 11, 15, 10) + at).toISOString(),
    durationMs: ms,
    service: "shop-api",
    host: "web-01",
    attributes: {},
    depth: 0,
    layer: "backend",
    ...more,
  } as TraceSpan;
}

/** POST /api/orders: its own code, two statements, a call into inventory-api, and a payment Veyra cannot see into. */
export const orderSpans: TraceSpan[] = [
  orderSpan("a", null, "POST /api/orders", 0, 700, { kind: "Server" }),
  orderSpan("b", "a", "OrdersController.Create", 60, 640),
  orderSpan("c", "b", "OrdersService.Save", 100, 470),
  orderSpan("d", "c", "SELECT orders", 150, 60, {
    kind: "Client",
    layer: "database",
    attributes: { "db.namespace": "orders-db", "server.address": "sql-prod-01" },
  }),
  orderSpan("e", "c", "INSERT order_lines", 210, 70, {
    kind: "Client",
    layer: "database",
    attributes: {
      "db.namespace": "orders-db",
      "server.address": "sql-prod-01",
      "db.query.text": "INSERT INTO order_lines (order_id, sku, qty) VALUES (@id, @sku, @qty)",
      "db.query.summary": "INSERT order_lines",
    },
  }),
  orderSpan("f", "c", "POST /reserve", 280, 290, { kind: "Client", layer: "network" }),
  orderSpan("g", "f", "ReserveStock", 290, 280, { kind: "Server", service: "inventory-api", depth: 4, children: 1 }),
  orderSpan("h", "g", "UPDATE stock", 400, 60, {
    kind: "Client",
    service: "inventory-api",
    layer: "database",
    attributes: { "db.namespace": "stock-db", "server.address": "sql-prod-02" },
  }),
  orderSpan("i", "b", "POST /charge", 570, 130, {
    kind: "Client",
    layer: "other",
    attributes: { "peer.service": "payments-api" },
  }),
];

/** The order request under a click on Save order, with the split the server drew for it. */
export const orderClick: Trace = {
  traceId: "click",
  spans: [
    orderSpan("z", null, "Save order", -500, 1840, { layer: "browser", service: "shop-web" }),
    ...orderSpans.map((span) => (span.spanId === "a" ? { ...span, parentSpanId: "z" } : span)),
  ],
  summary: {
    start: new Date(Date.UTC(2026, 11, 15, 10) - 500).toISOString(),
    durationMs: 1840,
    split: {
      totalMs: 1840,
      browserMs: 930,
      browserBeforeMs: 120,
      browserAfterMs: 810,
      networkMs: 210,
      network: { dnsMs: 20, connectMs: 90, tlsMs: 50 },
      backendMs: 380,
      databaseMs: 190,
      otherMs: 130,
      startsAt: "click",
      action: "Save order",
      statements: 3,
      otherTargets: ["payments-api"],
    },
  },
} as unknown as Trace;
