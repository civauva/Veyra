import type { ChartLine } from "../../api/types";
import type { TimeSeries } from "../../ui/instruments";

/** How a line draws on a time chart, beyond its colour. */
export interface SeriesLook {
  /** Its name in the legend and the readout; the line's own label when left out. */
  name?: string;
  /** Filled below the line. */
  filled?: boolean;
  /** Drawn dashed, as a maximum. */
  dashed?: boolean;
}

/**
 * A metric read's line as a series of the shared time chart (ADR 0058), so the database screens draw with
 * `TimeChart` directly and give its moments somewhere to lead.
 *
 * @param line - The line the server sent.
 * @param color - Its colour, a token such as `var(--accent)`.
 * @param look - Its name, and whether it is filled or dashed.
 * @returns The series.
 */
export function seriesOf(line: ChartLine, color: string, look: SeriesLook = {}): TimeSeries {
  return {
    name: look.name ?? line.label,
    color,
    points: line.points,
    latest: line.latest,
    filled: look.filled,
    dashed: look.dashed,
  };
}
