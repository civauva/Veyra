import { Link } from "react-router";

import { api, rangeParams } from "../api/client";
import type { ChartLine, LogSummary, MetricRange, Severity } from "../api/types";
import { exploreWith } from "../explore/exploreAddress";
import { formatCount } from "../logs/format";
import { levelName } from "../logs/levelWords";
import { defaultFilters, filtersToUrl, type LogFilters } from "../logs/logFilters";
import { termText } from "../logs/queryText";
import { presetWindow } from "../time/presets";
import { DataTable, TimeChart, type TableColumn } from "../ui/instruments";
import { useViewMode } from "../ui/ViewToggle";
import { formatShare } from "./metricFormat";
import { isPreset, rangeWords } from "./metricRange";
import { FigureTile } from "./database/FigureTile";
import { PanelName } from "./TileName";
import { useMetricData } from "./useMetricData";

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
  /**
   * False to keep its figures to Advanced, as for a browser app, whose Web Vitals are its figures in Simple (VEY-242).
   * True by default.
   */
  figures?: boolean;
}

/**
 * A service that sends logs but no HTTP or runtime metrics, told from its logs (VEY-112): how many records it wrote
 * over the range, how many of them were errors and what share, and one chart of both, with the ways into its logs.
 * The Advanced view adds its records per level. The server counts everything (VEY-68); the screen only shows it. A
 * moment of the chart opens the logs of that step, and a level its records (ADR 0058).
 */
export function ServiceLogs({ service, environment, range, figures = true }: ServiceLogsProps) {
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
      <section className={figures ? "database-tiles" : "database-tiles advanced-only"} aria-label="Key figures">
        <FigureTile
          label="Log records"
          help={`The log records the service wrote ${rangeWords(range, "over")}, at every level.`}
          value={formatCount(data.total)}
          line={chartLine(data, "records", (bucket) => bucket.total)}
          format={formatCount}
          lead={{ href: logsLink(service, range, null), says: "Open its logs" }}
        />
        <FigureTile
          label="Errors"
          help={`Its records at Error or worse ${rangeWords(range, "over")}. The error-rate rule alerts when their share over its window rises past its levels.`}
          value={formatCount(data.errors)}
          line={chartLine(data, "errors", (bucket) => bucket.errors)}
          format={formatCount}
          bad={data.errors > 0}
          lead={{ href: logsLink(service, range, "Error"), says: "Open its errors" }}
        />
        <FigureTile
          label="Error share"
          help={`Of its records ${rangeWords(range, "over")}, the share at Error or worse. A share that rises means something in the service, or something it depends on, is failing.`}
          value={formatShare(data.errors / data.total)}
          line={chartLine(data, "error share", (bucket) => (bucket.total > 0 ? bucket.errors / bucket.total : 0))}
          format={formatShare}
          lead={{ href: logsLink(service, range, "Error"), says: "Open its errors" }}
        />
      </section>
      <div className="metric-panels">
        <section className="metric-panel wide" aria-labelledby="service-logs">
          <div className="metric-panel-head">
            <PanelName id="service-logs" name="Records and errors">
              The service&apos;s log records and those at Error or worse {rangeWords(range, "over")}, per{" "}
              {bucketWords(data.bucketSeconds)}. Errors that climb while records stay level are the ones to look at.
            </PanelName>
            <span className="metric-links">
              <Link to={logsLink(service, range, null)}>Open its logs</Link>
              <Link to={logsLink(service, range, "Error")}>Its errors</Link>
            </span>
          </div>
          <TimeChart
            title="Records and errors"
            format={formatCount}
            moment={(moment) => ({
              href: exploreWith(
                "logs",
                filtersToUrl({
                  ...defaultFilters,
                  services: [service],
                  window: { from: moment.at, to: moment.until },
                }),
              ),
              says: "Click to open the logs of this step",
            })}
            series={[
              { ...line(data, "records", (bucket) => bucket.total), color: "var(--accent)", filled: true },
              { ...line(data, "errors", (bucket) => bucket.errors), color: "var(--error-fg)" },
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
            <DataTable
              label="Records per level"
              columns={levelColumns(data)}
              rows={levels.filter((level) => (data.levels?.[level] ?? 0) > 0)}
              rowKey={(level) => level}
              row={(level) => ({
                href: logsLink(service, range, null, termText("level", level.toLowerCase())),
                says: `Click to open its ${levelName[level].toLowerCase()} records`,
              })}
              sort={null}
            />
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
  const window = isPreset(range) ? presetWindow(range, now) : rangeParams(range);
  const params = new URLSearchParams(window);

  params.append("service", service);

  if (environment) {
    params.append("environment", environment);
  }

  return params;
}

/** The columns of the records per level, in the server's order of levels, worst first. */
function levelColumns(data: LogSummary): TableColumn<Severity>[] {
  return [
    { key: "level", title: "Level", main: true, cell: (level) => levelName[level] },
    {
      key: "records",
      title: "Records",
      align: "end",
      cell: (level) => formatCount(data.levels?.[level] ?? 0),
    },
  ];
}

/** One of the summary's lines as a figure draws it under its value (VEY-201). */
function chartLine(
  summary: LogSummary,
  label: string,
  value: (bucket: LogSummary["buckets"][number]) => number,
): ChartLine {
  const { name, ...rest } = line(summary, label, value);

  return { label: name, ...rest };
}

/** The address of the service's logs over the range, of its errors only, or of a query such as one level. */
function logsLink(service: string, range: MetricRange, minimumSeverity: Severity | null, query = ""): string {
  const custom = rangeParams(range);
  const filters: LogFilters = {
    ...defaultFilters,
    services: [service],
    minimumSeverity,
    query,
    ...(isPreset(range) ? { range } : { window: { from: custom.from ?? "", to: custom.to ?? "" } }),
  };

  return exploreWith("logs", filtersToUrl(filters));
}

/** One series of the chart from the summary's buckets. */
function line(summary: LogSummary, name: string, value: (bucket: LogSummary["buckets"][number]) => number) {
  const points = summary.buckets.map((bucket) => ({ at: bucket.start, value: value(bucket) }));

  return { name, latest: points.at(-1)?.value ?? null, points };
}

/** A bucket's width in words: `minute`, `5 minutes`, `hour`. */
function bucketWords(seconds: number): string {
  if (seconds % 3600 === 0) {
    return seconds === 3600 ? "hour" : `${seconds / 3600} hours`;
  }

  return seconds === 60 ? "minute" : `${Math.round(seconds / 60)} minutes`;
}
