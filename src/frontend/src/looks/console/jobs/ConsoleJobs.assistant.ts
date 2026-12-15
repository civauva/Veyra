import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { JobListFigures } from "../../../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/jobs.md";

/**
 * How the jobs stand now, from the figures of the time range: failed runs first.
 *
 * @param figures - The figures over the jobs listed.
 * @returns The line, and the list to start at when a run failed.
 */
export function readJobs(figures: JobListFigures): PageReading {
  const { jobs, runs, failed, running } = figures;
  const going = running > 0 ? ` ${running} running now.` : "";

  if (failed > 0) {
    return {
      verdict: {
        headline: failed === 1 ? "One run failed." : `${failed} runs failed.`,
        text: "Failing jobs come first in the list; a job opens its runs and the step that failed.",
        tone: "bad",
      },
      start: "list",
    };
  }

  if (jobs === 0) {
    return {
      verdict: { headline: "No job ran.", text: "No job ran in the time range.", tone: "none" },
    };
  }

  return {
    verdict: {
      headline: "No run failed.",
      text: `${runs.toLocaleString("en")} ${runs === 1 ? "run" : "runs"} of ${jobs} ${jobs === 1 ? "job" : "jobs"} in the time range.${going}`,
      tone: "ok",
    },
  };
}

/** The Assistant's entry for Jobs & pipelines (ADR 0071): every job with its runs in the time range, failing first. */
export const jobsAssistant: AssistantEntry<JobListFigures> = {
  route: "jobs",
  name: "Jobs & pipelines",
  purpose: "Jobs recognised from traces, and SQL Server Agent jobs, with their runs in the time range, failing first.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state",
      says: "The pills beside the name count the failed runs and the ones running now.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "Failed runs, success, and running in the time range; Advanced adds the jobs and their runs. Jobs, Failed, and Running set the list to what they count.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Find and filter",
      says: "A search by job, service, or server, and the source; Advanced adds the status. The server filters.",
    },
    {
      id: "list",
      icon: "table",
      title: "The jobs",
      says: "Simple lists only the jobs whose latest run failed and says how many more are fine; Show them all switches to Advanced, which lists every job. Failing jobs first, each with its last run and its latest runs as squares. A job opens its runs; what it runs on opens that.",
    },
  ],
  read: readJobs,
  more: {
    flow: [
      "A root span with a job name, or a SQL Server Agent run",
      "OTLP or the Veyra agent",
      "Job runs, kept 30 days",
    ],
    terms: [
      { term: "Run", meaning: "One time a job ran, from its root span or its SQL Server Agent history." },
      { term: "Success", meaning: "The share of finished runs that succeeded; runs going on are not counted." },
    ],
    guide,
  },
};
