import { describe, expect, it } from "vitest";

import type { LogQueryStage } from "../api/types";
import { formatMeasure, groupLabel, groupQuery, measureWords, stageWords, withoutStage } from "./groupWords";

/** `service:orders | count by env, Tenant` as the server parses it. */
const byTenant: LogQueryStage = {
  groupBy: [
    { field: "environment", name: "env", start: 26, end: 29 },
    { field: "attribute", name: "Tenant", start: 31, end: 37 },
  ],
  measure: null,
  start: 15,
  end: 37,
};

/** `| p95 of Elapsed`. */
const p95: LogQueryStage = {
  groupBy: [],
  measure: { kind: "p95", field: { field: "attribute", name: "Elapsed", start: 9, end: 16 }, start: 2, end: 16 },
  start: 0,
  end: 16,
};

describe("the words of a log grouping (ADR 0060 section 8)", () => {
  it("withoutStage_QueryWithAStage_KeepsItsTerms", () => {
    expect(withoutStage("service:orders | count by env, Tenant", byTenant)).toBe("service:orders");
    expect(withoutStage("| p95 of Elapsed", p95)).toBe("");
  });

  it("groupQuery_Group_NarrowsTheTermsToItsValues", () => {
    expect(groupQuery("service:orders | count by env, Tenant", byTenant, ["production", "Acme Ltd"])).toBe(
      'service:orders AND environment:production AND Tenant:"Acme Ltd"',
    );
    expect(
      groupQuery("(a OR b) | count by level", { ...byTenant, start: 9, groupBy: byTenant.groupBy.slice(0, 1) }, [null]),
    ).toBeNull();
  });

  it("groupQuery_Level_WritesItsName", () => {
    const byLevel: LogQueryStage = {
      groupBy: [{ field: "level", name: "level", start: 11, end: 16 }],
      measure: null,
      start: 0,
      end: 16,
    };

    expect(groupQuery("| count by level", byLevel, ["Error"])).toBe("level:error");
  });

  it("groupLabel_Values_JoinedAndAnEnvironmentLeftOutNamed", () => {
    expect(groupLabel(["production", "acme"])).toBe("production · acme");
    expect(groupLabel([null])).toBe("No environment");
    expect(groupLabel([])).toBe("Every line");
  });

  it("stageWords_Stage_SaysWhatIsCounted", () => {
    expect(stageWords(byTenant)).toBe("by env and Tenant");
    expect(stageWords(p95)).toBe("p95 of Elapsed");
    expect(p95.measure && measureWords(p95.measure)).toBe("p95 of Elapsed");
  });

  it("formatMeasure_Numbers_ReadAsFigures", () => {
    expect(formatMeasure(1234.567)).toBe("1,234.6");
    expect(formatMeasure(0.01234)).toBe("0.0123");
    expect(formatMeasure(42)).toBe("42");
  });
});
