import { useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { formatClockTime } from "../metrics/metricFormat";
import { rangeOf, withRange } from "../metrics/metricRange";
import { RangePicker } from "../metrics/RangePicker";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useHashPulse } from "../ui/useHashPulse";
import { logsPath, durationWords, recordsWords, runLogsPath, statusWords, successWords } from "./jobWords";
import { useJob } from "./useJobs";
import type { JobListItem, JobRun } from "../api/types";
import "./jobs.css";
import { SensitiveText } from "../ui/HiddenValue";
import { useShell } from "../app/shellContext";
import { AreaStrip, keepView, openArea } from "../things/ThingParts";
import { JobHero } from "./JobHero";
import { useThingSummary } from "../things/useThingSummary";
import { jobAreas } from "./jobAreas";
import { ThingAdvice } from "../advice/ThingAdvice";
import { JobAlerts } from "./JobAlerts";
import { RunDots } from "./RunDots";

/**
 * One job (ADR 0027) as every look shows it by default, as a thing's page (ADR 0058): its row, with the line saying
 * what needs the person, and its pin; the strip of its areas; and the open area. Now has its open alerts, its figures, every run of the
 * range as a dot that points at it in Runs, and the last run; Runs has its runs, newest first, each with its steps,
 * records, retries, message, trace, and logs. The Console look draws its own.
 */
export function JobScreen() {
  const { id = "", area: asked } = useParams();
  const [params, setParams] = useSearchParams();
  const { details, notFound, error } = useJob(id);
  const { status } = useShell();
  const area = openArea(jobAreas, asked);
  const summary = useThingSummary("job", id, details?.job.environment ?? null, status.snapshot?.counts);
  const base = `/jobs/${encodeURIComponent(id)}`;
  const pathOf = (each: string) => (each === "now" ? base : `${base}/${each}`);
  const range = (
    <RangePicker
      value={rangeOf(params)}
      onChange={(next) => setParams((current) => withRange(current, next), { replace: true })}
    />
  );

  if (notFound) {
    return (
      <main className="jobs">
        <ScreenBar trail={[{ label: "Jobs", to: "/jobs" }, { label: "Not found" }]} />
        <p>Veyra knows no such job. Runs are kept 30 days.</p>
      </main>
    );
  }

  if (!details) {
    return (
      <main className="jobs">
        <ScreenBar trail={[{ label: "Jobs", to: "/jobs" }, { label: "…" }]}>{range}</ScreenBar>
        <p>{error ? `Could not read the job: ${error}` : "Reading the job…"}</p>
      </main>
    );
  }

  const { job, figures } = details;

  return (
    <main className="jobs">
      <ScreenBar
        trail={[
          { label: "Jobs", to: "/jobs" },
          ...(area.id === "now"
            ? [{ label: job.name }]
            : [{ label: job.name, to: keepView(base, params) }, { label: area.label }]),
        ]}
      >
        {range}
      </ScreenBar>
      <JobHero job={job} id={id} summary={summary} pathOf={pathOf} logs={logsPath(job, details.from, details.to)} />
      <AreaStrip areas={jobAreas} open={area.id} summary={summary} pathOf={pathOf} />
      {error && (
        <p className="jobs-error" role="alert">
          Could not refresh: {error}
        </p>
      )}
      {area.id === "now" && <JobAlerts job={job} />}
      {area.id === "now" && (
        <dl className="jobs-facts">
          <div>
            <dt>Runs</dt>
            <dd>{figures.runs}</dd>
          </div>
          <div>
            <dt>Failed</dt>
            <dd>{figures.failed}</dd>
          </div>
          <div>
            <dt>Succeeded</dt>
            <dd>{successWords(figures.successRatio)}</dd>
          </div>
          <div>
            <dt>Median</dt>
            <dd>{durationWords(figures.medianSeconds)}</dd>
          </div>
          <div>
            <dt>p95</dt>
            <dd>{durationWords(figures.p95Seconds)}</dd>
          </div>
        </dl>
      )}
      {area.id === "now" && details.durations.length > 0 && (
        <section className="jobs-durations" aria-labelledby="jobs-durations">
          <h2 id="jobs-durations">
            Run durations{" "}
            <HelpTip label="Run durations">
              Every run of the time range at the time it started, as high as it took: red failed, amber slower than the
              p95, blue the rest. The dashed line is the median. A dot opens its run.
            </HelpTip>
          </h2>
          <RunDots details={details} base={base} pickedBy="anchor" />
        </section>
      )}
      {/* Now has the last run: what it did, and where it failed; Runs has every run of the range. */}
      {area.id === "now" && <h2>Last run</h2>}
      {area.id === "now" &&
        (details.runs[0] ? (
          <ul className="jobs-list" aria-label="Last run">
            <RunItem job={job} run={details.runs[0]} />
          </ul>
        ) : (
          <p>No run in the time range.</p>
        ))}
      {area.id === "runs" && <h2>Runs</h2>}
      {area.id === "runs" &&
        (details.runs.length === 0 ? (
          <p>No run in the time range.</p>
        ) : (
          <ul className="jobs-list" aria-label="Runs">
            {details.runs.map((run) => (
              <RunItem key={run.runId} job={job} run={run} />
            ))}
          </ul>
        ))}
      {/* What could be better on the job, from the Advice list (ADR 0067). */}
      {area.id === "advice" && <ThingAdvice thing={`job:${job.environment ?? ""}:${id}`} name={job.name} />}
    </main>
  );
}

/**
 * One run: when it started, how it ended, how long it took, its message, records, retries, and steps, and its trace
 * and the logs around it. A run's dot on Now points at it with `#run-<id>`, which scrolls to it and pulses it.
 *
 * @param props.job - The job.
 * @param props.run - The run.
 */
function RunItem({ job, run }: { job: JobListItem; run: JobRun }) {
  const logs = runLogsPath(job, run);
  const anchor = `run-${encodeURIComponent(run.runId)}`;
  const item = useRef<HTMLLIElement>(null);

  useHashPulse(anchor, item, true);

  return (
    <li className={run.status} id={anchor} ref={item} tabIndex={-1}>
      <b>
        {formatClockTime(run.startedAt)} · {statusWords(run.status)} · {durationWords(run.durationSeconds)}
      </b>
      {run.message && (
        <small>
          <SensitiveText value={run.message} />
        </small>
      )}
      <small>
        {run.recordsProcessed !== null || run.recordsTotal !== null
          ? `Records ${recordsWords(run.recordsProcessed, run.recordsTotal)} · `
          : ""}
        {run.retries ? `${run.retries} retries · ` : ""}
        {run.steps.map((step) => `${step.name} ${statusWords(step.status).toLowerCase()}`).join(" → ")}
      </small>
      <small className="jobs-links">
        {run.traceId && (run.traceKept ? <Link to={`/traces/${run.traceId}`}>Open the trace</Link> : "Trace expired")}
        {logs && <Link to={logs}>Logs around the run</Link>}
      </small>
    </li>
  );
}
