import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { JobDetails } from "../../../api/types";
import { blockWords, durationWords } from "../../../jobs/jobWords";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/jobs.md";

/**
 * How a job stands now: its last run first, then the failures of the time range.
 *
 * @param details - The job over the time range.
 * @returns The line, and the part to start at when a run failed.
 */
export function readJob({ job, figures }: JobDetails): PageReading {
  const { runs, failed, medianSeconds } = figures;

  if (job.lastRun?.status === "failed") {
    return {
      verdict: {
        headline: "The last run failed.",
        text: "Its steps and its message are in the run below; the trace and the logs around it are a click away.",
        tone: "bad",
      },
      start: "run",
    };
  }

  if (failed > 0) {
    return {
      verdict: {
        headline: failed === 1 ? `One of ${runs} runs failed.` : `${failed} of ${runs} runs failed.`,
        text: "The last run succeeded. A red dot in Run durations opens the run that failed.",
        tone: "warn",
      },
      start: "durations",
    };
  }

  if (runs === 0) {
    return {
      verdict: { headline: "No run in the time range.", text: "A wider range shows older runs.", tone: "none" },
    };
  }

  return {
    verdict: {
      headline: "Every run succeeded.",
      text: `${runs.toLocaleString("en")} ${runs === 1 ? "run" : "runs"} in the time range, usually ${durationWords(medianSeconds)}.`,
      tone: "ok",
    },
  };
}

/** The Assistant's entry for a job (ADR 0071): its runs in the time range, and where the last one failed. */
export const jobAssistant: AssistantEntry<JobDetails> = {
  route: "job",
  name: "Job",
  purpose: "One job's runs in the time range: how they ended, how long they took, and what the last one did.",
  question: ({ job }) => `Does ${job.name} run well?`,
  about: ({ job }) =>
    `${job.source === "trace" ? "A job recognised from traces" : "A SQL Server Agent job"}, on ${blockWords(job.block)}.`,
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its last run, and what needs you",
      says: "The pill says how the last run ended; the line under the name says what needs you. The actions open what it runs on, and its logs.",
    },
    {
      id: "areas",
      icon: "list",
      title: "Its areas",
      says: "Now, and in Advanced Runs, each lit by its own alerts. Open one to see it.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "Runs, failed, success, and the median duration in the time range; Advanced adds the p95 and the records.",
    },
    {
      id: "durations",
      icon: "chart",
      title: "Run durations",
      says: "Every run as a dot, as high as it took: red failed, amber slower than the p95. A dot opens its run.",
    },
    {
      id: "runs",
      icon: "table",
      title: "Runs",
      says: "On Runs: every run newest first. A row picks its run, shown beside the table.",
      advanced: true,
    },
    {
      id: "run",
      icon: "list",
      title: "The run",
      says: "The last run, or the one picked: its steps with how long each took, its message, and links to its trace and logs.",
    },
  ],
  read: readJob,
  more: {
    flow: [
      "A root span with a job name, or a SQL Server Agent run",
      "OTLP or the Veyra agent",
      "Job runs, kept 30 days",
    ],
    terms: [
      { term: "Median", meaning: "Half the finished runs were faster: what a run usually takes." },
      {
        term: "p95",
        meaning: "95 of 100 finished runs were faster. Far above the median, some runs wait on something.",
      },
    ],
    guide,
  },
};
