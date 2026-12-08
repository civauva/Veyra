import { describe, expect, it } from "vitest";

import type { AlertSummary } from "../../api/types";
import { readAlerts } from "./ConsoleAlerts.assistant";

/** A summary with the open counts given and nothing else of note. */
function summary(open: Partial<Pick<AlertSummary, "openCriticals" | "openWarnings" | "openAdvice">>): AlertSummary {
  return { openCriticals: 0, openWarnings: 0, openAdvice: 0, ...open } as AlertSummary;
}

describe("the Alerts screen's reading", () => {
  it("says how many critical alerts are open and starts at the list", () => {
    const reading = readAlerts(summary({ openCriticals: 3, openWarnings: 2 }));

    expect(reading.verdict).toMatchObject({ headline: "3 critical open.", tone: "bad" });
    expect(reading.start).toBe("list");
  });

  it("says a warning needs care soon when nothing is critical", () => {
    const reading = readAlerts(summary({ openWarnings: 1 }));

    expect(reading.verdict).toMatchObject({ headline: "One warning open.", tone: "warn" });
    expect(reading.start).toBe("list");
  });

  it("never lets advice tint the line or ask for a start", () => {
    const reading = readAlerts(summary({ openAdvice: 2 }));

    expect(reading.verdict.tone).toBe("ok");
    expect(reading.verdict.text).toContain("2 advice wait under Advice.");
    expect(reading.start).toBeUndefined();
  });
});
