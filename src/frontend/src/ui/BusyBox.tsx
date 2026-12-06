import { useEffect, useState } from "react";

import { PulseMark } from "./PulseMark";
import "./busyBox.css";

/** One step of a longer start, as the busy box lists it. */
export interface BusyStep {
  /** What the step does, in a few words: "Signing in to sql-prod-01". */
  label: string;
  /** `done` when it has finished, `now` while it runs, `next` when it is still to come. */
  state: "done" | "now" | "next";
  /** How long it took, or has taken so far, in seconds. Left out for a step still to come. */
  seconds?: number;
}

/** Props for {@link BusyBox}. */
interface BusyBoxProps {
  /** What is starting, as a sentence: "Starting the SQL Server probe on sql-prod-01…". */
  message: string;
  /**
   * `page` for a whole screen or the app that is starting: the large mark in a card in the middle of the page.
   * `inline` for one panel that is starting while the rest of the screen is there: the small mark beside the message.
   * Defaults to `page`.
   */
  variant?: "page" | "inline";
  /** The steps of the start, when the caller knows them. Without them the page box counts the seconds on one line. */
  steps?: BusyStep[];
  /** A muted line under the message in a panel, such as how long it usually takes. */
  detail?: string;
}

/** Seconds as the box shows them: whole seconds as they are, parts of a second to one place. */
function secondsWords(seconds: number): string {
  return `${Number(seconds.toFixed(1))} s`;
}

/** The seconds since the box appeared, counted once a second while it is on the page. */
function useElapsedSeconds(): number {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setElapsed((seconds) => seconds + 1), 1000);

    return () => window.clearInterval(timer);
  }, []);

  return elapsed;
}

/**
 * What Veyra shows while a screen, a panel, or a longer job is starting (VEY-170): the Veyra mark with a signal
 * travelling along it, "Please wait", what is starting, and its steps with their seconds, so you see what it is doing
 * and not only that it is busy. The box fades in only after 400 ms, so a quick read never flashes it; until then its
 * words are already there for a screen reader, as a polite status.
 */
export function BusyBox({ message, variant = "page", steps, detail }: BusyBoxProps) {
  const elapsed = useElapsedSeconds();

  if (variant === "inline") {
    return (
      <div className="busy-box busy-box-inline" role="status" aria-live="polite">
        <PulseMark size="small" />
        <div className="busy-inline-words">
          <b>{message}</b>
          {detail ? <span>{detail}</span> : null}
        </div>
      </div>
    );
  }

  const lines: BusyStep[] = steps ?? [{ label: "Starting…", state: "now", seconds: elapsed || undefined }];

  return (
    <div className="busy-box busy-box-page" role="status" aria-live="polite">
      <div className="busy-card">
        <PulseMark />
        <h2>Please wait</h2>
        <p>{message}</p>
        <ul className="busy-steps">
          {lines.map((step) => (
            <li
              key={step.label}
              className={`busy-step-${step.state}`}
              aria-current={step.state === "now" ? "step" : undefined}
            >
              <span className="busy-step-icon" aria-hidden="true">
                {step.state === "done" ? "✓" : ""}
              </span>
              {step.label}
              {step.seconds === undefined ? null : <time>{secondsWords(step.seconds)}</time>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
