import { describe, expect, it } from "vitest";

import type { JobListFigures } from "../../../api/types";
import { readJobs } from "./ConsoleJobs.assistant";

/** Figures with the counts given. */
function figures(counts: Partial<JobListFigures>): JobListFigures {
  return { jobs: 3, runs: 40, failed: 0, successRatio: 1, running: 0, ...counts };
}

describe("the jobs list's reading", () => {
  it("counts the failed runs and starts at the list", () => {
    const reading = readJobs(figures({ failed: 2 }));

    expect(reading.verdict).toMatchObject({ headline: "2 runs failed.", tone: "bad" });
    expect(reading.start).toBe("list");
  });

  it("says no run failed, with the runs going on now", () => {
    const reading = readJobs(figures({ running: 1 }));

    expect(reading.verdict).toMatchObject({ headline: "No run failed.", tone: "ok" });
    expect(reading.verdict.text).toBe("40 runs of 3 jobs in the time range. 1 running now.");
  });

  it("judges nothing when no job ran", () => {
    expect(readJobs(figures({ jobs: 0, runs: 0 })).verdict.tone).toBe("none");
  });
});
