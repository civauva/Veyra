import { describe, expect, it } from "vitest";

import type { TracesSummary } from "../../../api/types";
import { readTraces } from "./ConsoleTraces.assistant";

/** Figures with the traces and failed ones given and nothing else of note. */
function summary(traces: number, failed: number): TracesSummary {
  return { traces, previousTraces: null, failed, slow: 0, p50Ms: null, p95Ms: null, services: 1 };
}

describe("the Traces tab's reading", () => {
  it("asks to act when 5% or more failed and starts at the list", () => {
    const reading = readTraces(summary(200, 12));

    expect(reading.verdict).toMatchObject({ headline: "6.00% failed.", tone: "bad" });
    expect(reading.verdict.text).toContain("12 of 200 traces failed");
    expect(reading.start).toBe("list");
  });

  it("asks for care from 1% failed", () => {
    const reading = readTraces(summary(1000, 15));

    expect(reading.verdict).toMatchObject({ headline: "1.50% failed.", tone: "warn" });
    expect(reading.start).toBe("list");
  });

  it("reads a rare failure among many as fine", () => {
    const reading = readTraces(summary(1000, 2));

    expect(reading.verdict).toMatchObject({ headline: "Few failed.", tone: "ok" });
    expect(reading.start).toBeUndefined();
  });

  it("says when none failed, and judges nothing without traces", () => {
    expect(readTraces(summary(40, 0)).verdict).toMatchObject({ headline: "None failed.", tone: "ok" });
    expect(readTraces(summary(0, 0)).verdict.tone).toBe("none");
  });
});
