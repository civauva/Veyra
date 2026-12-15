import { describe, expect, it } from "vitest";

import type { AlertListItem } from "../api/types";
import { readRule, ruleAssistant } from "./RuleScreen.assistant";
import { historyItems } from "./testAlertHistory";

/** An open alert of the rule at the level given. */
function alertAt(severity: AlertListItem["severity"]): AlertListItem {
  return { ...(historyItems[0] as AlertListItem), severity, resolvedAt: null };
}

describe("a rule's reading", () => {
  it("counts the critical alerts open and starts at them", () => {
    const reading = readRule({ rule: "error-rate", open: [alertAt("Critical"), alertAt("Warning")] });

    expect(reading.verdict).toMatchObject({ headline: "1 critical open.", tone: "bad" });
    expect(reading.start).toBe("open");
  });

  it("says a warning needs care soon", () => {
    const reading = readRule({ rule: "error-rate", open: [alertAt("Warning")] });

    expect(reading.verdict).toMatchObject({ headline: "One warning open.", tone: "warn" });
    expect(reading.start).toBe("open");
  });

  it("never lets advice tint the line or ask for a start", () => {
    const reading = readRule({ rule: "error-rate", open: [alertAt("Advice")] });

    expect(reading.verdict).toMatchObject({ tone: "ok", text: "Only advice is open, never urgent." });
    expect(reading.start).toBeUndefined();
  });

  it("says nothing is open when none is", () => {
    expect(readRule({ rule: "error-rate", open: [] }).verdict.text).toBe("No alert of this rule is open.");
  });

  it("leaves the ignored list to Advanced", () => {
    expect(ruleAssistant.parts.find((part) => part.id === "ignored")?.advanced).toBe(true);
  });
});
