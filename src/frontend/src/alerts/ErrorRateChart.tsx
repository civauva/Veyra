import { formatRatio } from "../home/homeFormat";
import { formatCount } from "../logs/format";
import { TimeChart, type LeadOf, type TimeMoment } from "../ui/instruments";
import type { ErrorRateAlert } from "./alertFormat";
import { around, errorQuery, exploreLogs, serviceQuery, stepEndingAt } from "./alertLeads";
import { alertChanges, levelStory, openShade, thresholdGuides } from "./alertMarks";

/** Props for {@link ErrorRateChart}. */
interface ErrorRateChartProps {
  /** The alert, with its series, thresholds, and events. */
  alert: ErrorRateAlert;
  /** Whether it is drawn small, as on an Overview card (ADR 0081): the main chart only, at a fixed height. */
  compact?: boolean;
}

/**
 * The error rate of the alert's service around the alert, as the rule measured it, on the shared time chart
 * (ADR 0058): the ratio over its window at every point, the warning and critical levels as tinted zones, one sentence on where it stands, the time it
 * was open shaded, and its changes and peak marked. Below it, the records of each step, errors first. A moment of
 * the rate opens the errors of the window it was measured over, ending there; a bar opens every record of its step;
 * a change opens the errors of its minute, all in Explore.
 */
export function ErrorRateChart({ alert, compact = false }: ErrorRateChartProps) {
  const { points, bucketSeconds } = alert.series;
  const window = { from: alert.series.from, to: alert.series.to };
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

  const rates = points.map((point) => ({ at: point.at, value: point.ratio }));
  const story = levelStory(alert, rates, formatRatio);

  return (
    <div className="alert-instruments">
      {story && <p className="alert-chart-says">{story}</p>}
      <TimeChart
        title="Error rate"
        format={formatRatio}
        series={[
          {
            name: "error rate",
            color: "var(--error-fg)",
            filled: true,
            points: rates,
          },
        ]}
        guides={thresholdGuides(alert, formatRatio)}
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
        height={compact ? 140 : 190}
        tallest={compact ? 140 : 360}
      />
      {!compact && (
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
      )}
    </div>
  );
}
