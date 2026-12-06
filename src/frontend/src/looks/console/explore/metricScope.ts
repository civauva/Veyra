import type { LogQueryTerm } from "../../../api/types";
import type { MetricScope } from "../../../metrics/useMetricExplorer";

/**
 * What Explore's query keeps the metrics to (ADR 0058): its `service:`, `host:`, and `env:` terms, the labels metrics
 * carry. The server has already refused any other term for metrics, so only these reach here.
 *
 * @param terms - The query's terms, as the server parsed them.
 * @returns The scope, or null when the query keeps the metrics to nothing.
 */
export function metricScope(terms: readonly LogQueryTerm[]): MetricScope | null {
  const value = (field: LogQueryTerm["field"]) => terms.find((term) => term.field === field)?.value ?? null;
  const scope: MetricScope = {
    service: value("service"),
    host: value("host"),
    environment: value("environment"),
  };

  return scope.service === null && scope.host === null && scope.environment === null ? null : scope;
}
