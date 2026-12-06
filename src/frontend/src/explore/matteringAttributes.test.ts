import { describe, expect, it } from "vitest";

import type { LogEntry, LogQueryTerm } from "../api/types";
import { matteringAttributes } from "./matteringAttributes";

/** A line carrying the attributes. */
function line(attributes: Record<string, string>): LogEntry {
  return {
    id: 1,
    timestamp: "2026-12-03T10:00:00Z",
    observedTimestamp: "2026-12-03T10:00:00Z",
    severity: "Error",
    severityText: null,
    body: "Payment failed",
    serviceName: "payments",
    environment: "production",
    traceId: null,
    spanId: null,
    attributes,
    resourceAttributes: {},
  };
}

describe("matteringAttributes", () => {
  it("matteringAttributes_QueryNamesAnAttribute_ShowsItFirst", () => {
    const terms: LogQueryTerm[] = [
      { field: "attribute", op: ":", value: "88412", key: "customer.id", start: 0, end: 17 },
    ];

    const shown = matteringAttributes(
      line({ "http.route": "/pay", "exception.type": "Timeout", "customer.id": "88412" }),
      terms,
    );

    expect(shown[0]).toEqual({ key: "customer.id", also: [], value: "88412" });
    expect(shown.filter((one) => one.key === "customer.id")).toHaveLength(1);
  });

  it("matteringAttributes_StackTrace_IsLeftToTheInspector", () => {
    const shown = matteringAttributes(line({ "exception.type": "Timeout", "exception.stacktrace": "at A" }), []);

    expect(shown.map((one) => one.key)).toEqual(["exception.type"]);
  });

  it("matteringAttributes_ManyAttributes_ShowsFour", () => {
    const shown = matteringAttributes(line({ a: "1", b: "2", c: "3", d: "4", e: "5", f: "6" }), []);

    expect(shown).toHaveLength(4);
  });
});
