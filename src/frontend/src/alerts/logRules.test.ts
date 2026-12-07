import { afterEach, describe, expect, it } from "vitest";

import type { LogRule } from "../api/types";
import { formatMeasure, alertTitle, ruleName, ruleSentence, ruleSummary } from "./ruleWords";
import { isLogRule, logRuleGuidance, setLogRules } from "./logRules";

const key = "log:0193a1b2-0000-7000-8000-000000000001" as const;

/** A saved rule on too few lines. */
function rule(): LogRule {
  return {
    id: "0193a1b2-0000-7000-8000-000000000001",
    rule: key,
    name: "Orders stopped",
    query: 'service:orders AND "Order placed"',
    environment: null,
    subjectKind: "service",
    subjectName: "orders",
    windowMinutes: 10,
    comparison: "below",
    threshold: 1,
    severity: "warning",
    meaning: "No order was placed.",
    fix: "Open the checkout.",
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

const subject = { kind: "service" as const, name: "orders", part: null };

describe("logRules", () => {
  afterEach(() => setLogRules([]));

  it("isLogRule_LogAndAnId_IsAndABuiltInRuleIsNot", () => {
    expect(isLogRule(key)).toBe(true);
    expect(isLogRule("error-rate")).toBe(false);
  });

  it("ruleWords_LogRule_WordsItFromTheRule", () => {
    setLogRules([rule()]);

    expect(ruleName(key)).toBe("Orders stopped");
    expect(formatMeasure(key, 0)).toBe("0 lines");
    expect(alertTitle(key, subject, 0, false)).toBe("Orders stopped: 0 lines in 10 minutes");
    expect(ruleSummary(key, 1, 600)).toBe("Orders stopped · fewer than 1 line in 10 min");
    expect(ruleSentence(key, "Warning", 1, 600)).toBe(
      'A rule on a log query: warning when fewer than 1 line match service:orders AND "Order placed" in 10 minutes.',
    );
    expect(logRuleGuidance(key)).toEqual({
      meaning: "No order was placed.",
      steps: [{ text: "Open the checkout.", script: null }],
    });
  });

  it("ruleWords_RulesNotReadYet_SayALogRule", () => {
    expect(ruleName(key)).toBe("A log rule");
    expect(alertTitle(key, subject, 3, false)).toBe("A log rule: 3 lines");
    expect(logRuleGuidance(key)).toBeNull();
  });
});
