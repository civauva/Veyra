import { describe, expect, it } from "vitest";

import { openCritical, resolvedWarning } from "../../../alerts/testAlerts";
import { readAlert } from "./ConsoleAlert.assistant";

describe("an alert's reading", () => {
  it("says an open critical alert is critical and starts at how to fix it", () => {
    const reading = readAlert(openCritical);

    expect(reading.verdict).toMatchObject({ headline: "Critical, open now.", tone: "bad" });
    expect(reading.verdict.text).toContain("payments-gateway");
    expect(reading.start).toBe("fix");
  });

  it("says a warning needs care", () => {
    const reading = readAlert({ ...openCritical, severity: "Warning" });

    expect(reading.verdict).toMatchObject({ headline: "A warning, open now.", tone: "warn" });
    expect(reading.start).toBe("fix");
  });

  it("never lets advice tint the line or ask for a start", () => {
    const reading = readAlert({ ...openCritical, severity: "Advice" });

    expect(reading.verdict.tone).toBe("none");
    expect(reading.start).toBeUndefined();
  });

  it("says a resolved alert is fine", () => {
    const reading = readAlert(resolvedWarning);

    expect(reading.verdict).toMatchObject({ headline: "Resolved.", tone: "ok" });
    expect(reading.start).toBeUndefined();
  });
});
