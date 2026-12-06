import type { ChartLine } from "../api/types";
import { TimeChart, type Lead, type LeadOf, type TimeMoment, type TimeSeries } from "../ui/instruments";

/** One line to draw, with its colour. */
export interface ChartSeries {
  /** The line. */
  line: ChartLine;
  /** Its colour, a CSS value. */
  color: string;
  /** Its name in the legend; the line's label when left out. */
  name?: string;
  /** Drawn dashed. */
  dashed?: boolean;
  /** Filled below. */
  filled?: boolean;
  /** Where its legend entry leads, as the chart kept to its line alone; plain text when left out. */
  lead?: Lead | null;
}

/** Props for {@link LineChart}. */
interface LineChartProps {
  /** The lines; they share the time axis. */
  series: ChartSeries[];
  /** Formats values for the axis, the legend, and the summary. */
  format(value: number): string;
  /** What the chart shows, for the summary screen readers hear. */
  title: string;
  /** The top of the scale; the highest value when left out. */
  max?: number;
  /**
   * The least height of the plot in pixels, 170 when left out. Where its tile is taller, as beside a taller tile in the
   * same row, the plot grows to fill it.
   */
  height?: number;
  /**
   * Whether the chart is all its panel holds, so a range without data makes the panel empty, and a dashboard that
   * hides empty panels hides it (ADR 0054).
   */
  marksPanel?: boolean;
  /** Where a moment leads, such as the chart zoomed to its step; moments only show their values when left out. */
  moment?: LeadOf<TimeMoment>;
}

/**
 * Lines over time from a metric read: the shared time chart (ADR 0058) fed with the API's lines, so every screen that
 * draws a metric takes the instruments' look and keyboard at once. Screens moving to the instruments use
 * {@link TimeChart} directly and give its moments somewhere to lead.
 */
export function LineChart({ series, format, title, max, height, marksPanel, moment }: LineChartProps) {
  const lines: TimeSeries[] = series.map((one) => ({
    name: one.name ?? one.line.label,
    color: one.color,
    points: one.line.points,
    latest: one.line.latest,
    dashed: one.dashed,
    filled: one.filled,
    lead: one.lead,
  }));

  return (
    <TimeChart
      title={title}
      series={lines}
      format={format}
      max={max}
      height={height}
      marksPanel={marksPanel}
      moment={moment}
    />
  );
}
