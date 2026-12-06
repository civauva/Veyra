import { Link, useSearchParams } from "react-router";

import { rulePath } from "../../alerts/rulePath";
import { api } from "../../api/client";
import { unreadText } from "./unread";
import type { AgentJobRun, AgentJobStep, AgentJobView } from "../../api/types";
import { formatClockTime, formatSpan } from "../metricFormat";
import { useMetricData } from "../useMetricData";
import { PanelHead } from "./helpNames";
import { clock } from "./liveFormat";
import { SystemHidden, useSystemShown } from "./SystemFilter";
import { SensitiveText } from "../../ui/HiddenValue";
import { DataTable, type TableColumn } from "../../ui/instruments";
import { carryTime } from "../../time/carryTime";

/** Props for {@link JobsTab}. */
export interface JobsTabProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** Whether the Advanced view is on. */
  advanced: boolean;
  /** Whether the login lacks a permission this tab needs, so an empty answer proves nothing (VEY-58). */
  blind?: boolean;
}

/**
 * The address of this page with some parameters changed, as `?job=…&run=…`, so a row that opens something on the
 * page is a link and Back closes it again (ADR 0058).
 *
 * @param current - The address's query parameters now.
 * @param changes - The parameters to set, or to remove with null.
 * @returns The page's address, as a query.
 */
function hereWith(current: URLSearchParams, changes: Record<string, string | null>): string {
  const next = new URLSearchParams(current);

  for (const [key, value] of Object.entries(changes)) {
    if (value === null) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
  }

  return `?${next.toString()}`;
}

/**
 * A SQL Server's Jobs tab (ADR 0020, area 10), in the shared table (ADR 0058). The Simple view lists the jobs that need
 * a look, failed, late, or running long, with when each runs next, each leading to its page in Jobs & pipelines and
 * to how to fix it. The Advanced view lists every job; a job opens its runs of the last week below the table, and a run
 * its steps with their messages, both kept in the address as `job` and `run`.
 */
export function JobsTab({ engine, server, advanced, blind = false }: JobsTabProps) {
  const [params] = useSearchParams();
  const [systemShown] = useSystemShown();
  // The server leaves out the jobs SQL Server set up for itself, such as syspolicy_purge_history, unless System is
  // on (VEY-64, VEY-66), and keeps the Simple view to the jobs that need a look (VEY-67).
  const { data, error } = useMetricData(
    `jobs-${engine}-${server}`,
    (signal) => api.databaseJobs(engine, server, systemShown, !advanced, signal),
    { choices: `${systemShown}-${advanced}` },
  );

  if (!data) {
    return error ? (
      <p className="metrics-error" role="alert">
        The jobs could not be loaded: {error}
      </p>
    ) : null;
  }

  const shown = data.jobs;

  // The job and run opened below the table, in Advanced only; a name the read does not hold opens nothing.
  const chosen = advanced ? (shown.find((job) => job.name === params.get("job")) ?? null) : null;
  const run = chosen?.runs.find((one) => one.at === params.get("run")) ?? null;

  // A job's own page in Jobs & pipelines (ADR 0027) is addressed by an ID this read does not carry, so the list,
  // searched for the job, leads there in one more click; the range goes along.
  const jobPage = (job: AgentJobView) =>
    carryTime(`/jobs?${new URLSearchParams({ source: "sqlagent", q: job.name }).toString()}`, params);
  const fixOf = (job: AgentJobView) =>
    `${rulePath(job.failed ? "db-agent-job" : job.late ? "db-job-late" : "db-job-overrun", {
      kind: "database",
      name: `${engine} ${server}`,
      part: job.name,
    })}#fix`;

  const columns: TableColumn<AgentJobView>[] = [
    { key: "name", title: "Job", sortable: false, main: true, cell: (job) => job.name },
    {
      key: "state",
      title: "State",
      sortable: false,
      cell: (job) => (
        <span className={`live-pill ${job.failed ? "bad" : job.needsLook ? "wait" : "ok"}`}>{stateOf(job)}</span>
      ),
    },
    { key: "words", title: "What happened", sortable: false, priority: 2, cell: (job) => words(job) },
    {
      key: "fix",
      title: "Fix",
      sortable: false,
      cell: (job) =>
        job.needsLook ? (
          <span data-controls="">
            <Link to={fixOf(job)}>How to fix it ›</Link>
          </span>
        ) : (
          "–"
        ),
    },
    ...(advanced
      ? [
          {
            key: "runs",
            title: "Runs this week",
            sortable: false,
            align: "end" as const,
            priority: 3 as const,
            cell: (job: AgentJobView) => job.runs.length,
          },
        ]
      : []),
  ];

  return (
    <section className="metric-panel" aria-labelledby="jobs-head">
      <PanelHead
        id="jobs-head"
        name="SQL Agent jobs"
        help={
          "SQL Server Agent's enabled jobs, read every minute from msdb's job tables. A job " +
          "needs a look when its last run failed, it did not start when scheduled, or it " +
          "runs at least twice its usual time, the average of its last 10 successful runs. " +
          "Backups and maintenance usually run as jobs, so fix a failed one first."
        }
      >
        <span>{advanced ? "every job, the ones that need a look first" : "the ones that need a look"}</span>
      </PanelHead>
      {data.enabled === 0 && data.hiddenJobs.count === 0 ? (
        <p className="metrics-empty">{blind ? unreadText : "The server has no enabled SQL Agent job."}</p>
      ) : shown.length === 0 ? (
        <p className="metrics-empty">
          {blind ? unreadText : "Every job ran when it should, succeeded, and took its usual time."}
        </p>
      ) : (
        <DataTable
          label="SQL Agent jobs"
          columns={columns}
          rows={shown}
          rowKey={(job) => job.name}
          row={(job) =>
            advanced
              ? { href: hereWith(params, { job: job.name, run: null }), says: "Click to see its runs" }
              : { href: jobPage(job), says: "Click to open the job" }
          }
          sort={null}
          selected={chosen?.name ?? null}
        />
      )}
      <SystemHidden hidden={data.hiddenJobs} noun="job" />
      {chosen && <JobRuns job={chosen} run={run} current={params} jobPage={jobPage(chosen)} />}
    </section>
  );
}

/** The columns of a job's runs: when, how it went, how long it took, and its steps in short. */
const runColumns: TableColumn<AgentJobRun>[] = [
  { key: "at", title: "Started", sortable: false, main: true, cell: (run) => formatClockTime(run.at) },
  {
    key: "result",
    title: "Result",
    sortable: false,
    cell: (run) => (
      <span className={`live-pill ${run.succeeded ? "ok" : "bad"}`}>{run.succeeded ? "succeeded" : "failed"}</span>
    ),
  },
  { key: "took", title: "Took", sortable: false, align: "end", cell: (run) => clock(run.seconds) },
  {
    key: "steps",
    title: "Steps",
    sortable: false,
    priority: 2,
    cell: (run) =>
      run.steps.length === 0
        ? "–"
        : run.steps.map((step) => `${step.id} ${step.name}: ${step.succeeded ? "ok" : "failed"}`).join(" · "),
  },
];

/** The columns of a run's steps: each step's message in full, so a failed step says why. */
const stepColumns: TableColumn<AgentJobStep>[] = [
  { key: "step", title: "Step", sortable: false, main: true, cell: (step) => `${step.id} ${step.name}` },
  {
    key: "result",
    title: "Result",
    sortable: false,
    cell: (step) => (
      <span className={`live-pill ${step.succeeded ? "ok" : "bad"}`}>{step.succeeded ? "succeeded" : "failed"}</span>
    ),
  },
  { key: "took", title: "Took", sortable: false, align: "end", priority: 2, cell: (step) => clock(step.seconds) },
  {
    key: "message",
    title: "Message",
    sortable: false,
    cell: (step) => (
      <span className="live-message">
        <SensitiveText value={step.message} />
      </span>
    ),
  },
];

/** Props for {@link JobRuns}. */
interface JobRunsProps {
  /** The job opened below the table. */
  job: AgentJobView;
  /** The run opened, or null. */
  run: AgentJobRun | null;
  /** The address's query parameters now, which a run's link keeps. */
  current: URLSearchParams;
  /** The job's page in Jobs & pipelines. */
  jobPage: string;
}

/** A job's runs of the last week, and the steps of the run opened, with every message readable. */
function JobRuns({ job, run, current, jobPage }: JobRunsProps) {
  return (
    <section className="job-runs" aria-label={`Runs of ${job.name}`}>
      <h3>
        {job.name}: {job.runs.length === 1 ? "1 run" : `${job.runs.length} runs`} of the last week{" "}
        <Link className="live-link" to={jobPage}>
          Open in Jobs &amp; pipelines ›
        </Link>
      </h3>
      <DataTable
        label="Runs of the last week"
        columns={runColumns}
        rows={job.runs}
        rowKey={(one) => one.at}
        row={(one) => ({ href: hereWith(current, { job: job.name, run: one.at }), says: "Click to see its steps" })}
        sort={null}
        selected={run?.at ?? null}
        empty="No run in the last week."
      />
      {run && (
        <>
          {!run.succeeded && (
            <p className="live-message">
              SQL Server Agent: <SensitiveText value={run.message} />
            </p>
          )}
          <DataTable
            label={`Steps of the run at ${formatClockTime(run.at)}`}
            columns={stepColumns}
            rows={run.steps}
            rowKey={(step) => String(step.id)}
            // A step has no page of its own; its row shows its message in full.
            row={() => null}
            sort={null}
            empty="SQL Server Agent kept no steps for this run."
          />
        </>
      )}
    </section>
  );
}

/** A job's state in a word or two. */
function stateOf(job: AgentJobView): string {
  if (job.runningSeconds !== null) {
    return "running";
  }

  if (job.failed) {
    return "failed";
  }

  if (job.late) {
    return "late";
  }

  return job.needsLook ? "running long" : "ok";
}

/** A job in one sentence. */
function words(job: AgentJobView): string {
  const parts: string[] = [];

  if (job.runningSeconds !== null) {
    parts.push(
      `Running for ${formatSpan(job.runningSeconds)}${job.usualSeconds !== null ? `, usually ${formatSpan(job.usualSeconds)}` : ""}`,
    );
  } else if (job.lastRun) {
    parts.push(
      `Last run ${formatClockTime(job.lastRun)} ${job.failed ? "failed" : "succeeded"}${job.lastSeconds !== null ? ` in ${formatSpan(job.lastSeconds)}` : ""}`,
    );
  }

  if (job.late) {
    parts.push("it did not start when scheduled");
  }

  if (job.nextRun) {
    parts.push(`next run ${formatClockTime(job.nextRun)}`);
  }

  return parts.join("; ") + ".";
}
