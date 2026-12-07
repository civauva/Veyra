import type { AlertDetails, LogRuleDetails } from "../api/types";
import { formatCount } from "../logs/format";
import { TimeChart, type LeadOf, type TimeMoment } from "../ui/instruments";
import { around, exploreLogs, stepEndingAt } from "./alertLeads";
import { alertChanges, openShade, thresholdSeries } from "./alertMarks";
import { formatLines } from "./logRules";

/** Props for {@link LogRuleChart}. */
export interface LogRuleChartProps {
  /** The alert, with its thresholds and events. */
  alert: AlertDetails;
  /** What its rule counted around it. */
  details: LogRuleDetails;
}

/**
 * The lines an alert's rule on a log query matched around the alert (ADR 0060), on the shared time chart: the lines
 * in the rule's window at every point, as the rule compared them, with its count as a dashed line, the time it was
 * open shaded, and its changes marked. Below it, the lines of each step. A moment opens the lines of the window that
 * ended there, a bar the lines of its step, and a change the lines of its minute, all in Explore with the rule's
 * query.
 *
 * @param props - The alert and what its rule counted.
 */
export function LogRuleChart({ alert, details }: LogRuleChartProps) {
  const { points, bucketSeconds, query } = details;
  const window = { from: details.from, to: details.to };
  const moments = points.map((point) => point.at);

  const windowLead: LeadOf<TimeMoment> = (moment) => {
    const point = points[moment.index];

    return point && point.windowLines > 0
      ? {
          href: exploreLogs(query, stepEndingAt(point.at, alert.windowSeconds)),
          says: "Click for its lines in Explore",
        }
      : null;
  };

  const stepLead: LeadOf<TimeMoment> = (moment) => {
    const point = points[moment.index];

    return point && point.lines > 0
      ? { href: exploreLogs(query, stepEndingAt(point.at, bucketSeconds)), says: "Click for its lines in Explore" }
      : null;
  };

  return (
    <div className="alert-instruments">
      <TimeChart
        title={`Lines in ${Math.round(alert.windowSeconds / 60)} minutes`}
        format={formatCount}
        series={[
          {
            name: "lines in the window",
            color: "var(--accent)",
            filled: true,
            points: points.map((point) => ({ at: point.at, value: point.windowLines })),
          },
          ...thresholdSeries(alert, moments),
        ]}
        moment={windowLead}
        changes={alertChanges(
          alert,
          window,
          (at) => ({ href: exploreLogs(query, around(at, bucketSeconds)), says: "Click for the lines of that minute" }),
          `peak ${formatLines(alert.peak)}`,
        )}
        shade={openShade(alert, window)}
        height={190}
        tallest={360}
      />
      <TimeChart
        title="Lines per step"
        kind="bars"
        format={formatCount}
        series={[
          {
            name: "lines",
            color: "var(--accent)",
            points: points.map((point) => ({ at: point.at, value: point.lines })),
          },
        ]}
        moment={stepLead}
        height={80}
      />
    </div>
  );
}
