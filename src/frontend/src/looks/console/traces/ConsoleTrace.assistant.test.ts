import { describe, expect, it } from "vitest";

import type { Trace } from "../../../api/types";
import { checkoutTrace, checkoutWithRepeat } from "../../../traces/testTraces";
import { readTrace, traceAssistant } from "./ConsoleTrace.assistant";

/** A trace with nothing failed. */
function fine(trace: Trace): Trace {
  return {
    ...trace,
    spans: trace.spans.map((span) => ({ ...span, status: "Ok" })),
    summary: { ...trace.summary, failed: 0, cause: null },
  };
}

describe("a trace's reading", () => {
  it("says a failed trace failed and starts at what failed", () => {
    const reading = readTrace(checkoutTrace);

    expect(reading.verdict).toMatchObject({ headline: "Failed.", tone: "bad" });
    expect(reading.start).toBe("story");
    expect(traceAssistant.question?.(checkoutTrace)).toBe("Why did POST /api/checkout fail?");
  });

  it("points at an N+1 when nothing failed", () => {
    const reading = readTrace(fine(checkoutWithRepeat));

    expect(reading.verdict).toMatchObject({ headline: "An N+1 in it.", tone: "warn" });
    expect(reading.verdict.text).toContain("ran 12 times");
    expect(reading.start).toBe("n-plus-one");
  });

  it("reads a trace without failures or N+1s as fine", () => {
    const trace = fine(checkoutTrace);
    const reading = readTrace(trace);

    expect(reading.verdict).toMatchObject({ headline: "No span failed.", tone: "ok" });
    expect(reading.start).toBeUndefined();
    expect(traceAssistant.question?.(trace)).toBe("Where did POST /api/checkout spend its time?");
  });

  it("starts a fine click at where its time went", () => {
    const trace = fine(checkoutTrace);
    const clicked: Trace = {
      ...trace,
      summary: {
        ...trace.summary,
        split: {
          totalMs: 1840,
          browserMs: 930,
          browserBeforeMs: 120,
          browserAfterMs: 810,
          networkMs: 210,
          network: null,
          backendMs: 380,
          databaseMs: 190,
          otherMs: 130,
          startsAt: "click",
          action: "Save order",
          statements: 3,
          otherTargets: [],
        },
      },
    };
    const reading = readTrace(clicked);

    expect(reading.verdict.text).toContain("went to the browser: 51%");
    expect(reading.start).toBe("split");
  });

  it("says the logs of the trace are Advanced", () => {
    expect(traceAssistant.parts.find((part) => part.id === "tabs")?.says).toContain("in Advanced also the log lines");
  });
});
