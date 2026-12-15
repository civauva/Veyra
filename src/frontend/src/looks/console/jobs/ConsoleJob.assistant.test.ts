import { describe, expect, it } from "vitest";

import type { JobDetails } from "../../../api/types";
import { customerSyncDetails, nightlyBackupDetails } from "../../../jobs/testJobs";
import { jobAssistant, readJob } from "./ConsoleJob.assistant";

/** A job whose last run and figures are changed as given. */
function withRuns(details: JobDetails, failed: number, runs: number): JobDetails {
  return { ...details, figures: { ...details.figures, failed, runs } };
}

describe("a job's reading", () => {
  it("starts at the run when the last one failed", () => {
    const reading = readJob(customerSyncDetails);

    expect(reading.verdict).toMatchObject({ headline: "The last run failed.", tone: "bad" });
    expect(reading.start).toBe("run");
  });

  it("points at the durations when an earlier run failed", () => {
    const reading = readJob(withRuns(nightlyBackupDetails, 1, 7));

    expect(reading.verdict).toMatchObject({ headline: "One of 7 runs failed.", tone: "warn" });
    expect(reading.start).toBe("durations");
  });

  it("says every run succeeded, and asks its question by the job's name", () => {
    const details = withRuns(nightlyBackupDetails, 0, 7);

    expect(readJob(details).verdict).toMatchObject({ headline: "Every run succeeded.", tone: "ok" });
    expect(jobAssistant.question?.(details)).toBe(`Does ${details.job.name} run well?`);
  });

  it("leaves Runs to Advanced", () => {
    expect(jobAssistant.parts.find((part) => part.id === "runs")?.advanced).toBe(true);
  });
});
