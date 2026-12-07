import { describe, expect, it } from "vitest";

import type { LogRule, LogWindows } from "../api/types";
import { firingSentence, firingsOf, firingTimes, formOf, inputOf, serviceOf, thresholdOf } from "./logRuleForm";

/** A saved rule, as the API answers it. */
function savedRule(): LogRule {
  return {
    id: "0193a1b2-0000-7000-8000-000000000001",
    rule: "log:0193a1b2-0000-7000-8000-000000000001",
    name: "Billing charges failing",
    query: 'service:billing AND level>=error AND "Charge for"',
    environment: "production",
    subjectKind: "service",
    subjectName: "billing",
    windowMinutes: 5,
    comparison: "above",
    threshold: 5,
    severity: "critical",
    meaning: "Customers cannot pay.",
    fix: "Check the card provider.",
    enabled: true,
    channels: [],
    version: 1,
    versionSince: "2026-12-07T09:00:00Z",
    broken: null,
    open: null,
    createdAt: "2026-12-07T09:00:00Z",
    createdBy: "Ana",
    updatedAt: "2026-12-07T09:00:00Z",
    updatedBy: "Ana",
  };
}

/** A preview of five-minute windows from 10:00, passing where the flags say. */
function preview(passes: boolean[]): LogWindows {
  return {
    windowSeconds: 300,
    from: "2026-12-07T10:00:00Z",
    to: "2026-12-07T11:00:00Z",
    windows: passes.map((one, index) => ({
      start: new Date(Date.parse("2026-12-07T10:00:00Z") + index * 300_000).toISOString(),
      lines: one ? 9 : 1,
      passes: one,
    })),
    lines: 0,
    passing: passes.filter(Boolean).length,
    firings: 0,
  };
}

describe("logRuleForm", () => {
  it("formOf_NewFromExplore_TakesTheQueryEnvironmentAndTheServiceItNames", () => {
    const form = formOf(
      null,
      new URLSearchParams({ q: 'service:billing AND "Charge for"', environment: "production" }),
    );

    expect(form.query).toBe('service:billing AND "Charge for"');
    expect(form.environment).toBe("production");
    expect([form.subjectKind, form.subjectName]).toEqual(["service", "billing"]);
    expect([form.comparison, form.threshold, form.windowMinutes]).toEqual(["above", "5", 5]);
  });

  it("formOf_SavedRule_IsTheRuleAsItIs", () => {
    const form = formOf(savedRule(), new URLSearchParams({ q: "ignored" }));

    expect(form.query).toBe('service:billing AND level>=error AND "Charge for"');
    expect([form.threshold, form.severity]).toEqual(["5", "critical"]);
  });

  it("serviceOf_OneServiceQuotedOrNot_NamesItAndSeveralOrAWildcardNameNone", () => {
    expect(serviceOf("service:billing AND level>=error")).toBe("billing");
    expect(serviceOf('service:"billing api" AND x')).toBe("billing api");
    expect(serviceOf("service:billing OR service:orders")).toBeNull();
    expect(serviceOf("service:bill*")).toBeNull();
    expect(serviceOf("level>=error")).toBeNull();
  });

  it("inputOf_Form_TrimsAndLeavesNoEnvironmentEmpty", () => {
    const input = inputOf({ ...formOf(savedRule(), new URLSearchParams()), name: "  Charges  ", environment: " " });

    expect(input.name).toBe("Charges");
    expect(input.environment).toBeNull();
    expect(input.threshold).toBe(5);
  });

  it("thresholdOf_NotAWholeNumber_IsNaN", () => {
    expect(thresholdOf({ threshold: "12" })).toBe(12);
    expect(thresholdOf({ threshold: "1.5" })).toBeNaN();
    expect(thresholdOf({ threshold: "" })).toBeNaN();
  });

  it("firingsOf_RunsOfPassingWindows_AreOneFiringEach", () => {
    const runs = firingsOf(preview([false, true, true, false, true, false]));

    expect(runs).toEqual([
      { from: "2026-12-07T10:05:00.000Z", to: "2026-12-07T10:15:00.000Z" },
      { from: "2026-12-07T10:20:00.000Z", to: "2026-12-07T10:25:00.000Z" },
    ]);
    expect(firingTimes(runs, 300)).toBe("10:05–10:15 and 10:20");
  });

  it("firingSentence_Count_SaysHowOften", () => {
    expect(firingSentence({ ...preview([]), firings: 0 })).toBe("It would not have fired in the last 24 hours");
    expect(firingSentence({ ...preview([]), firings: 1 })).toBe("It would have fired once");
    expect(firingSentence({ ...preview([]), firings: 2 })).toBe("It would have fired 2 times");
  });
});
