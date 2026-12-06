import type { JobRunStatus, JobStep } from "../../../api/types";
import { statusTone, statusWords, successTone } from "../../../jobs/jobWords";

/*
 * The small parts Console's job screens share (VEY-69, ADR 0027): a status pill and the strip of the latest runs. The
 * chart of run durations is the shared run dots (jobs/RunDots.tsx). They draw what the server sent.
 */

/**
 * The frame of a success figure: red below 90%, amber below 99%, none from there.
 *
 * @param ratio - The success share, or null.
 * @returns The figure's tone, or undefined for none.
 */
export function successFrame(ratio: number | null): "warn" | "bad" | undefined {
  const tone = successTone(ratio);

  return tone === "bad" || tone === "warn" ? tone : undefined;
}

/** Props for {@link StatusPill}. */
export interface StatusPillProps {
  /** The run's or the step's status. */
  status: JobRunStatus | JobStep["status"];
}

/** A run's status as a pill: green, red, blue while it runs, grey when unknown. */
export function StatusPill({ status }: StatusPillProps) {
  return <span className={`cn-pill ${statusTone(status)}`}>{statusWords(status)}</span>;
}

/** Props for {@link RunStrip}. */
export interface RunStripProps {
  /** The statuses of the latest runs, oldest first, as the server sent them. */
  recent: JobRunStatus[];
}

/** The latest runs as a row of small squares, oldest on the left, so a streak of failures shows at a glance. */
export function RunStrip({ recent }: RunStripProps) {
  if (recent.length === 0) {
    return <span className="sq-muted">—</span>;
  }

  const failed = recent.filter((status) => status === "failed").length;
  const last = statusWords(recent.at(-1) ?? "succeeded").toLowerCase();
  const label = `Latest ${recent.length} runs, oldest first: ${failed === 0 ? "none" : failed} failed; the last one ${last}.`;

  return (
    <span className="jb-strip" role="img" aria-label={label}>
      {recent.map((status, index) => (
        <i key={index} className={statusTone(status)} title={statusWords(status)} />
      ))}
    </span>
  );
}
