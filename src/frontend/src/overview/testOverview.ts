import type {
  Headline,
  HomeAlert,
  ActivityPoint,
  HostTrendPoint,
  IngestionPoint,
  Overview,
  OverviewLayout,
  OverviewTile,
  OverviewTileKind,
  ThingListItem,
} from "../api/types";
import { hostsList, servicesList } from "../resources/testResources";

/**
 * A thing on Inventory's list, healthy and seen a minute ago unless told otherwise.
 *
 * @param thing - Its id, kind, names, and what differs.
 * @returns The row as the server answers it.
 */
export function needThing(
  thing: Partial<ThingListItem> & Pick<ThingListItem, "id" | "kind" | "name" | "label">,
): ThingListItem {
  return {
    detail: null,
    environment: null,
    health: "Ok",
    silent: false,
    criticals: 0,
    warnings: 0,
    rule: null,
    area: null,
    lastSeen: "2026-11-09T07:59:00.000Z",
    ...thing,
  };
}

/**
 * What needs you on the Simple board (ADR 0082): a critical service, a database server with a warning, and a silent
 * host, worst first, of four; the fine counted per kind.
 */
export const needsYou: NonNullable<Overview["needsYou"]> = {
  total: 4,
  items: [
    needThing({
      id: "service:production:payments-gateway",
      kind: "service",
      name: "payments-gateway",
      label: "payments-gateway",
      environment: "production",
      health: "Critical",
      criticals: 1,
      rule: "error-rate",
      area: "routes",
    }),
    needThing({
      id: "database::microsoft.sql_server sql-prod-01",
      kind: "database",
      name: "microsoft.sql_server sql-prod-01",
      label: "sql-prod-01",
      detail: "microsoft.sql_server",
      health: "Warning",
      warnings: 2,
      rule: "db-backup-age",
      area: "backups",
    }),
    needThing({
      id: "host::web-03",
      kind: "host",
      name: "web-03",
      label: "web-03",
      detail: "Ubuntu 24.04",
      silent: true,
    }),
  ],
  fine: { services: 5, databases: 1, hosts: 2, containers: 3, jobs: 4, checks: null },
};

/** Twenty-four hourly steps ending at 07:00 UTC on 9 November 2026, as the server answers them. */
const hours = Array.from({ length: 24 }, (_, index) => new Date(Date.UTC(2026, 10, 8, 8 + index)).toISOString());

/** A wave, so the charts look like a day of traffic. */
const wave = (index: number, base: number, amplitude: number) => Math.round(base + Math.sin(index / 3.2) * amplitude);

/** The Overview as the server answers it for production, with one failing service and a late backup. */
export const overview: Overview = {
  from: "2026-11-08T08:00:00.000Z",
  to: "2026-11-09T08:00:00.000Z",
  figures: {
    services: {
      healthy: 4,
      total: 6,
      critical: 1,
      warning: 0,
      silent: 1,
      thing: "service:production:payments-gateway",
    },
    hosts: { online: 6, known: 7, thing: "host::branch-01" },
    databases: { servers: 4, databases: 26 },
    requests: { count: 1_240_000, change: 0.12 },
    errorRatio: { value: 0.0038, change: 0.0012, thing: "service:production:payments-gateway" },
    openAlerts: { critical: 1, warning: 1, thing: "service:production:checkout" },
    jobs: { succeededRatio: 0.972, runs: 180, failed: 5, thing: "job::job-customersync" },
    availability: { ratio: 0.9995, change: 0.0001, days: 30 },
  },
  activity: {
    stepSeconds: 3600,
    points: hours.map((at, index): ActivityPoint => ({
      at,
      requests: wave(index, 52_000, 18_000),
      errors: index === 20 ? 2_900 : wave(index, 180, 60),
    })),
  },
  ingestion: {
    stepSeconds: 3600,
    points: hours.map((at, index): IngestionPoint => ({
      at,
      logs: wave(index, 41_000, 9_000),
      spans: wave(index, 14_000, 4_000),
      points: wave(index, 6_000, 1_500),
    })),
  },
  hostTrends: {
    stepSeconds: 3600,
    points: hours.map((at, index): HostTrendPoint => ({
      at,
      cpu: wave(index, 38, 12) / 100,
      memory: wave(index, 58, 6) / 100,
      disk: (70 + index * 0.8) / 100,
    })),
  },
  pipelines: [
    {
      name: "CustomerSync",
      server: "SQL-PROD-01",
      engine: "microsoft.sql_server",
      lastRunAt: "2026-11-09T07:57:00.000Z",
      durationSeconds: 12,
      status: "Failed",
      runs: 24,
      failedRuns: 3,
      jobId: "job-customersync",
    },
    {
      name: "OrderExport",
      server: "SQL-PROD-01",
      engine: "microsoft.sql_server",
      lastRunAt: "2026-11-09T07:53:00.000Z",
      durationSeconds: 15,
      status: "Succeeded",
      runs: 24,
      failedRuns: 0,
    },
    {
      name: "NightlyImport",
      server: "SQL-APP-02",
      engine: "microsoft.sql_server",
      lastRunAt: "2026-11-09T07:45:00.000Z",
      durationSeconds: 21,
      status: "Running",
      runs: 1,
      failedRuns: 0,
    },
  ],
  collectors: [
    { name: "Built-in", state: "Online", lastSeenAt: "2026-11-09T07:59:59.000Z", version: "0.1.0", queue: null },
    { name: "branch-office", state: "Offline", lastSeenAt: "2026-11-09T07:54:00.000Z", version: "0.1.0", queue: null },
  ],
  databases: {
    items: [
      {
        name: "Reporting",
        server: "SQL-PROD-01",
        engine: "microsoft.sql_server",
        state: "Online",
        sizeBytes: 290_000_000_000,
        growthBytesPerDay: 600_000_000,
        lastFullBackupAgeSeconds: 111_600,
        late: true,
        connections: null,
      },
      {
        name: "Sales",
        server: "SQL-PROD-01",
        engine: "microsoft.sql_server",
        state: "Online",
        sizeBytes: 359_000_000_000,
        growthBytesPerDay: 240_000_000,
        lastFullBackupAgeSeconds: 25_200,
        late: false,
        connections: null,
      },
      {
        name: "orders",
        server: "pg-01",
        engine: "postgresql",
        state: "Online",
        sizeBytes: 48_000_000_000,
        growthBytesPerDay: 90_000_000,
        lastFullBackupAgeSeconds: null,
        late: false,
        connections: 36,
      },
    ],
    total: 26,
  },
  applications: servicesList,
  infrastructure: hostsList,
  needsYou,
};

/** The heights every tile but the figures may have, as a share of the page (ADR 0050). */
const everyHeight: OverviewTileKind["heights"] = ["quarter", "third", "half", "twoThirds", "threeQuarters", "page"];

/** Every tile of the board, the sizes it is made for, and its heights, as the server answers them (ADR 0046). */
export const overviewCatalog: OverviewTileKind[] = [
  { id: "figures", sizes: ["full", "medium"], advancedOnly: false, heights: [] },
  { id: "needs", sizes: ["small", "medium", "tall"], advancedOnly: false, heights: everyHeight },
  { id: "activity", sizes: ["small", "medium", "wide", "full", "large"], advancedOnly: false, heights: everyHeight },
  { id: "applications", sizes: ["small", "medium", "wide", "tall"], advancedOnly: false, heights: everyHeight },
  { id: "infrastructure", sizes: ["small", "medium", "wide", "tall"], advancedOnly: false, heights: everyHeight },
  { id: "databases", sizes: ["small", "medium", "wide", "tall"], advancedOnly: false, heights: everyHeight },
  { id: "pipelines", sizes: ["small", "medium", "wide"], advancedOnly: false, heights: everyHeight },
  { id: "uptime", sizes: ["small", "medium", "wide", "tall"], advancedOnly: false, heights: everyHeight },
  { id: "ingestion", sizes: ["small", "medium", "wide"], advancedOnly: true, heights: everyHeight },
  { id: "hostTrends", sizes: ["small", "medium", "wide"], advancedOnly: true, heights: everyHeight },
  { id: "collectors", sizes: ["small", "medium", "wide"], advancedOnly: true, heights: everyHeight },
  { id: "topology", sizes: ["full", "medium", "wide", "large", "fullTall"], advancedOnly: true, heights: everyHeight },
  { id: "dataFlow", sizes: ["full", "medium", "wide", "large", "fullTall"], advancedOnly: true, heights: everyHeight },
  {
    id: "topologyMap",
    sizes: ["full", "medium", "wide", "large", "fullTall"],
    advancedOnly: false,
    heights: everyHeight,
  },
  {
    id: "logGroups",
    sizes: ["medium", "small", "wide", "full"],
    advancedOnly: false,
    heights: everyHeight,
    pinned: true,
  },
];

/**
 * A board with every tile the screen tests read, as a person may have arranged it: the figures, what needs attention,
 * the activity, the lists, Veyra's own plumbing, the map, and the flow. Veyra's own default is shorter (ADR 0081).
 */
export const everyTileBoard: OverviewTile[] = [
  { tile: "figures", size: "full" },
  { tile: "needs", size: "small" },
  { tile: "activity", size: "small" },
  { tile: "ingestion", size: "small" },
  { tile: "applications", size: "small" },
  { tile: "infrastructure", size: "small" },
  { tile: "databases", size: "small" },
  { tile: "pipelines", size: "small" },
  { tile: "hostTrends", size: "small" },
  { tile: "collectors", size: "small" },
  { tile: "topology", size: "fullTall" },
  { tile: "dataFlow", size: "full" },
];

/**
 * A headline with nothing open (ADR 0081): fourteen things, all healthy, nothing coming.
 *
 * @param change - What to change in it.
 * @returns The headline.
 */
export function quietHeadline(change: Partial<Headline> = {}): Headline {
  return {
    at: "2026-05-12T10:00:00Z",
    since: "2026-05-11T18:40:00Z",
    verdict: { level: "ok", sentence: "All 14 are healthy.", detail: null },
    ring: { total: 14, healthy: 14, warning: 0, critical: 0, silent: 0, things: [] },
    trust: { reporting: 14, total: 14, newestAt: "2026-05-12T09:59:52Z", agentsUp: 6, agents: 6 },
    problems: [],
    rest: { count: 0, critical: 0, warning: 0, things: [] },
    changes: null,
    comingUp: [],
    ...change,
  };
}

/**
 * A layout as the server answers it: the person's own board when given, else Veyra's.
 *
 * @param tiles - The board's tiles; Veyra's board when left out.
 * @param source - Whose board it is.
 * @returns The layout.
 */
export function overviewLayout(
  tiles: OverviewTile[] = everyTileBoard,
  source: OverviewLayout["source"] = "veyra",
): OverviewLayout {
  return { tiles, source, catalog: overviewCatalog, most: 16 };
}

/** An alert as the headline's cards carry it, open in production since the morning. */
function cardAlert(alert: Partial<HomeAlert> & Pick<HomeAlert, "id" | "kind" | "name" | "rule">): HomeAlert {
  return {
    n: 1,
    block: `${alert.kind}:production/${alert.name}`,
    service: alert.kind === "service" ? alert.name : null,
    part: null,
    environment: "production",
    severity: "Warning",
    value: 0.08,
    peak: 0.08,
    threshold: 0.05,
    windowSeconds: 300,
    since: "2026-05-11T00:00:00Z",
    resolvedAt: null,
    incidentId: null,
    thing: null,
    ...alert,
  };
}

/**
 * A headline with two problems and three more (ADR 0081): a critical full log on a SQL Server that nobody took, a
 * warning error rate on checkout that Ana took, changes since the evening before, and a disk and a certificate coming.
 *
 * @returns The headline.
 */
export function troubledHeadline(): Headline {
  return quietHeadline({
    verdict: {
      level: "critical",
      sentence: "Two things need you.",
      detail: "One is critical and nobody is on it yet.",
    },
    ring: {
      total: 14,
      healthy: 12,
      warning: 1,
      critical: 1,
      silent: 0,
      things: [
        ...["critical", "warning", ...Array.from({ length: 12 }, () => "ok")].map((health, index) => ({
          id: `service:production:thing-${index}`,
          kind: "service" as const,
          name: `thing-${index}`,
          label: `thing-${index}`,
          detail: null,
          environment: "production",
          health: health === "critical" ? "Critical" : health === "warning" ? "Warning" : "Ok",
          silent: false,
          criticals: health === "critical" ? 1 : 0,
          warnings: health === "warning" ? 1 : 0,
          rule: null,
          area: null,
          lastSeen: "2026-05-12T09:59:52Z",
        })),
      ] as Headline["ring"]["things"],
    },
    problems: [
      {
        alert: cardAlert({
          id: "alert-log",
          kind: "database",
          name: "microsoft.sql_server VPower_2_DB",
          part: "VPower2_0",
          rule: "db-log-full",
          severity: "Critical",
          value: 0.99,
          peak: 0.99,
          threshold: 0.95,
          since: "2026-05-11T00:00:00Z",
          incidentId: "inc-7",
        }),
        incidentId: "inc-7",
        incidentKey: "INC-7",
        alerts: 2,
        others: ["orders-api"],
        acknowledgedBy: null,
        acknowledgedAt: null,
      },
      {
        alert: cardAlert({ id: "alert-checkout", kind: "service", name: "checkout", rule: "error-rate" }),
        incidentId: "inc-8",
        incidentKey: "INC-8",
        alerts: 1,
        others: [],
        acknowledgedBy: "Ana",
        acknowledgedAt: "2026-05-12T08:42:00Z",
      },
    ],
    rest: { count: 3, critical: 0, warning: 3, things: ["web-01", "web-02", "nightly-batch"] },
    changes: [
      {
        at: "2026-05-11T20:10:00Z",
        kind: "opened",
        level: "critical",
        thingKind: "database",
        thing: "VPower_2_DB",
        rule: "db-log-full",
        alertId: "alert-log",
      },
      {
        at: "2026-05-12T02:30:00Z",
        kind: "resolved",
        level: "warning",
        thingKind: "database",
        thing: "orders-db",
        rule: "latency-p95",
        alertId: "alert-orders",
      },
      {
        at: "2026-05-12T07:50:00Z",
        kind: "opened",
        level: "warning",
        thingKind: "service",
        thing: "checkout",
        rule: "error-rate",
        alertId: "alert-checkout",
      },
      {
        at: "2026-05-12T09:10:00Z",
        kind: "quiet",
        level: null,
        thingKind: "job",
        thing: "nightly-batch",
        rule: null,
        alertId: null,
      },
    ],
    comingUp: [
      {
        kind: "disk",
        thingKind: "host",
        name: "sql-prod-01",
        environment: null,
        checkId: null,
        title: "Disk D: on sql-prod-01",
        detail: "full in about 6 days at this pace",
        days: 6,
      },
      {
        kind: "certificate",
        thingKind: "check",
        name: "shop",
        environment: "production",
        checkId: "check-shop",
        title: "Certificate of shop.example.com",
        detail: "expires in 19 days",
        days: 19,
      },
    ],
  });
}
