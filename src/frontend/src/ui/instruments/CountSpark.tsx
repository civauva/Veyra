import { useMemo, useRef } from "react";

import { clockOf, dayOf } from "./format";
import { SvgMark, useOpenLead, type LeadOf } from "./marks";
import { Readout } from "./Readout";
import { useBoxSize } from "./size";
import { useMarkCursor } from "./useMarkCursor";
import "./instruments.css";

/** One step of a count: when it started and how many came in it. */
export interface CountStep {
  /** The step's start, as an ISO instant. */
  at: string;
  /** How many came in it. */
  value: number;
}

/** A step marked as a beginning, such as the day a message was first seen, with what began, such as a release. */
export interface CountChange {
  /** The step's place, from 0 for the oldest. */
  index: number;
  /** What began, short, as "2.3.1"; drawn above the step and said in its readout. */
  label: string;
}

/** Props for {@link CountSpark}. */
export interface CountSparkProps {
  /** What the counts are, as "Lines like it by hour"; it names the surface. */
  title: string;
  /** The counts, oldest first, in equal steps. */
  steps: CountStep[];
  /** How long a step is, in milliseconds: an hour's steps are read as `14:00–15:00`, a day's as `11/26`. */
  stepMs: number;
  /** Formats a count for the readout and the names, as `5 lines`. */
  format: (value: number) => string;
  /** Thin bars standing on a line, or dots on a line sized by their counts; bars when left out. */
  shape?: "bars" | "dots";
  /** The step drawn in the marked colour, as the hour a line came in; null or left out for none. */
  marked?: number | null;
  /** The marked step's colour, a CSS value; the error colour when left out. */
  markColor?: string;
  /** A step marked as a beginning, drawn as a diamond with its label above; null or left out for none. */
  change?: CountChange | null;
  /** The words under the first and the last step, as the first hour and "its hour"; left out for none. */
  ends?: [string, string];
  /** Where a step leads, as its lines over its hour or day. */
  step: LeadOf<CountStep>;
  /** The height of the bars or the room of the dots' line, in pixels; 54 for bars and 28 for dots when left out. */
  height?: number;
}

/** Room above the marks for a change's label, in pixels. */
const labelRoom = 16;

/** The gap between bars, and how far the first and the last dot stand in from the edges, in pixels. */
const barGap = 3;
const dotInset = 8;

/**
 * Counts over equal steps drawn small (ADR 0058), as {@link Spark} draws a line: thin bars standing on a line, or dots
 * on a line sized by their counts, without axes, for a part with little room such as an opened log line (ADR 0062).
 * An empty step is a stub or a small dot, so a quiet stretch reads as quiet rather than as missing. One step can be
 * marked in its own colour, as the line's own hour, and one marked as a beginning with its label, as a release.
 *
 * It is one Tab stop: the arrow keys move between the steps from the newest, the readout says each step's time and
 * count, and Enter opens it, as a click does; the pointer reads each step too.
 */
export function CountSpark({
  title,
  steps,
  stepMs,
  format,
  shape = "bars",
  marked = null,
  markColor = "var(--error-fg)",
  change = null,
  ends,
  step,
  height: given,
}: CountSparkProps) {
  const frame = useRef<HTMLDivElement>(null);
  const { width: measured } = useBoxSize(frame);
  const width = Math.max(80, measured);
  const open = useOpenLead();
  const leads = useMemo(() => steps.map((one) => step(one)), [steps, step]);
  const cursor = useMarkCursor({
    count: steps.length,
    start: "last",
    onOpen: (index) => {
      const lead = leads[index];

      if (lead) {
        open(lead);
      }
    },
  });
  const kind = shape === "bars" ? "bar" : "dot";
  const top = change ? labelRoom : 0;
  const room = given ?? (shape === "bars" ? 54 : 28);
  const height = top + room;
  const most = Math.max(1, ...steps.map((one) => one.value));
  const count = Math.max(1, steps.length);
  const barWidth = Math.max(1, (width - barGap * (count - 1)) / count);
  const centre = (index: number) =>
    shape === "bars"
      ? index * (barWidth + barGap) + barWidth / 2
      : count > 1
        ? dotInset + (index / (count - 1)) * (width - 2 * dotInset)
        : width / 2;
  const line = shape === "bars" ? height - 0.5 : top + room / 2;
  const nameOf = (one: CountStep, index: number) =>
    `${momentOf(one.at, stepMs)}: ${format(one.value)}${change?.index === index ? `, ${change.label}` : ""}`;
  const shown = cursor.active === null ? null : steps[cursor.active];

  return (
    <div className={`ins-count ${shape}`} data-instrument="count-spark" style={{ ["--ins-mark" as string]: markColor }}>
      <div
        ref={frame}
        className="ins-plot"
        style={{ height }}
        role="application"
        aria-roledescription="chart"
        aria-label={`${title}: use the arrow keys to read each ${kind}`}
        {...cursor.surface}
        onPointerLeave={() => cursor.setActive(null)}
      >
        <svg className="ins-marks" width={width} height={height} role="group" aria-label={title}>
          <line className="ins-count-line" x1={0} x2={width} y1={line} y2={line} />
          {steps.map((one, index) => {
            const x = centre(index);
            const classes = [
              "ins-count-step",
              one.value === 0 ? "none" : null,
              marked === index ? "marked" : null,
              change?.index === index ? "change" : null,
              cursor.active === index ? "active" : null,
            ].filter(Boolean);

            return (
              <SvgMark
                key={one.at}
                kind={kind}
                lead={leads[index] ?? null}
                label={nameOf(one, index)}
                id={cursor.idOf(index)}
                className={classes.join(" ")}
                onShow={(how) => cursor.show(index, how)}
                onBeforeOpen={() => cursor.shouldOpen(index)}
              >
                {shape === "bars" ? (
                  <>
                    <rect
                      className="ins-hit"
                      x={x - barWidth / 2 - barGap / 2}
                      y={0}
                      width={barWidth + barGap}
                      height={height}
                    />
                    <Bar
                      x={x - barWidth / 2}
                      width={barWidth}
                      bottom={height - 1}
                      room={room - 1}
                      share={one.value / most}
                    />
                  </>
                ) : (
                  <>
                    <rect className="ins-hit" x={x - 9} y={top} width={18} height={room} />
                    {change?.index === index ? (
                      <path d={`M${x} ${line - 6} l6 6 -6 6 -6 -6z`} />
                    ) : (
                      <circle cx={x} cy={line} r={one.value === 0 ? 2 : 3 + (one.value / most) * 4} />
                    )}
                  </>
                )}
                {change?.index === index && (
                  <text className="ins-count-change" x={x} y={11} textAnchor={anchorAt(x, width)}>
                    {change.label}
                  </text>
                )}
              </SvgMark>
            );
          })}
        </svg>
        {shown && cursor.active !== null && (
          <Readout
            title={momentOf(shown.at, stepMs)}
            lines={[
              { name: title, value: format(shown.value), color: cursor.active === marked ? markColor : undefined },
              ...(change?.index === cursor.active ? [{ name: change.label, value: "" }] : []),
            ]}
            says={leads[cursor.active]?.says}
            x={centre(cursor.active)}
            y={top}
            width={width}
          />
        )}
      </div>
      {ends && (
        <p className="ins-count-ends" aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </p>
      )}
    </div>
  );
}

/** One bar: a stub for an empty step, and at least a few pixels for any other, so one line still shows. */
function Bar({
  x,
  width,
  bottom,
  room,
  share,
}: {
  x: number;
  width: number;
  bottom: number;
  room: number;
  share: number;
}) {
  const tall = share === 0 ? 2 : Math.max(4, share * room);

  return <rect x={x} y={bottom - tall} width={width} height={tall} rx={Math.min(2, width / 2)} />;
}

/** A step's time as its readout and name say it: `14:00–15:00` for steps within a day, `11/26` for days. */
function momentOf(at: string, stepMs: number): string {
  if (stepMs >= 86_400_000) {
    return dayOf(at);
  }

  return `${clockOf(at)}–${clockOf(Date.parse(at) + stepMs)}`;
}

/** How a label above a step lines up, so one near an edge stays inside the drawing. */
function anchorAt(x: number, width: number): "start" | "middle" | "end" {
  if (x < 20) {
    return "start";
  }

  return x > width - 20 ? "end" : "middle";
}
