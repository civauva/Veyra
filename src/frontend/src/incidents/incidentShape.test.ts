import { describe, expect, it } from "vitest";

import type { ChartLine, IncidentSummary } from "../api/types";
import {
  addressName,
  effectLine,
  incidentPath,
  incidentTime,
  listWords,
  openIncidentPart,
  spreadSentence,
  thingKey,
  togetherLines,
  viaWords,
} from "./incidentShape";
import { checkoutContext, checkoutSummary } from "./testIncidents";

const [cause, orders, billing] = checkoutSummary.things as [
  IncidentSummary["things"][number],
  IncidentSummary["things"][number],
  IncidentSummary["things"][number],
];

describe("incidentPath", () => {
  it("addresses Now, the timeline, and each thing by the name its page uses", () => {
    expect(incidentPath("inc-51")).toBe("/incidents/inc-51");
    expect(incidentPath("inc-51", "timeline")).toBe("/incidents/inc-51/timeline");
    expect(incidentPath("inc-51", cause)).toBe("/incidents/inc-51/database/microsoft.sql_server%20sql-01");
    expect(incidentPath("inc-51", orders)).toBe("/incidents/inc-51/service/orders-api");
  });

  it("names a container with its host, as its page does", () => {
    expect(addressName({ ...orders, id: "container::web-01/shop-api", kind: "container", name: "shop-api" })).toBe(
      "web-01/shop-api",
    );
  });
});

describe("openIncidentPart", () => {
  it("opens the thing the address names, and Now for anything else", () => {
    expect(openIncidentPart(checkoutSummary, "database", "microsoft.sql_server sql-01")).toEqual({
      kind: "thing",
      thing: cause,
    });
    expect(openIncidentPart(checkoutSummary, "timeline", undefined)).toEqual({ kind: "timeline" });
    expect(openIncidentPart(checkoutSummary, "service", "nobody")).toEqual({ kind: "now" });
    expect(openIncidentPart(null, "service", "orders-api")).toEqual({ kind: "now" });
    expect(openIncidentPart(checkoutSummary, undefined, undefined)).toEqual({ kind: "now" });
  });
});

describe("effectLine", () => {
  it("says what the things that depend on the cause feel, against their threshold", () => {
    expect(effectLine(checkoutSummary)).toBe("orders-api: latency 2.8 s, threshold 1 s");
  });

  it("says how long a resolved incident lasted", () => {
    expect(effectLine({ ...checkoutSummary, state: "resolved", resolvedAt: "2026-11-07T07:30:00.000Z" })).toMatch(
      /^Resolved after 18 min/,
    );
  });
});

describe("spreadSentence", () => {
  it("names the cause, what depends on it, and what ends it", () => {
    const sentence = spreadSentence(checkoutSummary);

    expect(sentence).toMatch(/^SQL Server sql-01: 14 sessions are blocked\. /);
    expect(sentence).toContain("orders-api and billing-api depend on it, so they suffer too.");
    expect(sentence).toContain("Fixing sql-01 first should end the incident");
  });

  it("says a resolved incident is over", () => {
    expect(spreadSentence({ ...checkoutSummary, state: "resolved" })).toBe(
      "It is over: every alert of sql-01, orders-api, and billing-api resolved.",
    );
  });
});

describe("words", () => {
  it("joins names as people say them", () => {
    expect(listWords(["a"])).toBe("a");
    expect(listWords(["a", "b"])).toBe("a and b");
    expect(listWords(["a", "b", "c"])).toBe("a, b, and c");
  });

  it("says how a thing depends on the cause", () => {
    expect(viaWords(orders, cause)).toBe("calls sql-01");
    expect(viaWords({ ...billing, via: "runs-on" }, cause)).toBe("runs on sql-01");
    expect(viaWords({ ...billing, via: null }, cause)).toBe("opened soon after");
  });
});

describe("togetherLines", () => {
  it("scales each thing's first chart to its own peak, in the strip's order", () => {
    const lines = togetherLines(checkoutSummary, checkoutContext);

    expect(lines.map((one) => one.line.label)).toEqual([
      "sql-01 blocked sessions",
      "orders-api latency p95",
      "billing-api latency p95",
    ]);
    expect(Math.max(...lines.map((one) => Math.max(...one.line.points.map((point) => point.value ?? 0))))).toBe(1);
    expect(togetherLines(checkoutSummary, null)).toEqual([]);
  });

  it("gives containers of one name on two hosts each its own chart", () => {
    const container = (host: string) => ({
      ...orders,
      id: `container::${host}/shop-api`,
      kind: "container",
      name: "shop-api",
      label: "shop-api",
    });
    const chart = (host: string, peak: number) => ({
      title: `CPU on ${host}`,
      block: { kind: "container" as const, name: "shop-api", part: host, id: `container:production/${host}/shop-api` },
      unit: "percent" as const,
      lines: [
        {
          ...(checkoutContext.charts[0]?.lines[0] as ChartLine),
          label: `${host} cpu`,
          points: [{ at: "t", value: peak }],
        },
      ],
    });
    const summary = { ...checkoutSummary, things: [container("web-02"), container("web-01")] };
    const context = { ...checkoutContext, charts: [chart("web-01", 1), chart("web-02", 2)] };

    expect(togetherLines(summary, context).map((one) => one.line.label)).toEqual([
      "shop-api cpu on web-02",
      "shop-api cpu on web-01",
    ]);
  });
});

describe("thingKey", () => {
  it("keys a thing by its id, or by its leading alert when it has no page", () => {
    expect(thingKey({ ...orders, id: "container::web-01/shop-api" })).toBe("container::web-01/shop-api");
    expect(thingKey({ ...orders, id: null, alertId: "alert-7" })).toBe("alert-7");
  });
});

describe("incidentTime", () => {
  const resolved = {
    ...checkoutSummary,
    state: "resolved" as const,
    openedAt: "2026-11-07T07:12:00.000Z",
    resolvedAt: "2026-11-07T07:40:00.000Z",
  };

  it("gives a resolved incident's links its own stretch when the address names no range", () => {
    expect(Object.fromEntries(incidentTime(resolved, new URLSearchParams()))).toEqual({
      from: "2026-11-07T06:42:00.000Z",
      to: "2026-11-07T07:50:00.000Z",
    });
  });

  it("keeps the range the address names, and an open incident's shared range", () => {
    expect(incidentTime(resolved, new URLSearchParams("range=7d")).toString()).toBe("range=7d");
    expect(incidentTime({ ...checkoutSummary, resolvedAt: null }, new URLSearchParams()).toString()).toBe("");
    expect(incidentTime(null, new URLSearchParams()).toString()).toBe("");
  });
});
