import type { HomeSnapshot } from "../../api/types";
import { HelpTip } from "../../ui/HelpTip";
import { formatClock } from "../../logs/format";
import { exploreLogs } from "../../alerts/alertLeads";
import { TimeChart, type Lead, type TimeMoment, type TimeSeries } from "../../ui/instruments";
import { formatLoad, formatRatio } from "../homeFormat";
import { observedIcon } from "../hourWeather";

/** Props for {@link DayChart}. */
interface DayChartProps {
  /** The latest snapshot. */
  snapshot: HomeSnapshot;
}

/** An expected load from which the coming hour is named as the busiest one, as in the hourly strip. */
const busyLoad = 1.2;

/** An hour, in milliseconds: an observed hour's logs run from its start to the next. */
const hour = 3_600_000;

/** The tint of an hour's records by its weather, at the thresholds of the built-in error-rate rule; none when dry. */
const weatherTints: Partial<Record<string, string>> = {
  shower: "color-mix(in srgb, var(--fc-amber) 34%, transparent)",
  storm: "color-mix(in srgb, var(--fc-red) 30%, transparent)",
};

/**
 * The last 24 hours as stacked bars of records an hour, their errors in red on top, then the next six hours as the load
 * expected from the same hours on earlier days (VEY-24, ADR 0058). Shown on the wall, where it takes the place of the
 * hourly strip. An hour that was is tinted by its weather, says its records and error share, and opens its logs in
 * Explore; an expected hour says its load and stands for nothing more.
 *
 * An expected hour is drawn as its load times the average of the past hours, so both read on one scale.
 */
export function DayChart({ snapshot }: DayChartProps) {
  const { observed, expected, daysOfHistory } = snapshot.hourly;
  // The server averages the hours past, without the one still filling (VEY-68).
  const average = snapshot.hourly.averageRecords;
  const last = observed.length - 1;
  const series: TimeSeries[] = [
    {
      // The bar's lower part: the records that were not errors, so the stack reaches the hour's total.
      name: "Without errors",
      color: "color-mix(in srgb, var(--scene-fg) 32%, transparent)",
      points: [
        ...observed.map((bucket) => ({
          at: bucket.start,
          value: bucket.total - bucket.errors,
          color: weatherTints[observedIcon(bucket, bucket.total === 0 ? null : bucket.errors / bucket.total)],
        })),
        ...expected.map((next) => ({ at: next.start, value: null })),
      ],
    },
    {
      name: "Errors",
      color: "var(--fc-red)",
      points: [
        ...observed.map((bucket) => ({ at: bucket.start, value: bucket.errors })),
        ...expected.map((next) => ({ at: next.start, value: null })),
      ],
    },
    {
      name: "Expected",
      color: "color-mix(in srgb, var(--scene-fg) 18%, transparent)",
      points: [
        ...observed.map((bucket) => ({ at: bucket.start, value: null })),
        ...expected.map((next) => ({ at: next.start, value: next.load === null ? null : next.load * average })),
      ],
    },
  ];

  function moment(step: TimeMoment): Lead | null {
    if (step.index >= observed.length) {
      return null;
    }

    const from = Date.parse(step.at);
    const window = { from: new Date(from).toISOString(), to: new Date(from + hour).toISOString() };

    return { href: exploreLogs("", window), says: "Click to read the logs of that hour" };
  }

  /** An hour in words, as the hourly strip says it: `Now: 10,000 records, 5.8% errors`, or its expected load. */
  function words(step: TimeMoment): string {
    const bucket = observed[step.index];

    if (bucket) {
      const ratio = bucket.total === 0 ? null : bucket.errors / bucket.total;
      const said =
        bucket.total === 0
          ? "no records"
          : `${bucket.total.toLocaleString("en-US")} records, ${formatRatio(ratio)} errors`;

      return `${step.index === last ? "Now" : `${formatClock(bucket.start).slice(0, 2)}:00`}: ${said}`;
    }

    const next = expected[step.index - observed.length];
    const time = next ? formatClock(next.start).slice(0, 2) : "";
    const load = next?.load ?? null;

    return `${time}:00 expected: ${load === null ? "still learning" : `${formatLoad(load)} an average hour`}`;
  }

  return (
    <section className="glass lg-panel lg-day" aria-label="Last 24 hours">
      <div className="lg-head">
        <div className="home-name">
          <h2 className="cap">Last 24 hours · records and errors</h2>
          <HelpTip label="Last 24 hours">
            Log records an hour over the last 24 hours, with their errors in red on top, then the next six hours as the
            load expected from the same hours on earlier days. A bar shows showers from 1% errors and a storm from 5%.
            An hour opens its logs.
          </HelpTip>
        </div>
      </div>
      <div className="lg-chart">
        <TimeChart
          title="Records an hour"
          kind="bars"
          series={series}
          format={formatCompact}
          height={240}
          moment={moment}
          momentWords={words}
        />
      </div>
      <p className="lg-note">{sentence(snapshot, daysOfHistory)}</p>
    </section>
  );
}

/** What the day says: its records and errors, then what the coming hours hold. */
function sentence(snapshot: HomeSnapshot, daysOfHistory: number): string {
  const { observed, expected } = snapshot.hourly;
  const { records, errors } = snapshot.hourly;
  const day =
    records === 0
      ? `No records in the last ${observed.length} hours`
      : `${records.toLocaleString("en-US")} records in the last ${observed.length} hours, ${formatRatio(errors / records)} of them errors`;
  const busiest = expected.reduce<(typeof expected)[number] | null>(
    (most, hour) => (hour.load !== null && (most === null || hour.load > (most.load ?? 0)) ? hour : most),
    null,
  );
  const ahead =
    daysOfHistory === 0 || busiest === null
      ? "the coming hours are still being learned"
      : (busiest.load ?? 0) >= busyLoad
        ? `the busiest hour ahead is ${formatClock(busiest.start)}, ${(busiest.load ?? 0).toFixed(1)} times an average hour`
        : "the coming hours look like an average hour";

  return `${day}; ${ahead}.`;
}

/** A count for an axis: `800`, `12k`, or `1.5M`. */
function formatCompact(value: number): string {
  if (value >= 1_000_000) {
    return `${Number((value / 1_000_000).toFixed(1))}M`;
  }

  if (value >= 1000) {
    return `${Number((value / 1000).toFixed(1))}k`;
  }

  return String(Math.round(value));
}
