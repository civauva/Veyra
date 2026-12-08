import { useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import type { JobDetails, JobListItem, JobRun } from "../../../api/types";
import { carryTime } from "../../../time/carryTime";
import { durationWords, logsPath, recordsWords, runLogsPath, statusTone, successWords } from "../../../jobs/jobWords";
import { useJob } from "../../../jobs/useJobs";
import { formatClockTime } from "../../../metrics/metricFormat";
import { shortCount } from "../../../resources/resourceFormat";
import { HelpTip } from "../../../ui/HelpTip";
import { ScreenBar } from "../../../ui/ScreenBar";
import { useViewMode } from "../../../ui/ViewToggle";
import { SqlFigure } from "../database/sqlParts";
import { StatusPill, successFrame } from "./jobParts";
import "./consoleJobs.css";
import { HiddenValue, SensitiveText } from "../../../ui/HiddenValue";
import { isHidden } from "../../../ui/hidden";
import { useShell } from "../../../app/shellContext";
import { AreaStrip, keepView, openArea } from "../../../things/ThingParts";
import { JobHero } from "../../../jobs/JobHero";
import { useThingSummary } from "../../../things/useThingSummary";
import { jobAreas } from "../../../jobs/jobAreas";
import { JobAlerts } from "../../../jobs/JobAlerts";
import { ThingAdvice } from "../../../advice/ThingAdvice";
import { RunDots } from "../../../jobs/RunDots";
import { DataTable, type TableColumn } from "../../../ui/instruments";
import { useHashPulse } from "../../../ui/useHashPulse";
import { useAssistantPage } from "../../../assistant";
import { jobAssistant } from "./ConsoleJob.assistant";

/**
 * Console's job (VEY-69 reference screenshots 5 and 7, ADR 0027), as a thing's page (ADR 0058): its row, with its last
 * run's state, the line saying what needs the person, and its pin; the strip of its areas; and the open area.
 *
 * - **Now**: what needs the person, its open alerts (ADR 0059); the figures of the time range, every run as a dot that opens it, and the last run, or the one picked.
 * - **Runs**: the runs newest first. A row picks its run with `run=` in the address, which shows its steps as an
 *   execution path, its message, records, and retries, and leads to its trace and to the logs around it.
 */
export function ConsoleJob() {
  const { id = "", area: asked } = useParams();
  const [params] = useSearchParams();
  const { details, notFound, error } = useJob(id);
  const list = { label: "Jobs & pipelines", to: carryTime("/jobs", params) };
  const [viewMode] = useViewMode();
  const { status } = useShell();
  const area = openArea(jobAreas, asked);
  const summary = useThingSummary("job", id, details?.job.environment ?? null, status.snapshot?.counts);
  const base = `/jobs/${encodeURIComponent(id)}`;
  const pathOf = (each: string) => (each === "now" ? base : `${base}/${each}`);

  // The thing is named as its pin names it, once the job and its environment are read.
  useAssistantPage(jobAssistant, details ?? null, details ? `job:${details.job.environment ?? ""}:${id}` : null);

  if (notFound) {
    return (
      <main className="cn-screen jb">
        <ScreenBar trail={[list, { label: "Not found" }]} />
        <p className="cn-empty">Veyra knows no such job. Its runs may be older than the 30 days they are kept.</p>
      </main>
    );
  }

  if (!details) {
    return (
      <main className="cn-screen jb">
        <ScreenBar trail={[list, { label: "…" }]} />
        <p className="cn-empty">{error ? `Could not read the job: ${error}` : "Reading the job…"}</p>
      </main>
    );
  }

  const { job, figures } = details;
  const chosen = details.runs.find((run) => run.runId === params.get("run")) ?? details.runs[0] ?? null;
  const windowLogs = logsPath(job, details.from, details.to);

  // A row picks its run without an anchor, so the table keeps the reader and the focus; only the Now dots add one.
  const runHref = (run: JobRun) => keepView(`${base}/runs?run=${encodeURIComponent(run.runId)}`, params);

  return (
    <main className="cn-screen jb" data-view={viewMode}>
      <ScreenBar
        trail={[
          list,
          // The open area ends the trail, and the job's name leads back to its Now.
          ...(area.id === "now"
            ? [{ label: job.name }]
            : [{ label: job.name, to: keepView(base, params) }, { label: area.label }]),
        ]}
        view
      />
      <div data-assistant-part="state" className="as-part-frame">
        <JobHero job={job} id={id} summary={summary} pathOf={pathOf} logs={windowLogs} />
      </div>
      <div data-assistant-part="areas" className="as-part-frame">
        <AreaStrip areas={jobAreas} open={area.id} summary={summary} pathOf={pathOf} />
      </div>
      {error && (
        <p className="cn-error" role="alert">
          Could not refresh: {error}
        </p>
      )}

      {area.id === "now" && (
        <>
          <JobAlerts job={job} />
          <section className="sq-figures jb-figures" aria-label="Figures" data-assistant-part="figures">
            <SqlFigure
              label="Runs"
              value={figures.runs.toLocaleString("en")}
              detail="in the time range"
              help="Runs of this job that started in the time range, finished or still running."
            />
            <SqlFigure
              label="Failed"
              value={figures.failed.toLocaleString("en")}
              detail={job.lastRun?.status === "failed" ? "the last one too" : "runs that ended in error"}
              tone={figures.failed > 0 ? "bad" : undefined}
              help="Runs that failed: a root span with error status, or a SQL Server Agent run that did not succeed. Pick one in the runs below for its message and the step that failed."
            />
            <SqlFigure
              label="Success"
              value={successWords(figures.successRatio)}
              detail="of finished runs"
              tone={successFrame(figures.successRatio)}
              help="The share of finished runs that succeeded; runs going on now are not counted. Below 99% is amber, below 90% red."
            />
            <SqlFigure
              label="Median"
              value={durationWords(figures.medianSeconds)}
              detail="half the runs were faster"
              help="The duration half of the finished runs stayed under: what a run usually takes. The chart draws it as a dashed line."
            />
            <SqlFigure
              advanced
              label="p95"
              value={durationWords(figures.p95Seconds)}
              detail="95% were faster"
              help="The duration 95 of 100 finished runs stayed under. Far above the median, some runs wait on something: a lock, a slow call, or a retry."
            />
            <SqlFigure
              advanced
              label="Records"
              value={figures.recordsProcessed === null ? "—" : shortCount(figures.recordsProcessed)}
              detail={figures.recordsProcessed === null ? "not reported" : "processed in the range"}
              help="Records the runs processed, from records.processed or job.records.processed on the run's root span. Jobs that do not send it show a dash."
            />
          </section>

          <section className="cn-card" aria-labelledby="jb-durations" data-assistant-part="durations">
            <header>
              <h2 id="jb-durations">Run durations</h2>
              <HelpTip label="Run durations">
                Every run of the time range at the time it started, as high as it took: red failed, amber slower than
                the p95, blue the rest. The dashed line is the median. A failure that is also much longer often timed
                out. A dot opens its run.
              </HelpTip>
              <span className="cn-meta">
                {figures.runs.toLocaleString("en")} {figures.runs === 1 ? "run" : "runs"}
              </span>
            </header>
            {details.durations.length === 0 ? (
              <p className="cn-empty">No run in the time range.</p>
            ) : (
              <div className="sq-pad">
                <RunDots details={details} base={base} pickedBy="param" />
              </div>
            )}
          </section>
          {/* The last run, or the one picked: what it did, and where it failed. */}
          <RunPanel job={job} run={chosen} />
        </>
      )}

      {area.id === "runs" && (
        <div className="sq-row sq-row-main">
          <Runs details={details} chosen={chosen} runHref={runHref} advanced={viewMode === "advanced"} />
          <RunPanel job={job} run={chosen} />
        </div>
      )}

      {/* What could be better on the job, from the Advice list (ADR 0067). */}
      {area.id === "advice" && <ThingAdvice thing={`job:${job.environment ?? ""}:${id}`} name={job.name} />}
    </main>
  );
}

/** The columns every view shows: when the run started, how it ended, and how long it took. */
const runColumns: TableColumn<JobRun>[] = [
  { key: "started", title: "Started", cell: (run) => formatClockTime(run.startedAt), sortable: false, main: true },
  { key: "status", title: "Status", cell: (run) => <StatusPill status={run.status} />, sortable: false },
  {
    key: "duration",
    title: "Duration",
    cell: (run) =>
      run.status === "running" ? <span className="sq-muted">running</span> : durationWords(run.durationSeconds),
    align: "end",
    sortable: false,
  },
];

/** The columns Advanced adds: the records, the retries, and the message. */
const advancedRunColumns: TableColumn<JobRun>[] = [
  {
    key: "records",
    title: "Records",
    cell: (run) => recordsWords(run.recordsProcessed, run.recordsTotal),
    align: "end",
    sortable: false,
    priority: 2,
  },
  {
    key: "retries",
    title: "Retries",
    cell: (run) => <span className={run.retries ? "jb-retried" : "sq-muted"}>{run.retries ?? "—"}</span>,
    align: "end",
    sortable: false,
    priority: 2,
  },
  {
    key: "message",
    title: "Message",
    cell: (run) =>
      run.message ? (
        <span className="jb-message" title={run.message}>
          <SensitiveText value={run.message} />
        </span>
      ) : (
        <span className="sq-muted">—</span>
      ),
    sortable: false,
    priority: 3,
  },
];

/** Props for {@link Runs}. */
interface RunsProps {
  /** The job over the window, with its runs newest first. */
  details: JobDetails;
  /** The run shown beside the table, marked. */
  chosen: JobRun | null;
  /** The address that picks a run. */
  runHref: (run: JobRun) => string;
  /** Whether Advanced is on: it adds the records, the retries, and the message. */
  advanced: boolean;
}

/** The runs of the time range, newest first as the server sent them; a row picks its run, and the chosen one is marked. */
function Runs({ details, chosen, runHref, advanced }: RunsProps) {
  return (
    <section className="cn-card" aria-labelledby="jb-runs" data-assistant-part="runs">
      <header>
        <h2 id="jb-runs">Runs</h2>
        <HelpTip label="Runs">
          The runs of the time range, newest first, with how they ended and how long they took; Advanced adds the
          records they processed, their retries, and their message. Pick one for its steps, its message, its trace, and
          the logs around it.
        </HelpTip>
      </header>
      {details.runs.length === 0 ? (
        <p className="cn-empty">No run in the time range.</p>
      ) : (
        <DataTable
          label="Runs"
          columns={advanced ? [...runColumns, ...advancedRunColumns] : runColumns}
          rows={details.runs}
          rowKey={(run) => run.runId}
          row={(run) => ({ href: runHref(run), says: "Click to see its steps" })}
          sort={null}
          selected={chosen?.runId ?? null}
        />
      )}
    </section>
  );
}

/** The chosen run: its facts, its steps as an execution path, its message, and where to look further. */
function RunPanel({ job, run }: { job: JobListItem; run: JobRun | null }) {
  const panel = useRef<HTMLElement>(null);

  // A run opened from the Now dots ends in #jb-run: the panel comes into view below the table on narrower screens.
  // A row pick has no anchor, so picking one run after another neither scrolls nor moves the focus.
  useHashPulse("jb-run", panel, run !== null);

  if (!run) {
    return (
      <section className="cn-card" id="jb-run" aria-labelledby="jb-run-title" data-assistant-part="run">
        <header>
          <h2 id="jb-run-title">Run</h2>
        </header>
        <p className="cn-empty">No run in the time range.</p>
      </section>
    );
  }

  const logs = runLogsPath(job, run);
  const share =
    run.recordsProcessed !== null && run.recordsTotal ? Math.min(1, run.recordsProcessed / run.recordsTotal) : null;
  // A step's bar is its share of the run, so the slow step stands out.
  const longest = Math.max(1e-9, run.durationSeconds ?? 0, ...run.steps.map((step) => step.durationSeconds ?? 0));

  return (
    <section
      className="cn-card"
      id="jb-run"
      ref={panel}
      tabIndex={-1}
      aria-labelledby="jb-run-title"
      data-assistant-part="run"
    >
      <header>
        <h2 id="jb-run-title">Run {formatClockTime(run.startedAt)}</h2>
        <HelpTip label="Run">
          One run: how it ended, its steps in the order they ran with how long each took, what it reported, and the
          records and retries its root span carried. A traced run links to its trace while the spans are kept, 7 days.
        </HelpTip>
        <span className="cn-meta mono" title={run.runId}>
          {run.runId.length > 12 ? `${run.runId.slice(0, 12)}…` : run.runId}
        </span>
      </header>
      <div className="sq-pad jb-run">
        <dl className="jb-run-facts">
          <div>
            <dt>Status</dt>
            <dd>
              <StatusPill status={run.status} />
            </dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{run.status === "running" ? "running" : durationWords(run.durationSeconds)}</dd>
          </div>
          <div>
            <dt>Retries</dt>
            <dd className={run.retries ? "jb-retried" : undefined}>{run.retries ?? "—"}</dd>
          </div>
          {(run.recordsProcessed !== null || run.recordsTotal !== null) && (
            <div className="jb-run-records">
              <dt>Records processed</dt>
              <dd>
                {recordsWords(run.recordsProcessed, run.recordsTotal)}
                {share !== null && (
                  <span
                    className={`jb-progress ${run.status === "failed" ? "bad" : run.status === "running" ? "info" : "ok"}`}
                    role="img"
                    aria-label={`${Math.round(share * 100)}% of the records`}
                  >
                    <i style={{ width: `${share * 100}%` }} />
                  </span>
                )}
              </dd>
            </div>
          )}
        </dl>

        <h3 className="cn-section">Steps</h3>
        {run.steps.length === 0 ? (
          <p className="sq-muted sq-small">The run reported no steps.</p>
        ) : (
          <ol className="jb-steps" aria-label="Steps">
            {run.steps.map((step, index) => (
              <li key={index} className={statusTone(step.status)}>
                <i className="jb-step-dot" aria-hidden="true" />
                <div className="jb-step-body">
                  <div className="jb-step-line">
                    <b>{step.name}</b>
                    <span className="jb-step-time">
                      {step.status === "running"
                        ? "running"
                        : step.status === "unknown" && step.durationSeconds === null
                          ? "did not run"
                          : durationWords(step.durationSeconds)}
                    </span>
                  </div>
                  {step.durationSeconds !== null && (
                    <span className="jb-step-bar" aria-hidden="true">
                      <i style={{ width: `${Math.max(1, (step.durationSeconds / longest) * 100)}%` }} />
                    </span>
                  )}
                  {step.message && (
                    <small>
                      <SensitiveText value={step.message} />
                    </small>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}

        {run.message && (
          <>
            <h3 className="cn-section">Message</h3>
            <pre className="cn-code jb-code">
              {isHidden(run.message) ? (
                <HiddenValue />
              ) : run.status === "failed" ? (
                <span className="cn-code-bad">{run.message}</span>
              ) : (
                run.message
              )}
            </pre>
          </>
        )}

        <div className="jb-run-links">
          {run.traceId &&
            (run.traceKept ? (
              <Link className="cn-button" to={`/traces/${encodeURIComponent(run.traceId)}`}>
                Open the trace →
              </Link>
            ) : (
              <span className="jb-expired" title="Spans are kept 7 days; job runs are kept 30 days.">
                Trace expired
              </span>
            ))}
          {logs && (
            <Link className="cn-button" to={logs}>
              Logs around the run →
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
