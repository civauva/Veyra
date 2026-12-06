import { api } from "../api/client";
import type { MetricRange, MetricsOverview, MetricsOverviewChoices } from "../api/types";
import { useMetricData, type MetricDataState } from "./useMetricData";

/**
 * The Metrics overview for every look: the hosts, services, database servers, and containers that send metrics, with
 * the counts over them. The server keeps only those of the search and the environment (VEY-67); a change of either asks
 * again at once and keeps the last answer on screen until the new one arrives.
 *
 * @param range - The window of the cards' lines.
 * @param search - The words a host or service must hold.
 * @param environment - The environment chosen in the shell, or null for all.
 * @param exact - The service and host Explore's query names, kept to exactly (ADR 0058); null outside Explore.
 * @returns The overview, and the latest error.
 */
export function useMetricsOverview(
  range: MetricRange,
  search: string,
  environment: string | null,
  exact: { service: string | null; host: string | null } | null = null,
): MetricDataState<MetricsOverview> {
  const choices: MetricsOverviewChoices = exact ? { search, environment, ...exact } : { search, environment };

  return useMetricData(`overview-${range}`, (signal) => api.metricsOverview(range, choices, signal), {
    choices: JSON.stringify(choices),
  });
}
