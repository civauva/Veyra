import { useCallback } from "react";
import { useSearchParams } from "react-router";

import type { JobDetails, JobRun } from "../api/types";
import { keepView } from "../things/ThingParts";
import { DotChart, type Dot, type DotLine, type Lead } from "../ui/instruments";
import { durationWords } from "./jobWords";

/** The dots of a job's runs and the line of their median, as {@link runDotsOf} draws them. */
export interface RunDotsData {
  /** One dot per run of the window, oldest first. */
  dots: Dot[];
  /** The median duration, or null when no run finished. */
  line: DotLine | null;
}

/**
 * A job's run durations as dots (ADR 0027, ADR 0058): red when the run failed, amber when it took longer than the
 * window's p95, blue otherwise. A run going on now is as long as it has run so far, up to the end of the window.
 * A dot of a listed run is keyed by the run's ID, so two runs that started in the same millisecond each open their
 * own; a dot older than the list is keyed by when it started.
 *
 * @param details - The job over the window, as the server sent it.
 * @returns The dots and the median's line.
 */
export function runDotsOf(details: JobDetails): RunDotsData {
  const { figures } = details;
  const end = Date.parse(details.to);
  // The listed runs by when they started; each dot takes the next one of its millisecond, so twins do not share one.
  const listed = new Map<number, JobRun[]>();

  for (const run of details.runs) {
    const started = Date.parse(run.startedAt);
    listed.set(started, [...(listed.get(started) ?? []), run]);
  }

  const dots = details.durations.map((run, index): Dot => {
    const seconds = run.seconds ?? Math.max(1, (end - Date.parse(run.at)) / 1000);
    const slow = figures.p95Seconds !== null && run.seconds !== null && run.seconds > figures.p95Seconds;

    return {
      id: listed.get(Date.parse(run.at))?.shift()?.runId ?? `${run.at}-${index}`,
      at: run.at,
      value: seconds * 1000,
      tone: run.status === "failed" ? "failed" : slow ? "slow" : "ok",
      detail: run.status === "running" ? "Still running" : undefined,
    };
  });

  return {
    dots,
    line: figures.medianSeconds === null ? null : { value: figures.medianSeconds * 1000, label: "median" },
  };
}

/** Props for {@link RunDots}. */
export interface RunDotsProps {
  /** The job over the window, as the server sent it. */
  details: JobDetails;
  /** The job's page, as `/jobs/job-customersync`; a dot opens a run in its Runs area. */
  base: string;
  /**
   * How the Runs area shows one run: Console picks it with `run=` and shows it in its panel; the default look lists
   * every run and points at the one with an anchor.
   */
  pickedBy: "param" | "anchor";
  /** The least height in pixels; 220 when left out. */
  height?: number;
}

/**
 * A run's duration in words, from milliseconds, as the chart's axis and readout say it.
 *
 * @param milliseconds - The duration.
 * @returns The words, as `1 min 2 s`.
 */
function runDuration(milliseconds: number): string {
  return durationWords(milliseconds / 1000);
}

/** A second, the window that lists a run by itself: runs are listed by when they started. */
const second = 1000;

/**
 * Every run of the window as a dot at the time it started, as high as it took, with the median as a line (ADR 0027,
 * ADR 0058). A dot opens its run. The page lists the newest 200 runs; an older run opens the Runs area over the second
 * it started in, which lists it alone.
 */
export function RunDots({ details, base, pickedBy, height }: RunDotsProps) {
  const [params] = useSearchParams();
  const { dots, line } = runDotsOf(details);
  const { figures } = details;

  const dot = useCallback(
    (one: Dot): Lead => {
      const started = Date.parse(one.at);
      const run: JobRun | undefined = details.runs.find((each) => each.runId === one.id);

      if (run) {
        const href =
          pickedBy === "param"
            ? `${keepView(`${base}/runs?run=${encodeURIComponent(run.runId)}`, params)}#jb-run`
            : `${keepView(`${base}/runs`, params)}#run-${encodeURIComponent(run.runId)}`;

        return { href, says: "Click to open the run" };
      }

      // The window is the run's own second; the time range gives way to it, the environment stays.
      const window = new URLSearchParams({
        from: new Date(started).toISOString(),
        to: new Date(started + second).toISOString(),
      });
      const environment = params.get("environment");

      if (environment) {
        window.set("environment", environment);
      }

      return { href: `${base}/runs?${window.toString()}`, says: "Click to open the run" };
    },
    [details.runs, base, pickedBy, params],
  );

  return (
    <DotChart
      title="Run durations"
      summary={`Durations of ${figures.runs} runs: median ${durationWords(figures.medianSeconds)}, p95 ${durationWords(figures.p95Seconds)}, ${figures.failed} failed.`}
      dots={dots}
      from={details.from}
      to={details.to}
      format={runDuration}
      line={line}
      dot={dot}
      height={height}
      tallest={320}
      lowest={lowestOf(dots)}
    />
  );
}

/**
 * Where the duration axis starts: half the shortest run, so runs of a minute or an hour spread over the chart rather
 * than crowd its top.
 *
 * @param dots - The runs.
 * @returns The axis's lowest duration, in milliseconds; undefined, the chart's own, when there is no run.
 */
function lowestOf(dots: Dot[]): number | undefined {
  return dots.length === 0 ? undefined : Math.max(100, Math.min(...dots.map((one) => one.value)) / 2);
}
