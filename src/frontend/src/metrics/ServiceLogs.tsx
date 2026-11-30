import { Link } from "react-router";

import { api, rangeParams } from "../api/client";
import type { LogSummary, MetricPreset, MetricRange, Severity } from "../api/types";
import { formatCount } from "../logs/format";
import { levelName } from "../logs/levelWords";
import { defaultFilters, filtersToUrl, type LogFilters } from "../logs/logFilters";
import { useViewMode } from "../ui/ViewToggle";
import { LineChart } from "./LineChart";
import { formatShare } from "./metricFormat";
import { isPreset, rangeWords } from "./metricRange";
import { FigureName, PanelName } from "./TileName";
import { useMetricData } from "./useMetricData";

/** Each preset's length in minutes, to count a window back from now. */
const presetMinutes: Record<MetricPreset, number> = {
  "15m": 15,
  "1h": 60,
  "6h": 360,
  "24h": 1440,
  "7d": 10_080,
  "30d": 43_200,
};

/** The levels the Advanced view counts, worst first. */
const levels: readonly Severity[] = ["Fatal", "Error", "Warning", "Information", "Debug", "Trace", "Unspecified"];

/** Props for {@link ServiceLogs}. */
export interface ServiceLogsProps {
  /** The service, as its `service.name` names it. */
  service: string;
  /** Only this environment, or null for every one. */
  environment: string | null;
  /** The range the screen shows. */
  range: MetricRange;
}

/**
 * A service that sends logs but no HTTP or runtime metrics, told from its logs (VEY-112): how many records it wrote
 * over the range, how many of them were errors and what share, and one chart of both, with the ways into its logs.
 * The Advanced view adds its records per level. The server counts everything (VEY-68); the screen only shows it.
 */
export function ServiceLogs({ service, environment, range }: ServiceLogsProps) {
  const [mode] = useViewMode();
  const { data, error } = useMetricData(`service-logs-${service}-${environment ?? ""}-${range}`, (signal) =>
    api.summarizeLogs(summaryParams(service, environment, range, Date.now()), signal),
  );

  if (!data) {
    return error ? (
      <p className="metrics-error" role="alert">
        The logs of {service} could not be read: {error}
      </p>
    ) : (
      <p className="metrics-empty">Reading the logs of {service}…</p>
    );
  }

  if (data.total === 0) {
    return (
      <p className="metrics-empty">
        {service} sent no logs and no HTTP or runtime metrics {rangeWords(range, "within")}.
      </p>
    );
  }

  return (
    <>
      {error && (
        <p className="metrics-error" role="alert">
          Could not refresh: {error}.
        </p>
      )}
      <p className="metric-more">
        {service} sends logs, but no HTTP or runtime metrics {rangeWords(range, "within")}, so its figures come from its
        logs. Requests, latency, CPU, and memory show here once its OpenTelemetry SDK sends metrics too.
      </p>
      <dl className="metrics-strip">
        <div>
          <FigureName name="Log records">
            The log records the service wrote {rangeWords(range, "over")}, at every level.
          </FigureName>
          <dd>{formatCount(data.total)}</dd>
        </div>
        <div>
          <FigureName name="Errors">
            Its records at Error or worse {rangeWords(range, "over")}. The error-rate rule alerts when their share over
            its window rises past its levels.
          </FigureName>
          <dd className={data.errors > 0 ? "bad" : undefined}>{formatCount(data.errors)}</dd>
        </div>
        <div>
          <FigureName name="Error share">
            Of its records {rangeWords(range, "over")}, the share at Error or worse. A share that rises means something
            in the service, or something it depends on, is failing.
          </FigureName>
          <dd>{formatShare(data.errors / data.total)}</dd>
        </div>
      </dl>
      <div className="metric-panels">
        <section className="metric-panel wide" aria-labelledby="service-logs">
          <div className="metric-panel-head">
            <PanelName id="service-logs" name="Records and errors">
              The service&apos;s log records and those at Error or worse {rangeWords(range, "over")}, per{" "}
              {bucketWords(data.bucketSeconds)}. Errors that climb while records stay level are the ones to look at.
            </PanelName>
            <span className="metric-links">
              <Link to={`/logs?${logsLink(service, range, null)}`}>Open its logs</Link>
              <Link to={`/logs?${logsLink(service, range, "Error")}`}>Its errors</Link>
            </span>
          </div>
          <LineChart
            title="Records and errors"
            format={formatCount}
            series={[
              { line: line(data, "records", (bucket) => bucket.total), color: "var(--accent)", filled: true },
              { line: line(data, "errors", (bucket) => bucket.errors), color: "var(--error-fg)" },
            ]}
          />
        </section>
        {mode === "advanced" && data.levels && (
          <section className="metric-panel advanced-only" aria-labelledby="service-levels">
            <div className="metric-panel-head">
              <PanelName id="service-levels" name="Records per level">
                How many of its records {rangeWords(range, "over")} were written at each level, worst first.
              </PanelName>
            </div>
            <table className="route-table">
              <thead>
                <tr>
                  <th scope="col">Level</th>
                  <th scope="col" className="number">
                    Records
                  </th>
                </tr>
              </thead>
              <tbody>
                {levels
                  .filter((level) => (data.levels?.[level] ?? 0) > 0)
                  .map((level) => (
                    <tr key={level}>
                      <th scope="row">{levelName[level]}</th>
                      <td data-label="Records" className="number">
                        {formatCount(data.levels?.[level] ?? 0)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  );
}

/**
 * The query of the logs summary for one service over a range.
 *
 * @param service - The service.
 * @param environment - Only this environment, or null for every one.
 * @param range - The range: a preset counted back from now, or a window of one's own.
 * @param now - Now, in milliseconds.
 * @returns The query parameters.
 */
export function summaryParams(
  service: string,
  environment: string | null,
  range: MetricRange,
  now: number,
): URLSearchParams {
  const window = isPreset(range)
    ? { from: new Date(now - presetMinutes[range] * 60_000).toISOString(), to: new Date(now).toISOString() }
    : rangeParams(range);
  const params = new URLSearchParams(window);

  params.append("service", service);

  if (environment) {
    params.append("environment", environment);
  }

  return params;
}

/** The address of the service's logs over the range, or of its errors only. */
function logsLink(service: string, range: MetricRange, minimumSeverity: Severity | null): string {
  const custom = rangeParams(range);
  const filters: LogFilters = {
    ...defaultFilters,
    services: [service],
    minimumSeverity,
    ...(isPreset(range) ? { range } : { window: { from: custom.from ?? "", to: custom.to ?? "" } }),
  };

  return filtersToUrl(filters);
}

/** One line of the chart from the summary's buckets. */
function line(summary: LogSummary, label: string, value: (bucket: LogSummary["buckets"][number]) => number) {
  const points = summary.buckets.map((bucket) => ({ at: bucket.start, value: value(bucket) }));

  return { label, latest: points.at(-1)?.value ?? null, points };
}

/** A bucket's width in words: `minute`, `5 minutes`, `hour`. */
function bucketWords(seconds: number): string {
  if (seconds % 3600 === 0) {
    return seconds === 3600 ? "hour" : `${seconds / 3600} hours`;
  }

  return seconds === 60 ? "minute" : `${Math.round(seconds / 60)} minutes`;
}
