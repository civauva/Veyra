import { useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

import { formatClock } from "../logs/format";
import { shortDate } from "../time/zone";
import "../ui/chartTip.css";

/** What {@link useChartPointer} returns. */
export interface ChartPointer {
  /** The index of the point under the pointer or the keyboard, or null when none is. */
  shown: number | null;
  /** What the chart's box takes to follow the pointer and the keyboard. */
  boxProps: {
    tabIndex: number | undefined;
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
    onPointerLeave: () => void;
    onFocus: () => void;
    onBlur: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  };
}

/**
 * Follows the point under the pointer on a chart, and lets the keyboard reach every point: the arrow keys step through
 * them, Home and End jump to the ends, and Escape lets go. Focus starts at the latest point.
 *
 * @param xs - Where each point sits across the chart's box, in pixels, oldest first.
 * @param box - The chart's box, which the pointer moves over.
 * @returns The point shown and the box's handlers.
 */
export function useChartPointer(xs: number[], box: RefObject<HTMLDivElement | null>): ChartPointer {
  const [hover, setHover] = useState<number | null>(null);
  const last = xs.length - 1;
  const shown = hover !== null && hover <= last ? hover : null;

  function nearest(clientX: number): number | null {
    const bounds = box.current?.getBoundingClientRect();

    if (!bounds || last < 0) {
      return null;
    }

    const at = clientX - bounds.left;
    let best = 0;

    xs.forEach((x, index) => {
      if (Math.abs(x - at) < Math.abs((xs[best] ?? 0) - at)) {
        best = index;
      }
    });

    return best;
  }

  function keyed(event: KeyboardEvent<HTMLDivElement>) {
    const at = shown ?? last;
    const next =
      event.key === "ArrowLeft"
        ? Math.max(0, at - 1)
        : event.key === "ArrowRight"
          ? Math.min(last, at + 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;

    if (next !== null && last >= 0) {
      event.preventDefault();
      setHover(next);
    } else if (event.key === "Escape") {
      setHover(null);
    }
  }

  return {
    shown,
    boxProps: {
      tabIndex: last >= 0 ? 0 : undefined,
      onPointerMove: (event) => setHover(nearest(event.clientX)),
      onPointerLeave: () => setHover(null),
      onFocus: () => setHover((current) => current ?? (last >= 0 ? last : null)),
      onBlur: () => setHover(null),
      onKeyDown: keyed,
    },
  };
}

/** One value in a {@link ChartTip}. */
export interface ChartTipRow {
  /** What the value is, such as "error rate". */
  label: string;
  /** The colour of its line or bar, as CSS. */
  color: string;
  /** The value, formatted. */
  value: string;
}

/** Props for {@link ChartTip}. */
export interface ChartTipProps {
  /** Where the point sits across the chart, in pixels. */
  x: number;
  /** The chart's width, so the tip turns to the left of a point near the right edge. */
  width: number;
  /** The moment, such as "07:12". */
  title: string;
  /** The values at that moment. */
  rows: ChartTipRow[];
}

/** The moment under the pointer and each value at it, beside the point and read out to screen readers. */
export function ChartTip({ x, width, title, rows }: ChartTipProps) {
  return (
    <div
      className="chart-tip"
      role="status"
      style={x > width - 190 ? { right: Math.max(4, width - x + 12) } : { left: Math.min(width - 4, x + 12) }}
    >
      <b>{title}</b>
      {rows.map((row) => (
        <span key={row.label}>
          <i style={{ background: row.color }} aria-hidden="true" />
          {row.label}
          <em>{row.value}</em>
        </span>
      ))}
    </div>
  );
}

/**
 * The moment of a point as its tip names it: the time, and the day before it when the chart spans more than a day.
 *
 * @param at - The point's time, as ISO.
 * @param span - How long the chart runs, in milliseconds.
 * @returns For example `07:12`, or `Nov 8 07:12`.
 */
export function tipMoment(at: string, span: number): string {
  return span > 86_400_000 ? `${shortDate(at)} ${formatClock(at)}` : formatClock(at);
}
