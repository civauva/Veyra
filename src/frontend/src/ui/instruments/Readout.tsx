import type { CSSProperties } from "react";

import "../chartTip.css";

/** One value of a readout, with the colour of its series when it has one. */
export interface ReadoutLine {
  /** What the value is, as a series' name, or a line of words with no value. */
  name: string;
  /** The value, formatted; empty for a line of words. */
  value: string;
  /** The series' colour, a CSS value; left out for values without a series. */
  color?: string;
}

/** Props for {@link Readout}. */
export interface ReadoutProps {
  /** The mark's heading, as its moment, `14:00–14:03 · 1–2 s`. */
  title: string;
  /** The mark's values. */
  lines: ReadoutLine[];
  /** What a click on the mark opens, as "Click to list them"; left out when the mark leads nowhere. */
  says?: string;
  /**
   * Where the mark is across the instrument, in pixels from its left edge. Left out, the readout hangs below the
   * element it is drawn in, on the side given by `side`.
   */
  x?: number;
  /** How wide the instrument is, so the readout turns to the left of marks near its right edge. */
  width?: number;
  /** Where the mark is down the instrument, in pixels from its top; the readout sits at the top when left out. */
  y?: number;
  /** For a readout hanging below its element: the side it lines up with. */
  side?: "left" | "right";
}

/** The widest a readout grows, in pixels, as `.chart-tip`'s `max-width` sets it. */
const tipWidth = 240;

/** The gap between the mark and the readout, in pixels. */
const offset = 12;

/** Where the readout goes, beside a mark at a place, or below the element it is drawn in. */
function placeOf({ x, width, y, side }: ReadoutProps): CSSProperties {
  if (x === undefined) {
    return side === "right"
      ? { right: 0, top: "calc(100% + 4px)", left: "auto" }
      : { left: 0, top: "calc(100% + 4px)" };
  }

  const across = width ?? 600;
  // The readout sits beside the mark where it fits whole, the right first; on a narrow instrument with room on neither
  // side, as a phone's, it stays inside the instrument instead of running off its edge.
  const place: CSSProperties =
    x + offset + tipWidth <= across
      ? { left: Math.max(4, x + offset) }
      : x - offset - tipWidth >= 0
        ? { right: across - x + offset }
        : { left: Math.max(4, across - tipWidth - 4), maxWidth: across - 8 };

  if (y !== undefined) {
    place.top = Math.max(4, y - 12);
  }

  return place;
}

/**
 * The values under the pointer or the keyboard (ADR 0058): the mark's heading, its values, and what a click opens. It
 * has the status role, so a screen reader hears each mark the arrow keys move to.
 */
export function Readout(props: ReadoutProps) {
  const { title, lines, says } = props;

  return (
    <div className="chart-tip" role="status" style={placeOf(props)}>
      <b>{title}</b>
      {lines.map((line, index) => (
        <span key={`${line.name}-${index}`} className={line.value === "" ? "chart-tip-words" : undefined}>
          {line.color ? <i style={{ background: line.color }} aria-hidden="true" /> : <i aria-hidden="true" />}
          {line.name}
          <em>{line.value}</em>
        </span>
      ))}
      {says && <small className="chart-tip-says">{says} · Enter opens</small>}
    </div>
  );
}
