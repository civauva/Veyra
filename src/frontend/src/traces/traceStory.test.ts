import { describe, expect, it } from "vitest";

import type { LogEntry, Trace, TraceSpan } from "../api/types";
import { databaseOf, errorFrames, laneOf, requestTitle, runsOn, storyOf, storyStrip } from "./traceStory";

const start = Date.parse("2026-12-08T10:00:00.000Z");

/** A span of the failed search: offsets and durations in milliseconds from the trace's start. */
function span(partial: Partial<TraceSpan> & { spanId: string; at: number; ms: number }): TraceSpan {
  const { at, ms, ...rest } = partial;

  return {
    parentSpanId: null,
    name: "GET",
    kind: "Server",
    start: new Date(start + at).toISOString(),
    durationMs: ms,
    status: "Unset",
    statusMessage: null,
    service: "vpower2-api",
    environment: "production",
    host: "VPowerWeb",
    attributes: {},
    resourceAttributes: { "host.name": "VPowerWeb" },
    events: [],
    links: [],
    dropped: { attributes: 0, events: 0, links: 0 },
    depth: 0,
    children: 0,
    missingParent: false,
    ...rest,
  };
}

const request = span({
  spanId: "r",
  at: 0,
  ms: 302,
  name: "GET Error",
  status: "Error",
  attributes: {
    "http.route": "Error",
    "http.request.method": "GET",
    "url.path": "/api/global-search",
    "http.response.status_code": "500",
    "user_agent.original": "Mozilla/5.0",
  },
});

const query = span({
  spanId: "q",
  parentSpanId: "r",
  at: 209,
  ms: 78,
  name: "VPower2_0",
  kind: "Client",
  status: "Error",
  depth: 1,
  attributes: {
    "db.system.name": "microsoft.sql_server",
    "db.namespace": "VPower2_0",
    "db.query.summary": "SELECT Users",
    "server.address": "127.0.0.1",
  },
});

const trace: Trace = {
  traceId: "d8b31ab3000000000000000000000000",
  spans: [request, query],
  summary: {
    start: new Date(start).toISOString(),
    durationMs: 302,
    spans: 2,
    failed: 2,
    missingParents: 0,
    missingParentServices: [],
    services: [{ service: "vpower2-api", spans: 2 }],
    criticalPath: ["r", "q"],
    cause: "q",
    repeats: [],
    diagnosis: {
      id: "sqlserver-request-cancelled",
      headline: "The caller cancelled the request, so SQL Server stopped its query.",
      meaning: "The client went away.",
      fix: ["Treat a cancelled request as cancelled."],
      spanId: "q",
    },
  },
};

const stack = [
  "System.InvalidOperationException: An exception has been raised that is likely due to a transient failure.",
  "   at Microsoft.EntityFrameworkCore.Query.Internal.SingleQueryingEnumerable`1.AsyncEnumerator.MoveNextAsync()",
  "   at VPower.Api.Services.AccessControlService.CanSeeAsync(Int32 id) in D:\\Src\\AccessControlService.cs:line 120",
  "   at VPower.Api.Controllers.GlobalSearchController.Search(String q) in D:\\Src\\GlobalSearchController.cs:line 56",
].join("\n");

const line = {
  id: 7,
  timestamp: new Date(start + 300).toISOString(),
  severity: "Error",
  body: "An unhandled exception has occurred while executing the request.",
  attributes: { "exception.stacktrace": stack },
} as unknown as LogEntry;

describe("requestTitle", () => {
  it("requestTitle_AnsweredByTheErrorPage_IsTheMethodAndThePathAsked", () => {
    expect(requestTitle(request)).toBe("GET /api/global-search");
  });

  it("requestTitle_OwnRoute_IsTheSpansName", () => {
    expect(requestTitle({ ...request, name: "GET /orders/{id}", attributes: { "http.route": "/orders/{id}" } })).toBe(
      "GET /orders/{id}",
    );
  });
});

describe("runsOn", () => {
  it("runsOn_LoopbackAddress_IsTheCallersOwnMachine", () => {
    expect(runsOn(query, request)).toEqual({ host: "VPowerWeb", address: "127.0.0.1", local: true });
  });

  it("runsOn_OtherAddress_IsThatAddress", () => {
    const remote = { ...query, attributes: { ...query.attributes, "server.address": "sql01" } };

    expect(runsOn(remote, request)).toEqual({ host: "sql01", address: "sql01", local: false });
  });
});

describe("databaseOf", () => {
  it("databaseOf_SqlServerSpan_NamesTheEngineAndTheDatabase", () => {
    expect(databaseOf(query)).toEqual({ engine: "SQL Server", name: "VPower2_0", statement: "SELECT Users" });
  });

  it("databaseOf_SpanThatIsNoQuery_IsNull", () => {
    expect(databaseOf(request)).toBeNull();
  });
});

describe("errorFrames", () => {
  it("errorFrames_StackOfTheErrorLine_AreTheServicesOwnFramesInOrder", () => {
    expect(errorFrames([line], trace.spans).map((frame) => frame.place)).toEqual([
      "AccessControlService.cs:line 120",
      "GlobalSearchController.cs:line 56",
    ]);
  });
});

describe("storyOf", () => {
  it("storyOf_CancelledQuery_TellsWhatHappenedInOrder", () => {
    const story = storyOf(trace, [line]);

    expect(story.title).toBe("GET /api/global-search");
    expect(story.status).toBe(500);
    expect(story.errorPage).toBe(true);
    expect(story.cancelledAtMs).toBe(287);
    expect(story.failed?.spanId).toBe("q");
    expect(story.caller).toBe("Browser");
    expect(story.line?.id).toBe(7);
  });

  it("storyOf_NothingFailed_HasNoFailedSpan", () => {
    const ok = { ...trace, spans: [{ ...request, status: "Ok" as const }], summary: { ...trace.summary, failed: 0 } };

    expect(storyOf({ ...ok, summary: { ...ok.summary, cause: null, diagnosis: null } }, []).failed).toBeNull();
  });
});

describe("storyStrip", () => {
  it("storyStrip_CancelledQuery_DrawsTheRequestItsWaitItsFailureAndTheCancel", () => {
    const strip = storyStrip(trace, storyOf(trace, [line]));

    expect(strip.spans.map((one) => [one.id, one.role, one.lane, one.name, one.failed, one.parent])).toEqual([
      ["r", "Request", "vpower2-api", "GET /api/global-search", false, undefined],
      ["q", "Query", "SQL Server", "SELECT Users", true, "r"],
    ]);
    expect(strip.spans[1]?.words).toBe("78 ms · 3980");
    expect(strip.spans[0]?.phases?.map((phase) => [phase.kind, phase.label, phase.durationMs])).toEqual([
      ["own", "in the API · 209 ms", 209],
      ["wait", "waiting on SQL", 78],
      ["error", "→ 500", 15],
    ]);
    expect(strip.caption).toBe("When it was cancelled");
    expect(strip.flags).toEqual([
      {
        id: "cancel",
        at: new Date(start + 287).toISOString(),
        label: "Cancelled at 287 ms by the caller",
        tone: "warning",
      },
    ]);
  });

  it("laneOf_DatabaseSpan_IsItsEngine", () => {
    expect([laneOf(query), laneOf(request)]).toEqual(["SQL Server", "vpower2-api"]);
  });
});
