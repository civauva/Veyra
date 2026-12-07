import { formatRatio } from "../home/homeFormat";
import { formatCount } from "../logs/format";
import { TimeChart, type LeadOf, type TimeMoment } from "../ui/instruments";
import type { ErrorRateAlert } from "./alertFormat";
import { around, errorQuery, exploreLogs, serviceQuery, stepEndingAt } from "./alertLeads";
import { alertChanges, openShade, thresholdSeries } from "./alertMarks";

/** Props for {@link ErrorRateChart}. */
interface ErrorRateChartProps {
  /** The alert, with its series, thresholds, and events. */
  alert: ErrorRateAlert;
}

/**
 * The error rate of the alert's service around the alert, as the rule measured it, on the shared time chart
 * (ADR 0058): the ratio over its window at every point, the warning and critical levels as dashed lines, the time it
 * was open shaded, and its changes and peak marked. Below it, the records of each step, errors first. A moment of
 * the rate opens the errors of the window it was measured over, ending there; a bar opens every record of its step;
 * a change opens the errors of its minute, all in Explore.
 */
export function ErrorRateChart({ alert }: ErrorRateChartProps) {
  const { points, bucketSeconds } = alert.series;
  const window = { from: alert.series.from, to: alert.series.to };
  const moments = points.map((point) => point.at);
  const errors = errorQuery(alert);

  const rateLead: LeadOf<TimeMoment> = (moment) => {
    const point = points[moment.index];

    return point
      ? {
          href: exploreLogs(errors, stepEndingAt(point.at, alert.windowSeconds)),
          says: "Click for its errors in Explore",
        }
      : null;
  };

  const recordsLead: LeadOf<TimeMoment> = (moment) => {
    const point = points[moment.index];

    return point && point.total > 0
      ? {
          href: exploreLogs(serviceQuery(alert), stepEndingAt(point.at, bucketSeconds)),
          says: "Click for its records in Explore",
        }
      : null;
  };

  return (
    <div className="alert-instruments">
      <TimeChart
        title="Error rate"
        format={formatRatio}
        series={[
          {
            name: "error rate",
            color: "var(--error-fg)",
            filled: true,
            points: points.map((point) => ({ at: point.at, value: point.ratio })),
          },
          ...thresholdSeries(alert, moments),
        ]}
        moment={rateLead}
        changes={alertChanges(
          alert,
          window,
          (at) => ({
            href: exploreLogs(errors, around(at, bucketSeconds)),
            says: "Click for the errors of that minute",
          }),
          `peak ${formatRatio(alert.peak)}`,
        )}
        shade={openShade(alert, window)}
        height={190}
        tallest={360}
      />
      <TimeChart
        title="Records"
        kind="bars"
        format={formatCount}
        series={[
          {
            name: "errors",
            color: "var(--error-fg)",
            points: points.map((point) => ({ at: point.at, value: point.errors })),
          },
          {
            name: "other records",
            color: "var(--muted)",
            points: points.map((point) => ({ at: point.at, value: Math.max(0, point.total - point.errors) })),
          },
        ]}
        moment={recordsLead}
        height={80}
      />
    </div>
  );
}
