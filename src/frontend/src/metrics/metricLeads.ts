import type { MetricChart } from "../api/types";
import { sliceHref } from "../time/sliceHref";
import type { Lead, LeadOf, TimeMoment } from "../ui/instruments";

/**
 * The address parameter that keeps a metric chart to one value of its split, where the read can: `service` for a split
 * by `service.name` and `host` for one by `host.name` (ADR 0029). Other attributes have no such parameter, so their
 * legend entries stay plain rather than hide a line in the browser.
 *
 * @param split - The attribute the chart is split by, or null.
 * @returns The parameter, or null.
 */
export function splitFilter(split: string | null): "service" | "host" | null {
  if (split === "service.name") {
    return "service";
  }

  return split === "host.name" ? "host" : null;
}

/** Where the marks of a metric chart lead: its moments and its legend entries. */
export interface MetricChartLeads {
  /** A moment zooms the chart to its step, keeping the metric and what it shows. */
  moment: LeadOf<TimeMoment>;
  /**
   * A line's legend entry shows only it: the chart kept to that service or host, without the split. Null where the
   * read cannot keep to the split's value.
   */
  line(label: string): Lead | null;
}

/**
 * Where the marks of a metric explorer's chart lead (ADR 0058). Both stay on the same screen, so the view in the
 * address (the metric, what it shows, the search) goes along.
 *
 * @param pathname - The screen's path.
 * @param params - The address's parameters now.
 * @param chart - The chart, for its split.
 * @returns The leads.
 */
export function metricChartLeads(pathname: string, params: URLSearchParams, chart: MetricChart): MetricChartLeads {
  const filter = splitFilter(chart.split);

  return {
    moment: (moment) => ({
      href: sliceHref(pathname, { from: moment.at, to: moment.until }, params),
      says: "Click to zoom to this step",
    }),
    line: (label) => {
      if (filter === null) {
        return null;
      }

      const next = new URLSearchParams(params);

      next.set(filter, label);
      next.delete("split");

      return { href: `${pathname}?${next.toString()}`, says: "Click to show only it" };
    },
  };
}
