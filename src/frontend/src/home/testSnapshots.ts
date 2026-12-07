import type { EnvironmentChoices, HistogramBucket, HomeBlock, HomeEnvironment, HomeSnapshot } from "../api/types";

/*
 * Home snapshots for unit tests, matching the approved VEY-17 mockups: a storm over Services at 07:34 UTC and the
 * same estate under clear skies. They are test data only; nothing in the app imports them.
 */

const gigabyte = 1024 * 1024 * 1024;

const services = [
  "billing-worker",
  "identity",
  "inventory",
  "notifications",
  "orders-api",
  "payments-gateway",
  "search",
  "shipping",
];

function block(name: string, health: HomeBlock["health"] = "Ok", alertIds: string[] = []): HomeBlock {
  return {
    id: `service:production/${name}`,
    kind: "service",
    name,
    environment: "production",
    health,
    alertIds,
    records: 2400,
    errors: health === "Critical" ? 518 : 2,
    errorRatio: health === "Critical" ? 0.216 : 0.001,
  };
}

/** Records an hour from 08:00 yesterday to 00:00, busy by day and quiet by night, before the last seven hours. */
const earlier = [
  9400, 11200, 12800, 13600, 13900, 13100, 12400, 11800, 12600, 13300, 12100, 9800, 8200, 6900, 5600, 4800, 4400,
];

/**
 * A full day of hours as the API sends it (VEY-24), ending in the hour of the snapshot: the quiet earlier hours, then
 * the last seven with these error shares and 10,000 records each.
 */
function hours(ratios: number[]): HistogramBucket[] {
  const totals = [...earlier, ...ratios.map(() => 10_000)];
  const shares = [...earlier.map(() => 0.0003), ...ratios];

  return totals.map((total, index) => ({
    start: new Date(Date.UTC(2026, 10, 6, 8 + index)).toISOString(),
    total,
    errors: Math.round((shares[index] ?? 0) * total),
  }));
}

/**
 * The hours with the totals the server adds to them (VEY-68). Test data only: the app never adds them up itself.
 *
 * @param observed - The hours.
 * @returns The hourly strip as the API sends it.
 */
function hourly(observed: HistogramBucket[]): HomeSnapshot["hourly"] {
  const past = observed.slice(0, -1);

  return {
    observed,
    expected,
    daysOfHistory: 3,
    records: observed.reduce((sum, bucket) => sum + bucket.total, 0),
    errors: observed.reduce((sum, bucket) => sum + bucket.errors, 0),
    averageRecords: past.reduce((sum, bucket) => sum + bucket.total, 0) / past.length,
  };
}

const expected = [1.1, 1.4, 1.6, 1.5, null, null].map((load, index) => ({
  start: new Date(Date.UTC(2026, 10, 7, 8 + index)).toISOString(),
  load,
}));

/** The services of the storm, by name: a critical alert on payments-gateway and a warning on billing-worker. */
const stormBlocks = services.map((name) =>
  name === "payments-gateway"
    ? block(name, "Critical", ["alert-1"])
    : name === "billing-worker"
      ? block(name, "Warning", ["alert-2"])
      : block(name),
);

/** A critical alert on payments-gateway and a warning on billing-worker; 6 of 8 services are dry. */
export const stormSnapshot: HomeSnapshot = {
  environment: "production",
  at: "2026-11-07T07:34:12Z",
  environments: [{ name: "production", condition: "Storm", errorRatio: 0.058 }],
  condition: { kind: "Storm", over: "Services", errorRatio: 0.058 },
  counts: { critical: 1, warning: 1, ok: 6, unknown: 0 },
  alerts: [
    {
      n: 1,
      id: "alert-1",
      block: "service:production/payments-gateway",
      service: "payments-gateway",
      kind: "service",
      name: "payments-gateway",
      part: null,
      environment: "production",
      rule: "error-rate",
      severity: "Critical",
      value: 0.216,
      peak: 0.24,
      threshold: 0.05,
      windowSeconds: 300,
      since: "2026-11-07T06:58:00Z",
      resolvedAt: null,
    },
    {
      n: 2,
      id: "alert-2",
      block: "service:production/billing-worker",
      service: "billing-worker",
      kind: "service",
      name: "billing-worker",
      part: null,
      environment: "production",
      rule: "error-rate",
      severity: "Warning",
      value: 0.013,
      peak: 0.015,
      threshold: 0.01,
      windowSeconds: 300,
      since: "2026-11-07T05:31:00Z",
      resolvedAt: null,
    },
  ],
  resolved: [
    {
      n: null,
      id: "alert-0",
      block: "service:production/orders-api",
      service: "orders-api",
      kind: "service",
      name: "orders-api",
      part: null,
      environment: "production",
      rule: "error-rate",
      severity: "Warning",
      value: 0.002,
      peak: 0.012,
      threshold: 0.01,
      windowSeconds: 300,
      since: "2026-11-07T03:10:00Z",
      resolvedAt: "2026-11-07T03:24:00Z",
    },
  ],
  blocks: stormBlocks,
  metrics: {
    errorRatio: 0.058,
    ingestPerSecond: 66.4,
    records: 19_920,
    windowSeconds: 300,
    latency: { p95Seconds: 0.38, slowestService: "checkout-web", slowestP95Seconds: 0.48, services: 4 },
  },
  hourly: hourly(hours([0.0002, 0.0002, 0.0003, 0.0003, 0.013, 0.004, 0.058])),
  storage: {
    usedBytes: 1.2 * gigabyte,
    budgetBytes: 20 * gigabyte,
    dailyBytes: 1.1 * gigabyte,
    retentionDays: 30,
    daysUntilBudget: 17,
    reachesBudget: true,
  },
  disks: [
    { host: "web-01", mountpoint: "/", ratio: 0.81, daysUntilFull: 23 },
    { host: "db-01", mountpoint: "/data", ratio: 0.58, daysUntilFull: null },
  ],
  // As the server works it out (VEY-68): the alerted services first, host tiles by name, web-01's disk filling.
  estate: {
    services: stormBlocks,
    servicesWorstFirst: [
      block("payments-gateway", "Critical", ["alert-1"]),
      block("billing-worker", "Warning", ["alert-2"]),
      ...stormBlocks.filter((one) => one.health === "Ok"),
    ],
    serviceCounts: { critical: 1, warning: 1, ok: 6, unknown: 0 },
    hosts: [
      {
        name: "db-01",
        health: "Ok",
        disk: { host: "db-01", mountpoint: "/data", ratio: 0.58, daysUntilFull: null },
        filling: false,
      },
      {
        name: "web-01",
        health: "Ok",
        disk: { host: "web-01", mountpoint: "/", ratio: 0.81, daysUntilFull: 23 },
        filling: true,
      },
    ],
    hostCounts: { critical: 0, warning: 0, ok: 2, unknown: 0 },
    databases: [],
    databaseCounts: { critical: 0, warning: 0, ok: 0, unknown: 0 },
    diskOutlook: {
      filling: [{ host: "web-01", mountpoint: "/", ratio: 0.81, daysUntilFull: 23 }],
      hosts: 2,
      allAlerted: false,
    },
    alertCounts: { criticals: 1, warnings: 1 },
  },
};

/** The services with nothing open. */
const clearBlocks = services.map((name) => block(name));

/** The same estate with nothing open. */
export const clearSnapshot: HomeSnapshot = {
  ...stormSnapshot,
  environments: [{ name: "production", condition: "Clear", errorRatio: 0.0004 }],
  condition: { kind: "Clear", over: null, errorRatio: 0.0004 },
  counts: { critical: 0, warning: 0, ok: 8, unknown: 0 },
  alerts: [],
  blocks: clearBlocks,
  metrics: { ...stormSnapshot.metrics, errorRatio: 0.0004 },
  hourly: hourly(hours([0.0002, 0.0002, 0.0003, 0.0003, 0.0004, 0.0004, 0.0004])),
  disks: [{ host: "web-01", mountpoint: "/", ratio: 0.47, daysUntilFull: null }],
  estate: {
    services: clearBlocks,
    servicesWorstFirst: clearBlocks,
    serviceCounts: { critical: 0, warning: 0, ok: 8, unknown: 0 },
    hosts: [
      {
        name: "web-01",
        health: "Ok",
        disk: { host: "web-01", mountpoint: "/", ratio: 0.47, daysUntilFull: null },
        filling: false,
      },
    ],
    hostCounts: { critical: 0, warning: 0, ok: 1, unknown: 0 },
    databases: [],
    databaseCounts: { critical: 0, warning: 0, ok: 0, unknown: 0 },
    diskOutlook: { filling: [], hosts: 1, allAlerted: false },
    alertCounts: { criticals: 0, warnings: 0 },
  },
};

/**
 * What the server lists in the environment switcher for these environments and this search (VEY-67), by its own rule:
 * names that hold the search in any case, and "All environments" with the worst weather when it holds the search.
 *
 * @param environments - Every environment seen recently.
 * @param search - What the find box holds.
 * @returns The list.
 */
export function environmentChoicesOf(environments: HomeEnvironment[], search: string): EnvironmentChoices {
  const needle = search.trim().toLowerCase();
  const order = ["Clear", "Showers", "Storm"];
  const worst = environments.reduce(
    (current, next) => (order.indexOf(next.condition) > order.indexOf(current) ? next.condition : current),
    "Clear" as HomeEnvironment["condition"],
  );

  return {
    all: "all environments".includes(needle) ? { condition: worst } : null,
    environments: environments.filter((environment) => environment.name.toLowerCase().includes(needle)),
  };
}
