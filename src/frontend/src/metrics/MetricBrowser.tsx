import { useLocation, useSearchParams } from "react-router";

import type { MetricChart, MetricRange } from "../api/types";
import { LineChart } from "./LineChart";
import { metricChartLeads } from "./metricLeads";
import { formatAmount, formatRate, formatSeconds } from "./metricFormat";
import { rangeWords } from "./metricRange";
import { PanelName } from "./TileName";
import { metricShows, useMetricExplorer } from "./useMetricExplorer";

/** The colours of the browser's lines, in order. */
export const lineColors = [
  "var(--metric-violet)",
  "var(--warning-fg)",
  "var(--accent)",
  "var(--ok-fg)",
  "var(--error-fg)",
  "var(--metric-teal)",
  "var(--metric-pink)",
  "var(--muted)",
];

/** Props for {@link MetricBrowser}. */
interface MetricBrowserProps {
  /** The range of the chart. */
  range: MetricRange;
}

/**
 * Every metric name, searchable, and one chosen metric charted: as one line or split by an attribute, showing values,
 * rates, or percentiles as its kind allows. The choice is kept in the URL.
 */
export function MetricBrowser({ range }: MetricBrowserProps) {
  const { search, metric, service, host, names, chart, selected, update } = useMetricExplorer(range);
  const list = names.data ?? [];

  return (
    <div className="metric-browser">
      <div className="metric-list">
        <label className="metric-list-search">
          <span className="visually-hidden">Find a metric</span>
          <input
            type="search"
            value={search}
            placeholder="Find a metric, for example http.server"
            onChange={(event) => update({ find: event.target.value })}
          />
        </label>
        <ul aria-label="Metric names">
          {list.map((name) => (
            <li key={name.name}>
              <button
                type="button"
                className={name.name === metric ? "on" : undefined}
                aria-pressed={name.name === metric}
                onClick={() => update({ metric: name.name, show: null, split: null })}
              >
                <code>{name.name}</code>
                <span className="metric-kind">{name.kind.toLowerCase()}</span>
                <small>
                  {[name.unit || null, `${name.series} series`, name.sources.join(", ") || null]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </button>
            </li>
          ))}
        </ul>
        {names.data && list.length === 0 && <p className="metrics-empty">No metric name contains “{search}”.</p>}
      </div>

      <section className="metric-panel metric-chart-panel" aria-label={metric ?? "Chart"}>
        {(service || host) && (
          <p className="metric-description">
            {[service && `Service ${service}`, host && `host ${host}`].filter(Boolean).join(" · ")} ·{" "}
            <button type="button" className="link-button" onClick={() => update({ service: null, host: null })}>
              Show every service and host
            </button>
          </p>
        )}
        {!metric ? (
          <p className="metrics-empty">Pick a metric on the left to chart it.</p>
        ) : chart.data ? (
          <ChartView
            chart={chart.data}
            description={selected?.description ?? ""}
            onShow={(next) => update({ show: next })}
            onSplit={(next) => update({ split: next })}
          />
        ) : chart.notFound ? (
          <p className="metrics-empty">
            No series of {metric} {rangeWords(range, "within")}.
          </p>
        ) : (
          <p className="metrics-empty">Charting {metric}…</p>
        )}
      </section>
    </div>
  );
}

/** Props for {@link ChartView}. */
interface ChartViewProps {
  /** The chart. */
  chart: MetricChart;
  /** The metric's description, as sent. */
  description: string;
  /**
   * Called when the person picks what to show.
   *
   * @param show - Value, rate, or a percentile.
   */
  onShow(show: string): void;
  /**
   * Called when the person picks an attribute to split by, or none.
   *
   * @param split - The attribute, or null for one line.
   */
  onSplit(split: string | null): void;
}

function ChartView({ chart, description, onShow, onSplit }: ChartViewProps) {
  const format = unitFormat(chart.unit, chart.show);
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const leads = metricChartLeads(pathname, params, chart);

  return (
    <>
      <div className="metric-panel-head">
        <PanelName name={chart.name}>
          {showing(chart)} {chart.split === null ? "One line for all its series." : `One line per ${chart.split}.`}
        </PanelName>
        <span>
          {chart.show} · {chart.unit || "no unit"} · {chart.kind.toLowerCase()}
        </span>
      </div>
      {description && <p className="metric-description">{description}</p>}
      <div className="metric-chip-row" role="group" aria-label="Show">
        <span>Show</span>
        {metricShows[chart.kind].map((option) => (
          <button
            key={option}
            type="button"
            className={option === chart.show ? "chip on" : "chip"}
            aria-pressed={option === chart.show}
            onClick={() => onShow(option)}
          >
            {option}
          </button>
        ))}
      </div>
      <div className="metric-chip-row" role="group" aria-label="Split by">
        <span>Split by</span>
        <button
          type="button"
          className={chart.split === null ? "chip on" : "chip"}
          aria-pressed={chart.split === null}
          onClick={() => onSplit(null)}
        >
          nothing
        </button>
        {chart.splitKeys.map((key) => (
          <button
            key={key}
            type="button"
            className={key === chart.split ? "chip on" : "chip"}
            aria-pressed={key === chart.split}
            onClick={() => onSplit(key)}
          >
            {key}
          </button>
        ))}
      </div>
      <LineChart
        title={`${chart.name} ${chart.show}`}
        height={300}
        format={format}
        series={chart.lines.map((line, index) => ({
          line,
          color: lineColors[index % lineColors.length] ?? "",
          lead: leads.line(line.label),
        }))}
        moment={leads.moment}
      />
      {chart.kind === "Histogram" && chart.show !== "rate" && (
        <p className="metric-description">
          Percentiles are estimated from the histogram&apos;s buckets, the way Prometheus does it. Values above the
          highest bucket count as that bucket&apos;s bound.
        </p>
      )}
    </>
  );
}

/**
 * What a chart of a metric shows, in a sentence, the way the server works it out per step of the chart.
 *
 * @param chart - The chart.
 * @returns For example "The 95th percentile of what it measured in each step: 95% were at or below it."
 */
function showing(chart: MetricChart): string {
  switch (chart.show) {
    case "rate":
      return chart.kind === "Histogram"
        ? "How many measurements it recorded per second in each step."
        : "How fast its running total grew per second in each step.";
    case "p50":
    case "p95":
    case "p99": {
      const share = chart.show.slice(1);

      return `The ${share}th percentile of what it measured in each step: ${share}% were at or below it.`;
    }
    default:
      return chart.kind === "Gauge"
        ? "Its average value in each step, averaged over its series."
        : "Its average level in each step, added up over its series.";
  }
}

/**
 * How values of a unit read.
 *
 * @param unit - The unit as sent, with `/s` for rates.
 * @param show - What the chart shows.
 * @returns A formatter.
 */
export function unitFormat(unit: string, show: string): (value: number) => string {
  const base = unit.replace(/\/s$/, "");
  const rate = unit.endsWith("/s");

  if (base === "s" && !rate) {
    return formatSeconds;
  }

  if (base === "By") {
    return (value) => formatAmount(value, rate);
  }

  if (base === "1" && show === "value") {
    return (value) => formatRate(value);
  }

  const suffix = base && !base.startsWith("{") ? ` ${base}` : "";

  return (value) => `${formatRate(value)}${suffix}${rate ? "/s" : ""}`;
}
