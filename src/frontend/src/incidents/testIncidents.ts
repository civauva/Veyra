import type {
  AlertBlock,
  AlertDelivery,
  HomeAlert,
  AlertListItem,
  IncidentContext,
  IncidentDetails,
  IncidentItem,
  IncidentSummary,
  IncidentThing,
} from "../api/types";

/*
 * An incident as the server answers it (ADR 0026), shaped after reference screenshot 7: a worker's error rate, its
 * host, and the database it writes to, for the component and end-to-end tests of the incident screens (VEY-76).
 */

const opened = "2026-11-26T14:32:08.000Z";

/** The worker whose writes time out. */
const worker = { kind: "service" as const, name: "CustomerSync", part: null, id: "service:production/CustomerSync" };

/** The database server it writes to. */
const database = {
  kind: "database" as const,
  name: "postgresql pg-01",
  part: null,
  id: "database:production/postgresql pg-01",
};

/** The open incident INC-42. */
export const openIncident: IncidentItem = {
  id: "inc-42",
  number: 42,
  key: "INC-42",
  title: "CustomerSync error rate 8.4%",
  environment: "production",
  severity: "Critical",
  state: "open",
  openedAt: opened,
  acknowledgedAt: null,
  acknowledgedBy: null,
  resolvedAt: null,
  quietSince: null,
  resolvesAt: null,
  alertCount: 2,
  blocks: [worker, database],
};

/** A resolved one, to show the list in order. */
export const resolvedIncident: IncidentItem = {
  ...openIncident,
  id: "inc-39",
  number: 39,
  key: "INC-39",
  title: "pg-01 blocking for 6 min",
  severity: "Warning",
  state: "resolved",
  openedAt: "2026-11-26T07:40:00.000Z",
  resolvedAt: "2026-11-26T07:46:00.000Z",
  alertCount: 1,
  blocks: [database],
};

/** The alerts of INC-42. */
const alerts: AlertListItem[] = [
  {
    id: "alert-1",
    rule: "error-rate",
    pageArea: "routes",
    environment: "production",
    block: worker,
    severity: "Critical",
    worst: "Critical",
    value: 0.084,
    peak: 0.112,
    peakAt: "2026-11-26T14:36:00.000Z",
    threshold: 0.05,
    windowSeconds: 300,
    openedAt: opened,
    updatedAt: "2026-11-26T14:40:00.000Z",
    resolvedAt: null,
    area: null,
    incidentId: "inc-42",
    incidentKey: "INC-42",
  },
  {
    id: "alert-2",
    rule: "db-connections",
    pageArea: "server",
    environment: "production",
    block: database,
    severity: "Warning",
    worst: "Warning",
    value: 0.94,
    peak: 0.96,
    peakAt: "2026-11-26T14:35:00.000Z",
    threshold: 0.9,
    windowSeconds: 300,
    openedAt: "2026-11-26T14:33:40.000Z",
    updatedAt: "2026-11-26T14:40:00.000Z",
    resolvedAt: null,
    area: "live",
    incidentId: "inc-42",
    incidentKey: "INC-42",
  },
];

/**
 * A message of an incident to a channel set to per incident (ADR 0064).
 *
 * @param message - What differs from a sent opened email to On-call.
 * @returns The message.
 */
export function incidentMessage(message: Partial<AlertDelivery>): AlertDelivery {
  return {
    channelId: "c2",
    channelName: "On-call",
    channelKind: "Email",
    state: "Sent",
    attempts: 1,
    lastAttemptAt: null,
    lastStatus: null,
    lastError: null,
    nextAttemptAt: null,
    sentAt: null,
    skipReason: null,
    notice: "Opened",
    ...message,
  };
}

/** INC-42 with its alerts, figures, and timeline. */
export const incidentDetails: IncidentDetails = {
  incident: openIncident,
  alerts,
  figures: {
    firstDetectedAt: opened,
    durationSeconds: 12 * 60,
    affectedBlocks: 2,
    leading: { alertId: "alert-1", rule: "error-rate", value: 0.084, threshold: 0.05, peak: 0.112, peakAt: null },
  },
  timeline: [
    {
      at: opened,
      kind: "opened",
      alertId: "alert-1",
      rule: "error-rate",
      block: worker,
      severity: "Critical",
      value: 0.084,
      actor: null,
      deliveries: [
        {
          channelId: "c1",
          channelName: "#ops-alerts",
          channelKind: "Webhook",
          state: "Sent",
          attempts: 1,
          lastAttemptAt: "2026-11-26T14:32:09.000Z",
          lastStatus: 200,
          lastError: null,
          nextAttemptAt: null,
          sentAt: "2026-11-26T14:32:09.000Z",
          skipReason: null,
          notice: null,
        },
      ],
    },
    {
      at: "2026-11-26T14:33:40.000Z",
      kind: "opened",
      alertId: "alert-2",
      rule: "db-connections",
      block: database,
      severity: "Warning",
      value: 0.94,
      actor: null,
      deliveries: [],
    },
  ],
  runbooks: [{ rule: "error-rate", url: "https://wiki.example.com/runbooks/error-rate" }],
  // On-call waits 2 minutes before a Critical (ADR 0064).
  messages: [incidentMessage({ lastAttemptAt: "2026-11-26T14:34:09.000Z", sentAt: "2026-11-26T14:34:09.000Z" })],
};

/**
 * INC-43, quiet (ADR 0064): pg-01's disk crossed the warning line for four minutes and fell back, so the incident waits
 * five minutes to resolve. On-call waits five minutes before a warning, so its message was skipped; the ops webhook
 * sends at once.
 */
export const quietIncident: IncidentItem = {
  ...openIncident,
  id: "inc-43",
  number: 43,
  key: "INC-43",
  title: "pg-01 disk 91% used",
  severity: "Warning",
  openedAt: "2026-11-26T10:38:00.000Z",
  quietSince: "2026-11-26T10:42:00.000Z",
  resolvesAt: "2026-11-26T10:47:00.000Z",
  alertCount: 1,
  blocks: [database],
};

/** INC-43 with its one resolved alert and its messages. */
export const quietDetails: IncidentDetails = {
  incident: quietIncident,
  alerts: [
    {
      ...(alerts[1] as AlertListItem),
      id: "alert-3",
      rule: "disk-space",
      severity: "Warning",
      worst: "Warning",
      value: 0.88,
      peak: 0.91,
      threshold: 0.9,
      openedAt: "2026-11-26T10:38:00.000Z",
      updatedAt: "2026-11-26T10:42:00.000Z",
      resolvedAt: "2026-11-26T10:42:00.000Z",
      incidentId: "inc-43",
      incidentKey: "INC-43",
    },
  ],
  figures: {
    firstDetectedAt: "2026-11-26T10:38:00.000Z",
    durationSeconds: 4 * 60,
    affectedBlocks: 1,
    leading: { alertId: "alert-3", rule: "disk-space", value: 0.88, threshold: 0.9, peak: 0.91, peakAt: null },
  },
  timeline: [
    {
      at: "2026-11-26T10:38:00.000Z",
      kind: "opened",
      alertId: "alert-3",
      rule: "disk-space",
      block: database,
      severity: "Warning",
      value: 0.91,
      actor: null,
      deliveries: [],
    },
    {
      at: "2026-11-26T10:42:00.000Z",
      kind: "resolved",
      alertId: "alert-3",
      rule: "disk-space",
      block: database,
      severity: "Warning",
      value: 0.88,
      actor: null,
      deliveries: [],
    },
  ],
  runbooks: [],
  messages: [
    incidentMessage({
      channelId: "c5",
      channelName: "#ops-incidents",
      channelKind: "Webhook",
      lastAttemptAt: "2026-11-26T10:38:01.000Z",
      lastStatus: 200,
      sentAt: "2026-11-26T10:38:01.000Z",
    }),
    incidentMessage({
      state: "Skipped",
      attempts: 0,
      nextAttemptAt: "2026-11-26T10:43:00.000Z",
      skipReason: "resolved within the wait",
    }),
  ],
};

/** What surrounds INC-42. */
export const incidentContext: IncidentContext = {
  from: "2026-11-26T14:02:08.000Z",
  to: "2026-11-26T14:44:08.000Z",
  executionPath: {
    source: "trace",
    traceId: "8fa21c9d4e8f1b2a3c4d5e6f7a8b9c0d",
    jobName: null,
    steps: [
      { name: "SQL Server read", service: "CustomerSync", durationMs: 240, status: "ok", detail: null },
      { name: "Transform", service: "CustomerSync", durationMs: 1800, status: "ok", detail: null },
      { name: "PostgreSQL write", service: "CustomerSync", durationMs: 74_200, status: "error", detail: "timeout" },
    ],
  },
  exception: {
    type: "Npgsql.NpgsqlException",
    message: "Exception while reading from stream",
    stackTrace: "   at Npgsql.Internal.NpgsqlConnector.ReadMessageLong()\n   at Workers.CustomerSync.WriteBatchAsync()",
    service: "CustomerSync",
    traceId: "8fa21c9d4e8f1b2a3c4d5e6f7a8b9c0d",
    source: "trace",
  },
  timeline: [
    {
      at: "2026-11-26T14:29:11.000Z",
      kind: "first-error",
      block: worker,
      title: "First error",
      detail: "PostgreSQL write timed out",
    },
  ],
  charts: [
    {
      title: "Error rate",
      block: worker,
      unit: "ratio",
      lines: [
        {
          label: "Error rate",
          latest: 0.084,
          points: Array.from({ length: 12 }, (_, index) => ({
            at: new Date(Date.parse("2026-11-26T14:02:08.000Z") + index * 210_000).toISOString(),
            value: 0.01 + index * 0.007,
          })),
        },
      ],
    },
  ],
  logs: {
    items: [
      {
        id: 1,
        timestamp: "2026-11-26T14:32:08.421Z",
        observedTimestamp: "2026-11-26T14:32:08.421Z",
        severity: "Error",
        severityText: null,
        body: "PostgreSQL connection timed out",
        serviceName: "CustomerSync",
        environment: "production",
        traceId: "8fa21c9d4e8f1b2a3c4d5e6f7a8b9c0d",
        spanId: null,
        attributes: {},
        resourceAttributes: {},
        hostName: "docker-02",
      },
    ],
    query: "service:CustomerSync AND level>=warning",
    total: 142,
  },
  components: [
    { block: worker, health: "critical", inIncident: true, relation: "affected" },
    { block: database, health: "warning", inIncident: true, relation: "affected" },
    {
      block: { kind: "host", name: "docker-02", part: null, id: "host:production/docker-02" },
      health: "ok",
      inIncident: false,
      relation: "host",
    },
  ],
};

/** INC-42's row and strip: the worker writes to pg-01, so pg-01 is the likely cause (ADR 0058). */
export const incidentSummary: IncidentSummary = {
  id: "inc-42",
  key: "INC-42",
  title: openIncident.title,
  state: "open",
  health: "Critical",
  environment: "production",
  openedAt: opened,
  resolvedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  criticals: 1,
  warnings: 1,
  causeReason: "depended-on",
  things: [
    {
      id: "database::postgresql pg-01",
      kind: "database",
      name: "postgresql pg-01",
      label: "pg-01",
      area: "now",
      health: "Warning",
      alerts: 1,
      alertId: "alert-2",
      rule: "db-connections",
      severity: "Warning",
      value: 0.94,
      threshold: 0.9,
      openedAt: "2026-11-26T14:33:40.000Z",
      cause: true,
      via: null,
      dependedOnBy: 1,
      opens: true,
    },
    {
      id: "service:production:CustomerSync",
      kind: "service",
      name: "CustomerSync",
      label: "CustomerSync",
      area: "routes",
      health: "Critical",
      alerts: 1,
      alertId: "alert-1",
      rule: "error-rate",
      severity: "Critical",
      value: 0.084,
      threshold: 0.05,
      openedAt: opened,
      cause: false,
      via: "calls",
      dependedOnBy: 0,
      opens: true,
    },
  ],
};

/** INC-43's row and strip: open, but its one alert ended, so its thing is healthy while it waits to resolve. */
export const quietSummary: IncidentSummary = {
  ...incidentSummary,
  id: "inc-43",
  key: "INC-43",
  title: quietIncident.title,
  health: "Ok",
  openedAt: quietIncident.openedAt,
  criticals: 0,
  warnings: 0,
  causeReason: "first-alert",
  things: [
    {
      ...(incidentSummary.things[0] as IncidentThing),
      area: "storage",
      health: "Ok",
      alertId: "alert-3",
      rule: "disk-space",
      value: 0.88,
      threshold: 0.9,
      openedAt: quietIncident.openedAt,
      dependedOnBy: 0,
    },
  ],
};

/*
 * Walkthrough 5 of VEY-181: sql-01 blocks, and orders-api and billing-api, which read from it, slow down. Three alerts
 * of one incident, INC-51, Slow checkout.
 */

const checkoutOpened = "2026-11-07T07:12:00.000Z";

const sql01: AlertBlock = {
  kind: "database",
  name: "microsoft.sql_server sql-01",
  part: null,
  id: "database:production/microsoft.sql_server sql-01",
};
const ordersApi: AlertBlock = { kind: "service", name: "orders-api", part: null, id: "service:production/orders-api" };
const billingApi: AlertBlock = {
  kind: "service",
  name: "billing-api",
  part: null,
  id: "service:production/billing-api",
};

/** INC-51 as the list and the incident's read answer it. */
export const checkoutIncident: IncidentItem = {
  ...openIncident,
  id: "inc-51",
  number: 51,
  key: "INC-51",
  title: "orders-api answers slowly: p95 2.8 s",
  openedAt: checkoutOpened,
  alertCount: 3,
  blocks: [ordersApi, sql01, billingApi],
};

/** One thing of INC-51. */
function checkoutThing(
  thing: Partial<IncidentThing> & Pick<IncidentThing, "id" | "kind" | "name" | "label">,
): IncidentThing {
  return {
    area: "now",
    health: "Critical",
    alerts: 1,
    alertId: `alert-${thing.label}`,
    rule: "latency-p95",
    severity: "Critical",
    value: 2.8,
    threshold: 1,
    openedAt: checkoutOpened,
    cause: false,
    via: "calls",
    dependedOnBy: 0,
    opens: true,
    ...thing,
  };
}

/** INC-51's row and strip: sql-01 first, as both services call it. */
export const checkoutSummary: IncidentSummary = {
  id: "inc-51",
  key: "INC-51",
  title: checkoutIncident.title,
  state: "open",
  health: "Critical",
  environment: "production",
  openedAt: checkoutOpened,
  resolvedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  criticals: 2,
  warnings: 1,
  causeReason: "depended-on",
  things: [
    checkoutThing({
      id: "database::microsoft.sql_server sql-01",
      kind: "database",
      name: sql01.name,
      label: "sql-01",
      area: "blocking",
      rule: "db-blocking",
      value: 14,
      threshold: 5,
      openedAt: "2026-11-07T07:13:00.000Z",
      cause: true,
      via: null,
      dependedOnBy: 2,
    }),
    checkoutThing({
      id: "service:production:orders-api",
      kind: "service",
      name: "orders-api",
      label: "orders-api",
      area: "routes",
    }),
    checkoutThing({
      id: "service:production:billing-api",
      kind: "service",
      name: "billing-api",
      label: "billing-api",
      area: "routes",
      health: "Warning",
      severity: "Warning",
      value: 1.9,
      openedAt: "2026-11-07T07:14:00.000Z",
    }),
  ],
};

/** An alert of INC-51. */
function checkoutAlert(
  id: string,
  block: AlertBlock,
  rule: AlertListItem["rule"],
  value: number,
  at: string,
): AlertListItem {
  return {
    ...(alerts[0] as AlertListItem),
    id,
    rule,
    block,
    value,
    peak: value,
    threshold: rule === "db-blocking" ? 5 : 1,
    openedAt: at,
    updatedAt: at,
    area: rule === "db-blocking" ? "blocking" : null,
    incidentId: "inc-51",
    incidentKey: "INC-51",
  };
}

/** INC-51 with its alerts and timeline. */
export const checkoutDetails: IncidentDetails = {
  incident: checkoutIncident,
  alerts: [
    checkoutAlert("alert-orders-api", ordersApi, "latency-p95", 2.8, checkoutOpened),
    checkoutAlert("alert-sql-01", sql01, "db-blocking", 14, "2026-11-07T07:13:00.000Z"),
    {
      ...checkoutAlert("alert-billing-api", billingApi, "latency-p95", 1.9, "2026-11-07T07:14:00.000Z"),
      severity: "Warning",
    },
  ],
  figures: {
    firstDetectedAt: checkoutOpened,
    durationSeconds: 18 * 60,
    affectedBlocks: 3,
    leading: { alertId: "alert-orders-api", rule: "latency-p95", value: 2.8, threshold: 1, peak: 2.9, peakAt: null },
  },
  timeline: [
    {
      at: checkoutOpened,
      kind: "opened",
      alertId: "alert-orders-api",
      rule: "latency-p95",
      block: ordersApi,
      severity: "Critical",
      value: 2.8,
      actor: null,
      deliveries: [],
    },
    {
      at: "2026-11-07T07:13:00.000Z",
      kind: "opened",
      alertId: "alert-sql-01",
      rule: "db-blocking",
      block: sql01,
      severity: "Critical",
      value: 14,
      actor: null,
      deliveries: [],
    },
    {
      at: "2026-11-07T07:14:00.000Z",
      kind: "opened",
      alertId: "alert-billing-api",
      rule: "latency-p95",
      block: billingApi,
      severity: "Warning",
      value: 1.9,
      actor: null,
      deliveries: [],
    },
  ],
  runbooks: [{ rule: "db-blocking", url: "https://wiki.example.com/runbooks/blocking" }],
  messages: [incidentMessage({ lastAttemptAt: "2026-11-07T07:14:00.000Z", sentAt: "2026-11-07T07:14:00.000Z" })],
};

/** A line rising at 07:12, from a quiet level to a high one. */
function rising(label: string, low: number, high: number): IncidentContext["charts"][number]["lines"][number] {
  return {
    label,
    latest: high,
    points: Array.from({ length: 12 }, (_, index) => ({
      at: new Date(Date.parse("2026-11-07T06:42:00.000Z") + index * 300_000).toISOString(),
      value: index < 6 ? low : high,
    })),
  };
}

/** What surrounds INC-51: a chart of each thing. */
export const checkoutContext: IncidentContext = {
  ...incidentContext,
  from: "2026-11-07T06:42:00.000Z",
  to: "2026-11-07T07:42:00.000Z",
  timeline: [],
  charts: [
    { title: "Blocked sessions", block: sql01, unit: "count", lines: [rising("blocked", 0, 14)] },
    { title: "Latency p95", block: ordersApi, unit: "ms", lines: [rising("p95", 400, 2800)] },
    { title: "Latency p95", block: billingApi, unit: "ms", lines: [rising("p95", 380, 1900)] },
  ],
  components: [
    { block: sql01, health: "critical", inIncident: true, relation: "affected" },
    { block: ordersApi, health: "critical", inIncident: true, relation: "affected" },
    { block: billingApi, health: "warning", inIncident: true, relation: "affected" },
  ],
};

/** One open alert of the Overview's Needs attention, as the home snapshot answers it. */
function homeAlert(n: number, alert: Partial<HomeAlert> & Pick<HomeAlert, "id" | "kind" | "name" | "rule">): HomeAlert {
  return {
    n,
    block: `${alert.kind}:production/${alert.name}`,
    service: alert.kind === "service" ? alert.name : null,
    part: null,
    environment: "production",
    severity: "Critical",
    value: 2.8,
    peak: 2.8,
    threshold: 1,
    windowSeconds: 300,
    since: checkoutOpened,
    resolvedAt: null,
    incidentId: null,
    thing: null,
    ...alert,
  };
}

/**
 * The Overview's open alerts during INC-51 (ADR 0058): its three alerts, which become one line, and a lone error rate on
 * payments-gateway, which opens its service.
 */
export const checkoutHomeAlerts: HomeAlert[] = [
  homeAlert(1, {
    id: "alert-sql-01",
    kind: "database",
    name: sql01.name,
    service: null,
    rule: "db-blocking",
    value: 14,
    peak: 14,
    threshold: 5,
    since: "2026-11-07T07:13:00.000Z",
    incidentId: "inc-51",
    thing: "database::microsoft.sql_server sql-01",
  }),
  homeAlert(2, {
    id: "alert-orders-api",
    kind: "service",
    name: "orders-api",
    rule: "latency-p95",
    incidentId: "inc-51",
    thing: "service:production:orders-api",
  }),
  homeAlert(3, {
    id: "alert-payments",
    kind: "service",
    name: "payments-gateway",
    rule: "error-rate",
    value: 0.216,
    peak: 0.24,
    threshold: 0.05,
    since: "2026-11-07T06:58:00.000Z",
    thing: "service:production:payments-gateway",
  }),
  homeAlert(4, {
    id: "alert-billing-api",
    kind: "service",
    name: "billing-api",
    rule: "latency-p95",
    severity: "Warning",
    value: 1.9,
    peak: 1.9,
    since: "2026-11-07T07:14:00.000Z",
    incidentId: "inc-51",
    thing: "service:production:billing-api",
  }),
];
