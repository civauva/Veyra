import type { AlertDetails, AlertLatency } from "../api/types";
import { formatCount } from "../logs/format";
import { formatSeconds } from "../metrics/metricFormat";
import { TimeChart, type LeadOf, type TimeMoment } from "../ui/instruments";
import { around, exploreTraces, serviceQuery, stepStartingAt } from "./alertLeads";
import { alertChanges, openShade, thresholdSeries } from "./alertMarks";

/** Props for {@link LatencyChart}. */
interface LatencyChartProps {
  /** The alert, a latency one. */
  alert: AlertDetails;
  /** Its service's request durations around it. */
  latency: AlertLatency;
}

/**
 * The 95th percentile and the median of the service's request durations around the alert, per step, on the shared
 * time chart (ADR 0058), with the warning and critical levels as dashed lines, the time it was open shaded, its changes
 * and its peak marked, and the requests of each step below. A moment, a bar, and a change open the service's traces
 * of that step in Explore, slowest first, where the slow requests are.
 */
export function LatencyChart({ alert, latency }: LatencyChartProps) {
  const { points, bucketSeconds } = latency;
  const window = { from: latency.from, to: latency.to };
  const moments = points.map((point) => point.at);
  const query = serviceQuery(alert);
  // Slowest first (ADR 0057), so the requests that raised the percentiles head the list.
  const slowestFirst = "-duration";

  const lead: LeadOf<TimeMoment> = (moment) => {
    const point = points[moment.index];

    return point && point.requests > 0
      ? {
          href: exploreTraces(query, stepStartingAt(point.at, bucketSeconds), slowestFirst),
          says: "Click for its slowest traces in Explore",
        }
      : null;
  };

  return (
    <div className="alert-instruments">
      <TimeChart
        title="Request duration"
        format={formatSeconds}
        series={[
          {
            name: "p95",
            color: "var(--chart-p95)",
            points: points.map((point) => ({ at: point.at, value: point.p95Seconds })),
          },
          {
            name: "p50",
            color: "var(--chart-p50)",
            points: points.map((point) => ({ at: point.at, value: point.p50Seconds })),
          },
          ...thresholdSeries(alert, moments),
        ]}
        moment={lead}
        changes={alertChanges(
          alert,
          window,
          (at) => ({
            href: exploreTraces(query, around(at, bucketSeconds), slowestFirst),
            says: "Click for the slowest traces of that minute",
          }),
          `peak ${formatSeconds(alert.peak)}`,
        )}
        shade={openShade(alert, window)}
        height={190}
        tallest={360}
      />
      <TimeChart
        title="Requests"
        kind="bars"
        format={formatCount}
        series={[
          {
            name: "requests",
            color: "var(--accent)",
            points: points.map((point) => ({ at: point.at, value: point.requests })),
          },
        ]}
        moment={lead}
        height={80}
      />
    </div>
  );
}
