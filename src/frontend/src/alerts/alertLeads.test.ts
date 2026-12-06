import { describe, expect, it } from "vitest";

import {
  around,
  errorQuery,
  exploreLogs,
  exploreTraces,
  hostResources,
  messagePhrase,
  routePath,
  serviceQuery,
  stepEndingAt,
  stepStartingAt,
  thingOf,
  withWindow,
} from "./alertLeads";

const block = { kind: "service" as const, name: "Orders API", part: null, id: "service:production/Orders API" };

describe("where the marks of an alert lead", () => {
  it("exploreLogs_QueryAndWindow_AreInTheAddress", () => {
    const address = exploreLogs("service:orders level>=error", {
      from: "2026-11-10T07:00:00Z",
      to: "2026-11-10T07:01:00Z",
    });
    const params = new URLSearchParams(address.slice(address.indexOf("?") + 1));

    expect(address.startsWith("/explore/logs?")).toBe(true);
    expect(params.get("q")).toBe("service:orders level>=error");
    expect(params.get("from")).toBe("2026-11-10T07:00:00Z");
    expect(params.get("to")).toBe("2026-11-10T07:01:00Z");
  });

  it("exploreTraces_IsExploresTraces", () => {
    expect(exploreTraces("service:orders", { from: "a", to: "b" })).toBe(
      "/explore/traces?q=service%3Aorders&from=a&to=b",
    );
  });

  it("serviceQuery_NameWithSpacesAndEnvironment_QuotesTheNameAndAddsTheEnvironment", () => {
    expect(serviceQuery({ block, service: "Orders API", environment: "production" })).toBe(
      'service:"Orders API" env:production',
    );
    expect(serviceQuery({ block, service: null, environment: null })).toBe('service:"Orders API"');
    expect(errorQuery({ block, service: "orders", environment: null })).toBe("service:orders level>=error");
  });

  it("steps_EndAndStart_AreTheStepBeforeOrAfterThePoint", () => {
    expect(stepEndingAt("2026-11-10T07:01:00Z", 60)).toEqual({
      from: "2026-11-10T07:00:00.000Z",
      to: "2026-11-10T07:01:00.000Z",
    });
    expect(stepStartingAt("2026-11-10T07:00:00Z", 3600)).toEqual({
      from: "2026-11-10T07:00:00.000Z",
      to: "2026-11-10T08:00:00.000Z",
    });
    expect(around("2026-11-10T07:00:00Z")).toEqual({
      from: "2026-11-10T06:59:00.000Z",
      to: "2026-11-10T07:01:00.000Z",
    });
  });

  it("thingOf_EachKind_IsItsPage", () => {
    expect(thingOf(block)).toBe("/services/Orders%20API");
    expect(thingOf({ ...block, kind: "host", name: "web-01" })).toBe("/hosts/web-01");
  });

  it("routePath_MethodAndRoute_IsTheRoutesOwnPage", () => {
    expect(routePath("orders-api", "POST", "/orders")).toBe("/services/orders-api/routes/POST%20%2Forders");
    expect(routePath("orders-api", null, "/orders")).toBe("/services/orders-api/routes/%2Forders");
    expect(hostResources("web 01")).toBe("/hosts/web%2001/resources");
  });

  it("withWindow_ReplacesTheRange", () => {
    expect(withWindow("/hosts/web-01/resources?range=24h&x=1", { from: "a", to: "b" })).toBe(
      "/hosts/web-01/resources?x=1&from=a&to=b",
    );
  });

  it("messagePhrase_LongMessageOverLines_QuotesItsFirstLineCutAtAWord", () => {
    const words = Array.from({ length: 60 }, (_, index) => `word${index}`).join(" ");
    const phrase = messagePhrase(`${words}\n   at Payments.Charge() in Charge.cs:line 42`);

    // A query is at most 2,000 characters; the first line, cut at a word near 200, still finds the record.
    expect(phrase.startsWith('"word0 word1')).toBe(true);
    expect(phrase.length).toBeLessThanOrEqual(202);
    expect(phrase).not.toContain("Payments.Charge");
    expect(words.startsWith(phrase.slice(1, -1))).toBe(true);
    expect(phrase.slice(1, -1).endsWith(" ")).toBe(false);
  });

  it("messagePhrase_ShortMessage_QuotesItWhole", () => {
    expect(messagePhrase("Timeout calling card-processor after 30000 ms")).toBe(
      '"Timeout calling card-processor after 30000 ms"',
    );
    expect(messagePhrase("x".repeat(300))).toBe(`"${"x".repeat(200)}"`);
  });
});
