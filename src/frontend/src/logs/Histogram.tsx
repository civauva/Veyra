import type { LogSummary } from "../api/types";
import { zoneLabel } from "../time/zone";
import { HelpTip } from "../ui/HelpTip";
import { TimeChart, type LeadOf, type TimeMoment, type TimeSeries } from "../ui/instruments";
import { formatBucket, formatClock, formatCount } from "./format";
import { bucketWindow } from "./logFilters";

/** Props for {@link Histogram}. */
interface HistogramProps {
  /** The counts to draw; null while they load or when they failed. */
  summary: LogSummary | null;
  /** Whether newer counts are on their way; with no counts yet, the histogram says it is counting. */
  counting?: boolean;
  /** The start of the window, for the words above the chart. */
  from: Date;
  /** The end of the window, which also ends the last bar's slice. */
  to: Date;
  /**
   * The address of one bar's slice, with the filters kept, so a bar is a link to it (VEY-180, ADR 0058); without it
   * the bars only show their counts.
   */
  sliceHref?: (window: { from: string; to: string }) => string;
}

/**
 * Records per time bucket on the shared time chart (ADR 0058), with those at Error or worse stacked on top in red. The
 * words above it and the legend say the window's totals, as the server added them up (VEY-68). Each bar is a link to
 * its slice; the chart is one Tab stop, the arrows read each bar, and Enter opens it.
 */
export function Histogram({ summary, counting = false, from, to, sliceHref }: HistogramProps) {
  const buckets = summary?.buckets ?? [];
  const caption = summary ? `Records per ${formatBucket(summary.bucketSeconds)} · errors in red` : "Records over time";
  const window = `${formatClock(from)} to ${formatClock(to)} ${zoneLabel(new Date(to))}`;
  const totals =
    !summary && counting
      ? `Counting records, ${window}`
      : `${formatCount(summary?.total ?? 0)} records, ${formatCount(summary?.errors ?? 0)} errors, ${window}`;
  const series: TimeSeries[] = summary
    ? [
        {
          name: "Below error",
          color: "var(--info-fg)",
          points: buckets.map((bucket) => ({ at: bucket.start, value: bucket.total - bucket.errors })),
          latest: summary.total - summary.errors,
        },
        {
          name: "Error and fatal",
          color: "var(--error-fg)",
          points: buckets.map((bucket) => ({ at: bucket.start, value: bucket.errors })),
          latest: summary.errors,
        },
      ]
    : [];
  const slice: LeadOf<TimeMoment> = (moment) => {
    const bucket = buckets[moment.index];

    return sliceHref && bucket && summary
      ? {
          href: sliceHref(bucketWindow(bucket.start, summary.bucketSeconds, to)),
          says: "Click to show only this slice",
        }
      : null;
  };

  return (
    <figure className="histogram" aria-busy={counting}>
      <figcaption className="histogram-title">
        <span className="section-title">{caption}</span>
        <HelpTip label="Records over time">
          How many records each slice of the searched window holds, for the filters chosen, with those at Error or worse
          in red. A tall bar or a red band is the moment to look at: point at a bar, or Tab to the chart and use the
          arrows, for its counts, and click it (or press Enter) to show only that slice. Back widens it again.
        </HelpTip>
        <span className="histogram-totals" aria-live="polite">
          {totals}
        </span>
      </figcaption>
      {buckets.length > 0 && (
        <TimeChart
          title="Records over time"
          kind="bars"
          series={series}
          format={formatCount}
          height={96}
          moment={slice}
        />
      )}
    </figure>
  );
}
