import type { Page, Request } from "@playwright/test";

import { historyItems, historySummary } from "../src/alerts/testAlertHistory";
import {
  integrityRule,
  openDiskFilling,
  openWarning,
  openWarningContext,
  resolvedLatency,
} from "../src/alerts/testAlerts";
import type { LookId } from "../src/api/looks";
import type {
  AuditPage,
  BrowserApp,
  WebVitals,
  HostPrograms,
  NPlusOneFindings,
  AlertDetails,
  AlertIgnore,
  AlertIgnoreRequest,
  HomeSnapshot,
  IngestionKey,
  CodeSource,
  CodeView,
  LogEntry,
  RouteCalls,
  LogSummary,
  OverviewTile,
  SavedView,
  Team,
  TeamRequest,
  TopologyCatalog,
} from "../src/api/types";
import { busyFlow } from "../src/dataflow/testDataFlow";
import { environmentChoicesOf, stormSnapshot } from "../src/home/testSnapshots";
import { applyCatalog } from "../src/topology/topologyCatalog";
import { focusOf, shopCatalog, shopSeen } from "../src/topology/testTopology";
import { cityOf } from "../src/city/testCity";
import type { CityGroup } from "../src/api/types";
import { incidentContext, incidentDetails, openIncident, resolvedIncident } from "../src/incidents/testIncidents";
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
import { overview as overviewAnswer, overviewLayout } from "../src/overview/testOverview";
import { cartIssue, pspIssue, pspIssueDetails } from "../src/issues/testIssues";
import { databasesList, hostsList, servicesList } from "../src/resources/testResources";
import { builtInAgent, postgresServers, sqlServers } from "../src/settings/testMonitoring";
import { listingOf, settingsHistory, settingsPage } from "../src/settings/testSettings";
import {
  checkoutErrors,
  checkoutTrace,
  checkoutWithRepeat,
  customerRuns,
  durations,
  pspLog,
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
const queryFields = new Set(["service", "env", "environment", "host", "level", "trace", "span", "stack"]);

/** The levels the query language knows. */
const queryLevels = new Set(["trace", "debug", "info", "warning", "error", "fatal"]);

/**
 * Parses a log query as the server does, for the chips (`GET /api/v1/logs/parse`): a small stand-in that knows
 * the terms the tests write, with the place of each, and refuses an unknown level with its position.
 */
function parseQuery(query: string): { status: number; json: unknown } {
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
    default:
      return databaseMetrics;
  }
}

/** A list's page cut to the `limit` the screen asked for, as the server cuts it, so a tile shows what fits it. */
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
 * @param options.alert - The alert every `/api/v1/alerts/{id}` answers with; the open warning of VEY-18 when left out.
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
    as?: "limited" | "hidden" | "settings-viewer";
    /** The builds the server answers, one a read and then the last for good, for the notice of a newer one (VEY-82). */
    builds?: { version: string; build: string }[];
  } = {},
): Promise<Request[]> {
  const searches: Request[] = [];
  const issue = { value: pspIssue };
  const builds = [...(options.builds ?? [{ version: "0.4.1", build: "aaaaaaaaaaaa" }])];
  // The open incident, which acknowledging changes for the rest of the test, as the server would.
  const incident = { value: openIncident };
  const look = { chosen: (options.look ?? null) as string | null, default: "console", mayChoose: true };
  // Hide empty panels or show them all, as the test changes it (ADR 0054).
  const panels = { showEmpty: options.showEmptyPanels ?? false };
  // The integrations as the test changes them (ADR 0028): each probe answers pending on its first read and succeeds on
  // the next, a server the wizard saves receives once the wizard asks again, and Update or Roll back sets a version.
  const probeReads = new Map<string, number>();
  const integrations = { added: null as { id: string; name: string } | null, version: "0.2.0" };
  // The ignores the test makes (ADR 0031): the home leaves out the alerts they cover, as the rule run would end them.
  const ignores: AlertIgnore[] = [];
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
          ? route.fulfill({ json: { ...me, look, showEmptyPanels: panels.showEmpty } })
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
              items: [{ kind: "service", name: "payments-gateway", health: "Warning", detail: "4.1% errors" }],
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
        return route.fulfill({ json: overviewAnswer });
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
      case "/api/v1/topology": {
        // The shop of the approved map (VEY-125) with the catalog as saved; a focus answers the block's two hops each
        // way, as the server does.
        const focus = url.searchParams.get("focus");
        const map = applyCatalog(shopSeen, topologyCatalog);

        return route.fulfill({ json: focus ? focusOf(map, focus) : map });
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
      case "/api/v1/account/look":
        look.chosen = (request.postDataJSON() as { look: string | null }).look;

        return route.fulfill({ status: 204 });
      case "/api/v1/session/antiforgery":
        return route.fulfill({ json: { token: "e2e" } });
      case "/api/v1/logs/summary":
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
      case "/api/v1/browser-apps":
        return route.fulfill({ json: browserApps });
      case "/api/v1/logs/parse":
        return route.fulfill(parseQuery(url.searchParams.get("q") ?? ""));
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

        if (url.searchParams.get("traceId") === checkoutTrace.traceId) {
          // The server keeps the chosen span's records when asked by spanId (VEY-67).
          const spanId = url.searchParams.get("spanId");
          const items = spanId === null || spanId === pspLog.spanId ? [pspLog] : [];

          return route.fulfill({ json: { items, nextCursor: null } });
        }

        // The failing records' trace, for the inspector's Related tab (VEY-115): two of the listed records and one
        // the list does not hold, with a message long enough to be clamped.
        if (url.searchParams.get("traceId") === failingTrace) {
          return route.fulfill({ json: { items: [records[0], records[3], ledgerLog], nextCursor: null } });
        }

        const start = url.searchParams.get("cursor") === "page-2" ? 100 : 0;
        const page = records.slice(start, start + 100);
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
      case `/api/v1/traces/${checkoutTrace.traceId}`:
        // The checkout carries an N+1 (VEY-99).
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
        return route.fulfill({ json: { emailServer, channels } });
      case "/api/v1/settings":
        return route.fulfill({ json: settingsPage });
      case "/api/v1/settings/listing":
        return route.fulfill({
          json: listingOf(settingsPage, {
            search: url.searchParams.get("search") ?? "",
            section: url.searchParams.get("section") ?? "Data",
            view: url.searchParams.get("view") === "advanced" ? "advanced" : "simple",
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
      case "/api/v1/alerts/catalog":
        return route.fulfill({ json: [integrityRule] });
      case "/api/v1/alerts":
        return route.fulfill({ json: { items: historyItems, next: null } });
      case "/api/v1/alerts/summary":
        return route.fulfill({ json: historySummary });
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
          return route.fulfill({ json: { ...hostMetrics, programs: hostPrograms } });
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

        if (url.pathname.startsWith("/api/v1/metrics/services/")) {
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
          const items = [incident.value, resolvedIncident].filter((one) => state === "all" || one.state === state);

          return route.fulfill({ json: { items, next: null } });
        }

        if (url.pathname.endsWith("/acknowledge")) {
          const acknowledged = request.method() === "POST";
          incident.value = {
            ...incident.value,
            state: acknowledged ? "acknowledged" : "open",
            acknowledgedAt: acknowledged ? new Date().toISOString() : null,
            acknowledgedBy: acknowledged ? "Lena Admin" : null,
          };

          return route.fulfill({ json: incident.value });
        }

        if (url.pathname.startsWith("/api/v1/alerts/ignores/") && request.method() === "DELETE") {
          const at = ignores.findIndex((one) => url.pathname.endsWith(`/${one.id}`));

          if (at < 0) {
            return route.fulfill({ status: 404, json: { title: "No such ignore" } });
          }

          ignores.splice(at, 1);

          return route.fulfill({ status: 204, body: "" });
        }

        if (url.pathname.startsWith("/api/v1/alerts/") && url.pathname.endsWith("/context")) {
          return route.fulfill({ json: openWarningContext });
        }

        if (url.pathname.endsWith("/context")) {
          return route.fulfill({ json: incidentContext });
        }

        if (url.pathname.startsWith("/api/v1/incidents/")) {
          return route.fulfill({ json: { ...incidentDetails, incident: incident.value } });
        }

        if (url.pathname.startsWith("/api/v1/alerts/")) {
          return route.fulfill({ json: options.alert ?? openWarning });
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

        return route.fulfill({ status: 404, json: { title: "Not found" } });
    }
  });

  return searches;
}
