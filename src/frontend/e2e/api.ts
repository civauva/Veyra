import type { Page, Request } from "@playwright/test";

import { historyItems, historySummary } from "../src/alerts/testAlertHistory";
import {
  integrityRule,
  openDiskFilling,
  openCritical,
  openCriticalContext,
  resolvedLatency,
} from "../src/alerts/testAlerts";
import { billingRule, billingWindows, importerRule } from "../src/alerts/testLogRules";
import type { LookId } from "../src/api/looks";
import type {
  AuditPage,
  AgentActivityTotals,
  AgentCall,
  AgentKey,
  BrowserApp,
  FrontEnd,
  WebVitals,
  HostPrograms,
  NPlusOneFindings,
  AlertDetails,
  AlertListItem,
  AlertIgnore,
  AlertIgnoreRequest,
  HomeSnapshot,
  IngestionKey,
  CodeSource,
  LogIndexedProperties,
  LogKeeping,
  CodeView,
  LogEntry,
  RouteCalls,
  LogSummary,
  OverviewTile,
  SavedView,
  Team,
  TeamRequest,
  ThingListItem,
  Topology,
  TopologyCatalog,
  Trace,
} from "../src/api/types";
import { busyFlow } from "../src/dataflow/testDataFlow";
import { environmentChoicesOf, stormSnapshot } from "../src/home/testSnapshots";
import { applyCatalog } from "../src/topology/topologyCatalog";
import { focusOf, shopCatalog, shopSeen } from "../src/topology/testTopology";
import { cityOf } from "../src/city/testCity";
import type { CityGroup } from "../src/api/types";
import {
  checkoutContext,
  checkoutDetails,
  checkoutIncident,
  checkoutSummary,
  incidentContext,
  incidentDetails,
  incidentSummary,
  openIncident,
  quietDetails,
  quietIncident,
  quietSummary,
  resolvedIncident,
} from "../src/incidents/testIncidents";
import {
  branchIntegration,
  integrationList,
  moduleCatalog,
  pendingProbe,
  prodDetails,
  reportIntegration,
  succeededProbe,
} from "../src/integrations/testIntegrations";
import { jobDetailsById, jobList } from "../src/jobs/testJobs";
import { shopDetail, shopOutages, shopResults, uptimeChecks } from "../src/uptime/testUptime";
import { serverBackups, serverOverview } from "../src/metrics/database/testServerOverview";
import {
  availabilityView,
  blockingView,
  configurationView,
  permissionsGranted,
  eventsView,
  indexesView,
  jobsSimpleView,
  jobsView,
  liveView,
  queriesSimpleView,
  queriesView,
  queryView,
  tuningView,
  serverView,
  storageView,
} from "../src/metrics/database/testDatabase";
import {
  databaseMetrics,
  durationChart,
  hostMetrics,
  names,
  overview,
  serviceMetrics,
} from "../src/metrics/testMetrics";
import { channels, emailServer } from "../src/notifications/testChannels";
import type { ChannelInput, Follow, FollowedThing, MyNotifications, NotificationChannel } from "../src/api/types";
import { dayOfEventTypes, orderTemplate, orderType } from "../src/logs/testEventTypes";
import { tenantGroups } from "../src/logs/testGroups";
import {
  overview as overviewAnswer,
  overviewLayout,
  quietHeadline,
  troubledHeadline,
} from "../src/overview/testOverview";
import { cartIssue, pspIssue, pspIssueDetails } from "../src/issues/testIssues";
import { diskAdvice, indexAdvice, memoryFinding, nPlusOneAdvice } from "../src/advice/testAdvice";
import type { AdviceRow, AlertLimit, AssistantRelated } from "../src/api/types";
import { deadlockInsight, deadlockLine } from "../src/logs/testLines";
import { databasesList, hostsList, servicesList } from "../src/resources/testResources";
import { builtInAgent, postgresServers, sqlServers } from "../src/settings/testMonitoring";
import { listingOf, settingsHistory, settingsPage } from "../src/settings/testSettings";
import {
  cancelledSearch,
  checkoutErrors,
  checkoutTrace,
  checkoutWithRepeat,
  customerRuns,
  durations,
  pspLog,
  searchErrorLog,
  tracesPage,
} from "../src/traces/testTraces";
import {
  accessOf,
  adminAccess,
  settingsViewerAccess,
  supportAccess,
  teams as teamFixtures,
} from "../src/users/testAccess";
import { lenaAccount, tomDetail, userList } from "../src/users/testUsers";
import { hiddenMarker } from "../src/ui/hidden";

/** The figures of the traces of a window (ADR 0029). */
const traceSummary = {
  traces: 18_402,
  previousTraces: 17_360,
  failed: 3,
  slow: 920,
  p50Ms: 62,
  p95Ms: 214,
  services: 9,
};

/** A signed-in administrator, with every area and every block (ADR 0047). */
const session = {
  id: "u1",
  email: "ana@example.com",
  displayName: "Ana Admin",
  role: "Admin",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
  mayReadAudit: true,
  access: adminAccess,
};

/** Ana of Support: a Viewer whose one team opens a few areas to read and keeps her to the Simple view (ADR 0047). */
const limitedSession = {
  id: "ana",
  email: "ana.silva@example.com",
  displayName: "Ana Silva",
  role: "Viewer",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
  mayReadAudit: false,
  access: supportAccess,
};

/**
 * Ana of Support again, but in a team that hides every sensitive kind (ADR 0047): SQL text, log bodies, and request
 * details. The server answers her with each hidden value replaced and the attributes cut to the allowlist.
 */
const hiddenSession = {
  ...limitedSession,
  access: { ...supportAccess, showSqlText: false, showLogBodies: false, showRequestDetails: false },
};

/** The attributes kept for a person whose teams hide request details: those that say what sent it and where it ran. */
const allowedAttribute = new RegExp(
  [
    "^(service|container|telemetry\\.sdk)\\.",
    "^deployment\\.environment",
    "^db\\.(system|operation)",
    "^k8s\\..+\\.name$",
    "^(host\\.name|host\\.id|otel\\.scope\\.name|http\\.request\\.method|http\\.response\\.status_code|http\\.route)$",
    "^(url\\.scheme|server\\.address|server\\.port|db\\.query\\.summary|error\\.type|exception\\.type)$",
    "^(code\\.function\\.name|code\\.namespace)$",
  ].join("|"),
);

/**
 * A record as the server sends it to a person whose teams hide log bodies and request details (ADR 0047).
 *
 * @param entry - The record as stored.
 * @returns The body replaced by the marker, the attributes kept to the allowlist, and attributesHidden set.
 */
function hiddenFor(entry: LogEntry): LogEntry {
  const keep = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).filter(([key]) => allowedAttribute.test(key)));

  return {
    ...entry,
    body: hiddenMarker,
    attributes: keep(entry.attributes),
    resourceAttributes: keep(entry.resourceAttributes),
    attributesHidden: true,
  };
}

/** Lena, an Editor whose teams also open Settings and Integrations to view: she reads them and changes nothing (ADR 0047). */
const settingsViewerSession = {
  id: "lena",
  email: "lena.hoffmann@example.com",
  displayName: "Lena Hoffmann",
  role: "Editor",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
  mayReadAudit: false,
  access: settingsViewerAccess,
};

/** The trace the failing records belong to. */
const failingTrace = "5b8efff798038103d269b633813fc60c";

/** 150 records, newest first: a payment incident among ordinary traffic. Enough for two pages of 100. */
const records: LogEntry[] = Array.from({ length: 150 }, (_, index): LogEntry => {
  const failing = index % 3 === 0;
  const timestamp = new Date(Date.UTC(2026, 10, 9, 7, 34, 12) - index * 1_700).toISOString();

  return {
    id: 1_000 - index,
    timestamp,
    observedTimestamp: timestamp,
    severity: failing ? "Error" : "Information",
    severityText: null,
    body: failing
      ? `Payment declined by PSP: upstream timeout after 1800 ms (#${index})`
      : `Order ${88_000 + index} created for customer ${1_000 + index}`,
    serviceName: failing ? "payments-gateway" : "orders-api",
    environment: "production",
    traceId: failing ? failingTrace : null,
    spanId: failing ? "eee19b7ec3c1b174" : null,
    attributes: failing
      ? {
          "http.route": "/checkout/confirm",
          // As ASP.NET Core's scopes repeat them (VEY-117): the route again, and the record's own trace and span.
          Route: "/checkout/confirm",
          TraceId: failingTrace,
          SpanId: "eee19b7ec3c1b174",
          "exception.type": "System.TimeoutException",
          "exception.message": "The PSP did not answer",
          "exception.stacktrace": [
            "System.TimeoutException: The PSP did not answer",
            "   at Shop.Payments.PspClient.AuthorizeAsync(Order order) in /src/Payments/PspClient.cs:line 88",
            "   at Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor.Execute(ActionContext context)",
            "--- End of stack trace from previous location ---",
            "   at Microsoft.AspNetCore.Routing.EndpointMiddleware.Invoke(HttpContext context)",
            "   at Shop.Web.ErrorMiddleware.InvokeAsync(HttpContext context) in /src/Web/ErrorMiddleware.cs:line 31",
          ].join("\n"),
        }
      : { "http.route": "/orders" },
    resourceAttributes: { "service.name": failing ? "payments-gateway" : "orders-api", "host.name": "web-02" },
    hostName: "web-02",
    // The orders' lines were written from a template (ADR 0060 section 6).
    ...(failing ? {} : { eventType: orderType, template: orderTemplate }),
  };
});

/** A record of the failing trace that the list of records does not hold (VEY-115). */
const ledgerLog: LogEntry = {
  id: 5_000,
  timestamp: "2026-11-09T07:34:12.500Z",
  observedTimestamp: "2026-11-09T07:34:12.500Z",
  severity: "Error",
  severityText: "Error",
  body: [
    "Failed executing DbCommand (6ms) [Parameters=[@__since_0='?' (DbType = DateTime)], CommandType='Text']",
    "SELECT DISTINCT [l].[EntryId] FROM [dbo].[LEDGER_ENTRIES] AS [l]",
    "WHERE [l].[EntryId] <> '00000000-0000-0000-0000-000000000000' AND [l].[CreatedAt] >= @__since_0",
  ].join("\n"),
  serviceName: "ledger-api",
  environment: "production",
  traceId: failingTrace,
  spanId: "aa11bb22cc33dd44",
  attributes: { "db.statement": "SELECT DISTINCT [l].[EntryId]\nFROM [dbo].[LEDGER_ENTRIES] AS [l]" },
  resourceAttributes: { "service.name": "ledger-api", "host.name": "db-01" },
  hostName: "db-01",
};

/** The code sources Settings lists (ADR 0034). */
/** The drop and keep rules Settings → Logs lists (ADR 0060, section 7). */
const logKeeping: LogKeeping = {
  drop: [
    { id: "d1", query: "service:health-check", enabled: true, droppedLastHour: 1_200 },
    { id: "d2", query: "level<info AND service:checkout", enabled: false, droppedLastHour: 0 },
  ],
  keep: [{ id: "k1", query: "level>=error", days: 90 }],
  droppedBelowLevelLastHour: 300,
  retentionDays: 14,
  dailyBytes: 1_000_000_000,
  mostDropRules: 50,
  mostKeepRules: 20,
  fewestKeepDays: 15,
  mostKeepDays: 400,
};

/** The choice of indexed log properties (ADR 0063): one chosen and built, one pinned and building, with what waits. */
const logProperties: LogIndexedProperties = {
  budget: 5,
  most: 10,
  items: [
    {
      name: "Tenant",
      kind: "Text",
      pinned: true,
      reason: null,
      addedAt: "2026-12-06T08:00:00Z",
      addedBy: "ada@example.com",
      daysIndexed: 3,
      days: 16,
      bytes: 41_000_000,
      daysUsed: 6,
      queries: 120,
    },
    {
      name: "Elapsed",
      kind: "Number",
      pinned: false,
      reason: "Searched on 6 of the last 7 days, in 412 queries.",
      addedAt: "2026-11-30T09:00:00Z",
      addedBy: "Veyra",
      daysIndexed: 16,
      days: 16,
      bytes: 184_000_000,
      daysUsed: 6,
      queries: 412,
    },
  ],
  candidates: [
    {
      name: "CustomerId",
      kind: "Text",
      daysUsed: 1,
      queries: 2,
      mostRefusals: 0,
      checkedRecords: 90_000,
      qualifies: false,
    },
  ],
  forbidden: [{ name: "user.email", at: "2026-12-04T10:00:00Z", by: "ada@example.com" }],
};

const codeSources: CodeSource[] = [
  {
    id: "c1",
    service: "payments-gateway",
    provider: "GitHub",
    serverUrl: null,
    repository: "shop/payments",
    branch: "main",
    tracePrefix: "/src/",
    repositoryFolder: "",
    hasToken: true,
    createdAt: "2026-11-30T09:00:00Z",
    updatedAt: "2026-11-30T09:00:00Z",
  },
];

/** The Web Vitals of the browser app shop-web (ADR 0042). */
const shopWebVitals: WebVitals = {
  app: [
    { name: "LCP", unit: "ms", p75: 1900, rating: "Good", count: 4812 },
    { name: "INP", unit: "ms", p75: 320, rating: "NeedsImprovement", count: 900 },
    { name: "CLS", unit: "1", p75: 0.31, rating: "Poor", count: 4700 },
    { name: "TTFB", unit: "ms", p75: 640, rating: "Good", count: 4812 },
  ],
  pages: [
    {
      page: "/vehicles/{id}",
      loads: 3100,
      vitals: [
        { name: "LCP", unit: "ms", p75: 2700, rating: "NeedsImprovement", count: 3100 },
        { name: "INP", unit: "ms", p75: 410, rating: "NeedsImprovement", count: 600 },
        { name: "CLS", unit: "1", p75: 0.35, rating: "Poor", count: 3000 },
        { name: "TTFB", unit: "ms", p75: 700, rating: "Good", count: 3100 },
      ],
    },
    {
      page: "/drivers",
      loads: 1712,
      vitals: [{ name: "LCP", unit: "ms", p75: 1200, rating: "Good", count: 1712 }],
    },
  ],
};

/** The AI agent key Settings → AI access lists (ADR 0084). */
const agentKeys: AgentKey[] = [
  {
    id: "k1",
    name: "Claude Code · Ana",
    teamId: "00000000-0000-0000-0000-000000000001",
    showSqlText: true,
    showLogBodies: true,
    showRequestDetails: false,
    showSourceCode: false,
    allowedNetworks: [],
    expiresAt: "2027-01-14T09:00:00Z",
    displayPrefix: "vya_Qm3kT9xW",
    createdAt: "2026-12-15T09:00:00Z",
    lastUsedAt: "2026-12-15T09:30:00Z",
    revokedAt: null,
    state: "active",
  },
];

/** A call the AI agent made, and what it got. */
const agentCall: AgentCall = {
  id: "c1",
  at: "2026-12-15T09:30:05Z",
  keyId: "k1",
  keyName: "Claude Code · Ana",
  tool: "search_logs",
  arguments: '{"query":"service:checkout level>=error","range":"1h"}',
  outcome: "answered",
  status: 200,
  rows: 200,
  bytes: 65_536,
  masked: 7,
  truncated: true,
  durationMs: 132,
  answer: null,
};

/** What the AI agents did, added up. */
const agentTotals: AgentActivityTotals = {
  calls: 412,
  refused: 6,
  failed: 0,
  rows: 18_240,
  bytes: 3_100_000,
  masked: 57,
  agents: [
    {
      key: "k1",
      name: "Claude Code · Ana",
      calls: 412,
      refused: 6,
      bytes: 3_100_000,
      masked: 57,
      lastAt: agentCall.at,
    },
  ],
  tools: [
    {
      key: "search_logs",
      name: "search_logs",
      calls: 121,
      refused: 0,
      bytes: 1_900_000,
      masked: 40,
      lastAt: agentCall.at,
    },
    { key: "get_trace", name: "get_trace", calls: 64, refused: 2, bytes: 400_000, masked: 3, lastAt: agentCall.at },
  ],
  hours: Array.from({ length: 24 }, (_, index) => ({
    hour: new Date(Date.UTC(2026, 11, 14, 10 + index)).toISOString(),
    calls: [2, 0, 1, 3, 9, 14, 22, 18, 12, 30, 41, 26, 17, 8, 12, 22, 35, 52, 48, 31, 12, 9, 4, 2][index] ?? 0,
    refused: index === 17 ? 3 : 0,
  })),
};

/** The browser apps Settings lists (ADR 0038). */
const browserApps: BrowserApp[] = [
  {
    id: "b1",
    name: "Shop web app",
    service: "shop-web",
    environment: "production",
    origins: ["https://shop.example.com", "https://staging.shop.example.com"],
    visitorRecordsPerMinute: 600,
    appRecordsPerMinute: 20_000,
    displayPrefix: "vbk_AbCdEfGh",
    createdAt: "2026-11-30T09:00:00Z",
    keyReplacedAt: null,
    lastUsedAt: "2026-11-30T09:05:00Z",
    lastHour: { taken: 4_812, refusedByOrigin: 3, refusedByLimit: 0 },
  },
];

/** The front ends everyone who sees metrics reads (ADR 0087): one receiving with a page refused since, one waiting. */
const frontEnds: FrontEnd[] = [
  {
    id: "b1",
    name: "Shop web app",
    service: "shop-web",
    environment: "production",
    origins: ["https://shop.example.com", "https://staging.shop.example.com"],
    allowLocalDevelopment: false,
    lastHour: { taken: 4_812, refusedByOrigin: 3, refusedByLimit: 0 },
    seen: {
      takenAt: "2026-11-30T09:05:00Z",
      takenOrigin: "https://shop.example.com",
      refusedAt: "2026-11-30T09:06:00Z",
      refusedOrigin: "https://shop-copy.example.net",
    },
  },
  {
    id: "b2",
    name: "VP@Malac",
    service: "vp-malac",
    environment: "Development",
    origins: [],
    allowLocalDevelopment: true,
    lastHour: { taken: 0, refusedByOrigin: 0, refusedByLimit: 0 },
    seen: { takenAt: null, takenOrigin: null, refusedAt: null, refusedOrigin: null },
  },
];

/** The lines around PspClient.cs:88, as the server reads them from the repository. */
const pspCode: CodeView = {
  service: "payments-gateway",
  provider: "GitHub",
  repository: "shop/payments",
  path: "Payments/PspClient.cs",
  revision: "main",
  isCommit: false,
  line: 88,
  firstLine: 81,
  lines: Array.from({ length: 15 }, (_, at) =>
    at + 81 === 88 ? '        throw new TimeoutException("The PSP did not answer");' : `        // line ${at + 81}`,
  ),
};

/** The programs on web-01 by memory (VEY-107, ADR 0040): six shown, and the rest added up. */
const hostPrograms: HostPrograms = {
  programs: [
    ["java", 6.2, 1, 0.21, 0.1],
    ["chrome", 3.1, 31, 0.08, 1.9],
    ["dotnet", 1.8, 4, 0.06, 0.2],
    ["postgres", 1.2, 12, 0.04, 0],
    ["node", 0.6, 3, 0.02, 0],
    ["containerd", 0.2, 1, 0.01, 0],
  ].map(([name, gigabytes, processes, cpu, growth]) => ({
    name: name as string,
    memoryBytes: (gigabytes as number) * 1024 ** 3,
    peakMemoryBytes: (gigabytes as number) * 1024 ** 3,
    memoryChangeBytes: (growth as number) * 1024 ** 3,
    cpuRatio: cpu as number,
    processes: processes as number,
    memory: {
      label: "memory",
      points: [{ at: new Date(Date.now() - 60_000).toISOString(), value: (gigabytes as number) * 1024 ** 3 }],
      latest: (gigabytes as number) * 1024 ** 3,
    },
    cpu: {
      label: "cpu",
      points: [{ at: new Date(Date.now() - 60_000).toISOString(), value: cpu as number }],
      latest: cpu as number,
    },
  })),
  othersCount: 14,
  othersMemoryBytes: 1.1 * 1024 ** 3,
};

/** payments-gateway's stored N+1: the one the route calls show, found since the day before (VEY-99, ADR 0039). */
const nPlusOneFindings: NPlusOneFindings = {
  kept: true,
  findings: [
    {
      environment: "production",
      service: "payments-gateway",
      method: "POST",
      route: "/checkout/confirm",
      statement: "SELECT payments.customer",
      firstSeen: new Date(Date.now() - 26 * 3_600_000).toISOString(),
      lastSeen: new Date(Date.now() - 5 * 60_000).toISOString(),
      mostCalls: 14,
      latestCalls: 12,
      reads: 300,
      goneAt: null,
      cameBackAt: null,
    },
  ],
};

/** The audit trail's first page (VEY-100, ADR 0041): a role granted, and Veyra's own record of a read. */
const auditPage: AuditPage = {
  records: [
    {
      sequence: 41208,
      chainedAt: new Date(Date.now() - 60_000).toISOString(),
      time: new Date(Date.now() - 61_000).toISOString(),
      service: "vpower",
      environment: "production",
      action: "audit.role.granted",
      actor: "ana.k",
      target: "user marko.p",
      outcome: "success",
      body: "Gave marko.p the Admin role",
      traceId: checkoutTrace.traceId,
      spanId: null,
      attributes: {},
      resourceAttributes: {},
      previousHash: "a".repeat(64),
      hash: "b".repeat(64),
    },
    {
      sequence: 41207,
      chainedAt: new Date(Date.now() - 120_000).toISOString(),
      time: new Date(Date.now() - 120_000).toISOString(),
      service: "veyra",
      environment: null,
      action: "veyra.audit.read",
      actor: "admin@example.com",
      target: "actor ana.k",
      outcome: "success",
      body: "Listed 12 audit records.",
      traceId: null,
      spanId: null,
      attributes: {},
      resourceAttributes: {},
      previousHash: "c".repeat(64),
      hash: "a".repeat(64),
    },
  ],
  next: null,
  check: {
    at: new Date(Date.now() - 6 * 3_600_000).toISOString(),
    records: 41206,
    intact: true,
    firstBad: null,
    lastSequence: 41206,
    lastHash: "c".repeat(64),
  },
};

/** What payments-gateway's requests called, route by route, with an N+1 (VEY-99). */
const routeCalls: RouteCalls = {
  requests: 40,
  maxRequests: 2000,
  routes: [
    {
      route: "/checkout/confirm",
      method: "POST",
      requests: 30,
      totalMs: 1110,
      nPlusOne: true,
      statements: [
        {
          target: "SELECT payments.customer",
          requests: 30,
          calls: 360,
          callsPerRequest: 12,
          mostPerRequest: 12,
          totalMs: 720,
          p95Ms: 3,
          nPlusOne: true,
        },
      ],
      statementCount: 1,
      hosts: [
        {
          target: "psp.example.com",
          requests: 30,
          calls: 30,
          callsPerRequest: 1,
          mostPerRequest: 1,
          totalMs: 300,
          p95Ms: 12,
          nPlusOne: false,
        },
      ],
      hostCount: 1,
    },
  ],
};

/** The Advice list (ADR 0067) on the things the other tests open: sql-prod-01, orders-api, and web-01. */
const sqlProd = { thing: "database::microsoft.sql_server sql-prod-01", name: "microsoft.sql_server sql-prod-01" };
const adviceRows: AdviceRow[] = [
  { ...memoryFinding, ...sqlProd, link: "/databases/microsoft.sql_server/sql-prod-01/server" },
  { ...indexAdvice, ...sqlProd, link: "/databases/microsoft.sql_server/sql-prod-01/queries/0xABC" },
  nPlusOneAdvice,
  { ...indexAdvice, ...sqlProd, id: "Tuning:key-lookup", title: "Plan uses a key lookup per row", impact: 0.12 },
  diskAdvice,
];

/**
 * The Advice list as the server answers it (ADR 0067): filtered by source, kind, environment, and thing; ordered by
 * level, impact, and newest, or newest first; cut to the limit, with the offset as the cursor; and the things counted
 * under every filter but the thing.
 */
function adviceAnswer(params: URLSearchParams) {
  const sources = params.getAll("source");
  const kind = params.get("kind");
  const environment = params.get("environment");
  const thing = params.get("thing");
  const rank = (row: AdviceRow) => (row.severity === "Warning" ? 1 : 0);
  const filtered = adviceRows
    .filter((row) => sources.length === 0 || sources.includes(row.source))
    .filter((row) => !kind || row.kind === kind)
    .filter((row) => !environment || row.environment === environment);
  const ordered = [...filtered.filter((row) => !thing || row.thing === thing)].sort((a, b) =>
    params.get("sort") === "newest"
      ? Date.parse(b.since) - Date.parse(a.since)
      : rank(b) - rank(a) || (b.impact ?? -1) - (a.impact ?? -1) || Date.parse(b.since) - Date.parse(a.since),
  );
  const offset = Number(params.get("cursor") ?? "0");
  const limit = Number(params.get("limit") ?? "50");
  const counts = new Map<string, { row: AdviceRow; count: number }>();

  for (const row of filtered) {
    counts.set(row.thing, { row, count: (counts.get(row.thing)?.count ?? 0) + 1 });
  }

  return {
    rows: ordered.slice(offset, offset + limit),
    things: [...counts.values()]
      .sort((a, b) => b.count - a.count || a.row.name.localeCompare(b.row.name))
      .map(({ row, count }) => ({
        thing: row.thing,
        kind: row.kind,
        environment: row.environment,
        name: row.name,
        count,
      })),
    total: ordered.length,
    nextCursor: offset + limit < ordered.length ? String(offset + limit) : null,
  };
}

/**
 * A thing's Advice area in its summary (ADR 0067), when it has advice.
 *
 * @param id - The thing's id, as pins name it.
 */
function adviceAreaOf(id: string) {
  const count = adviceRows.filter((row) => row.thing === id).length;

  return count > 0 ? [{ area: "advice", health: "Advice", alerts: count }] : [];
}

const summary: LogSummary = {
  bucketSeconds: 120,
  buckets: Array.from({ length: 30 }, (_, index) => ({
    start: new Date(Date.UTC(2026, 10, 9, 6, 34) + index * 120_000).toISOString(),
    total: 60 + index * 4,
    errors: index > 15 ? index * 2 : 0,
    // Per level, as the server counts them (ADR 0024).
    levels: {
      Debug: 4,
      Information: 60 + index * 4 - 4 - 6 - (index > 15 ? index * 2 : 0),
      Warning: 6,
      Error: index > 15 ? index * 2 : 0,
    },
  })),
  services: [
    { name: "payments-gateway", count: 4_812 },
    { name: "orders-api", count: 1_650 },
  ],
  // The server adds up the window (VEY-68).
  total: 3_540,
  errors: 630,
  levels: { Debug: 120, Information: 2_610, Warning: 180, Error: 628, Fatal: 2 },
};

/** The saved views the server keeps (ADR 0024): one of the person's own and one someone shared. */
/** A thing of Inventory's list, with the rest of its fields as a healthy one has them. */
function inventoryThing(
  thing: Pick<ThingListItem, "id" | "kind" | "name" | "label"> & Partial<ThingListItem>,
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
    lastSeen: "2026-11-09T11:58:00.000Z",
    ...thing,
  };
}

/** The warning the failed-job rule keeps open on CustomerSync, whose latest run failed (ADR 0059). */
const failedJobAlert: AlertListItem = {
  id: "0193a2b4-0000-7000-8000-000000000301",
  rule: "job-failed",
  pageArea: "now",
  environment: "production",
  block: { kind: "service", name: "CustomerSync", part: "CustomerSync", id: "service:production/CustomerSync" },
  severity: "Warning",
  worst: "Warning",
  value: 1,
  peak: 1,
  peakAt: null,
  threshold: 1,
  windowSeconds: 86_400,
  openedAt: "2026-11-26T14:47:00.000Z",
  updatedAt: "2026-11-26T14:59:00.000Z",
  resolvedAt: null,
  area: null,
};

/** Inventory's list (ADR 0058), worst first, as the server orders it. */
const inventoryThings: ThingListItem[] = [
  inventoryThing({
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
  inventoryThing({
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
  // CustomerSync's latest run failed, so the failed-job rule raised a warning on its runs (ADR 0059).
  inventoryThing({
    id: "job:production:job-customersync",
    kind: "job",
    name: "job-customersync",
    label: "CustomerSync",
    detail: "CustomerSync",
    environment: "production",
    health: "Warning",
    warnings: 1,
    rule: "job-failed",
    area: "runs",
  }),
  inventoryThing({
    id: "host::web-03",
    kind: "host",
    name: "web-03",
    label: "web-03",
    detail: "Ubuntu 24.04",
    silent: true,
  }),
  inventoryThing({
    id: "service:production:orders-api",
    kind: "service",
    name: "orders-api",
    label: "orders-api",
    environment: "production",
  }),
  inventoryThing({
    id: "container::web-01/shop-api",
    kind: "container",
    name: "web-01/shop-api",
    label: "shop-api",
    detail: "web-01",
  }),
  inventoryThing({
    id: "check:production:0195a000-0000-7000-8000-000000000002",
    kind: "check",
    name: "0195a000-0000-7000-8000-000000000002",
    label: "Orders API",
    detail: "https://orders.example.com/health",
    environment: "production",
  }),
  inventoryThing({ id: "host::web-01", kind: "host", name: "web-01", label: "web-01", detail: "Ubuntu 24.04" }),
];

const savedViews: SavedView[] = [
  {
    id: "v1",
    name: "Checkout timeouts",
    screen: "logs",
    query: 'service:payments-gateway AND "timeout"',
    shared: false,
    mine: true,
    ownerName: null,
  },
  {
    id: "v2",
    name: "Orders",
    screen: "logs",
    query: "service:orders-api",
    shared: true,
    mine: false,
    ownerName: "Ana M.",
  },
];

/** The fields the query language knows (ADR 0024); any other name is an attribute. */
const queryFields = new Set(["service", "env", "environment", "host", "level", "trace", "span", "stack", "type"]);

/** The levels the query language knows. */
const queryLevels = new Set(["trace", "debug", "info", "warning", "error", "fatal"]);

/**
 * Parses a log query as the server does, for the chips (`GET /api/v1/logs/parse`): a small stand-in that knows
 * the terms the tests write, with the place of each, and refuses an unknown level with its position.
 */
function parseQuery(query: string): { status: number; json: unknown } {
  const bar = query.indexOf("|");

  // A stage, as `| count by Tenant` (ADR 0060 section 1): the terms before it, and the one field the tests count by.
  if (bar >= 0) {
    const head = parseQuery(query.slice(0, bar).trimEnd());
    const by = /count by (\w+)/.exec(query.slice(bar));

    if (head.status !== 200 || !by?.[1]) {
      return head;
    }

    const start = bar + (by.index ?? 0) + "count by ".length;
    const name = by[1];
    const field = name === "env" ? "environment" : queryFields.has(name) ? name : "attribute";

    return {
      status: 200,
      json: {
        ...(head.json as object),
        stage: {
          groupBy: [{ field, name, start, end: start + name.length }],
          measure: null,
          start: bar,
          end: query.length,
        },
      },
    };
  }

  const compared = /^([A-Za-z_][\w.]*)(>)([^=\s]\S*)$/.exec(query);

  // A comparison on a property, as ADR 0060 writes it: the only one the tests use.
  if (compared?.[1] !== undefined && compared[3] !== undefined) {
    return {
      status: 200,
      json: {
        terms: [{ field: "attribute", op: ">", value: compared[3], key: compared[1], start: 0, end: query.length }],
        plain: false,
      },
    };
  }

  const terms: unknown[] = [];
  const pattern = /([A-Za-z_][\w.]*)(:|>=)("[^"]*"|\S+)|"([^"]*)"|(\S+)/g;

  for (const match of query.matchAll(pattern)) {
    const start = match.index;
    const end = start + match[0].length;

    if (match[1] !== undefined && match[2] !== undefined && match[3] !== undefined) {
      const name = match[1];
      const value = match[3].replace(/^"|"$/g, "");

      if (name === "level" && !queryLevels.has(value.toLowerCase())) {
        return {
          status: 400,
          json: {
            title: "The query could not be read",
            detail: `Expected a level such as debug, info, warning, error, or fatal, not "${value}".`,
            position: start + name.length + match[2].length,
          },
        };
      }

      const field = queryFields.has(name) ? (name === "env" ? "environment" : name) : "attribute";
      terms.push({ field, op: match[2], value, ...(field === "attribute" ? { key: name } : {}), start, end });
    } else if (match[4] !== undefined) {
      terms.push({ field: "text", op: null, value: match[4], start, end });
    } else if (match[5] !== undefined && match[5] !== "AND") {
      terms.push({ field: "text", op: null, value: match[5], start, end });
    }
  }

  return { status: 200, json: { terms } };
}

/** Why a signal cannot use a term, as the server says it (ADR 0058); null when it can. */
function refusalOf(signal: "traces" | "metrics", term: { field: string; key?: string }): string | null {
  if (signal === "traces") {
    switch (term.field) {
      case "level":
        return "Traces have no level; level: is for log lines. A failed request shows as Failed.";
      case "span":
        return "Traces are listed by request, not by span; span: is for log lines.";
      case "stack":
        return "Stack traces are in log lines; stack: is for logs.";
      default:
        return null;
    }
  }

  switch (term.field) {
    case "service":
    case "host":
    case "environment":
      return null;
    case "attribute":
      return `${term.key ?? "It"} is not a metric label, so metrics cannot keep to it. Metrics keep to service:, host:, and env:.`;
    case "text":
      return "Metrics have no text; words search log lines and request names.";
    default:
      return `Metrics cannot keep to ${term.field}:; they keep to service:, host:, and env:.`;
  }
}

/**
 * Parses Explore's query for every signal (`GET /api/v1/explore/parse`, ADR 0058): the terms as the log parse gives
 * them, and for traces and metrics the terms they cannot use, each with its reason and place.
 */
function parseExplore(query: string): { status: number; json: unknown } {
  const parsed = parseQuery(query);

  if (parsed.status !== 200) {
    return parsed;
  }

  const { terms, plain, stage } = parsed.json as {
    terms: { field: string; key?: string; start: number; end: number }[];
    plain?: boolean;
    stage?: unknown;
  };
  const readFor = (signal: "traces" | "metrics") => {
    const refusals = terms.flatMap((term) => {
      const reason = refusalOf(signal, term);

      return reason === null ? [] : [{ start: term.start, end: term.end, reason }];
    });

    return { usable: refusals.length === 0, refusals };
  };

  return {
    status: 200,
    json: {
      terms,
      signals: { logs: { usable: true, refusals: [] }, traces: readFor("traces"), metrics: readFor("metrics") },
      plain: plain ?? true,
      stage: stage ?? null,
    },
  };
}

const keys: IngestionKey[] = [
  {
    id: "k1",
    name: "web-01 collector",
    displayPrefix: "vyk_AbCdEfGh",
    environments: ["production"],
    createdAt: "2026-11-01T09:00:00Z",
    expiresAt: null,
    revokedAt: null,
    lastUsedAt: "2026-11-09T07:30:00Z",
  },
  {
    id: "k2",
    name: "old laptop",
    displayPrefix: "vyk_ZyXwVuTs",
    environments: null,
    createdAt: "2026-10-01T09:00:00Z",
    expiresAt: null,
    revokedAt: "2026-10-20T09:00:00Z",
    lastUsedAt: null,
  },
];

/** A path under `/api/v1/metrics/databases/`: the engine, the server, then the tab's name and what follows it. */
const databasePath = /^\/api\/v1\/metrics\/databases\/[^/]+\/[^/]+(?:\/([^/]+)(?:\/(.+))?)?$/;

/**
 * The answer for one path under `/api/v1/metrics/databases/`, by what follows the engine and the server: the
 * server's own metrics for nothing, otherwise the tab's view (ADR 0020). With `simple=true` the server keeps to what
 * the Simple view shows (VEY-67).
 */
function databaseAnswer(url: URL): unknown {
  const [, tab = "", statement = ""] = databasePath.exec(url.pathname) ?? [];
  const simple = url.searchParams.get("simple") === "true";

  switch (tab) {
    case "live":
      return liveView;
    case "tuning":
      return tuningView;
    case "queries":
      return statement !== "" ? queryView : simple ? queriesSimpleView : queriesView;
    case "blocking":
      return blockingView;
    case "storage":
      return storageView;
    case "indexes":
      return indexesView;
    case "server":
      return serverView;
    case "jobs":
      return simple ? jobsSimpleView : jobsView;
    case "events":
      return eventsView;
    case "availability":
      return availabilityView;
    case "configuration":
      return configurationView;
    case "permissions":
      return permissionsGranted;
    case "overview":
      return serverOverview;
    case "backups":
      return serverBackups;
    case "waits":
      // The Waits area reads the instruments' fixtures, below, on every look (ADR 0058).
      return statement === "statements" ? instrumentWaited : instrumentWaits;
    default:
      return databaseMetrics;
  }
}

/** A list's page cut to the `limit` the screen asked for, as the server cuts it, so a tile shows what fits it. */
/**
 * The first rows of a list page, as the Overview cuts them for its tiles.
 *
 * @param page - The whole page.
 * @param rows - How many rows were asked for; all of them when null.
 * @returns The page with that many rows.
 */
function rowsOf<T extends { items: unknown[] }>(page: T, rows: string | null): T {
  return rows ? { ...page, items: page.items.slice(0, Number(rows)) } : page;
}

/**
 * What needs you on the Simple Overview (ADR 0082), from Inventory's list as the server splits it: the critical,
 * warning, and silent things worst first, and the rest counted per kind as fine.
 *
 * @param rows - How many rows were asked for; all of them when null.
 * @returns The Overview's part.
 */
function needsYouOf(rows: string | null) {
  const needing = inventoryThings.filter((thing) => thing.health !== "Ok" || thing.silent);
  const fine = (kind: string) =>
    inventoryThings.filter((thing) => thing.kind === kind && thing.health === "Ok" && !thing.silent).length;

  return {
    total: needing.length,
    items: rows ? needing.slice(0, Number(rows)) : needing,
    fine: {
      services: fine("service"),
      databases: fine("database"),
      hosts: fine("host"),
      containers: fine("container"),
      jobs: fine("job"),
      checks: fine("check"),
    },
  };
}

function limited<T extends { items: unknown[] }>(page: T, url: URL): T {
  const limit = Number(url.searchParams.get("limit"));

  return limit > 0 ? { ...page, items: page.items.slice(0, limit) } : page;
}

/**
 * Answers the REST API inside the browser, as a signed-in administrator would see it.
 *
 * @param page - The page to answer for.
 * @param options - What to answer that differs from the defaults.
 * @param options.home - The home snapshot; the storm from the VEY-17 mockups when left out.
 * @param options.alert - The alert every `/api/v1/alerts/{id}` answers with; the open critical of VEY-18 when left out.
 * @param options.signIn - `code` to start signed out, with a password step that asks for a code (VEY-20).
 * @param options.view - The Simple or Advanced view the browser starts in (VEY-37). Advanced when left out, so a test
 *   sees every part of a screen; a choice the page makes later is kept across reloads.
 * @param options.look - The look the person picked (VEY-71); none when left out, so they see the default, Console
 *   (ADR 0029). Forecast specs ask for Forecast.
 * @param options.as - `limited` to sign in as Ana of Support, whose team opens only a few areas (ADR 0047);
 *   `hidden` as Ana in a team that also hides SQL text, log bodies, and request details, so her log records come
 *   with the marker in place of each hidden value; `settings-viewer` as Lena, whose teams open Settings and
 *   Integrations to view only; the administrator when left out.
 *   Picking one on the Account page is kept for the rest of the test, as the server would.
 * @param options.follows - The things the person follows at the start (ADR 0065); following and unfollowing change them
 *   for the rest of the test, as the server would.
 * @returns The log searches the page made, newest last, so tests can check the filters it sent.
 */
export async function answerApi(
  page: Page,
  options: {
    home?: HomeSnapshot;
    alert?: AlertDetails;
    signIn?: "code";
    view?: "simple" | "advanced";
    look?: LookId;
    /** Whether the person shows every panel, the empty ones too; hidden when left out, as for a new person (ADR 0054). */
    showEmptyPanels?: boolean;
    /** Whether a list of one item opened from the menu opens it; off when left out, as for a new person (VEY-202). */
    openOnlyItem?: boolean;
    /** Whether the newest line is a deadlock victim's, which the server explains (ADR 0062). */
    deadlock?: boolean;
    /** Whether the Overview opens on two problems and three more (ADR 0081); all healthy when left out. */
    troubled?: boolean;
    as?: "limited" | "hidden" | "settings-viewer";
    /** The builds the server answers, one a read and then the last for good, for the notice of a newer one (VEY-82). */
    builds?: { version: string; build: string }[];
    /** The things the person follows at the start (ADR 0065), with their titles; none when left out, as for a new person. */
    follows?: FollowedThing[];
    /**
     * Whether the map has a block first seen an hour ago and a quiet one (ADR 0074), and, once its layout is fixed, a
     * block that arrives after it was fixed.
     */
    mapChanges?: boolean;
  } = {},
): Promise<Request[]> {
  const searches: Request[] = [];
  const issue = { value: pspIssue };
  const builds = [...(options.builds ?? [{ version: "0.4.1", build: "aaaaaaaaaaaa" }])];
  // The open incident, which acknowledging changes for the rest of the test, as the server would.
  const incident = { value: openIncident };
  // INC-51, the slow checkout of the walkthrough (ADR 0058), answered by its ID and acknowledged apart.
  const checkout = { value: checkoutIncident };
  // INC-43, quiet while it waits to resolve (ADR 0064), answered by its ID and acknowledged or ignored apart.
  const quiet = { value: quietIncident };
  // The channels as the test adds and changes them (ADR 0064): kept in memory, as the server would.
  const channelList: NotificationChannel[] = structuredClone(channels);
  /** A channel as the server stores what was entered; the URL is kept back and only its start shown. */
  const storedChannel = (id: string, input: ChannelInput, before?: NotificationChannel): NotificationChannel => ({
    ...(before ?? { ...(channels[0] as NotificationChannel), createdAt: new Date().toISOString() }),
    ...input,
    id,
    webhookUrlHint: input.webhookUrl ? `${input.webhookUrl.slice(0, 30)}…` : (before?.webhookUrlHint ?? null),
    // The server names the channel's team, or null for everyone and for a team that is gone (ADR 0065).
    teamName: teamList.find((team) => team.id === input.audience.team)?.name ?? null,
    updatedAt: new Date().toISOString(),
    activity: before?.activity ?? { ...(channels[3] as NotificationChannel).activity },
  });
  /** The incident an address under `/api/v1/incidents/{id}` is about, as the test has changed it. */
  const heldOf = (pathname: string) =>
    pathname.includes("/inc-51") ? checkout : pathname.includes("/inc-43") ? quiet : incident;
  const look = { chosen: (options.look ?? null) as string | null, default: "console", mayChoose: true };
  // Hide empty panels or show them all, as the test changes it (ADR 0054).
  const panels = { showEmpty: options.showEmptyPanels ?? false };
  // Open the only item of a list, as the test changes it (VEY-202).
  const onlyItem = { open: options.openOnlyItem ?? false };
  // The things the person pinned to the menu, as the test pins them (ADR 0058).
  const pins: string[] = [];
  // The things the person follows, and their own emails, as the test changes them (ADR 0065).
  const follows: FollowedThing[] = structuredClone(options.follows ?? []);
  let myNotifications: MyNotifications = {
    enabled: false,
    about: "Following",
    sendCritical: true,
    sendWarning: true,
    sendResolved: true,
    quietHours: { from: "22:00", until: "07:00", weekends: true },
  };
  // The integrations as the test changes them (ADR 0028): each probe answers pending on its first read and succeeds on
  // the next, a server the wizard saves receives once the wizard asks again, and Update or Roll back sets a version.
  const probeReads = new Map<string, number>();
  const integrations = { added: null as { id: string; name: string } | null, version: "0.2.0" };
  // The ignores the test makes (ADR 0031): the home leaves out the alerts they cover, as the rule run would end them.
  const ignores: AlertIgnore[] = [];
  // The rules on log queries as the test saves them (ADR 0060): a saved rule gets an ID and joins the list.
  const logRules = [billingRule, importerRule];
  const ignored = (alert: { rule: string; kind: string; name: string; part: string | null }) =>
    ignores.some(
      (one) =>
        one.rule === alert.rule &&
        one.kind === alert.kind &&
        one.name === alert.name &&
        (one.part === null || one.part === alert.part),
    );

  // Only when the browser has no choice yet, so a test that switches the view and reloads keeps its own.
  await page.addInitScript((view) => {
    if (localStorage.getItem("veyra.view") === null) {
      localStorage.setItem("veyra.view", view);
    }
  }, options.view ?? "advanced");
  let signedIn = options.signIn === undefined;
  const me =
    options.as === "limited"
      ? limitedSession
      : options.as === "hidden"
        ? hiddenSession
        : options.as === "settings-viewer"
          ? settingsViewerSession
          : session;
  // The teams as the test changes them (ADR 0047): kept in memory, as the server would.
  let teamList: Team[] = structuredClone(teamFixtures);
  const roleOf = (id: string) => userList.people.find((person) => person.id === id)?.role ?? "Viewer";
  // The person an Admin is viewing as (ADR 0047), or null: the session answers as them, and every change is refused.
  let previewing: string | null = null;
  const previewSession = (id: string) => {
    const person = userList.people.find((one) => one.id === id);
    const access = accessOf(id, roleOf(id), teamList).access;

    return {
      id,
      email: person?.email ?? id,
      displayName: person?.displayName ?? id,
      role: roleOf(id),
      timeZone: null,
      look,
      mayReadAudit: access.isAdmin || access.areas["audit-trail"] !== undefined,
      access,
      previewBy: { id: me.id, displayName: me.displayName },
    };
  };
  // The topology's catalog as the test saves it (VEY-125 part 2): the map is drawn with it, as the server does.
  let topologyCatalog: TopologyCatalog = shopCatalog;
  // The Overview's boards as the test saves them (ADR 0046): the person's own and the default an Admin set.
  const board = { own: null as OverviewTile[] | null, fallback: null as OverviewTile[] | null };

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.pathname.startsWith("/api/v1/session/view-as")) {
      if (request.method() === "DELETE") {
        previewing = null;

        return route.fulfill({ status: 204 });
      }

      previewing = decodeURIComponent(url.pathname.slice("/api/v1/session/view-as/".length));

      return route.fulfill({ json: previewSession(previewing) });
    }

    if (previewing && request.method() !== "GET" && url.pathname !== "/api/v1/session") {
      return route.fulfill({
        status: 403,
        json: { title: "View as is a read-only preview. End it to change anything." },
      });
    }

    if (previewing && url.pathname === "/api/v1/session" && request.method() === "GET") {
      return route.fulfill({ json: previewSession(previewing) });
    }

    switch (url.pathname) {
      case "/api/v1/session":
        if (request.method() === "POST") {
          return route.fulfill({ status: 202, json: { next: "code" } });
        }

        return signedIn
          ? route.fulfill({
              json: { ...me, look, showEmptyPanels: panels.showEmpty, openOnlyItem: onlyItem.open, pins },
            })
          : route.fulfill({ status: 401, json: { title: "Sign in" } });
      case "/api/v1/setup":
        return route.fulfill({ json: { required: false } });
      case "/api/v1/session/second-factor":
        signedIn = true;

        return route.fulfill({ json: { ...me, look } });
      case "/api/v1/users":
        return route.fulfill({ json: userList });
      case "/api/v1/teams":
        if (request.method() === "POST") {
          const created: Team = {
            ...(request.postDataJSON() as TeamRequest),
            id: `team-${teamList.length + 1}`,
            builtIn: false,
            members: [],
          };
          teamList = [...teamList, created];

          return route.fulfill({ status: 201, json: created });
        }

        return route.fulfill({ json: teamList });
      case "/api/v1/users/second-factor-policy":
        return route.fulfill({ json: { requiredFor: "Admins" } });
      case "/api/v1/account":
        return route.fulfill({ json: lenaAccount });
      case "/api/v1/account/time-zone":
        return route.fulfill({ status: 204 });
      case "/api/v1/search":
        // As the server answers (ADR 0022): each group ranked, the logs counted.
        return route.fulfill({
          json: {
            query: url.searchParams.get("q") ?? "",
            services: {
              items: [{ kind: "service", name: "payments-gateway", health: "Critical", detail: "4.1% errors" }],
              partial: false,
            },
            hosts: { items: [{ kind: "host", name: "web-01", health: "Ok", detail: "CPU 18%" }], partial: false },
            databases: { items: [], partial: false },
            traces: {
              items: [
                {
                  kind: "operation",
                  name: "POST /checkout",
                  service: "payments-gateway",
                  count: 18,
                  detail: "18 in 24 h",
                },
              ],
              partial: false,
            },
            logs: { count: 4812, partial: false },
          },
        });
      case "/api/v1/overview":
        // The two list tiles get as many rows as they ask for, as the server cuts them (VEY-173); What needs you is
        // Inventory's list split as the server splits it (ADR 0082).
        return route.fulfill({
          json: {
            ...overviewAnswer,
            applications: rowsOf(servicesList, url.searchParams.get("services")),
            infrastructure: rowsOf(hostsList, url.searchParams.get("hosts")),
            needsYou: needsYouOf(url.searchParams.get("things")),
          },
        });
      case "/api/v1/overview/headline": {
        // Simple has no timeline and at most two lines coming; Advanced has both (ADR 0081).
        const headline = options.troubled ? troubledHeadline() : quietHeadline();
        const advanced = url.searchParams.get("view") === "advanced";
        // The last look was 15 hours ago; the changes fall along the time since, as a real day would spread them.
        const now = Date.now();
        const since = now - 15 * 3_600_000;
        const spread = [0.08, 0.36, 0.62, 0.9];
        const spaced = (headline.changes ?? []).map((change, index) => ({
          ...change,
          at: new Date(since + (spread[index] ?? 0.5) * (now - since)).toISOString(),
        }));
        // And a burst in the last minutes, of servers with long names, as a flapping alert makes one.
        const burst = options.troubled
          ? Array.from({ length: 6 }, (_, index) => ({
              at: new Date(now - (12 - index * 2) * 60_000).toISOString(),
              kind: index % 2 === 0 ? "opened" : "resolved",
              level: "warning",
              thingKind: "database",
              thing: "microsoft-sql-server-vpower-2",
              rule: "db-blocking",
              alertId: `burst-${index}`,
            }))
          : [];
        const changes = [...spaced, ...burst];

        return route.fulfill({
          json: {
            ...headline,
            at: new Date(now).toISOString(),
            since: new Date(since).toISOString(),
            trust: { ...headline.trust, newestAt: new Date(Date.now() - 8000).toISOString() },
            changes: advanced ? changes : null,
            // The full log has lasted a day and a half, the errors two hours.
            problems: headline.problems.map((problem, index) => ({
              ...problem,
              alert: { ...problem.alert, since: new Date(now - (index === 0 ? 34 : 2) * 3_600_000).toISOString() },
            })),
            comingUp: advanced ? headline.comingUp : headline.comingUp.slice(0, 2),
          },
        });
      }
      case "/api/v1/account/overview-seen":
        return request.method() === "PUT"
          ? route.fulfill({ status: 204 })
          : route.fulfill({ json: { seenAt: options.troubled ? "2026-05-11T18:40:00Z" : null } });
      case "/api/v1/overview/layout":
        // The person's own board as the test saves it (ADR 0046), else the default, else Veyra's.
        if (request.method() === "PUT") {
          board.own = (request.postDataJSON() as { tiles: OverviewTile[] }).tiles;
        } else if (request.method() === "DELETE") {
          board.own = null;

          return route.fulfill({ status: 204 });
        }

        return route.fulfill({
          json: board.own
            ? overviewLayout(board.own, "own")
            : board.fallback
              ? overviewLayout(board.fallback, "default")
              : overviewLayout(),
        });
      case "/api/v1/overview/layout/default":
        board.fallback = (request.postDataJSON() as { tiles: OverviewTile[] }).tiles;

        return route.fulfill({ json: overviewLayout(board.own ?? board.fallback, board.own ? "own" : "default") });
      case "/api/v1/topology/maps":
      case "/api/v1/topology/maps/production":
      case "/api/v1/topology/maps/payments":
      case "/api/v1/topology/maps/production/add":
      case "/api/v1/topology/maps/payments/add": {
        // The topology maps (ADR 0078): the approved page's "Production platform", kept for the test's page as it saves
        // them, with the version check of the server.
        const { answerTopologyMaps } = await import("../src/topomaps/testTopologyMaps");
        const answer = answerTopologyMaps(
          page,
          request.method(),
          url.pathname,
          request.postData() ? request.postDataJSON() : null,
        );

        return answer.json === undefined
          ? route.fulfill({ status: answer.status })
          : route.fulfill({ status: answer.status, json: answer.json });
      }
      case "/api/v1/topology": {
        // The shop of the approved map (VEY-125) with the catalog as saved; a focus answers the block's two hops each
        // way, as the server does.
        const focus = url.searchParams.get("focus");
        const map = applyCatalog(options.mapChanges ? changedShop(topologyCatalog) : shopSeen, topologyCatalog);

        return route.fulfill({ json: focus ? focusOf(map, focus) : map });
      }
      case "/api/v1/topology/flow": {
        // One line opened (ADR 0069), always orders-api's failing calls to orders-db, with a failed call that opens
        // its trace.
        const nodes = applyCatalog(shopSeen, topologyCatalog).nodes;

        return route.fulfill({
          json: {
            edge: url.searchParams.get("edge"),
            from: nodes.find((node) => node.name === "orders-api"),
            to: nodes.find((node) => node.name === "orders-db"),
            kind: "calls",
            source: "traces",
            criticality: null,
            note: null,
            stepSeconds: 60,
            calls: 504_000,
            errors: 31_248,
            p95Ms: 1200,
            health: "failing",
            before: { calls: 480_000, errors: 4_800, p95Ms: 240 },
            // An hour of minutes, failing more toward its end.
            steps: Array.from({ length: 60 }, (_, minute) => ({
              start: new Date(Date.parse("2026-11-30T09:00:00Z") + minute * 60_000).toISOString(),
              calls: 8400 - ((minute * 37) % 900),
              errors: minute < 40 ? 60 + ((minute * 13) % 50) : 900 + ((minute * 29) % 400),
              p95Ms: minute < 40 ? 300 : 1400,
            })),
            failed: [
              {
                start: "2026-11-30T09:59:00Z",
                traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
                spanId: "00f067aa0ba902b7",
                durationMs: 5000,
                failed: true,
                name: "SELECT orders",
                route: "POST /orders",
                status: "timeout",
                message: "Execution Timeout Expired",
              },
              {
                // A .NET exception's full type and a long statement, which the panel wraps rather than cuts (VEY-227).
                start: "2026-11-30T09:41:00Z",
                traceId: "5c0a4688c4b84e6c9a1f0d0c2b6e7a11",
                spanId: "11f067aa0ba902b8",
                durationMs: 30_012,
                failed: true,
                name: "SELECT [g].[Id], [g].[SiteId], [g].[ReadAt], [g].[Value] FROM [GeneratorReadings] AS [g] WHERE [g].[SiteId] = @__siteId_0 ORDER BY [g].[ReadAt] DESC",
                route: "GET api/v1/GeneratorReadings/{siteId}",
                status: "Microsoft.Data.SqlClient.SqlException",
                message:
                  "Execution Timeout Expired. The timeout period elapsed prior to completion of the operation or the server is not responding.",
              },
            ],
            slowest: [
              {
                start: "2026-11-30T09:44:00Z",
                traceId: "6d1b5799d5c95f7dab2f1e1d3c7f8b22",
                spanId: "22f067aa0ba902b9",
                durationMs: 17_900,
                failed: false,
                name: "SELECT [g].[Id], [g].[SiteId], [g].[ReadAt], [g].[Value] FROM [GeneratorReadings] AS [g] WHERE [g].[SiteId] = @__siteId_0",
                route: "GET api/v1/GeneratorReadings/{siteId}",
                status: null,
                message: null,
              },
            ],
          },
        });
      }
      case "/api/v1/city": {
        // The shop as a city (ADR 0052), as the server lays it out, by the grouping asked for; a path runs from the
        // storefront to the block, and a focus answers the block's blast radius.
        const map = applyCatalog(shopSeen, topologyCatalog);
        const path = url.searchParams.get("path");
        const focus = url.searchParams.get("focus");
        const known = path !== null && map.nodes.some((node) => node.id === path);
        const city = cityOf(
          map,
          (url.searchParams.get("group") ?? "system") as CityGroup,
          known ? ["service:production:shop-web", path] : null,
        );

        return route.fulfill({
          json: focus ? { ...city, model: { ...city.model, focus: focusOf(map, focus).focus } } : city,
        });
      }
      case "/api/v1/data-flow":
        // The busy flow of the approved mockup (VEY-125 part 3): the traces queue 91 % full, refusing the Collectors.
        return route.fulfill({ json: busyFlow });
      case "/api/v1/topology/catalog": {
        // Versioned as the server keeps it (ADR 0046): a save from an older version is refused, and a search keeps
        // the systems whose name holds its words.
        if (request.method() === "PUT") {
          const sent = request.postDataJSON() as TopologyCatalog;

          if ((sent.version ?? 0) !== (topologyCatalog.version ?? 0)) {
            return route.fulfill({
              status: 409,
              json: { title: "The topology changed since you opened it. Reload it, and make your change again." },
            });
          }

          topologyCatalog = { ...sent, version: (sent.version ?? 0) + 1, savedBy: "dana@example.com" };
        }

        const search = url.searchParams.get("search")?.toLowerCase();

        return route.fulfill({
          json: search
            ? {
                ...topologyCatalog,
                systems: topologyCatalog.systems.filter((one) => one.name.toLowerCase().includes(search)),
              }
            : topologyCatalog,
        });
      }
      case "/api/v1/resources/services":
        return route.fulfill({ json: limited(servicesList, url) });
      case "/api/v1/resources/hosts":
        return route.fulfill({ json: limited(hostsList, url) });
      case "/api/v1/resources/databases":
        return route.fulfill({ json: databasesList });
      case "/api/v1/live":
        // One rate event; the browser's event source asks again when the answer ends.
        return route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream" },
          body: ["event: rate", 'data: {"logs":180.2,"spans":42.5,"points":25.3}', "", ""].join("\n"),
        });
      case "/api/v1/account/panels":
        panels.showEmpty = (request.postDataJSON() as { showEmpty: boolean }).showEmpty;

        return route.fulfill({ status: 204 });
      case "/api/v1/account/only-item":
        onlyItem.open = (request.postDataJSON() as { open: boolean }).open;

        return route.fulfill({ status: 204 });
      case "/api/v1/account/look":
        look.chosen = (request.postDataJSON() as { look: string | null }).look;

        return route.fulfill({ status: 204 });
      case "/api/v1/session/antiforgery":
        return route.fulfill({ json: { token: "e2e" } });
      case "/api/v1/things/counts":
        return route.fulfill({ json: { services: 6, databases: 2, hosts: 3, containers: 3, jobs: 4, checks: 3 } });
      case "/api/v1/things": {
        // Inventory's list (ADR 0058), filtered and counted as the server does: the other filters count each kind.
        const kinds = (url.searchParams.get("kind") ?? "").split(",").filter(Boolean);
        const healths = (url.searchParams.get("health") ?? "").split(",").filter(Boolean);
        const search = (url.searchParams.get("search") ?? "").toLowerCase();
        const kept = inventoryThings.filter(
          (thing) =>
            thing.label.toLowerCase().includes(search) &&
            (healths.length === 0 ||
              healths.includes(thing.health.toLowerCase()) ||
              (healths.includes("silent") && thing.silent)),
        );
        const counted = (kind: string) => kept.filter((thing) => thing.kind === kind).length;
        const items = kept.filter((thing) => kinds.length === 0 || kinds.includes(thing.kind));

        return route.fulfill({
          json: {
            counts: {
              services: counted("service"),
              databases: counted("database"),
              hosts: counted("host"),
              containers: counted("container"),
              jobs: counted("job"),
              checks: counted("check"),
            },
            total: items.length,
            items,
            next: null,
          },
        });
      }
      case "/api/v1/things/states":
        return route.fulfill({
          json: url.searchParams.getAll("id").map((id) => ({
            id,
            health: id.includes("payments") ? "Critical" : id.includes("customersync") ? "Warning" : "Ok",
          })),
        });
      case "/api/v1/logs/suggestions": {
        // The property catalog (ADR 0060): names most lines first, a property's values the newest first.
        const prefix = (url.searchParams.get("prefix") ?? "").toLowerCase();
        const property = url.searchParams.get("property");
        const items =
          property === null
            ? [
                { text: "Tenant", records: 48_210 },
                { text: "TraceLevel", records: 112 },
              ]
            : property === "Tenant"
              ? [
                  { text: "acme", records: null },
                  { text: "initech", records: null },
                ]
              : [];

        return route.fulfill({ json: { items: items.filter((item) => item.text.toLowerCase().startsWith(prefix)) } });
      }
      case "/api/v1/logs/summary":
        if (refusedRead(url)) {
          return route.fulfill(refusedQuery);
        }

        // The records that passed a stack frame (ADR 0034): a handful, counted by the server.
        if ((url.searchParams.get("q") ?? "").includes("stack:")) {
          return route.fulfill({ json: { ...summary, total: 12, errors: 12 } });
        }

        return route.fulfill({ json: summary });
      case "/api/v1/code": {
        // The service's code source reads PspClient.cs; the middleware's file is not in the repository.
        if ((url.searchParams.get("file") ?? "").endsWith("PspClient.cs")) {
          return route.fulfill({ json: pspCode });
        }

        return route.fulfill({
          status: 404,
          json: { title: "GitHub has no file Web/ErrorMiddleware.cs at main.", status: 404, outcome: "NotFound" },
        });
      }
      case "/api/v1/code-sources":
        return route.fulfill({ json: { items: codeSources } });
      case "/api/v1/log-keeping":
      case "/api/v1/log-keeping/drop":
      case "/api/v1/log-keeping/keep":
        return route.fulfill({ json: logKeeping });
      case "/api/v1/log-properties":
        return route.fulfill({ json: logProperties });
      case "/api/v1/agent-keys":
        return route.fulfill({ json: agentKeys });
      case "/api/v1/agent-activity/totals":
        return route.fulfill({ json: agentTotals });
      case "/api/v1/agent-activity/calls":
        return route.fulfill({ json: { items: [agentCall], nextCursor: null } });
      case "/api/v1/agent-activity/calls/c1":
        return route.fulfill({
          json: {
            ...agentCall,
            answer:
              '{"veyra":{"tool":"search_logs","masked":7},"data":{"items":[{"body":"Payment declined for [masked email]"}]}}',
          },
        });
      case "/api/v1/agent-activity/live":
        return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: ": open\n\n" });
      case "/api/v1/browser-apps":
        if (request.method() === "POST") {
          const input = request.postDataJSON() as BrowserApp;

          return route.fulfill({
            status: 201,
            json: {
              app: { ...browserApps[0], ...input, id: "b9" },
              secret: "vbk_TestOnly0000000000000000000000000000",
            },
          });
        }

        return route.fulfill({ json: browserApps });
      case "/api/v1/front-ends":
        return route.fulfill({ json: frontEnds });
      case "/api/v1/logs/line":
        // What the server knows of an opened line (ADR 0062): the deadlock victim's, and nothing more of the others.
        return route.fulfill({
          json:
            url.searchParams.get("id") === String(deadlockLine.id)
              ? deadlockInsight
              : { diagnosis: null, history: null },
        });
      case "/api/v1/logs/parse":
        return route.fulfill(parseQuery(url.searchParams.get("q") ?? ""));
      case "/api/v1/explore/parse":
        return route.fulfill(parseExplore(url.searchParams.get("q") ?? ""));
      case "/api/v1/logs/windows":
        // A rule's preview (ADR 0060): the billing rule's day, whatever was asked.
        return route.fulfill({ json: billingWindows });
      case "/api/v1/alerts/log-rules":
        if (request.method() === "POST") {
          const id = "5e0f6a7b-0000-4000-8000-0000000000aa";
          const saved = {
            ...billingRule,
            ...(request.postDataJSON() as object),
            id,
            rule: `log:${id}` as const,
            open: null,
            version: 1,
          };
          logRules.push(saved);

          return route.fulfill({ status: 201, json: saved });
        }

        return route.fulfill({ json: { rules: logRules, limit: 200 } });
      case "/api/v1/logs/groups":
        // The lines counted by Tenant (ADR 0060 section 8): five tenants and the rest, from the counts.
        return route.fulfill({ json: tenantGroups });
      case "/api/v1/logs/event-types":
        // The templates the lines were written from (ADR 0060 section 6); the order the server sorts in, as asked.
        return route.fulfill({
          json:
            url.searchParams.get("sort") === "count"
              ? { ...dayOfEventTypes, items: [...dayOfEventTypes.items].sort((a, b) => b.records - a.records) }
              : dayOfEventTypes,
        });
      case "/api/v1/logs/count":
        if (refusedRead(url)) {
          return route.fulfill(refusedQuery);
        }

        // The tab's count is the total the histogram counts (ADR 0058).
        return route.fulfill({ json: { count: summary.total, more: false, bound: null } });
      case "/api/v1/traces/count":
        return route.fulfill({ json: { count: traceSummary.traces, more: false, bound: null } });
      case "/api/v1/views":
        if (request.method() === "POST") {
          const input = request.postDataJSON() as Omit<SavedView, "id" | "mine" | "ownerName">;
          const saved = { ...input, id: `v${savedViews.length + 1}`, mine: true, ownerName: null };
          savedViews.push(saved);

          return route.fulfill({ status: 201, json: saved });
        }

        return route.fulfill({ json: { items: savedViews } });
      case "/api/v1/logs": {
        searches.push(request);

        if (refusedRead(url)) {
          return route.fulfill(refusedQuery);
        }

        if (url.searchParams.get("traceId") === cancelledSearch.traceId) {
          return route.fulfill({ json: { items: [searchErrorLog], nextCursor: null } });
        }

        if (url.searchParams.get("traceId") === checkoutTrace.traceId) {
          // The server keeps the chosen span's records when asked by spanId (VEY-67).
          const spanId = url.searchParams.get("spanId");
          const traced = options.deadlock
            ? [{ ...pspLog, timestamp: intoDeadlockRequest(290) }, deadlockLine]
            : [pspLog];
          const items = spanId === null ? traced : spanId === pspLog.spanId ? [pspLog] : [];

          return route.fulfill({ json: { items, nextCursor: null } });
        }

        // The failing records' trace, for the inspector's Related tab (VEY-115): two of the listed records and one
        // the list does not hold, with a message long enough to be clamped.
        if (url.searchParams.get("traceId") === failingTrace) {
          return route.fulfill({ json: { items: [records[0], records[3], ledgerLog], nextCursor: null } });
        }

        const start = url.searchParams.get("cursor") === "page-2" ? 100 : 0;
        const listed = options.deadlock ? [deadlockLine, ...records] : records;
        const page = listed.slice(start, start + 100);
        const items = me === hiddenSession ? page.map(hiddenFor) : page;

        return route.fulfill({ json: { items, nextCursor: start === 0 ? "page-2" : null } });
      }
      case "/api/v1/ingestion-keys":
        return route.fulfill({ json: keys });
      case "/api/v1/home": {
        const home = options.home ?? stormSnapshot;

        return route.fulfill({ json: { ...home, alerts: home.alerts.filter((alert) => !ignored(alert)) } });
      }
      case "/api/v1/alerts/ignores": {
        if (request.method() === "POST") {
          const input = request.postDataJSON() as AlertIgnoreRequest;
          const made: AlertIgnore = {
            id: `ignore-${ignores.length + 1}`,
            rule: input.rule,
            kind: input.kind,
            name: input.name,
            part: input.part,
            until: input.hours === null ? null : new Date(Date.now() + input.hours * 3_600_000).toISOString(),
            at: new Date().toISOString(),
            by: "Lena Admin",
          };
          ignores.unshift(made);

          return route.fulfill({ status: 201, json: made });
        }

        const rule = url.searchParams.get("rule");
        const kind = url.searchParams.get("kind");
        const name = url.searchParams.get("name");

        return route.fulfill({
          json: ignores.filter(
            (one) => (!rule || one.rule === rule) && (!kind || one.kind === kind) && (!name || one.name === name),
          ),
        });
      }
      case "/api/v1/home/environments":
        return route.fulfill({
          json: environmentChoicesOf(
            (options.home ?? stormSnapshot).environments,
            url.searchParams.get("search") ?? "",
          ),
        });
      case "/api/v1/traces":
        return route.fulfill({ json: tracesPage });
      case "/api/v1/traces/durations":
        return route.fulfill({ json: durations });
      case "/api/v1/traces/services":
        // Most traces first, or with order=slowest the slowest p95 first (ADR 0029).
        return route.fulfill({
          json:
            url.searchParams.get("order") === "slowest"
              ? [
                  { service: "checkout-web", traces: 1, p95Ms: 1840, failed: 1 },
                  { service: "orders-api", traces: 2, p95Ms: 900, failed: 0 },
                ]
              : [
                  { service: "orders-api", traces: 2, p95Ms: 900, failed: 0 },
                  { service: "checkout-web", traces: 1, p95Ms: 1840, failed: 1 },
                ],
        });
      case "/api/v1/traces/summary":
        // The server counts the window under the filters (ADR 0029).
        return route.fulfill({ json: traceSummary });
      case `/api/v1/traces/${cancelledSearch.traceId}`:
        // A search its browser cancelled, which the server diagnoses as SQL error 3980 (VEY-217).
        return route.fulfill({ json: cancelledSearch });
      case `/api/v1/traces/${checkoutTrace.traceId}`:
        // The checkout carries an N+1 (VEY-99).
        if (options.deadlock && url.searchParams.get("at") === deadlockLine.timestamp) {
          // The deadlock victim's line was written near the end of its request (ADR 0062).
          return route.fulfill({ json: shiftTrace(checkoutErrors) });
        }

        return route.fulfill({
          json: url.searchParams.get("errorsOnly") === "true" ? checkoutErrors : checkoutWithRepeat,
        });
      case "/api/v1/traces/routes":
        return route.fulfill({ json: routeCalls });
      case "/api/v1/findings/n-plus-one":
        return route.fulfill({ json: nPlusOneFindings });
      case "/api/v1/metrics/overview":
        return route.fulfill({ json: overview });
      case "/api/v1/metrics/names":
        return route.fulfill({ json: names });
      case "/api/v1/metrics/chart":
        return route.fulfill({ json: durationChart });
      case "/api/v1/notification-channels":
        if (request.method() === "POST") {
          const created = storedChannel(`c${channelList.length + 1}`, request.postDataJSON() as ChannelInput);
          channelList.push(created);

          return route.fulfill({ status: 201, json: created });
        }

        return route.fulfill({ json: { emailServer, channels: channelList, personalChannels: 3 } });
      case "/api/v1/account/notifications":
        if (request.method() === "PUT") {
          myNotifications = request.postDataJSON() as MyNotifications;

          return route.fulfill({ status: 204 });
        }

        return route.fulfill({ json: myNotifications });
      case "/api/v1/account/follows":
        return route.fulfill({ json: follows });
      case "/api/v1/settings":
        return route.fulfill({ json: settingsPage });
      case "/api/v1/settings/listing":
        return route.fulfill({
          json: listingOf(settingsPage, {
            search: url.searchParams.get("search") ?? "",
            section: url.searchParams.get("section") ?? "Data",
            view: url.searchParams.get("view") === "advanced" ? "advanced" : "simple",
            ...(url.searchParams.get("rule") ? { rule: url.searchParams.get("rule") ?? "" } : {}),
          }),
        });
      case "/api/v1/settings/review": {
        // Every change passes and says nothing, from the value in effect to the one sent.
        const { changes } = request.postDataJSON() as { changes: { key: string; value: string | null }[] };
        const reviewed = changes.map((change) => ({
          key: change.key,
          from: settingsPage.settings.find((setting) => setting.key === change.key)?.value ?? null,
          to: change.value,
        }));

        return route.fulfill({ json: { problems: [], notes: [], changes: reviewed, confirmationRequired: false } });
      }
      case "/api/v1/settings/history":
        return route.fulfill({ json: settingsHistory });
      case "/api/v1/agents": {
        if (request.method() === "POST") {
          const input = request.postDataJSON() as { name: string };
          const agent = { ...builtInAgent, id: "a2", name: input.name, placement: "Remote", state: "NotConnected" };

          return route.fulfill({
            status: 201,
            json: { agent: { ...agent, installed: false }, code: "K7QM-4TWX-9PRA", expiresAt: "2026-11-13T19:23:00Z" },
          });
        }

        return route.fulfill({ json: [builtInAgent] });
      }
      case "/api/v1/about":
        return route.fulfill({ json: builds.length > 1 ? builds.shift() : builds[0] });
      case "/api/v1/about/releases":
        return route.fulfill({
          json: [
            {
              version: "0.4.2",
              date: "2026-12-01",
              summary: null,
              sections: [{ title: "Fixed", items: ["A fix that came with 0.4.2."] }],
            },
            {
              version: "0.4.1",
              date: "2026-11-27",
              summary: "Drill-in tiles and release notes.",
              sections: [{ title: "Added", items: ["Tiles open their details."] }],
            },
          ],
        });
      case "/api/v1/agents/summary":
        // The server counts the servers and agents for the Settings list (VEY-68).
        return route.fulfill({
          json: {
            sqlServers: sqlServers.length,
            postgresServers: postgresServers.length,
            needLook: 1,
            agents: 1,
            agentsOnline: 1,
          },
        });
      case "/api/v1/integrations": {
        const added = integrations.added;
        const items = [...integrationList.items];

        // A server the wizard saved has its first figures by the time the wizard asks again.
        if (added) {
          items.push({ ...branchIntegration, id: added.id, name: added.name, state: "Receiving" });
        }

        return route.fulfill({ json: { items } });
      }
      case "/api/v1/sql-servers": {
        if (request.method() === "POST") {
          const input = request.postDataJSON() as { name: string; address: string };
          integrations.added = { id: "s4", name: input.name };

          return route.fulfill({
            status: 201,
            json: { ...sqlServers[2], id: "s4", name: input.name, address: input.address },
          });
        }

        return route.fulfill({ json: sqlServers });
      }
      case "/api/v1/postgres-servers": {
        if (request.method() === "POST") {
          const input = request.postDataJSON() as { name: string; address: string };

          return route.fulfill({
            status: 201,
            json: {
              ...postgresServers[0],
              id: "p2",
              name: input.name,
              address: input.address,
              state: "WaitingForData",
              since: null,
            },
          });
        }

        return route.fulfill({ json: postgresServers });
      }
      case "/api/v1/alerts/limits":
        return route.fulfill({ json: assistantLimitsOf(url.searchParams.get("thing") ?? "") });
      case "/api/v1/assistant/related":
        return route.fulfill({ json: assistantRelated });
      case "/api/v1/alerts/catalog":
        return route.fulfill({ json: [integrityRule] });
      case "/api/v1/alerts":
        // A job's page asks for its own alerts by its service and name (ADR 0059): only CustomerSync has one.
        if (url.searchParams.has("part") && url.searchParams.get("kind") === "service") {
          const failed =
            url.searchParams.get("block") === "CustomerSync" && url.searchParams.get("part") === "CustomerSync";

          return route.fulfill({ json: { items: failed ? [failedJobAlert] : [], next: null } });
        }

        return route.fulfill({ json: { items: historyItems, next: null } });
      case "/api/v1/alerts/summary":
        return route.fulfill({ json: historySummary });
      case "/api/v1/advice":
        return route.fulfill({ json: adviceAnswer(url.searchParams) });
      case "/api/v1/alerts/areas":
        // The server ranks the areas (VEY-68); without alerts each is fine, in the order asked.
        return route.fulfill({
          json: url.searchParams.getAll("area").map((area) => ({ area, health: "Ok", alerts: [] })),
        });
      case `/api/v1/alerts/${openDiskFilling.id}`:
        return route.fulfill({ json: openDiskFilling });
      case `/api/v1/alerts/${resolvedLatency.id}`:
        return route.fulfill({ json: resolvedLatency });
      case "/api/v1/audit":
        // The audit trail (VEY-100, ADR 0041): a role granted and Veyra's record of the read.
        return route.fulfill({ json: auditPage });
      case "/api/v1/audit/check":
        return route.fulfill({ json: auditPage.check });
      default:
        if (/^\/api\/v1\/audit\/\d+$/.test(url.pathname)) {
          return route.fulfill({
            json: { ...auditPage.records[0], attributes: { "event.name": "audit.role.granted", role: "Admin" } },
          });
        }

        if (url.pathname.startsWith("/api/v1/metrics/hosts/")) {
          // Simple asks for the five biggest programs; the server adds the rest to the others (ADR 0058).
          const simple = url.searchParams.get("simple") === "true";
          const rest = hostPrograms.programs.slice(5);
          const programs = simple
            ? {
                programs: hostPrograms.programs.slice(0, 5),
                othersCount: hostPrograms.othersCount + rest.length,
                othersMemoryBytes:
                  (hostPrograms.othersMemoryBytes ?? 0) +
                  rest.reduce((sum, program) => sum + (program.memoryBytes ?? 0), 0),
              }
            : hostPrograms;

          return route.fulfill({ json: { ...hostMetrics, programs } });
        }

        if (url.pathname.startsWith("/api/v1/metrics/databases/")) {
          return route.fulfill({ json: databaseAnswer(url) });
        }

        if (url.pathname.endsWith("/web-vitals")) {
          // Only the browser app sends Web Vitals (ADR 0042); a server's answer is empty.
          return route.fulfill({
            json: url.pathname.includes("/shop-web/") ? shopWebVitals : { app: [], pages: [] },
          });
        }

        // A service's own figures; its instruments' reads (routes, latency map, a route) answer only where a spec
        // asks for them with answerInstruments, and are not found otherwise, as for a service without request durations.
        if (/^\/api\/v1\/metrics\/services\/[^/]+$/.test(url.pathname)) {
          return route.fulfill({ json: serviceMetrics });
        }

        if (url.pathname.startsWith("/api/v1/teams/")) {
          const id = decodeURIComponent(url.pathname.slice("/api/v1/teams/".length));
          const team = teamList.find((one) => one.id === id);

          if (!team) {
            return route.fulfill({ status: 404, json: { title: "Not found" } });
          }

          if (request.method() === "DELETE") {
            if (team.builtIn) {
              return route.fulfill({
                status: 400,
                json: { title: "Everyone (today's access) can be changed or left, not deleted." },
              });
            }

            teamList = teamList.filter((one) => one.id !== id);

            return route.fulfill({ status: 204 });
          }

          const changed: Team = { ...team, ...(request.postDataJSON() as TeamRequest) };
          teamList = teamList.map((one) => (one.id === id ? changed : one));

          return route.fulfill({ json: changed });
        }

        if (/^\/api\/v1\/users\/[^/]+\/(teams|access)$/.test(url.pathname)) {
          const [, , , , userId = "", what] = url.pathname.split("/");

          if (what === "teams" && request.method() === "PUT") {
            const chosen = (request.postDataJSON() as { teams: string[] }).teams;
            teamList = teamList.map((team) => {
              const others = team.members.filter((member) => member.userId !== userId);

              return chosen.includes(team.id)
                ? {
                    ...team,
                    members: [
                      ...others,
                      team.members.find((member) => member.userId === userId) ?? { userId, fromGroup: false },
                    ],
                  }
                : { ...team, members: others };
            });
          }

          return route.fulfill({ json: accessOf(userId, roleOf(userId), teamList) });
        }

        if (url.pathname.startsWith("/api/v1/users/")) {
          // Tom's details, under the name of whoever was asked for.
          const id = decodeURIComponent(url.pathname.slice("/api/v1/users/".length));
          const user = userList.people.find((person) => person.id === id) ?? tomDetail.user;

          return route.fulfill({ json: { ...tomDetail, user } });
        }

        // Uptime checks (ADR 0049): the server filters by state and the search, down first.
        if (url.pathname === "/api/v1/uptime/checks") {
          if (request.method() !== "GET") {
            return route.fulfill({ status: 201, json: uptimeChecks[1] });
          }

          const state = url.searchParams.get("state");
          const q = (url.searchParams.get("q") ?? "").toLowerCase();
          // A service's or host's page asks for the checks that watch it (VEY-150), as `service:shop-web`.
          const watches = (url.searchParams.get("watches") ?? "").toLowerCase();
          const count = (wanted: string) => uptimeChecks.filter((check) => check.state === wanted).length;
          const checks = uptimeChecks.filter(
            (check) =>
              (state === null || check.state === state) &&
              (q === "" || `${check.name} ${check.target}`.toLowerCase().includes(q)) &&
              (watches === "" ||
                (check.watches !== null && `${check.watches.kind}:${check.watches.name}`.toLowerCase() === watches)),
          );

          return route.fulfill({
            json: { checks, up: count("up"), down: count("down"), waiting: count("waiting"), paused: count("paused") },
          });
        }

        if (url.pathname.startsWith("/api/v1/uptime/checks/")) {
          const [id, part] = decodeURIComponent(url.pathname.slice("/api/v1/uptime/checks/".length)).split("/");
          const check = uptimeChecks.find((one) => one.id === id);

          if (!check) {
            return route.fulfill({ status: 404, json: { title: "Not found" } });
          }

          if (part === "outages") {
            return route.fulfill({ json: check.id === shopDetail.check.id ? shopOutages : [] });
          }

          if (part === "results") {
            return route.fulfill({
              json: check.id === shopDetail.check.id ? shopResults : { results: [], next: null },
            });
          }

          return route.fulfill({
            json:
              check.id === shopDetail.check.id
                ? shopDetail
                : { check, stepSeconds: 360, responseTimes: [], outages: 0 },
          });
        }

        if (url.pathname === "/api/v1/jobs") {
          // The server filters by status, source, and the search, failing jobs first (ADR 0027).
          const status = url.searchParams.get("status") ?? "all";
          const source = url.searchParams.get("source");
          const q = (url.searchParams.get("q") ?? "").toLowerCase();
          const items = jobList.items.filter(
            (job) =>
              (status === "all" ||
                (status === "failing" && job.lastRun?.status === "failed") ||
                (status === "running" && job.running)) &&
              (source === null || job.source === source) &&
              (q === "" || `${job.name} ${job.block.name}`.toLowerCase().includes(q)),
          );

          return route.fulfill({
            json: { ...jobList, figures: { ...jobList.figures, jobs: items.length }, items },
          });
        }

        // The runs a folded row of the checkout stands for, a page at a time (VEY-166).
        if (url.pathname.startsWith(`/api/v1/traces/${checkoutTrace.traceId}/spans/`)) {
          const order = url.searchParams.get("order") === "slowest" ? "slowest" : "start";
          const offset = Number(url.searchParams.get("offset") ?? "0");

          return route.fulfill({ json: { total: 12, runs: customerRuns(order, offset, 5) } });
        }

        if (url.pathname.startsWith("/api/v1/jobs/")) {
          const job = jobDetailsById[decodeURIComponent(url.pathname.slice("/api/v1/jobs/".length))];

          return job ? route.fulfill({ json: job }) : route.fulfill({ status: 404, json: { title: "Not found" } });
        }

        // Issues (VEY-98): the server filters by state; resolving changes the one issue it holds.
        if (url.pathname === "/api/v1/issues") {
          const state = url.searchParams.get("state") ?? "open";
          const items = [issue.value, cartIssue].filter((one) => state === "all" || one.state.toLowerCase() === state);

          return route.fulfill({ json: { items } });
        }

        if (url.pathname.startsWith("/api/v1/issues/")) {
          const action = url.pathname.split("/").at(-1);

          if (request.method() === "POST") {
            issue.value = {
              ...issue.value,
              state: action === "resolve" ? "Resolved" : action === "ignore" ? "Ignored" : "Open",
              stateChangedBy: "Ana Admin",
              stateChangedAt: new Date().toISOString(),
            };

            return route.fulfill({ json: issue.value });
          }

          return route.fulfill({ json: { ...pspIssueDetails, issue: issue.value } });
        }

        if (url.pathname === "/api/v1/incidents") {
          // The server filters by state and orders open ones first (ADR 0026).
          const state = url.searchParams.get("state") ?? "all";
          // INC-43 is answered by its ID only, so the lists the other specs count stay as they were.
          const items = [incident.value, resolvedIncident].filter((one) => state === "all" || one.state === state);

          return route.fulfill({ json: { items, next: null } });
        }

        if (url.pathname.startsWith("/api/v1/incidents/") && url.pathname.endsWith("/ignore")) {
          // Editors and Admins ignore an incident's open alerts for an hour (ADR 0064); it goes quiet, as the server's
          // rule run would leave it.
          const held = heldOf(url.pathname);

          if (me.role === "Viewer") {
            return route.fulfill({ status: 403, json: { title: "Only Editors and Admins ignore alerts." } });
          }

          if (held.value.state === "resolved") {
            return route.fulfill({ status: 409, json: { title: "The incident is already resolved." } });
          }

          const now = Date.now();
          held.value = {
            ...held.value,
            quietSince: new Date(now).toISOString(),
            resolvesAt: new Date(now + 5 * 60_000).toISOString(),
          };

          return route.fulfill({ json: held.value });
        }

        if (url.pathname.endsWith("/acknowledge")) {
          const acknowledged = request.method() === "POST";
          const held = heldOf(url.pathname);
          held.value = {
            ...held.value,
            state: acknowledged ? "acknowledged" : "open",
            acknowledgedAt: acknowledged ? new Date().toISOString() : null,
            acknowledgedBy: acknowledged ? "Lena Admin" : null,
          };

          return route.fulfill({ json: held.value });
        }

        if (url.pathname.startsWith("/api/v1/incidents/") && url.pathname.endsWith("/summary")) {
          const held = heldOf(url.pathname).value;
          const summary = url.pathname.includes("/inc-51/")
            ? checkoutSummary
            : url.pathname.includes("/inc-43/")
              ? quietSummary
              : incidentSummary;

          return route.fulfill({
            json: {
              ...summary,
              state: held.state,
              acknowledgedAt: held.acknowledgedAt,
              acknowledgedBy: held.acknowledgedBy,
            },
          });
        }

        if (url.pathname.startsWith("/api/v1/alerts/ignores/") && request.method() === "DELETE") {
          const at = ignores.findIndex((one) => url.pathname.endsWith(`/${one.id}`));

          if (at < 0) {
            return route.fulfill({ status: 404, json: { title: "No such ignore" } });
          }

          ignores.splice(at, 1);

          return route.fulfill({ status: 204, body: "" });
        }

        if (url.pathname.startsWith("/api/v1/alerts/log-rules/")) {
          const found = logRules.find((one) => url.pathname.endsWith(`/${one.id}`));

          if (!found) {
            return route.fulfill({ status: 404, json: { title: "No such rule" } });
          }

          if (request.method() === "DELETE") {
            logRules.splice(logRules.indexOf(found), 1);

            return route.fulfill({ status: 204, body: "" });
          }

          return route.fulfill({ json: found });
        }

        if (url.pathname.startsWith("/api/v1/alerts/") && url.pathname.endsWith("/context")) {
          return route.fulfill({ json: openCriticalContext });
        }

        if (url.pathname.endsWith("/context")) {
          if (url.pathname.includes("/inc-43/")) {
            // INC-43's disk had no other signal around it.
            return route.fulfill({
              json: { ...incidentContext, timeline: [], charts: [], executionPath: null, exception: null },
            });
          }

          return route.fulfill({ json: url.pathname.includes("/inc-51/") ? checkoutContext : incidentContext });
        }

        if (url.pathname === "/api/v1/incidents/inc-51") {
          return route.fulfill({ json: { ...checkoutDetails, incident: checkout.value } });
        }

        if (url.pathname === "/api/v1/incidents/inc-43") {
          return route.fulfill({ json: { ...quietDetails, incident: quiet.value } });
        }

        if (url.pathname.startsWith("/api/v1/incidents/")) {
          return route.fulfill({ json: { ...incidentDetails, incident: incident.value } });
        }

        if (url.pathname.startsWith("/api/v1/alerts/")) {
          return route.fulfill({ json: options.alert ?? openCritical });
        }

        if (url.pathname === "/api/v1/integrations/modules/sqlserver") {
          return route.fulfill({ json: moduleCatalog });
        }

        if (url.pathname === "/api/v1/integrations/probes" && request.method() === "POST") {
          const id = `probe-${probeReads.size + 1}`;
          probeReads.set(id, 0);

          return route.fulfill({ status: 202, json: { id } });
        }

        if (url.pathname.startsWith("/api/v1/integrations/probes/")) {
          const id = url.pathname.slice("/api/v1/integrations/probes/".length);
          const reads = (probeReads.get(id) ?? 0) + 1;
          probeReads.set(id, reads);

          return route.fulfill({ json: { ...(reads === 1 ? pendingProbe : succeededProbe), id } });
        }

        if (url.pathname.startsWith("/api/v1/integrations/sqlserver/")) {
          const [id = "", action] = url.pathname.slice("/api/v1/integrations/sqlserver/".length).split("/");

          if (action === "version" && request.method() === "POST") {
            integrations.version = (request.postDataJSON() as { version: string }).version;

            return route.fulfill({ json: { ...prodDetails.integration, version: integrations.version } });
          }

          if (id === prodDetails.integration.id) {
            const version = integrations.version;

            return route.fulfill({
              json: {
                ...prodDetails,
                integration: { ...prodDetails.integration, version },
                package: { ...prodDetails.package, version },
              },
            });
          }

          if (id === reportIntegration.id) {
            return route.fulfill({
              json: {
                ...prodDetails,
                integration: reportIntegration,
                package: { ...prodDetails.package, version: "0.1.0", previousVersion: "0.1.0" },
              },
            });
          }

          return route.fulfill({ status: 404, json: { title: "Not found" } });
        }

        // A follow's address names its kind, its environment (a dash for none), and its name (ADR 0065).
        if (url.pathname.startsWith("/api/v1/account/follows/")) {
          const [kind = "", environment = "", ...name] = url.pathname
            .slice("/api/v1/account/follows/".length)
            .split("/")
            .map(decodeURIComponent);
          const thing = { kind, environment: environment === "-" ? "" : environment, name: name.join("/") } as Follow;
          const at = follows.findIndex(
            (one) => one.kind === thing.kind && one.environment === thing.environment && one.name === thing.name,
          );

          if (request.method() === "PUT" && at < 0) {
            // The server titles an uptime check by its name, and anything else by its name as its page names it.
            const title =
              thing.kind === "check"
                ? (uptimeChecks.find((one) => one.id === thing.name)?.name ?? thing.name)
                : thing.name;
            follows.push({ ...thing, title });
          }

          if (request.method() === "DELETE" && at >= 0) {
            follows.splice(at, 1);
          }

          return route.fulfill({ status: 204 });
        }

        if (url.pathname.startsWith("/api/v1/account/pins/")) {
          const id = decodeURIComponent(url.pathname.slice("/api/v1/account/pins/".length));
          const at = pins.indexOf(id);

          if (request.method() === "PUT" && at < 0) {
            pins.push(id);
          }

          if (request.method() === "DELETE" && at >= 0) {
            pins.splice(at, 1);
          }

          return route.fulfill({ status: 204 });
        }

        // A thing's summary: its health from the name, and every area healthy but Routes for a critical (ADR 0058).
        if (url.pathname.startsWith("/api/v1/things/") && url.pathname.endsWith("/summary")) {
          const kind = url.pathname.split("/")[4] ?? "";
          const name = url.searchParams.get("name") ?? "";
          const critical = name.includes("payments");

          // CustomerSync's failed run lights its Now and its Runs as a warning (ADR 0059).
          if (kind === "job" && name === "job-customersync") {
            return route.fulfill({
              json: {
                kind,
                name,
                environment: "production",
                health: "Warning",
                criticals: 0,
                warnings: 1,
                areas: [
                  { area: "now", health: "Warning", alerts: 1 },
                  { area: "runs", health: "Warning", alerts: 1 },
                ],
              },
            });
          }

          return route.fulfill({
            json: {
              kind,
              name,
              environment: url.searchParams.get("environment"),
              health: critical ? "Critical" : "Ok",
              criticals: critical ? 1 : 0,
              warnings: 0,
              areas: [
                { area: "now", health: critical ? "Critical" : "Ok", alerts: critical ? 1 : 0 },
                ...(critical && kind === "service" ? [{ area: "routes", health: "Critical", alerts: 1 }] : []),
                ...adviceAreaOf(`${kind}:${url.searchParams.get("environment") ?? ""}:${name}`),
              ],
            },
          });
        }

        if (url.pathname.startsWith("/api/v1/sql-servers/") && request.method() === "DELETE") {
          return route.fulfill({ status: 204 });
        }

        if (url.pathname.startsWith("/api/v1/sql-servers/") && request.method() === "PUT") {
          const id = url.pathname.slice("/api/v1/sql-servers/".length);
          const input = request.postDataJSON() as Record<string, unknown>;
          const stored = sqlServers.find((server) => server.id === id) ?? sqlServers[0];

          return route.fulfill({ json: { ...stored, ...input, password: undefined } });
        }

        if (url.pathname.endsWith("/test")) {
          return route.fulfill({ json: { succeeded: true, status: 204, error: null } });
        }

        if (url.pathname.startsWith("/api/v1/notification-channels/") && request.method() === "PUT") {
          const id = url.pathname.slice("/api/v1/notification-channels/".length);
          const at = channelList.findIndex((one) => one.id === id);

          if (at < 0) {
            return route.fulfill({ status: 404, json: { title: "No such channel" } });
          }

          channelList[at] = storedChannel(id, request.postDataJSON() as ChannelInput, channelList[at]);

          return route.fulfill({ json: channelList[at] });
        }

        return route.fulfill({ status: 404, json: { title: "Not found" } });
    }
  });

  return searches;
}

// ---------------------------------------------------------------------------------------------------------------------
// The reads of ADR 0058's Advanced instruments (VEY-186). `answerInstruments` is registered after `answerApi`, so its
// answers win for these addresses and everything else falls through to `answerApi`.
// ---------------------------------------------------------------------------------------------------------------------

// Imported here so the block stays together and the lists at the top are left as they are.
import type {
  LatencyMap,
  RequestPoints,
  RouteFigures,
  RouteRequests,
  RouteRow,
  RouteTable,
  RouteTime,
  WaitedStatements,
  WaitsByHour,
} from "../src/api/client";

/** The start of the instruments' fixed hour: twelve 5-minute steps from 11:00 UTC. */
const instrumentFrom = "2026-11-10T11:00:00Z";
const instrumentHour = Date.parse(instrumentFrom);

/** The starts of the fixed hour's steps. */
const instrumentSteps = Array.from({ length: 12 }, (_, step) =>
  new Date(instrumentHour + step * 300_000).toISOString(),
);

/** A sparkline over the fixed hour, rising in its last quarter. */
function instrumentLine(label: string, base: number): RouteRow["p95"] {
  const points = instrumentSteps.map((at, step) => ({ at, value: step >= 9 ? base * 3 : base }));

  return { label, latest: points.at(-1)?.value ?? null, points };
}

/** A route of `checkout`, as the routes table lists it. */
function instrumentRoute(method: string, route: string, requests: number, p95Ms: number, share: number): RouteRow {
  return {
    method,
    route,
    requests,
    requestsPerMinute: requests / 60,
    errorRatio: route === "/orders" ? 0.02 : 0,
    p50Ms: p95Ms / 3,
    p95Ms,
    p99Ms: p95Ms * 2,
    totalSeconds: share * 1_000,
    shareOfTime: share,
    usualRequestsPerMinute: requests / 70,
    usualP95Ms: p95Ms / 2,
    p95: instrumentLine("p95", p95Ms),
  };
}

/** `POST /orders` of `checkout`, its slowest route. */
const instrumentOrders = instrumentRoute("POST", "/orders", 1_840, 920, 0.61);

/** `checkout`'s routes, slowest first. */
export const instrumentRoutes: RouteTable = {
  range: "custom",
  bucketSeconds: 300,
  sort: "-p95",
  total: 3,
  routes: [
    instrumentOrders,
    instrumentRoute("GET", "/orders/{id}", 5_210, 140, 0.3),
    instrumentRoute("GET", "/health", 720, 4, 0.09),
  ],
  from: instrumentFrom,
  to: "2026-11-10T12:00:00Z",
  pickFrom: instrumentFrom,
  pickTo: "2026-11-10T12:00:00Z",
};

/** `checkout`'s latency heat map: most requests fast, a slow band in the last quarter. */
export const instrumentLatencyMap: LatencyMap = {
  range: "custom",
  bucketSeconds: 300,
  boundsMs: [5, 10, 25, 50, 100, 250, 500, 1_000, 2_500],
  columns: instrumentSteps.map((at, step) => {
    const counts = step >= 9 ? [10, 40, 120, 160, 90, 40, 30, 60, 20, 4] : [12, 48, 150, 180, 70, 14, 4, 1, 0, 0];

    return { at, counts, requests: counts.reduce((sum, count) => sum + count, 0), p95Ms: step >= 9 ? 980 : 180 };
  }),
  requests: 6_870,
  maxCount: 180,
  from: instrumentFrom,
  to: "2026-11-10T12:00:00Z",
};

/** `POST /orders` of `checkout`: its figures and charts. */
export const instrumentRouteFigures: RouteFigures = {
  row: instrumentOrders,
  usualErrorRatio: 0.01,
  latency: [instrumentLine("p50", 300), instrumentLine("p95", 920), instrumentLine("p99", 1_840)],
  requests: [instrumentLine("ok", 30), instrumentLine("4xx", 1), instrumentLine("5xx", 0.5)],
  range: "custom",
  bucketSeconds: 300,
  from: instrumentFrom,
  to: "2026-11-10T12:00:00Z",
};

/** The slowest requests of `POST /orders`, each opening its trace. */
export const instrumentRequests: RouteRequests = {
  read: 1_840,
  maxRead: 20_000,
  order: "slowest",
  requests: [
    {
      traceId: "5b8efff798038103d269b633813fc60c",
      spanId: "eee19b7ec3c1b174",
      start: "2026-11-10T11:52:14Z",
      durationMs: 2_410,
      failed: true,
      statusCode: 500,
      instance: "checkout-1",
      environment: "production",
      spans: 48,
      waitingOn: { kind: "database", target: "SQL-01", service: null, calls: 24, ms: 1_960 },
    },
    {
      traceId: "6c9f00a8a9149214e37ac744924fd71d",
      spanId: "fff2ac8fd4d2c285",
      start: "2026-11-10T11:49:02Z",
      durationMs: 1_120,
      failed: false,
      statusCode: 201,
      instance: "checkout-2",
      environment: "production",
      spans: 22,
      waitingOn: { kind: "service", target: "payments", service: "payments", calls: 1, ms: 800 },
    },
  ],
};

/** The dots of `POST /orders`: the failed and slow ones, and a sample of the rest. */
export const instrumentPoints: RequestPoints = {
  points: instrumentSteps.flatMap((at, step) => [
    {
      traceId: `${step.toString(16).padStart(2, "0")}${"a".repeat(30)}`,
      spanId: `${step.toString(16).padStart(2, "0")}${"b".repeat(14)}`,
      start: at,
      durationMs: step >= 9 ? 1_400 : 220,
      failed: step === 10,
    },
    {
      traceId: `${step.toString(16).padStart(2, "0")}${"c".repeat(30)}`,
      spanId: `${step.toString(16).padStart(2, "0")}${"d".repeat(14)}`,
      start: new Date(Date.parse(at) + 150_000).toISOString(),
      durationMs: 120,
      failed: false,
    },
  ]),
  read: 1_840,
  maxRead: 20_000,
  p95Ms: 920,
  failed: 1,
  slow: 3,
};

/** Where the time of `POST /orders` goes, against the hour before. */
export const instrumentTime: RouteTime = {
  requests: 1_840,
  usualRequests: 1_610,
  maxRequests: 2_000,
  averageMs: 610,
  usualAverageMs: 280,
  parts: [
    {
      kind: "database",
      target: "SQL-01",
      service: null,
      callsPerRequest: 12,
      msPerRequest: 420,
      usualMsPerRequest: 110,
      mostPerRequest: 24,
      nPlusOne: true,
      targets: 1,
    },
    {
      kind: "service",
      target: "payments",
      service: "payments",
      callsPerRequest: 1,
      msPerRequest: 140,
      usualMsPerRequest: 130,
      mostPerRequest: 1,
      nPlusOne: false,
      targets: 1,
    },
    {
      kind: "own",
      target: "checkout",
      service: "checkout",
      callsPerRequest: 0,
      msPerRequest: 50,
      usualMsPerRequest: 40,
      mostPerRequest: 0,
      nPlusOne: false,
      targets: 1,
    },
  ],
};

/** A week of hours of SQL-01's waits: locks every weekday morning, reads all day. */
export const instrumentWaits: WaitsByHour = (() => {
  const start = Date.parse("2026-11-03T12:00:00Z");
  const starts = Array.from({ length: 168 }, (_, hour) => new Date(start + hour * 3_600_000).toISOString());
  const cells = (busy: (hour: number) => number) => starts.map((_, hour) => busy(hour));
  const locks = cells((hour) => ((hour + 12) % 24 >= 8 && (hour + 12) % 24 < 11 ? 1_200 : 30));
  const reads = cells((hour) => 300 + (hour % 24) * 5);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

  return {
    range: "7d",
    bucketSeconds: 3_600,
    group: "type",
    starts,
    // The server sends the most waited first.
    rows: [
      {
        key: "PAGEIOLATCH_SH",
        category: "Buffer IO",
        simple: "waits for a data page to be read from disk",
        types: ["PAGEIOLATCH_SH"],
        seconds: sum(reads),
        averageSeconds: sum(reads) / 168,
        cells: reads,
        system: false,
      },
      {
        key: "LCK_M_U",
        category: "Lock",
        simple: "waits for a lock another session holds",
        types: ["LCK_M_U"],
        seconds: sum(locks),
        averageSeconds: sum(locks) / 168,
        cells: locks,
        system: false,
      },
    ],
    total: 2,
    maxSeconds: 1_200,
    from: new Date(start).toISOString(),
    to: "2026-11-10T12:00:00Z",
  };
})();

/** The statements that waited in a pick of SQL-01's waits. */
export const instrumentWaited: WaitedStatements = {
  from: "2026-11-10T08:00:00Z",
  to: "2026-11-10T09:00:00Z",
  types: ["LCK_M_U"],
  read: 3_120,
  maxRead: 100_000,
  sort: "-waited",
  statements: [
    {
      queryHash: "0xA1B2C3D4",
      database: "Shop",
      name: "Update of Orders by Id",
      text: "UPDATE dbo.Orders SET Status = @status WHERE Id = @id",
      waitedSeconds: 840,
      samples: 28,
      sessions: 6,
      runs: 4_200,
      averageWaitMs: 200,
      longestWaitMs: 31_000,
      waitTypes: ["LCK_M_U"],
      plans: ["0xP1"],
      blockedBy: {
        sessionId: 73,
        program: "Nightly import",
        host: "etl-01",
        queryHash: "0xE5F6",
        name: "Update of Orders",
        text: "UPDATE dbo.Orders SET Archived = 1 WHERE Created < @before",
        samples: 22,
      },
      findings: [],
      advice: [],
      command: "",
      program: "",
    },
  ],
};

/**
 * Answers the reads of ADR 0058's Advanced instruments with the fixtures above, for any service, route, or server.
 * Call it after `answerApi`; other addresses fall through to it.
 *
 * @param page - The page whose requests to answer.
 */
export async function answerInstruments(page: Page): Promise<void> {
  await page.route("**/api/v1/**", async (route) => {
    const { pathname } = new URL(route.request().url());

    if (/^\/api\/v1\/metrics\/services\/[^/]+\/latency-map$/.test(pathname)) {
      return route.fulfill({ json: instrumentLatencyMap });
    }

    if (/^\/api\/v1\/metrics\/services\/[^/]+\/routes$/.test(pathname)) {
      return route.fulfill({ json: instrumentRoutes });
    }

    if (/^\/api\/v1\/metrics\/services\/[^/]+\/route$/.test(pathname)) {
      return route.fulfill({ json: instrumentRouteFigures });
    }

    switch (pathname) {
      case "/api/v1/traces/requests":
        return route.fulfill({ json: instrumentRequests });
      case "/api/v1/traces/requests/points":
        return route.fulfill({ json: instrumentPoints });
      case "/api/v1/traces/requests/time":
        return route.fulfill({ json: instrumentTime });
    }

    if (/^\/api\/v1\/metrics\/databases\/[^/]+\/[^/]+\/waits$/.test(pathname)) {
      return route.fulfill({ json: instrumentWaits });
    }

    if (/^\/api\/v1\/metrics\/databases\/[^/]+\/[^/]+\/waits\/statements$/.test(pathname)) {
      return route.fulfill({ json: instrumentWaited });
    }

    return route.fallback();
  });
}

/** The refusal of a comparison over more than two hours (ADR 0060), as the server answers it. */
const refusedQuery = {
  status: 422,
  json: {
    title: "This query would check 1,440,000 records one by one; the most is 150,000.",
    status: 422,
    hints: ["Narrow the range to the last 2 hours.", "Ask an Admin to index the property Elapsed on Settings → Logs."],
    checkedRecords: 1_440_000,
    limit: 150_000,
    rangeSeconds: 7200,
  },
};

/**
 * Whether a read of logs is one the server refuses: a comparison on Elapsed over more than two hours.
 *
 * @param url - The read's address.
 * @returns True when it is refused.
 */
function refusedRead(url: URL): boolean {
  const from = Date.parse(url.searchParams.get("from") ?? "");
  const to = Date.parse(url.searchParams.get("to") ?? "");

  return (url.searchParams.get("q") ?? "").startsWith("Elapsed>") && !(to - from <= 7_200_000);
}

/** How far the checkout trace moves so that the deadlock victim's line falls 50 ms before its end (ADR 0062). */
const deadlockShift = Date.parse(deadlockLine.timestamp) - 1_790 - Date.parse(checkoutErrors.summary.start);

/** A moment of the checkout trace, moved to the deadlock victim's request. */
function aroundDeadlock(at: string): string {
  return new Date(Date.parse(at) + deadlockShift).toISOString();
}

/** A moment a number of milliseconds into the deadlock victim's request. */
function intoDeadlockRequest(milliseconds: number): string {
  return aroundDeadlock(new Date(Date.parse(checkoutErrors.summary.start) + milliseconds).toISOString());
}

/** The checkout trace moved to the deadlock victim's request. */
function shiftTrace(trace: Trace): Trace {
  return {
    ...trace,
    summary: { ...trace.summary, start: aroundDeadlock(trace.summary.start) },
    spans: trace.spans.map((span) => ({ ...span, start: aroundDeadlock(span.start) })),
  };
}

/** The limits of a SQL Server's rules as an installation has them by default (ADR 0070). */
/** One rule's levels, as an installation has them by default. */
function limit(
  rule: string,
  warning: number,
  critical: number,
  lowerIsWorse = false,
  advice: number | null = null,
): AlertLimit {
  return { rule, advice, warning, critical, windowMinutes: 15, lowerIsWorse, enabled: true, ignored: false };
}

/** The levels of the rules that watch a thing, by its kind, as the server answers them (ADR 0070). */
function assistantLimitsOf(thing: string): AlertLimit[] {
  switch (thing.split(":")[0]) {
    case "service":
      return [limit("error-rate", 0.01, 0.05), limit("latency-p95", 1, 3)];
    case "host":
      return [limit("disk-space", 0.9, 0.95), limit("disk-filling", 3, 1, true, 14)];
    default:
      return [
        limit("db-cpu", 0.8, 0.95),
        limit("db-blocking", 5, 20),
        limit("db-backup-age", 26 * 3600, 50 * 3600),
        limit("db-volume-space", 0.85, 0.95),
      ];
  }
}

/** What belongs with sql-prod-01, as the server sends it to an Admin (ADR 0070). */
const assistantRelated: AssistantRelated = {
  related: [
    {
      label: "checkout-api",
      href: "/services/checkout-api",
      why: "Calls it, 12 a second",
      count: null,
      needs: null,
    },
    {
      label: "Advice",
      href: "/advice?thing=database%3A%3Amicrosoft.sql_server%20sql-prod-01",
      why: "3 suggestions to make it run better",
      count: 3,
      needs: null,
    },
    {
      label: "Alert levels",
      href: "/settings?section=Rules",
      why: "The limits this page's figures are read against",
      count: null,
      needs: "Admin",
    },
  ],
  fixes: [],
};

/**
 * The shop with what changed in it (ADR 0074): inventory-api first seen an hour before the window's end, legacy-api
 * quiet for three hours, and search-api, first seen once the map was fixed.
 *
 * @param catalog - The catalog as saved, for whether the map is fixed.
 * @returns The map as the server reads it, before the catalog is applied.
 */
function changedShop(catalog: TopologyCatalog): Topology {
  const at = (hours: number) => new Date(Date.parse(shopSeen.to) - hours * 3_600_000).toISOString();
  const base = shopSeen.nodes.find((node) => node.name === "orders-api") as Topology["nodes"][number];
  const block = (name: string, more: Partial<Topology["nodes"][number]>) => ({
    ...base,
    id: `service:production:${name}`,
    name,
    href: `/services/${name}`,
    alerts: 0,
    state: "ok" as const,
    ...more,
  });
  const fixed = catalog.layout === "fixed" || catalog.layout === "fixed-new";

  return {
    ...shopSeen,
    nodes: [
      ...shopSeen.nodes.map((node) => ({ ...node, firstSeen: at(24 * 30) })),
      block("inventory-api", { firstSeen: at(1), callsPerSecond: 4, errorRatio: 0, p95Ms: 60 }),
      block("legacy-api", {
        firstSeen: at(24 * 10),
        lastSeen: at(4),
        quiet: true,
        state: "quiet",
        callsPerSecond: null,
        errorRatio: null,
        p95Ms: null,
      }),
      ...(fixed ? [block("search-api", { firstSeen: at(0.5), callsPerSecond: 2, errorRatio: 0, p95Ms: 30 })] : []),
    ],
  };
}
