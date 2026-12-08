import { describe, expect, it } from "vitest";

import type { LogSummary } from "../../../api/types";
import { readLogs } from "./ExploreLogs.assistant";

/** Counts with the lines and errors given and nothing else of note. */
function summary(total: number, errors: number): LogSummary {
  return { bucketSeconds: 60, buckets: [], services: [], total, errors };
}

describe("the Logs tab's reading", () => {
  it("asks to act at 5% errors or more and starts at the volume", () => {
    const reading = readLogs(summary(1000, 60));

    expect(reading.verdict).toMatchObject({ headline: "6.0% errors.", tone: "bad" });
    expect(reading.start).toBe("volume");
  });

  it("asks for care from 1% errors", () => {
    const reading = readLogs(summary(1000, 20));

    expect(reading.verdict).toMatchObject({ headline: "2.0% errors.", tone: "warn" });
    expect(reading.start).toBe("volume");
  });

  it("reads a few errors among many lines as fine, without a start", () => {
    const reading = readLogs(summary(1000, 3));

    expect(reading.verdict).toMatchObject({ headline: "Few errors.", tone: "ok" });
    expect(reading.verdict.text).toContain("3 of 1,000 lines are errors");
    expect(reading.start).toBeUndefined();
  });

  it("says when no line is an error", () => {
    expect(readLogs(summary(212, 0)).verdict).toMatchObject({ headline: "No errors.", tone: "ok" });
  });

  it("judges nothing when no line matches", () => {
    expect(readLogs(summary(0, 0)).verdict).toMatchObject({ headline: "No lines.", tone: "none" });
  });
});
