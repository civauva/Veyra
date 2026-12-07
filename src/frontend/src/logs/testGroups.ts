import type { LogGroupBucket, LogGroups, LogQueryStage } from "../api/types";

/**
 * A day of hourly buckets ending at 10:00 on 3 December, each group swaying through the day around its share.
 *
 * @param shares - Each group's lines in an hour, at most.
 * @param rest - The rest's lines in an hour, at most.
 * @param measures - Each group's measure, or null without one.
 * @returns The buckets, oldest first.
 */
function day(shares: number[], rest: number, measures: number[] | null): LogGroupBucket[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const sway = 0.6 + 0.4 * Math.sin((hour / 24) * Math.PI * 2);

    return {
      start: new Date(Date.UTC(2026, 11, 2, 10 + hour)).toISOString().replace(".000", ""),
      records: shares.map((share) => Math.round(share * sway)),
      rest: Math.round(rest * sway),
      measures: measures ? measures.map((measure) => Math.round(measure * (0.8 + 0.4 * sway))) : null,
    };
  });
}

/** The query of the tests: errors of orders, counted by Tenant. */
export const tenantQuery = "service:orders | count by Tenant";

/** Its stage, as the server parses it. */
export const tenantStage: LogQueryStage = {
  groupBy: [{ field: "attribute", name: "Tenant", start: 26, end: 32 }],
  measure: null,
  start: 15,
  end: 32,
};

/** Five tenants and the rest over two hours, counted from the counts. */
export const tenantGroups: LogGroups = {
  source: "counts",
  bucketSeconds: 3600,
  stage: tenantStage,
  groups: [
    { values: ["acme"], records: 600, measure: null },
    { values: ["globex"], records: 200, measure: null },
    { values: ["initech"], records: 100, measure: null },
    { values: ["umbrella"], records: 50, measure: null },
    { values: ["hooli"], records: 30, measure: null },
  ],
  rest: { values: [], records: 20, measure: null },
  buckets: day([40, 14, 7, 4, 2], 2, null),
  total: 1000,
  moreValues: false,
};

/** The query of a measure: p95 of Elapsed by env. */
export const elapsedQuery = "service:orders | count by env, p95 of Elapsed";

/** Its stage. */
export const elapsedStage: LogQueryStage = {
  groupBy: [{ field: "environment", name: "env", start: 26, end: 29 }],
  measure: {
    kind: "p95",
    field: { field: "attribute", name: "Elapsed", start: 38, end: 45 },
    start: 31,
    end: 45,
  },
  start: 15,
  end: 45,
};

/** Two environments, one without a name, with their figures. */
export const elapsedGroups: LogGroups = {
  source: "records",
  bucketSeconds: 3600,
  stage: elapsedStage,
  groups: [
    {
      values: ["production"],
      records: 80,
      measure: { count: 80, avg: 120, min: 3, max: 900, p50: 90, p90: 300, p95: 420, p99: 800 },
    },
    {
      values: [null],
      records: 20,
      measure: { count: 20, avg: 40, min: 2, max: 100, p50: 30, p90: 80, p95: 95, p99: 99 },
    },
  ],
  rest: null,
  buckets: day([6, 2], 0, [420, 95]),
  total: 100,
  moreValues: false,
};
