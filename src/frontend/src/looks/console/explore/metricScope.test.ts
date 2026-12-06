import { describe, expect, it } from "vitest";

import type { LogQueryTerm } from "../../../api/types";
import { metricScope } from "./metricScope";

/** A term as the server gives it. */
function term(field: LogQueryTerm["field"], value: string): LogQueryTerm {
  return { field, op: ":", value, key: null, start: 0, end: 0 };
}

describe("metricScope", () => {
  it("metricScope_ServiceHostAndEnvironment_KeepTheMetricsToThem", () => {
    expect(metricScope([term("service", "orders"), term("host", "web-1"), term("environment", "production")])).toEqual({
      service: "orders",
      host: "web-1",
      environment: "production",
    });
  });

  it("metricScope_NoLabelTerm_IsNull", () => {
    expect(metricScope([])).toBeNull();
  });
});
