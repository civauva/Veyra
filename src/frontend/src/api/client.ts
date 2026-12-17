import type {
  AgentActivityTotals,
  AgentCall,
  AgentCallPage,
  AgentKey,
  AgentKeyCreated,
  AgentKeyInput,
  AlertLimit,
  AssistantRelated,
  AdviceList,
  FrontEnd,
  Headline,
  AdviceQuery,
  ExploreCount,
  ExploreParse,
  ThingCounts,
  ThingListItem,
  ThingSummary,
  ThingState,
  AuditCheck,
  AuditPage,
  AuditRecord,
  City,
  DataFlow,
  Topology,
  TopologyFlow,
  TopologyCatalog,
  TopologyMapAdded,
  TopologyMapAddition,
  TopologyMapDocument,
  TopologyMapSummary,
  TopologyMapView,
  Tuning,
  WebVitals,
  SingleSignOnOffer,
  SingleSignOnTest,
  BrowserApp,
  BrowserAppInput,
  BrowserAppKey,
  CatchRuleInput,
  CatchRules,
  CatchRule,
  ClickActions,
  CreatedCatchRule,
  RouteCalls,
  NPlusOneFindings,
  IssueDetails,
  IssueItem,
  IssueState,
  CodeSource,
  CodeSourceInput,
  LogIndexedProperties,
  LogIndexedProperty,
  LogPropertyKind,
  LogKeeping,
  LogDropRuleInput,
  LogKeepRuleInput,
  Severity,
  CodeView,
  About,
  Release,
  SettingChangeInput,
  SettingsFile,
  SettingsHistory,
  SettingsListing,
  SettingsListingChoices,
  SettingsPage,
  SettingsReview,
  Account,
  EnvironmentChoices,
  AddedAgent,
  AgentsSummary,
  Agent,
  AgentCode,
  AgentHostInput,
  AlertContext,
  AlertDetails,
  AlertRule,
  BlockKind,
  AlertIgnore,
  AlertIgnoreRequest,
  AlertAreaState,
  AlertList,
  CatalogRule,
  DatabaseBlocking,
  DatabaseLive,
  SqlServerWatch,
  DatabaseQueries,
  DatabaseQuery,
  DigestPreview,
  LiveFilterValues,
  QuerySort,
  StorageView,
  IndexAdvice,
  ServerView,
  AgentJobsView,
  ServerEvent,
  AvailabilityView,
  ConfigurationView,
  PermissionsView,
  AlertQuery,
  AlertSummary,
  ChannelInput,
  ChannelList,
  DatabaseMetrics,
  CreatedIngestionKey,
  DisplayName,
  DisplayNameKind,
  DisplayNameList,
  Follow,
  FollowedThing,
  HostMetrics,
  HomeSnapshot,
  IngestionKey,
  LogsPage,
  LineInsight,
  LogQueryParse,
  LogSuggestions,
  LogSummary,
  LogRule,
  LogRuleComparison,
  LogRuleInput,
  LogRuleList,
  LogWindows,
  LogGroups,
  LogEventTypes,
  SavedView,
  IncidentContext,
  IncidentDetails,
  IncidentItem,
  IncidentSummary,
  IncidentPage,
  IntegrationDetails,
  IntegrationItem,
  IntegrationList,
  IntegrationModuleInfo,
  Probe,
  ProbeInput,
  IncidentState,
  JobDetails,
  JobList,
  JobQuery,
  ServerBackups,
  ServerOverview,
  SavedViewInput,
  MetricChart,
  MetricNameInfo,
  MetricRange,
  MetricsOverview,
  MetricsOverviewChoices,
  MyNotifications,
  NewUser,
  NotificationChannel,
  PasswordStep,
  PostgresServer,
  PostgresServerInput,
  SecondFactorPolicy,
  SecondFactorSetup,
  SendResult,
  SqlServer,
  SqlServerInput,
  ServiceMetrics,
  Session,
  SignInNext,
  Team,
  TeamRequest,
  UserAccess,
  UserChanges,
  UserDetail,
  UserList,
  UserListChoices,
  UserSummary,
  Trace,
  SpanRuns,
  DatabaseServerRow,
  DatabasesHeader,
  HostRow,
  HostsHeader,
  Overview,
  OverviewLayout,
  OverviewTile,
  OverviewTileId,
  ResourcePage,
  ResourceQuery,
  SearchResults,
  ServiceRow,
  ServicesHeader,
  TraceDurations,
  TraceService,
  TracesPage,
  TracesSummary,
  CheckInput,
  CheckOutage,
  CheckResultPage,
  UptimeCheck,
  UptimeCheckDetail,
  UptimeCheckList,
  UptimeQuery,
} from "./types";
import type { LookId } from "./looks";
import { displayZone } from "../time/zone";

/**
 * A request the Veyra API refused, with the title of its problem details (RFC 9457) as the message.
 */
export class ApiError extends Error {
  /**
   * @param status - The HTTP status code.
   * @param message - A message that can be shown to the person.
   * @param body - The parsed JSON body of the answer, for answers that carry more than a title, such as a refused
   *   save of settings with its review.
   */
  constructor(
    public readonly status: number,
    message: string,
    public readonly body: unknown = undefined,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The header that carries the antiforgery token on requests that change state (ADR 0008). */
const antiforgeryHeader = "X-Veyra-Antiforgery";

/**
 * The antiforgery token of the current session. It lives only in memory: after a reload it is fetched again, and a
 * script injected into the page cannot read it from storage.
 */
let antiforgeryToken: string | null = null;

/**
 * The token being fetched, which a write waits for. Reads never wait: the app starts as soon as the session is known,
 * and the token arrives beside its first reads (VEY-119).
 */
let antiforgeryPending: Promise<void> | null = null;

/** Forgets the token, so tests start from a clean state. */
export function resetAntiforgeryForTests(): void {
  antiforgeryToken = null;
  antiforgeryPending = null;
}

interface RequestOptions {
  /** The HTTP method; GET when left out. */
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** A value to send as JSON. */
  body?: unknown;
  /** Cancels the request, for example when the person changes a filter before the answer arrives. */
  signal?: AbortSignal;
}

/**
 * Calls the Veyra API on the same origin, with the session cookie and, for writes, the antiforgery token.
 *
 * @param path - The path, for example `/api/v1/logs?limit=100`.
 * @param options - Method, body, and cancellation.
 * @returns The parsed JSON, or `undefined` for answers without a body.
 * @throws {@link ApiError} when the API answers with an error status.
 */
async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers = new Headers({ Accept: "application/json" });

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (method !== "GET" && antiforgeryPending) {
    // A write right after the page opened waits for the token; a failed fetch leaves the write without it, and the
    // server's refusal says so.
    await antiforgeryPending.catch(() => undefined);
  }

  if (method !== "GET" && antiforgeryToken) {
    headers.set(antiforgeryHeader, antiforgeryToken);
  }

  const response = await fetch(path, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    credentials: "same-origin",
    signal: options.signal,
  });

  if (!response.ok) {
    const { title, body } = await problemOf(response);

    throw new ApiError(response.status, title, body);
  }

  const text = await response.text();

  return (text ? JSON.parse(text) : undefined) as T;
}

/** Reads an error answer: the title of its problem details, with a fallback, and its body when it is JSON. */
async function problemOf(response: Response): Promise<{ title: string; body: unknown }> {
  const fallback = `Veyra answered with status ${response.status}.`;

  try {
    const body = (await response.json()) as { title?: unknown } | null;
    const title = typeof body?.title === "string" && body.title.length > 0 ? body.title : fallback;

    return { title, body };
  } catch {
    // Not JSON: only the generic message.
    return { title: fallback, body: undefined };
  }
}

/** Fetches a fresh antiforgery token. Needed after every sign-in, because the token is bound to the session. */
async function refreshAntiforgery(): Promise<void> {
  const { token } = await request<{ token: string }>("/api/v1/session/antiforgery");

  antiforgeryToken = token;
}

/**
 * Starts fetching the token without waiting for it: writes wait for it, reads do not (VEY-119).
 */
function prepareAntiforgery(): void {
  const pending = refreshAntiforgery();

  antiforgeryPending = pending;
  void pending
    .catch(() => undefined)
    .finally(() => {
      if (antiforgeryPending === pending) {
        antiforgeryPending = null;
      }
    });
}

/**
 * The query parameters that name a metrics range (ADR 0022): `range` for a preset ending now, or `from` and `to`
 * for a window of the person's own.
 *
 * @param range - The range, a preset or `from~to`.
 * @returns `{ range }`, or `{ from, to }`.
 */
export function rangeParams(range: MetricRange): Record<string, string> {
  const split = range.indexOf("~");

  if (split < 0) {
    return { range };
  }

  return { from: range.slice(0, split), to: range.slice(split + 1) };
}

/**
 * The address of one of a database server's endpoints, with its query. Values left empty are left out, so the server
 * applies its defaults.
 *
 * @param engine - As `db.system.name` spells it.
 * @param server - The server.
 * @param path - The endpoint after the server, such as `/queries`, or empty for the screen itself.
 * @param query - The query parameters.
 * @returns The address.
 */
function databasePath(engine: string, server: string, path: string, query: Record<string, string | undefined>): string {
  const params = new URLSearchParams();

  for (const [name, value] of Object.entries(query)) {
    if (value) {
      params.set(name, value);
    }
  }

  const search = params.toString();

  return `/api/v1/metrics/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}${path}${
    search ? `?${search}` : ""
  }`;
}

/**
 * The path segment that stands for no environment in a follow's address (ADR 0065): a host, database server, or
 * container that names none has an empty environment, and an empty segment would not be a path at all.
 */
export const noEnvironmentSegment = "-";

/**
 * The address of one follow (ADR 0065), `/api/v1/account/follows/{kind}/{environment}/{name}`, each part escaped.
 *
 * @param thing - The thing.
 * @returns For example `/api/v1/account/follows/database/-/microsoft.sql_server%20sql-01`.
 */
export function followPath(thing: Follow): string {
  const environment = thing.environment === "" ? noEnvironmentSegment : thing.environment;

  return `/api/v1/account/follows/${thing.kind}/${encodeURIComponent(environment)}/${encodeURIComponent(thing.name)}`;
}

/**
 * The Simple view as a query parameter (VEY-67): sent only when on, since the server then keeps to the rows the Simple
 * view shows.
 */
function simpleParam(simple: boolean): Record<string, string | undefined> {
  return { simple: simple ? "true" : undefined };
}

/** The System choice as a query parameter (VEY-66): sent only when on, since the server leaves its own rows out. */
function systemParam(system: boolean): Record<string, string | undefined> {
  return { system: system ? "true" : undefined };
}

/** The Veyra REST API, as documented in docs/api/rest.md. */
/** The query string of a resource list: the window, the environment, the filters, and the page. */
function resourceParams(query: ResourceQuery): string {
  const params = new URLSearchParams({ from: query.from, to: query.to });

  if (query.environment) {
    params.set("environment", query.environment);
  }

  for (const [key, value] of Object.entries(query.filters)) {
    if (value) {
      params.set(key, value);
    }
  }

  if (query.cursor) {
    params.set("cursor", query.cursor);
  }

  return params.toString();
}

export const api = {
  /** Whether first-run setup is still needed. */
  setupStatus: () => request<{ required: boolean }>("/api/v1/setup"),

  /** Creates the first administrator with the token from the setup link. */
  completeSetup: (setup: { token: string; email: string; displayName: string; password: string }) =>
    request<undefined>("/api/v1/setup", { method: "POST", body: setup }),

  /**
   * The password step of signing in. An account with a second factor, or one that must set one up, answers with the
   * next step instead of a session (ADR 0011).
   */
  async signIn(email: string, password: string): Promise<PasswordStep> {
    const answer = await request<Session | { next: SignInNext }>("/api/v1/session", {
      method: "POST",
      body: { email, password },
    });

    if ("next" in answer) {
      return { next: answer.next };
    }

    await refreshAntiforgery();

    return { session: answer };
  },

  /** The code step of signing in: a code from the app, or a recovery code. */
  async signInWithCode(code: string): Promise<Session> {
    const session = await request<Session>("/api/v1/session/second-factor", { method: "POST", body: { code } });
    await refreshAntiforgery();

    return session;
  },

  /** Starts setting up a second factor that an Admin requires, right after the password step. */
  startRequiredSetup: () => request<SecondFactorSetup>("/api/v1/session/second-factor/setup", { method: "POST" }),

  /** Confirms the required second factor and starts the session. */
  async confirmRequiredSetup(code: string): Promise<{ session: Session; recoveryCodes: string[] }> {
    const answer = await request<{ session: Session; recoveryCodes: string[] }>(
      "/api/v1/session/second-factor/setup/confirm",
      { method: "POST", body: { code } },
    );
    await refreshAntiforgery();

    return answer;
  },

  /** The signed-in user, or `null` when nobody is signed in. */
  async currentSession(): Promise<Session | null> {
    try {
      const session = await request<Session>("/api/v1/session");
      prepareAntiforgery();

      return session;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return null;
      }

      throw error;
    }
  },

  /**
   * Starts a read-only preview of Veyra as another person (ADR 0047); Admins only. Answers the session of the person
   * previewed, with `previewBy` naming the Admin. Every later request answers with that person's access.
   */
  startViewAs: (userId: string) =>
    request<Session>(`/api/v1/session/view-as/${encodeURIComponent(userId)}`, { method: "POST" }),

  /** Ends the preview, so requests answer as the Admin again. */
  endViewAs: () => request<undefined>("/api/v1/session/view-as", { method: "DELETE" }),

  /** Signs out and forgets the antiforgery token. */
  async signOut(): Promise<void> {
    await request<undefined>("/api/v1/session", { method: "DELETE" });
    antiforgeryToken = null;
    antiforgeryPending = null;
  },

  /** One page of log records. */
  searchLogs: (params: URLSearchParams, signal?: AbortSignal) =>
    request<LogsPage>(`/api/v1/logs?${params.toString()}`, { signal }),

  /** What Veyra knows about an opened line: what its error means, and how often lines like it came (ADR 0062). */
  logLine: (at: string, id: number, signal?: AbortSignal) =>
    request<LineInsight>(`/api/v1/logs/line?${new URLSearchParams({ at, id: String(id) }).toString()}`, { signal }),

  /** The terms of a log query as the server parses them, with where each one sits in the text (ADR 0024). */
  parseLogQuery: (query: string, signal?: AbortSignal) =>
    request<LogQueryParse>(`/api/v1/logs/parse?${new URLSearchParams({ q: query }).toString()}`, { signal }),

  /** Explore's query parsed once for every signal, with what each cannot use and why (ADR 0058). */
  parseExplore: (query: string, signal?: AbortSignal) =>
    request<ExploreParse>(`/api/v1/explore/parse?${new URLSearchParams({ q: query }).toString()}`, { signal }),

  /**
   * Names of log properties, or one property's recent values, that the query bar may complete (ADR 0060). They come
   * from the property catalog, kept to the person's scope; `property` asks for its values.
   */
  logSuggestions: (params: URLSearchParams, signal?: AbortSignal) =>
    request<LogSuggestions>(`/api/v1/logs/suggestions?${params.toString()}`, { signal }),

  /** The lines a query finds counted by the fields of its stage, with a chart (ADR 0060 section 8). */
  logGroups: (params: URLSearchParams, signal?: AbortSignal) =>
    request<LogGroups>(`/api/v1/logs/groups?${params.toString()}`, { signal }),

  /** Settings → Logs: the drop and keep rules (ADR 0060, section 7). Admins only. */
  logKeeping: (signal?: AbortSignal) => request<LogKeeping>("/api/v1/log-keeping", { signal }),

  /** Replaces the drop rules, in order; ingestion applies them at once. */
  saveLogDropRules: (rules: LogDropRuleInput[]) =>
    request<LogKeeping>("/api/v1/log-keeping/drop", { method: "PUT", body: rules }),

  /** Replaces the keep rules, in order; they apply from the next retention run. */
  saveLogKeepRules: (rules: LogKeepRuleInput[]) =>
    request<LogKeeping>("/api/v1/log-keeping/keep", { method: "PUT", body: rules }),

  /** The event types a query's lines fall into, with their counts and trends (ADR 0060 section 6); Advanced only. */
  logEventTypes: (params: URLSearchParams, signal?: AbortSignal) =>
    request<LogEventTypes>(`/api/v1/logs/event-types?${params.toString()}`, { signal }),

  /** How many records match, for Explore's Logs tab: the total of the histogram (ADR 0058). */
  countLogs: (params: URLSearchParams, signal?: AbortSignal) =>
    request<ExploreCount>(`/api/v1/logs/count?${params.toString()}`, { signal }),

  /** How many traces match, for Explore's Traces tab: the figures' count, within its bound (ADR 0058). */
  countTraces: (params: URLSearchParams, signal?: AbortSignal) =>
    request<ExploreCount>(`/api/v1/traces/count?${params.toString()}`, { signal }),

  /**
   * The address that exports every record the filters match, not only the loaded page (ADR 0024). The browser follows
   * it as a download, so the server streams the file and nothing is held in memory here.
   */
  logExportUrl: (params: URLSearchParams, format: "ndjson" | "csv") => {
    const query = new URLSearchParams(params);
    query.delete("limit");
    query.delete("cursor");
    query.set("format", format);

    return `/api/v1/logs/export?${query.toString()}`;
  },

  /** A page of the audit trail, filtered on the server, newest first (VEY-100, ADR 0041). Every read is recorded. */
  auditRecords: (params: URLSearchParams, signal?: AbortSignal) =>
    request<AuditPage>(`/api/v1/audit?${params.toString()}`, { signal }),

  /** One audit record whole, with every attribute and its hashes. */
  auditRecord: (sequence: number, signal?: AbortSignal) =>
    request<AuditRecord>(`/api/v1/audit/${sequence}`, { signal }),

  /** The address that exports the audit records a filter matches as CSV; the browser follows it as a download. */
  auditExportUrl: (params: URLSearchParams) => {
    const query = new URLSearchParams(params);
    query.delete("before");
    query.delete("limit");

    return `/api/v1/audit/export?${query.toString()}`;
  },

  /** Checks the whole audit chain now; Admins only. */
  checkAudit: () => request<AuditCheck>("/api/v1/audit/check", { method: "POST" }),

  /** The saved views of a screen: the person's own and those others shared (ADR 0024). */
  savedViews: (screen: string, signal?: AbortSignal) =>
    request<{ items: SavedView[] }>(`/api/v1/views?${new URLSearchParams({ screen }).toString()}`, { signal }).then(
      (answer) => answer.items,
    ),

  /** Saves a new view. */
  createView: (view: SavedViewInput) => request<SavedView>("/api/v1/views", { method: "POST", body: view }),

  /** Changes a view of one's own. */
  updateView: (id: string, view: SavedViewInput) =>
    request<SavedView>(`/api/v1/views/${encodeURIComponent(id)}`, { method: "PUT", body: view }),

  /** Deletes a view of one's own. */
  deleteView: (id: string) => request<undefined>(`/api/v1/views/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** Counts per time bucket and per service, for the histogram and the service filter. */
  summarizeLogs: (params: URLSearchParams, signal?: AbortSignal) =>
    request<LogSummary>(`/api/v1/logs/summary?${params.toString()}`, { signal }),

  /** One page of the trace list, newest first (ADR 0014). */
  listTraces: (params: URLSearchParams, signal?: AbortSignal) =>
    request<TracesPage>(`/api/v1/traces?${params.toString()}`, { signal }),

  /** The durations of the newest traces of the window, for the list's chart. */
  traceDurations: (params: URLSearchParams, signal?: AbortSignal) =>
    request<TraceDurations>(`/api/v1/traces/durations?${params.toString()}`, { signal }),

  /**
   * The services that received requests in the window, with their p95 and failed traces: most traces first, or with
   * `order=slowest` the slowest p95 first (ADR 0029).
   */
  traceServices: (params: URLSearchParams, signal?: AbortSignal) =>
    request<TraceService[]>(`/api/v1/traces/services?${params.toString()}`, { signal }),

  /** The figures of the window's traces under the same filters as the list (ADR 0029). */
  traceSummary: (params: URLSearchParams, signal?: AbortSignal) =>
    request<TracesSummary>(`/api/v1/traces/summary?${params.toString()}`, { signal }),

  /**
   * One trace with the spans that have arrived and the figures of all of them; `at` is when it is known to have
   * happened, and `errorsOnly` keeps the failed spans and the spans above them (VEY-67). 404 when unknown.
   */
  trace: (traceId: string, at: string | null, errorsOnly: boolean, signal?: AbortSignal) => {
    const params = new URLSearchParams();

    if (at) {
      params.set("at", at);
    }

    if (errorsOnly) {
      params.set("errorsOnly", "true");
    }

    const query = params.toString();

    return request<Trace>(`/api/v1/traces/${encodeURIComponent(traceId)}${query ? `?${query}` : ""}`, { signal });
  },

  /**
   * One page of the runs a folded row of a trace stands for (VEY-166), by start or slowest first; `spanId` is the
   * row's own span.
   */
  traceRuns: (
    traceId: string,
    spanId: string,
    options: { at: string | null; order: "start" | "slowest"; offset: number; limit: number },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({
      order: options.order,
      offset: String(options.offset),
      limit: String(options.limit),
    });

    if (options.at) {
      params.set("at", options.at);
    }

    return request<SpanRuns>(
      `/api/v1/traces/${encodeURIComponent(traceId)}/spans/${encodeURIComponent(spanId)}/runs?${params.toString()}`,
      { signal },
    );
  },

  /**
   * What one service's requests called, route by route, from its newest traces in the window (VEY-99): its database
   * statements and outgoing hosts, with the N+1s.
   */
  traceRoutes: (
    service: string,
    environment: string | null,
    window: { from: string; to: string },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ service, from: window.from, to: window.to });

    if (environment) {
      params.set("environment", environment);
    }

    return request<RouteCalls>(`/api/v1/traces/routes?${params}`, { signal });
  },

  /**
   * A browser app's actions from its newest click traces (ADR 0086): how often each is clicked, and where its time
   * goes at p50 and p95.
   */
  clickActions: (
    service: string,
    environment: string | null,
    window: { from: string; to: string },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ service, from: window.from, to: window.to });

    if (environment) {
      params.set("environment", environment);
    }

    return request<ClickActions>(`/api/v1/traces/actions?${params}`, { signal });
  },

  /** A browser app's catch rules: the active ones and those that ended in the last day (ADR 0086). */
  catchRules: (service: string, environment: string, signal?: AbortSignal) =>
    request<CatchRules>(`/api/v1/traces/catch-rules?${new URLSearchParams({ service, environment })}`, { signal }),

  /** Makes a catch rule; a rule of one browser comes with its link, shown once (ADR 0086). */
  createCatchRule: (input: CatchRuleInput) =>
    request<CreatedCatchRule>("/api/v1/traces/catch-rules", { method: "POST", body: input }),

  /** Stops a catch rule at once; it keeps what it caught (ADR 0086). */
  stopCatchRule: (id: string, service: string, environment: string) =>
    request<CatchRule>(
      `/api/v1/traces/catch-rules/${encodeURIComponent(id)}/stop?${new URLSearchParams({ service, environment })}`,
      { method: "POST" },
    ),

  /** A service's stored N+1 findings in a window, those still found first (VEY-99, ADR 0039). */
  nPlusOneFindings: (
    service: string,
    environment: string | null,
    window: { from: string; to: string },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ service, from: window.from, to: window.to });

    if (environment) {
      params.set("environment", environment);
    }

    return request<NPlusOneFindings>(`/api/v1/findings/n-plus-one?${params}`, { signal });
  },

  /** Whether the sign-in page offers single sign-on, and the provider's name (VEY-13). */
  singleSignOnOffer: (signal?: AbortSignal) => request<SingleSignOnOffer>("/api/v1/session/provider", { signal }),

  /** An Admin's latest test sign-in, or nothing in the last ten minutes (VEY-13). */
  singleSignOnTest: (signal?: AbortSignal) =>
    request<SingleSignOnTest | undefined>("/api/v1/session/provider/test-result", { signal }),

  /** The issues seen in a window, those with the most errors in it first (VEY-98, ADR 0036). */
  issues: (
    filters: { state: IssueState | "all"; environment: string | null; window: { from: string; to: string } },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({
      state: filters.state.toLowerCase(),
      from: filters.window.from,
      to: filters.window.to,
    });

    if (filters.environment) {
      params.set("environment", filters.environment);
    }

    return request<{ items: IssueItem[] }>(`/api/v1/issues?${params}`, { signal }).then((page) => page.items);
  },

  /** An issue with its figures of a window, its routes, and the log query of its errors. */
  issue: (id: number, window: { from: string; to: string }, signal?: AbortSignal) =>
    request<IssueDetails>(`/api/v1/issues/${encodeURIComponent(String(id))}?${new URLSearchParams(window)}`, {
      signal,
    }),

  /** Resolves, ignores, or reopens an issue; Editors only. */
  changeIssue: (id: number, action: "resolve" | "ignore" | "reopen") =>
    request<IssueItem>(`/api/v1/issues/${encodeURIComponent(String(id))}/${action}`, { method: "POST" }),

  /** The home snapshot of one environment, or of all of them when `environment` is null. */
  home: (environment: string | null, signal?: AbortSignal) =>
    request<HomeSnapshot>(
      environment ? `/api/v1/home?environment=${encodeURIComponent(environment)}` : "/api/v1/home",
      { signal },
    ),

  /** The environment switcher's list for what its find box holds, filtered by the server (VEY-67). */
  homeEnvironments: (search: string, signal?: AbortSignal) =>
    request<EnvironmentChoices>(
      search.trim()
        ? `/api/v1/home/environments?search=${encodeURIComponent(search.trim())}`
        : "/api/v1/home/environments",
      { signal },
    ),

  /** All ingestion keys, newest first, without secrets. */
  listKeys: () => request<IngestionKey[]>("/api/v1/ingestion-keys"),

  /** Creates an ingestion key; the answer holds its secret once. */
  createKey: (key: { name: string; environments: string[] | null; expiresAt: string | null }) =>
    request<CreatedIngestionKey>("/api/v1/ingestion-keys", { method: "POST", body: key }),

  /** Sets the lowest level of log line a key keeps; lower lines are dropped (ADR 0060, section 7). Null keeps all. */
  setKeyMinimumLevel: (id: string, level: Severity | null) =>
    request<undefined>(`/api/v1/ingestion-keys/${encodeURIComponent(id)}/minimum-level`, {
      method: "PUT",
      body: { level },
    }),

  /** Revokes an ingestion key. */
  revokeKey: (id: string) =>
    request<undefined>(`/api/v1/ingestion-keys/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** Deletes a revoked or expired key for good, so it leaves the list; the server refuses a key that still works. */
  deleteKeyPermanently: (id: string) =>
    request<undefined>(`/api/v1/ingestion-keys/${encodeURIComponent(id)}/permanently`, { method: "DELETE" }),

  /** The hosts, services, database servers, and containers that sent metrics recently and match the choices. */
  metricsOverview: (range: MetricRange, choices: MetricsOverviewChoices, signal?: AbortSignal) => {
    const params = new URLSearchParams(rangeParams(range));

    if (choices.search.trim()) {
      params.set("search", choices.search.trim());
    }

    if (choices.environment) {
      params.set("environment", choices.environment);
    }

    // Explore's service: and host: terms keep the cards to exactly that service and host (ADR 0058).
    if (choices.service) {
      params.set("service", choices.service);
    }

    if (choices.host) {
      params.set("host", choices.host);
    }

    return request<MetricsOverview>(`/api/v1/metrics/overview?${params.toString()}`, { signal });
  },

  /**
   * One host's metrics; 404 when it sent none within the range. The Simple view asks with `simple`, so the server
   * keeps the programs to the five biggest (ADR 0058).
   */
  hostMetrics: (host: string, range: MetricRange, signal?: AbortSignal, simple = false) =>
    request<HostMetrics>(
      `/api/v1/metrics/hosts/${encodeURIComponent(host)}?${new URLSearchParams({
        ...rangeParams(range),
        ...(simple ? { simple: "true" } : {}),
      }).toString()}`,
      { signal },
    ),

  /**
   * One database server's metrics (ADR 0018); 404 when it sent none within the range. The server leaves its own
   * databases, jobs, statements, and tables out unless `system` is true (VEY-66).
   */
  databaseMetrics: (engine: string, server: string, range: MetricRange, system: boolean, signal?: AbortSignal) =>
    request<DatabaseMetrics>(databasePath(engine, server, "", { ...rangeParams(range), ...systemParam(system) }), {
      signal,
    }),

  /**
   * A database server's Live tab (ADR 0020): its newest read, or the read at a moment; 404 when it sent nothing. The
   * server lists only the sessions that meet the filters (VEY-66).
   */
  databaseLive: (engine: string, server: string, at: string | null, filters: LiveFilterValues, signal?: AbortSignal) =>
    request<DatabaseLive>(databasePath(engine, server, "/live", { ...filters, ...(at ? { at } : {}) }), { signal }),

  /**
   * Whether a SQL Server is watched now (ADR 0085); 404 when no Veyra agent reads a server of that name, so it cannot
   * be watched.
   */
  sqlServerWatch: (server: string, signal?: AbortSignal) =>
    request<SqlServerWatch>(`/api/v1/sql-servers/watch/${encodeURIComponent(server)}`, { signal }),

  /** Starts watching a SQL Server, or extends its watch from now (ADR 0085). Needs Edit on Databases. */
  startSqlServerWatch: (server: string) =>
    request<SqlServerWatch>(`/api/v1/sql-servers/watch/${encodeURIComponent(server)}`, { method: "POST" }),

  /** Stops watching a SQL Server at once (ADR 0085). Needs Edit on Databases. */
  stopSqlServerWatch: (server: string) =>
    request<SqlServerWatch>(`/api/v1/sql-servers/watch/${encodeURIComponent(server)}`, { method: "DELETE" }),

  /** A database server's statements over the range (ADR 0020), ranked by the server by `sort` (VEY-66). */
  databaseQueries: (
    engine: string,
    server: string,
    range: MetricRange,
    system: boolean,
    sort: QuerySort,
    simple: boolean,
    signal?: AbortSignal,
  ) =>
    request<DatabaseQueries>(
      databasePath(engine, server, "/queries", {
        ...rangeParams(range),
        ...systemParam(system),
        ...(sort === "totalTime" ? {} : { sort }),
        ...simpleParam(simple),
      }),
      { signal },
    ),

  /** What to do first on a SQL Server (ADR 0044): its busiest statements' advice, merged and ranked by the server. */
  databaseTuning: (engine: string, server: string, range: MetricRange, simple: boolean, signal?: AbortSignal) =>
    request<Tuning>(databasePath(engine, server, "/tuning", { ...rangeParams(range), ...simpleParam(simple) }), {
      signal,
    }),

  /** One statement's page (ADR 0020); 404 when it did not run in the range. */
  databaseQuery: (engine: string, server: string, hash: string, range: MetricRange, signal?: AbortSignal) =>
    request<DatabaseQuery>(
      `/api/v1/metrics/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}/queries/${encodeURIComponent(
        hash,
      )}?${new URLSearchParams(rangeParams(range)).toString()}`,
      { signal },
    ),

  /** A database server's blocking episodes and deadlocks over the range (ADR 0020). */
  databaseBlocking: (engine: string, server: string, range: MetricRange, signal?: AbortSignal) =>
    request<DatabaseBlocking>(databasePath(engine, server, "/blocking", rangeParams(range)), { signal }),

  /**
   * A database server's databases and volumes in full (ADR 0020); 404 before its first storage read. Its own
   * databases are left out unless `system` is true (VEY-66).
   */
  /** A SQL Server's overview in one read: machine, figures, performance, storage, blocking, coverage (ADR 0025). */
  databaseOverview: (engine: string, server: string, range: MetricRange, system: boolean, signal?: AbortSignal) =>
    request<ServerOverview>(
      databasePath(engine, server, "/overview", { ...rangeParams(range), ...systemParam(system) }),
      {
        signal,
      },
    ),

  /** A SQL Server's backups of the range, per day, the last 7 days, and freshness per database (ADR 0025). */
  databaseBackups: (engine: string, server: string, range: MetricRange, system: boolean, signal?: AbortSignal) =>
    request<ServerBackups>(
      databasePath(engine, server, "/backups", { ...rangeParams(range), ...systemParam(system) }),
      {
        signal,
      },
    ),

  databaseStorage: (engine: string, server: string, system: boolean, signal?: AbortSignal) =>
    request<StorageView>(databasePath(engine, server, "/storage", systemParam(system)), { signal }),

  /** A database server's index and statistics advice (ADR 0020); its own databases only when `system` is true. */
  databaseIndexes: (engine: string, server: string, system: boolean, simple: boolean, signal?: AbortSignal) =>
    request<IndexAdvice>(databasePath(engine, server, "/indexes", { ...systemParam(system), ...simpleParam(simple) }), {
      signal,
    }),

  /** A database server as a whole over the range (ADR 0020); its idle waits only when `system` is true. */
  databaseServer: (engine: string, server: string, range: MetricRange, system: boolean, signal?: AbortSignal) =>
    request<ServerView>(databasePath(engine, server, "/server", { ...rangeParams(range), ...systemParam(system) }), {
      signal,
    }),

  /** A database server's SQL Agent jobs with their runs and steps (ADR 0020); its own only when `system` is true. */
  databaseJobs: (engine: string, server: string, system: boolean, simple: boolean, signal?: AbortSignal) =>
    request<AgentJobsView>(databasePath(engine, server, "/jobs", { ...systemParam(system), ...simpleParam(simple) }), {
      signal,
    }),

  /** A database server's events from system_health over the range (ADR 0020). */
  databaseEvents: (engine: string, server: string, range: MetricRange, simple: boolean, signal?: AbortSignal) =>
    request<ServerEvent[]>(databasePath(engine, server, "/events", { ...rangeParams(range), ...simpleParam(simple) }), {
      signal,
    }),

  /** A database server's Availability Groups, log shipping, and cluster (ADR 0020). */
  databaseAvailability: (engine: string, server: string, signal?: AbortSignal) =>
    request<AvailabilityView>(
      `/api/v1/metrics/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}/availability`,
      { signal },
    ),

  /** A database server's settings, security posture, and changes (ADR 0020). */
  databaseConfiguration: (engine: string, server: string, signal?: AbortSignal) =>
    request<ConfigurationView>(
      `/api/v1/metrics/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}/configuration`,
      { signal },
    ),

  /** What the monitoring login lacks on a database server, and the statements that grant it (VEY-58). */
  databasePermissions: (engine: string, server: string, signal?: AbortSignal) =>
    request<PermissionsView>(
      `/api/v1/metrics/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}/permissions`,
      { signal },
    ),

  /** The catalog rules with the words their alerts use (ADR 0020). */
  alertCatalog: (signal?: AbortSignal) => request<CatalogRule[]>("/api/v1/alerts/catalog", { signal }),

  /** One service's metrics; 404 when it sent none within the range. Simple is sent the five busiest routes. */
  serviceMetrics: (
    service: string,
    environment: string | null,
    range: MetricRange,
    signal?: AbortSignal,
    simple = false,
  ) => {
    const params = new URLSearchParams(rangeParams(range));

    if (environment) {
      params.set("environment", environment);
    }

    if (simple) {
      params.set("simple", "true");
    }

    return request<ServiceMetrics>(`/api/v1/metrics/services/${encodeURIComponent(service)}?${params.toString()}`, {
      signal,
    });
  },

  /** A browser app's Core Web Vitals at the 75th percentile, for the app and its busiest pages (ADR 0042). */
  webVitals: (service: string, environment: string | null, range: MetricRange, signal?: AbortSignal) => {
    const params = new URLSearchParams(rangeParams(range));

    if (environment) {
      params.set("environment", environment);
    }

    return request<WebVitals>(
      `/api/v1/metrics/services/${encodeURIComponent(service)}/web-vitals?${params.toString()}`,
      { signal },
    );
  },

  /**
   * The topology map of a window (ADR 0043): its blocks, their dependencies, and the hosts' frames. With `focus`, the
   * block's two hops each way and its blast radius.
   *
   * @param params - from, to, environment, and optionally focus, a node ID.
   */
  topology: (params: URLSearchParams, signal?: AbortSignal) =>
    request<Topology>(`/api/v1/topology?${params.toString()}`, { signal }),
  /**
   * A line of the map opened (ADR 0069): its ends, figures against a day earlier, calls per step, and its failed and
   * slowest calls. Takes `edge`, the window, `environment`, and `view`; 404 when the map of the window has no such line.
   */
  topologyFlow: (params: URLSearchParams, signal?: AbortSignal) =>
    request<TopologyFlow>(`/api/v1/topology/flow?${params.toString()}`, { signal }),

  /**
   * The city of a window (ADR 0052): the topology's one model, laid out in districts, lots, and streets.
   *
   * @param params - from, to, environment, group, view, and optionally focus and path, node IDs.
   */
  city: (params: URLSearchParams, signal?: AbortSignal) =>
    request<City>(`/api/v1/city?${params.toString()}`, { signal }),

  /**
   * The hand-made part of the topology as saved: its systems, what is set on blocks, and declared dependencies, with
   * its version. A search keeps only the rows that hold its words, filtered on the server (ADR 0046).
   */
  topologyCatalog: (signal?: AbortSignal, search?: string) =>
    request<TopologyCatalog>(
      `/api/v1/topology/catalog${search?.trim() ? `?${new URLSearchParams({ search: search.trim() }).toString()}` : ""}`,
      { signal },
    ),

  /**
   * Replaces the dependency map's settings with this one, for everyone; Admins only (ADR 0046). The catalog
   * carries the version it was read at. A refused save throws an {@link ApiError} with the problem's title, such as
   * two systems sharing a name, or 409 when someone saved the catalog since.
   *
   * @param catalog - The whole catalog, as Settings → Topology or Hide on the map left it.
   * @returns The catalog as saved.
   */
  saveTopologyCatalog: (catalog: TopologyCatalog) =>
    request<TopologyCatalog>("/api/v1/topology/catalog", { method: "PUT", body: catalog }),
  /**
   * The topology maps (ADR 0078), by name; the first read makes the catalog kept on the dependency map into the
   * first map.
   */
  topologyMaps: (signal?: AbortSignal) => request<TopologyMapSummary[]>("/api/v1/topology/maps", { signal }),
  /**
   * A topology map with how it stands over a range: linked blocks' health and figures, calls on its lines, and the
   * dependencies seen that it does not draw.
   *
   * @param id - The map's ID.
   * @param params - The range and environment, as the shell's time carries them.
   */
  topologyMap: (id: string, params: URLSearchParams, signal?: AbortSignal) =>
    request<TopologyMapView>(`/api/v1/topology/maps/${encodeURIComponent(id)}?${params.toString()}`, { signal }),
  /** Makes an empty topology map; needs Edit on the Topology maps area. */
  createTopologyMap: (name: string) =>
    request<TopologyMapDocument>("/api/v1/topology/maps", { method: "POST", body: { name } }),
  /** Saves a topology map whole, from the version read; 409 when it changed since. */
  saveTopologyMap: (map: TopologyMapDocument) =>
    request<TopologyMapDocument>(`/api/v1/topology/maps/${encodeURIComponent(map.id)}`, { method: "PUT", body: map }),
  /** Adds blocks and lines selected on the dependency map to a topology map, linked to them. */
  addToTopologyMap: (id: string, addition: TopologyMapAddition) =>
    request<TopologyMapAdded>(`/api/v1/topology/maps/${encodeURIComponent(id)}/add`, {
      method: "POST",
      body: addition,
    }),
  /** Deletes a topology map. */
  deleteTopologyMap: (id: string) =>
    request<undefined>(`/api/v1/topology/maps/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /**
   * How telemetry moves through Veyra itself (VEY-125 part 3): senders, the receiver and its queues, the stores, what
   * reads them, and Veyra's own background work, counted since Veyra started. It takes no time range: the figures are
   * live.
   */
  dataFlow: (signal?: AbortSignal) => request<DataFlow>("/api/v1/data-flow", { signal }),

  /** The metric names seen within the range. */
  metricNames: (search: string, range: MetricRange, environment: string | null, signal?: AbortSignal) => {
    const params = new URLSearchParams(rangeParams(range));

    if (search.trim()) {
      params.set("search", search.trim());
    }

    // Explore's env: term keeps the names to those that environment sent (ADR 0058).
    if (environment) {
      params.set("environment", environment);
    }

    return request<MetricNameInfo[]>(`/api/v1/metrics/names?${params.toString()}`, { signal });
  },

  /** One metric charted, as one line or split by an attribute, for one service or host when they are chosen. */
  metricChart: (
    query: {
      name: string;
      show: string | null;
      split: string | null;
      service: string | null;
      host: string | null;
      /** The environment Explore's `env:` term keeps the chart to; none for every one (ADR 0058). */
      environment?: string | null;
      range: MetricRange;
    },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ name: query.name, ...rangeParams(query.range) });

    if (query.show) {
      params.set("show", query.show);
    }

    if (query.split) {
      params.set("split", query.split);
    }

    // The server keeps the series of the chosen service and host (ADR 0029).
    if (query.service) {
      params.set("service", query.service);
    }

    if (query.host) {
      params.set("host", query.host);
    }

    if (query.environment) {
      params.set("environment", query.environment);
    }

    return request<MetricChart>(`/api/v1/metrics/chart?${params.toString()}`, { signal });
  },

  /** Incidents, open first, then newest (ADR 0026). */
  incidents: (
    state: IncidentState | "all",
    days: number,
    environment: string | null,
    cursor: string | null,
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ state, days: String(days), limit: "50" });

    if (environment) {
      params.set("environment", environment);
    }

    if (cursor) {
      params.set("cursor", cursor);
    }

    return request<IncidentPage>(`/api/v1/incidents?${params.toString()}`, { signal });
  },

  /** One incident with its alerts, figures, timeline, and runbooks (ADR 0026). */
  incident: (id: string, signal?: AbortSignal) =>
    request<IncidentDetails>(`/api/v1/incidents/${encodeURIComponent(id)}`, { signal }),

  /** What surrounds an incident: execution path, exception, signals, charts, logs, and components (ADR 0026). */
  incidentContext: (id: string, signal?: AbortSignal) =>
    request<IncidentContext>(`/api/v1/incidents/${encodeURIComponent(id)}/context`, { signal }),

  /** An incident's row and strip, the likely cause first (ADR 0058). */
  incidentSummary: (id: string, signal?: AbortSignal) =>
    request<IncidentSummary>(`/api/v1/incidents/${encodeURIComponent(id)}/summary`, { signal }),

  /** Acknowledges an incident; Editors and Admins only. */
  acknowledgeIncident: (id: string) =>
    request<IncidentItem>(`/api/v1/incidents/${encodeURIComponent(id)}/acknowledge`, { method: "POST" }),

  /** Takes an acknowledgement back. */
  unacknowledgeIncident: (id: string) =>
    request<IncidentItem>(`/api/v1/incidents/${encodeURIComponent(id)}/acknowledge`, { method: "DELETE" }),

  /**
   * Ignores each open alert of an incident on its line for some hours, so the incident goes quiet (ADR 0064, ADR 0031);
   * Editors and Admins only. A resolved incident is refused with 409.
   */
  ignoreIncident: (id: string, hours: number) =>
    request<IncidentItem>(`/api/v1/incidents/${encodeURIComponent(id)}/ignore`, {
      method: "POST",
      body: { hours },
    }),

  /** The jobs of a window, failing ones first, filtered and counted on the server (ADR 0027). */
  jobs: (query: JobQuery, signal?: AbortSignal) => {
    const params = new URLSearchParams({ from: query.from, to: query.to });

    if (query.environment) {
      params.set("environment", query.environment);
    }

    if (query.source) {
      params.set("source", query.source);
    }

    if (query.q.trim()) {
      params.set("q", query.q.trim());
    }

    if (query.status !== "all") {
      params.set("status", query.status);
    }

    return request<JobList>(`/api/v1/jobs?${params.toString()}`, { signal });
  },

  /** One job over a window: its figures, run durations, and runs with their steps (ADR 0027); 404 for an unknown ID. */
  job: (id: string, window: { from: string; to: string }, signal?: AbortSignal) =>
    request<JobDetails>(`/api/v1/jobs/${encodeURIComponent(id)}?${new URLSearchParams(window).toString()}`, {
      signal,
    }),

  /** The uptime checks, down first, filtered and counted on the server, with their uptime over a window (ADR 0049). */
  uptimeChecks: (query: UptimeQuery, signal?: AbortSignal) => {
    const params = new URLSearchParams({ from: query.from, to: query.to });

    if (query.environment) {
      params.set("environment", query.environment);
    }

    if (query.state) {
      params.set("state", query.state);
    }

    if (query.q.trim()) {
      params.set("q", query.q.trim());
    }

    if (query.watches) {
      params.set("watches", `${query.watches.kind}:${query.watches.name}`);
    }

    return request<UptimeCheckList>(`/api/v1/uptime/checks?${params.toString()}`, { signal });
  },

  /** One uptime check with its uptime and response time over a window; 404 for one unknown or out of scope. */
  uptimeCheck: (id: string, window: { from: string; to: string }, signal?: AbortSignal) =>
    request<UptimeCheckDetail>(
      `/api/v1/uptime/checks/${encodeURIComponent(id)}?${new URLSearchParams(window).toString()}`,
      { signal },
    ),

  /** A check's outages that overlap a window, the newest first; a part of the Advanced view. */
  uptimeOutages: (id: string, window: { from: string; to: string }, signal?: AbortSignal) =>
    request<CheckOutage[]>(
      `/api/v1/uptime/checks/${encodeURIComponent(id)}/outages?${new URLSearchParams(window).toString()}`,
      { signal },
    ),

  /** A page of a check's results, the newest first; a part of the Advanced view. */
  uptimeResults: (id: string, before: string | null, signal?: AbortSignal) => {
    const params = new URLSearchParams({ limit: "50" });

    if (before) {
      params.set("before", before);
    }

    return request<CheckResultPage>(`/api/v1/uptime/checks/${encodeURIComponent(id)}/results?${params.toString()}`, {
      signal,
    });
  },

  /** Adds an uptime check; a 400 carries `errors` per field. */
  createCheck: (input: CheckInput) => request<UptimeCheck>("/api/v1/uptime/checks", { method: "POST", body: input }),

  /** Changes, pauses, or resumes an uptime check. */
  updateCheck: (id: string, input: CheckInput) =>
    request<UptimeCheck>(`/api/v1/uptime/checks/${encodeURIComponent(id)}`, { method: "PUT", body: input }),

  /** Deletes an uptime check with its history. */
  deleteCheck: (id: string) =>
    request<undefined>(`/api/v1/uptime/checks/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** The ignores that hold, of one rule or one target, the newest first (ADR 0031). */
  alertIgnores: (filter: { rule?: AlertRule; kind?: BlockKind; name?: string }, signal?: AbortSignal) => {
    const params = new URLSearchParams();

    for (const [key, value] of Object.entries(filter)) {
      if (value) {
        params.set(key, value);
      }
    }

    return request<AlertIgnore[]>(`/api/v1/alerts/ignores?${params.toString()}`, { signal });
  },

  /** Ignores a rule on one line or one target; its open alerts end as ignored (ADR 0031). Editors and Admins. */
  ignoreAlert: (body: AlertIgnoreRequest) => request<AlertIgnore>("/api/v1/alerts/ignores", { method: "POST", body }),

  /** Undoes an ignore, so the next rule run judges its lines again. Editors and Admins. */
  stopIgnoring: (id: string) =>
    request<undefined>(`/api/v1/alerts/ignores/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** The rules on log queries the person sees, by name, each with the level of its open alert (ADR 0060). */
  logRules: (signal?: AbortSignal) => request<LogRuleList>("/api/v1/alerts/log-rules", { signal }),

  /** One rule on a log query. */
  logRule: (id: string, signal?: AbortSignal) =>
    request<LogRule>(`/api/v1/alerts/log-rules/${encodeURIComponent(id)}`, { signal }),

  /** Saves a new rule on a log query; it counts lines from the next batch on. Editors and Admins. */
  createLogRule: (input: LogRuleInput) => request<LogRule>("/api/v1/alerts/log-rules", { method: "POST", body: input }),

  /** Changes a rule on a log query; a changed query or environment starts a new version. Editors and Admins. */
  updateLogRule: (id: string, input: LogRuleInput) =>
    request<LogRule>(`/api/v1/alerts/log-rules/${encodeURIComponent(id)}`, { method: "PUT", body: input }),

  /** Deletes a rule on a log query; its open alert resolves at the next check. Editors and Admins. */
  deleteLogRule: (id: string) =>
    request<undefined>(`/api/v1/alerts/log-rules/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /**
   * The preview of a rule on a log query: the last 24 hours in windows of its length, and how often it would have
   * alerted (ADR 0060). Refused with 422 and hints when the query is too broad to count.
   */
  logWindows: (
    preview: {
      q: string;
      environment: string | null;
      windowMinutes: number;
      comparison: LogRuleComparison;
      threshold: number;
    },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({
      q: preview.q,
      window: String(preview.windowMinutes),
      comparison: preview.comparison,
      threshold: String(preview.threshold),
    });

    if (preview.environment) {
      params.set("environment", preview.environment);
    }

    return request<LogWindows>(`/api/v1/logs/windows?${params.toString()}`, { signal });
  },

  /**
   * One alert with its timeline and the measure of its rule, charted over a window (ADR 0022), or around the alert
   * when the window is null.
   */
  alert: (id: string, window: { from: string; to: string } | null, signal?: AbortSignal) => {
    const query = window ? `?${new URLSearchParams(window).toString()}` : "";

    return request<AlertDetails>(`/api/v1/alerts/${encodeURIComponent(id)}${query}`, { signal });
  },

  /** What surrounds an alert: the blocks it touches with their state, and the logs around it (ADR 0029). */
  alertContext: (id: string, signal?: AbortSignal) =>
    request<AlertContext>(`/api/v1/alerts/${encodeURIComponent(id)}/context`, { signal }),

  /** One page of the alerts of the last days, newest first. */
  alerts: (query: AlertQuery, cursor: string | null, signal?: AbortSignal) => {
    const params = new URLSearchParams({ days: String(query.days), timeZone: displayZone() });

    if (query.state !== "all") {
      params.set("state", query.state);
    }

    for (const rule of query.rules) {
      params.append("rule", rule);
    }

    if (query.text.trim()) {
      params.set("q", query.text.trim());
    }

    if (query.environment) {
      params.set("environment", query.environment);
    }

    if (query.window) {
      params.set("from", query.window.from);
      params.set("to", query.window.to);
    }

    // A block's own screen asks for exactly its alerts, so the server keeps them before the page's limit (VEY-68).
    for (const key of ["severity", "kind", "block", "part", "order", "day"] as const) {
      const value = query[key];

      if (value) {
        params.set(key, value);
      }
    }

    if (query.limit !== undefined) {
      params.set("limit", String(query.limit));
    }

    if (cursor) {
      params.set("cursor", cursor);
    }

    return request<AlertList>(`/api/v1/alerts?${params.toString()}`, { signal });
  },

  /** How each area of a database server is from its open alerts, the worst first (VEY-68). */
  alertAreas: (block: string, areas: string[], signal?: AbortSignal) => {
    const params = new URLSearchParams({ block });

    for (const area of areas) {
      params.append("area", area);
    }

    return request<AlertAreaState[]>(`/api/v1/alerts/areas?${params.toString()}`, { signal });
  },

  /** The counts of the alerts of the last days, of one environment or of all when it is null. */
  alertSummary: (days: number, environment: string | null, signal?: AbortSignal) => {
    // Days start at midnight in the zone the person sees times in (VEY-22).
    const params = new URLSearchParams({ days: String(days), timeZone: displayZone() });

    if (environment) {
      params.set("environment", environment);
    }

    return request<AlertSummary>(`/api/v1/alerts/summary?${params.toString()}`, { signal });
  },

  /**
   * The email server, every shared notification channel with recent activity, and how many people get their own
   * emails (ADR 0065).
   */
  listChannels: () => request<ChannelList>("/api/v1/notification-channels"),

  /** Adds a notification channel. */
  createChannel: (input: ChannelInput) =>
    request<NotificationChannel>("/api/v1/notification-channels", { method: "POST", body: input }),

  /** Changes a notification channel; a webhook without a URL keeps the stored one. */
  updateChannel: (id: string, input: ChannelInput) =>
    request<NotificationChannel>(`/api/v1/notification-channels/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: input,
    }),

  /** Deletes a notification channel and its history. */
  deleteChannel: (id: string) =>
    request<undefined>(`/api/v1/notification-channels/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** The weekly digest as it would go out now (ADR 0037). Admins only. */
  digestPreview: (signal?: AbortSignal) => request<DigestPreview>("/api/v1/digest/preview", { signal }),

  /** Sends a test message to a stored channel. */
  testChannel: (id: string) =>
    request<SendResult>(`/api/v1/notification-channels/${encodeURIComponent(id)}/test`, { method: "POST" }),

  /** The signed-in person's own account, sessions, and latest sign-ins. */
  account: (signal?: AbortSignal) => request<Account>("/api/v1/account", { signal }),

  /** Changes the signed-in person's password; every other browser is signed out. */
  changePassword: (currentPassword: string, newPassword: string) =>
    request<undefined>("/api/v1/session/password", { method: "PUT", body: { currentPassword, newPassword } }),

  /** Starts setting up a second factor on the Account page. */
  startSecondFactor: () => request<SecondFactorSetup>("/api/v1/account/second-factor", { method: "POST" }),

  /** Switches the second factor on with a working code; answers with the recovery codes. */
  confirmSecondFactor: (code: string) =>
    request<{ recoveryCodes: string[] }>("/api/v1/account/second-factor/confirm", { method: "POST", body: { code } }),

  /** Replaces the recovery codes; needs the password again. */
  newRecoveryCodes: (password: string) =>
    request<{ recoveryCodes: string[] }>("/api/v1/account/second-factor/recovery-codes", {
      method: "POST",
      body: { password },
    }),

  /** Switches the second factor off; needs the password again. */
  switchOffSecondFactor: (password: string) =>
    request<undefined>("/api/v1/account/second-factor/off", { method: "POST", body: { password } }),

  /** Ends one of the signed-in person's sessions. */
  endOwnSession: (id: string) =>
    request<undefined>(`/api/v1/account/sessions/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** Ends every other session of the signed-in person. */
  endOtherSessions: () => request<{ ended: number }>("/api/v1/account/sessions/end-others", { method: "POST" }),

  /** The signed-in person's own emails (ADR 0065). */
  myNotifications: (signal?: AbortSignal) => request<MyNotifications>("/api/v1/account/notifications", { signal }),

  /** Keeps the signed-in person's own emails (ADR 0065); they go to the account's address. */
  setMyNotifications: (choices: MyNotifications) =>
    request<undefined>("/api/v1/account/notifications", { method: "PUT", body: choices }),

  /** The display names of the things the signed-in person may see (ADR 0072). */
  displayNames: (signal?: AbortSignal) => request<DisplayNameList>("/api/v1/display-names", { signal }),

  /**
   * Gives a thing a display name, or takes it away with null or blank (ADR 0072); Admins only.
   *
   * @returns The stored name, or undefined when it was taken away.
   */
  setDisplayName: (kind: DisplayNameKind, name: string, displayName: string | null) =>
    request<DisplayName | undefined>("/api/v1/display-names", { method: "PUT", body: { kind, name, displayName } }),

  /** The things the signed-in person follows (ADR 0065), each with what people call it. */
  follows: (signal?: AbortSignal) => request<FollowedThing[]>("/api/v1/account/follows", { signal }),

  /** Follows a thing (ADR 0065); a thing the person cannot see answers 404. */
  follow: (thing: Follow) => request<undefined>(followPath(thing), { method: "PUT" }),

  /** Stops following a thing (ADR 0065). */
  unfollow: (thing: Follow) => request<undefined>(followPath(thing), { method: "DELETE" }),

  /** Keeps the time zone every screen shows the person's times in, or clears it with null for the browser's. */
  setTimeZone: (timeZone: string | null) =>
    request<undefined>("/api/v1/account/time-zone", { method: "PUT", body: { timeZone } }),

  /** Searches services, hosts, databases, traces, and logs at once; the server matches and ranks (ADR 0022). */
  search: (query: string, environment: string | null, window: { from: string; to: string }, signal?: AbortSignal) => {
    const params = new URLSearchParams({ q: query, from: window.from, to: window.to });

    if (environment) {
      params.set("environment", environment);
    }

    return request<SearchResults>(`/api/v1/search?${params.toString()}`, { signal });
  },

  /** The opening of the Overview (ADR 0081): the verdict, ring, problems, changes since a time, and Coming up. */
  overviewHeadline: (
    query: { environment: string | null; since: string | null; view: "simple" | "advanced" },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ view: query.view });

    if (query.environment) {
      params.set("environment", query.environment);
    }

    if (query.since) {
      params.set("since", query.since);
    }

    return request<Headline>(`/api/v1/overview/headline?${params.toString()}`, { signal });
  },

  /** When the person last looked at the Overview (ADR 0081); null when never. */
  overviewSeen: (signal?: AbortSignal) =>
    request<{ seenAt: string | null }>("/api/v1/account/overview-seen", { signal }),

  /** Marks that the person looked at the Overview now (ADR 0081). */
  markOverviewSeen: () => request<undefined>("/api/v1/account/overview-seen", { method: "PUT" }),

  /**
   * The Overview: the whole environment in one answer, every figure worked out on the server (ADR 0023), with as many
   * databases, pipelines, services, hosts, and things that need you as fit in their tiles (VEY-81, VEY-173, ADR 0082);
   * the server's own numbers when left out. A board names its tiles, and only their parts are read (ADR 0046).
   */
  overview: (
    window: { from: string; to: string },
    environment: string | null,
    signal?: AbortSignal,
    rows?: { databases: number; pipelines: number; services: number; hosts: number; things: number },
    tiles?: OverviewTileId[],
  ) => {
    const params = new URLSearchParams(window);

    if (environment) {
      params.set("environment", environment);
    }

    if (rows) {
      params.set("databases", String(rows.databases));
      params.set("pipelines", String(rows.pipelines));
      params.set("services", String(rows.services));
      params.set("hosts", String(rows.hosts));
      params.set("things", String(rows.things));
    }

    if (tiles) {
      params.set("tiles", tiles.join(","));
    }

    return request<Overview>(`/api/v1/overview?${params.toString()}`, { signal });
  },

  /** The board of the person's Advanced Overview: their own, the default, or Veyra's, and the tiles (ADR 0046). */
  overviewLayout: (signal?: AbortSignal) => request<OverviewLayout>("/api/v1/overview/layout", { signal }),

  /** Saves the person's own board. */
  saveOverviewLayout: (tiles: OverviewTile[]) =>
    request<OverviewLayout>("/api/v1/overview/layout", { method: "PUT", body: { tiles } }),

  /** Drops the person's own board, so they see the default again. */
  resetOverviewLayout: () => request<undefined>("/api/v1/overview/layout", { method: "DELETE" }),

  /** Sets the default board for everyone without their own; Admins only. */
  saveOverviewDefault: (tiles: OverviewTile[]) =>
    request<OverviewLayout>("/api/v1/overview/layout/default", { method: "PUT", body: { tiles } }),

  /** How many things of each kind the person sees, for the menu's Inventory (ADR 0058); null for a kind they may not view. */
  thingCounts: (environment: string | null, signal?: AbortSignal) =>
    request<ThingCounts>(
      `/api/v1/things/counts${environment ? `?environment=${encodeURIComponent(environment)}` : ""}`,
      {
        signal,
      },
    ),

  /**
   * One page of Inventory's list of every thing, worst first (ADR 0058); its header is each kind's count under the
   * other filters. The list has no time range: it holds what each kind's list holds.
   */
  thingList: async (query: ResourceQuery, signal?: AbortSignal): Promise<ResourcePage<ThingCounts, ThingListItem>> => {
    const params = new URLSearchParams();

    if (query.environment) {
      params.set("environment", query.environment);
    }

    for (const name of ["kind", "health", "search"]) {
      const value = query.filters[name];

      if (value) {
        params.set(name, value);
      }
    }

    if (query.cursor) {
      params.set("cursor", query.cursor);
    }

    const page = await request<{ counts: ThingCounts; total: number; items: ThingListItem[]; next: string | null }>(
      `/api/v1/things?${params.toString()}`,
      { signal },
    );

    return { header: page.counts, items: page.items, total: page.total, next: page.next };
  },

  /** A thing's state and its areas, for its page (ADR 0058). */
  thingSummary: (kind: string, name: string, environment: string | null, signal?: AbortSignal) => {
    const params = new URLSearchParams({ name });

    if (environment) {
      params.set("environment", environment);
    }

    return request<ThingSummary>(`/api/v1/things/${encodeURIComponent(kind)}/summary?${params.toString()}`, { signal });
  },

  /** The limits of the rules that watch a thing, which the Assistant reads its figures against (ADR 0070). */
  alertLimits: (thing: string, signal?: AbortSignal) =>
    request<AlertLimit[]>(`/api/v1/alerts/limits?thing=${encodeURIComponent(thing)}`, { signal }),

  /** What belongs with a thing and who may act on its alerts, kept to the person's rights (ADR 0070). */
  assistantRelated: (thing: string, signal?: AbortSignal) =>
    request<AssistantRelated>(`/api/v1/assistant/related?thing=${encodeURIComponent(thing)}`, { signal }),

  /** The states of the things a person pinned, for their dots in the menu (ADR 0058); at most 20 ids. */
  thingStates: (ids: string[], signal?: AbortSignal) => {
    const params = new URLSearchParams();

    for (const id of ids) {
      params.append("id", id);
    }

    return request<ThingState[]>(`/api/v1/things/states?${params.toString()}`, { signal });
  },

  /**
   * A page of the Advice list (ADR 0067): advice-level alerts, N+1 findings, SQL Server findings, and tuning advice,
   * filtered, ordered, and cut by the server. What is not chosen is left out, so the server's defaults apply.
   */
  advice: (query: AdviceQuery, signal?: AbortSignal) => {
    const params = new URLSearchParams();

    for (const source of query.sources) {
      params.append("source", source);
    }

    const optional: [string, string | number | null | undefined][] = [
      ["kind", query.kind],
      ["environment", query.environment],
      ["thing", query.thing],
      ["sort", query.sort === "impact" ? null : query.sort],
      ["cursor", query.cursor],
      ["limit", query.limit],
    ];

    for (const [name, value] of optional) {
      if (value !== null && value !== undefined && value !== "") {
        params.set(name, String(value));
      }
    }

    const search = params.toString();

    return request<AdviceList>(`/api/v1/advice${search ? `?${search}` : ""}`, { signal });
  },

  /** Pins a thing to the person's menu (ADR 0058); the server refuses an eleventh. */
  pinThing: (id: string) => request<undefined>(`/api/v1/account/pins/${encodeURIComponent(id)}`, { method: "PUT" }),

  /** Takes a thing off the person's menu (ADR 0058). */
  unpinThing: (id: string) =>
    request<undefined>(`/api/v1/account/pins/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** One page of the Services list, filtered, counted, and ranked on the server (ADR 0022). */
  resourceServices: (query: ResourceQuery, signal?: AbortSignal) =>
    request<ResourcePage<ServicesHeader, ServiceRow>>(`/api/v1/resources/services?${resourceParams(query)}`, {
      signal,
    }),

  /** One page of the Hosts & containers list, with silent ones still listed (ADR 0022). */
  resourceHosts: (query: ResourceQuery, signal?: AbortSignal) =>
    request<ResourcePage<HostsHeader, HostRow>>(`/api/v1/resources/hosts?${resourceParams(query)}`, { signal }),

  /** One page of the Databases list (ADR 0022). */
  resourceDatabases: (query: ResourceQuery, signal?: AbortSignal) =>
    request<ResourcePage<DatabasesHeader, DatabaseServerRow>>(`/api/v1/resources/databases?${resourceParams(query)}`, {
      signal,
    }),

  /** Keeps the look the person picked, or clears it with null for the instance's default (VEY-71). */
  setLook: (look: LookId | null) => request<undefined>("/api/v1/account/look", { method: "PUT", body: { look } }),
  setEmptyPanels: (showEmpty: boolean) =>
    request<undefined>("/api/v1/account/panels", { method: "PUT", body: { showEmpty } }),
  /** Keeps whether a list of one item opened from the menu opens that item instead (VEY-202). */
  setOnlyItem: (open: boolean) => request<undefined>("/api/v1/account/only-item", { method: "PUT", body: { open } }),

  /** The people a search and a chip keep, with every figure the Users screen shows (VEY-67). */
  listUsers: (choices: UserListChoices, signal?: AbortSignal) => {
    const params = new URLSearchParams();

    if (choices.search.trim()) {
      params.set("search", choices.search.trim());
    }

    if (choices.show !== "everyone") {
      params.set("show", choices.show);
    }

    const query = params.toString();

    return request<UserList>(`/api/v1/users${query ? `?${query}` : ""}`, { signal });
  },

  /** One person in full. */
  user: (id: string, signal?: AbortSignal) =>
    // The server counts the sign-ins per day on the calendar of the zone the person sees times in (VEY-68).
    request<UserDetail>(`/api/v1/users/${encodeURIComponent(id)}?timeZone=${encodeURIComponent(displayZone())}`, {
      signal,
    }),

  /** Every team with its members, Everyone (today's access) first, then by name (ADR 0047). */
  listTeams: (signal?: AbortSignal) => request<Team[]>("/api/v1/teams", { signal }),

  /** Makes a team, without members; Admins only. A broken rule throws an {@link ApiError} with the problem's title. */
  createTeam: (team: TeamRequest) => request<Team>("/api/v1/teams", { method: "POST", body: team }),

  /** Changes what a team sees or may open; its members stay. Admins only. */
  updateTeam: (id: string, team: TeamRequest) =>
    request<Team>(`/api/v1/teams/${encodeURIComponent(id)}`, { method: "PUT", body: team }),

  /** Deletes a team; Everyone (today's access) cannot be. Admins only. */
  deleteTeam: (id: string) => request<undefined>(`/api/v1/teams/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** Puts a person in exactly these teams, by ID; Admins only. Answers their access afterwards. */
  setUserTeams: (id: string, teams: string[]) =>
    request<UserAccess>(`/api/v1/users/${encodeURIComponent(id)}/teams`, { method: "PUT", body: { teams } }),

  /** A person's effective access and the teams each part of it comes from (ADR 0047). */
  userAccess: (id: string, signal?: AbortSignal) =>
    request<UserAccess>(`/api/v1/users/${encodeURIComponent(id)}/access`, { signal }),

  /** Adds a person, in the teams named, or in none. */
  createUser: (input: NewUser) => request<UserSummary>("/api/v1/users", { method: "POST", body: input }),

  /** Changes a person's role, whether they read the audit trail, or whether they can sign in. */
  updateUser: (id: string, changes: UserChanges) =>
    request<UserSummary>(`/api/v1/users/${encodeURIComponent(id)}`, { method: "PATCH", body: changes }),

  /** Sets a new password for a person; lifts a lock and signs them out everywhere. */
  resetPassword: (id: string, password: string) =>
    request<undefined>(`/api/v1/users/${encodeURIComponent(id)}/password`, { method: "POST", body: { password } }),

  /** Removes a person's second factor, for a lost phone. */
  removeSecondFactor: (id: string) =>
    request<undefined>(`/api/v1/users/${encodeURIComponent(id)}/second-factor`, { method: "DELETE" }),

  /** Ends one of a person's sessions. */
  endUserSession: (id: string, sessionId: string) =>
    request<undefined>(`/api/v1/users/${encodeURIComponent(id)}/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }),

  /** Signs a person out everywhere. */
  endUserSessions: (id: string) =>
    request<{ ended: number }>(`/api/v1/users/${encodeURIComponent(id)}/sessions`, { method: "DELETE" }),

  /** Who must sign in with a second factor. */
  secondFactorPolicy: () => request<{ requiredFor: SecondFactorPolicy }>("/api/v1/users/second-factor-policy"),

  /** Sets who must sign in with a second factor. */
  setSecondFactorPolicy: (requiredFor: SecondFactorPolicy) =>
    request<{ requiredFor: SecondFactorPolicy }>("/api/v1/users/second-factor-policy", {
      method: "PUT",
      body: { requiredFor },
    }),

  /** Every setting, with its value, default, and who saved it (ADR 0017). */
  settings: (signal?: AbortSignal) => request<SettingsPage>("/api/v1/settings", { signal }),

  /** Which settings and sections the screen lists for a search or a section in a view (VEY-67). */
  settingsListing: (choices: SettingsListingChoices, signal?: AbortSignal) => {
    const params = new URLSearchParams({ section: choices.section, view: choices.view });

    if (choices.search.trim()) {
      params.set("search", choices.search.trim());
    }

    if (choices.rule) {
      params.set("rule", choices.rule);
    }

    return request<SettingsListing>(`/api/v1/settings/listing?${params.toString()}`, { signal });
  },

  /** Checks changes and says what they would do, without saving anything. */
  reviewSettings: (version: number, changes: SettingChangeInput[]) =>
    request<SettingsReview>("/api/v1/settings/review", { method: "POST", body: { version, changes } }),

  /**
   * Saves changes, all or nothing. Refused with 400 and the review in the error's body, or 409 when someone else saved
   * in between.
   */
  saveSettings: (version: number, changes: SettingChangeInput[], confirmed: boolean, origin: string | null = null) =>
    request<SettingsPage>("/api/v1/settings", { method: "PUT", body: { version, changes, confirmed, origin } }),

  /** Deletes all telemetry, once the person typed the site's host name (VEY-59). Admins only. */
  clearTelemetry: (confirm: string) =>
    request<undefined>("/api/v1/settings/clear-telemetry", { method: "POST", body: { confirm } }),

  /** A page of the settings history, newest first. */
  settingsHistory: (params: URLSearchParams, signal?: AbortSignal) =>
    request<SettingsHistory>(`/api/v1/settings/history?${params}`, { signal }),

  /** Sets a setting back to the value it had before a change, as a new change. */
  revertSetting: (id: number, version: number, confirmed: boolean) =>
    request<SettingsPage>(`/api/v1/settings/history/${id}/revert`, { method: "POST", body: { version, confirmed } }),

  /** Every saved value except secrets, as a file. */
  exportSettings: () => request<SettingsFile>("/api/v1/settings/export"),

  /** Reviews what importing a file would change; nothing is saved. */
  importSettings: (file: SettingsFile) =>
    request<SettingsReview>("/api/v1/settings/import", { method: "POST", body: file }),

  /** Sends a test message to a channel as entered; with an ID, a webhook without a URL uses the stored one. */
  testDraft: (input: ChannelInput, id: string | null) =>
    request<SendResult>(
      id ? `/api/v1/notification-channels/test?id=${encodeURIComponent(id)}` : "/api/v1/notification-channels/test",
      { method: "POST", body: input },
    ),

  /** The version and the build that answer, which the shell compares with its own to offer a reload (VEY-82). */
  about: (signal?: AbortSignal) => request<About>("/api/v1/about", { signal }),

  /** The release notes, newest first (VEY-82). */
  releases: (signal?: AbortSignal) => request<Release[]>("/api/v1/about/releases", { signal }),

  /** Veyra's agents, the built-in one first (ADR 0019). */
  agents: (signal?: AbortSignal) => request<Agent[]>("/api/v1/agents", { signal }),

  /** How many servers and agents there are and how they stand, for the Settings list (VEY-68). */
  agentsSummary: (signal?: AbortSignal) => request<AgentsSummary>("/api/v1/agents/summary", { signal }),

  /** Adds an agent for a network Veyra cannot reach; the answer holds its one-time code, shown once. */
  addAgent: (name: string) => request<AddedAgent>("/api/v1/agents", { method: "POST", body: { name } }),

  /** A new one-time code for an agent in another network, to install it for the first time or again. */
  newAgentCode: (id: string) => request<AgentCode>(`/api/v1/agents/${encodeURIComponent(id)}/code`, { method: "POST" }),

  /** Removes an agent in another network and revokes its key. */
  deleteAgent: (id: string) => request<undefined>(`/api/v1/agents/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** Sets what an installed agent reads of its own host; answers with the agent, or 400 with the reason. */
  setAgentHost: (id: string, input: AgentHostInput) =>
    request<Agent>(`/api/v1/agents/${encodeURIComponent(id)}/host`, { method: "PUT", body: input }),

  /** The SQL Servers Veyra's agents read, by name, each with its state. */
  sqlServers: (signal?: AbortSignal) => request<SqlServer[]>("/api/v1/sql-servers", { signal }),

  /** Adds a SQL Server; its agent starts reading it within 30 seconds. */
  createSqlServer: (input: SqlServerInput) =>
    request<SqlServer>("/api/v1/sql-servers", { method: "POST", body: input }),

  /** Changes a SQL Server; a null password keeps the stored one. */
  updateSqlServer: (id: string, input: SqlServerInput) =>
    request<SqlServer>(`/api/v1/sql-servers/${encodeURIComponent(id)}`, { method: "PUT", body: input }),

  /** Removes a SQL Server; the data it sent stays until retention removes it. */
  deleteSqlServer: (id: string) =>
    request<undefined>(`/api/v1/sql-servers/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** The integrations: each monitored SQL Server with its template version and modules (ADR 0028). */
  integrations: (signal?: AbortSignal) => request<IntegrationList>("/api/v1/integrations", { signal }),

  /** The SQL Server template's modules with their default intervals and choices (ADR 0028). */
  integrationModules: (signal?: AbortSignal) =>
    request<IntegrationModuleInfo[]>("/api/v1/integrations/modules/sqlserver", { signal }),

  /** Starts a probe through the agent: an unsaved connection, or a saved server by its ID (ADR 0028). */
  startProbe: (input: ProbeInput) =>
    request<{ id: string }>("/api/v1/integrations/probes", { method: "POST", body: input }),

  /** Where a probe stands: pending, its result, or why it failed. */
  probe: (id: string, signal?: AbortSignal) =>
    request<Probe>(`/api/v1/integrations/probes/${encodeURIComponent(id)}`, { signal }),

  /** One SQL Server integration's package page over a window (ADR 0028). */
  sqlServerIntegration: (id: string, window: { from: string; to: string }, signal?: AbortSignal) =>
    request<IntegrationDetails>(
      `/api/v1/integrations/sqlserver/${encodeURIComponent(id)}?${new URLSearchParams(window).toString()}`,
      { signal },
    ),

  /** Moves an integration to another template version: Update to the current one, or Roll back to the previous. */
  setIntegrationVersion: (id: string, version: string) =>
    request<IntegrationItem>(`/api/v1/integrations/sqlserver/${encodeURIComponent(id)}/version`, {
      method: "POST",
      body: { version },
    }),

  /** The PostgreSQL servers Veyra's agents read, by name, each with its state. */
  postgresServers: (signal?: AbortSignal) => request<PostgresServer[]>("/api/v1/postgres-servers", { signal }),

  /** Adds a PostgreSQL server; its agent starts reading it within 30 seconds. */
  createPostgresServer: (input: PostgresServerInput) =>
    request<PostgresServer>("/api/v1/postgres-servers", { method: "POST", body: input }),

  /** Changes a PostgreSQL server; a null password keeps the stored one. */
  updatePostgresServer: (id: string, input: PostgresServerInput) =>
    request<PostgresServer>(`/api/v1/postgres-servers/${encodeURIComponent(id)}`, { method: "PUT", body: input }),

  /** Removes a PostgreSQL server; the data it sent stays until retention removes it. */
  deletePostgresServer: (id: string) =>
    request<undefined>(`/api/v1/postgres-servers/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** Every code source, by service, without tokens (ADR 0034). */
  codeSources: (signal?: AbortSignal) =>
    request<{ items: CodeSource[] }>("/api/v1/code-sources", { signal }).then((page) => page.items),

  /** Adds a code source; Admins only. */
  createCodeSource: (input: CodeSourceInput) =>
    request<CodeSource>("/api/v1/code-sources", { method: "POST", body: input }),

  /** Changes a code source; a null token keeps the stored one, an empty one removes it. */
  updateCodeSource: (id: string, input: CodeSourceInput) =>
    request<CodeSource>(`/api/v1/code-sources/${encodeURIComponent(id)}`, { method: "PUT", body: input }),

  /** Removes a code source. */
  deleteCodeSource: (id: string) =>
    request<undefined>(`/api/v1/code-sources/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** The choice of indexed log properties: what is indexed and why, what waits, and what is forbidden (ADR 0063). */
  logProperties: (signal?: AbortSignal) => request<LogIndexedProperties>("/api/v1/log-properties", { signal }),

  /** Pins a log property, so it is always indexed; Admins only. Its indexes are built in the background. */
  pinLogProperty: (name: string, kind: LogPropertyKind) =>
    request<LogIndexedProperty>("/api/v1/log-properties", { method: "POST", body: { name, kind } }),

  /** Unpins a log property; Admins only. Veyra keeps it only while queries ask for it. */
  unpinLogProperty: (name: string) =>
    request<undefined>(`/api/v1/log-properties?name=${encodeURIComponent(name)}`, { method: "DELETE" }),

  /** Forbids indexing a log property, pinned or not; Admins only. */
  forbidLogProperty: (name: string) =>
    request<undefined>("/api/v1/log-properties/forbidden", { method: "POST", body: { name } }),

  /** Allows a forbidden log property to be indexed again; Admins only. */
  allowLogProperty: (name: string) =>
    request<undefined>(`/api/v1/log-properties/forbidden?name=${encodeURIComponent(name)}`, { method: "DELETE" }),

  /** Every AI agent key, newest first, without secrets (ADR 0084); Admins only. */
  agentKeys: (signal?: AbortSignal) => request<AgentKey[]>("/api/v1/agent-keys", { signal }),

  /** Makes an AI agent key; the answer holds its secret, shown once. */
  createAgentKey: (input: AgentKeyInput) =>
    request<AgentKeyCreated>("/api/v1/agent-keys", { method: "POST", body: input }),

  /** Revokes an AI agent key; it stops at once. */
  revokeAgentKey: (id: string) =>
    request<undefined>(`/api/v1/agent-keys/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** What AI agents did over a window, added up per key, per tool, and per hour (ADR 0084). */
  agentActivityTotals: (params: URLSearchParams, signal?: AbortSignal) =>
    request<AgentActivityTotals>(`/api/v1/agent-activity/totals?${params}`, { signal }),

  /** A page of the calls AI agents made, newest first, without what they answered. */
  agentCalls: (params: URLSearchParams, signal?: AbortSignal) =>
    request<AgentCallPage>(`/api/v1/agent-activity/calls?${params}`, { signal }),

  /** One AI agent call with exactly what the agent got, kept 7 days. */
  agentCall: (id: string, signal?: AbortSignal) =>
    request<AgentCall>(`/api/v1/agent-activity/calls/${encodeURIComponent(id)}`, { signal }),

  /** The front ends the person sees, with whether each is connected (ADR 0087). */
  frontEnds: (signal?: AbortSignal) => request<FrontEnd[]>("/api/v1/front-ends", { signal }),

  /** Every browser app, by service and environment, without keys (ADR 0038); Admins only. */
  browserApps: (signal?: AbortSignal) => request<BrowserApp[]>("/api/v1/browser-apps", { signal }),

  /** Adds a browser app; the answer holds its send key, shown once. */
  createBrowserApp: (input: BrowserAppInput) =>
    request<BrowserAppKey>("/api/v1/browser-apps", { method: "POST", body: input }),

  /** Changes a browser app's name, service, environment, sites, or limits; its key stays. */
  updateBrowserApp: (id: string, input: BrowserAppInput) =>
    request<BrowserApp>(`/api/v1/browser-apps/${encodeURIComponent(id)}`, { method: "PUT", body: input }),

  /** Gives a browser app a new send key, shown once; the old key stops at once. */
  replaceBrowserAppKey: (id: string) =>
    request<BrowserAppKey>(`/api/v1/browser-apps/${encodeURIComponent(id)}/key`, { method: "POST" }),

  /** Removes a browser app; its key stops at once. */
  deleteBrowserApp: (id: string) =>
    request<undefined>(`/api/v1/browser-apps/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /**
   * The lines around a stack frame, read by the server from the service's repository (ADR 0034). A failure is an
   * `ApiError` whose body's `outcome` says why.
   */
  code: (
    frame: { service: string; file: string; line: number; method: string | null; revision: string | null },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ service: frame.service, file: frame.file, line: String(frame.line) });

    if (frame.method) {
      params.set("method", frame.method);
    }

    if (frame.revision) {
      params.set("revision", frame.revision);
    }

    return request<CodeView>(`/api/v1/code?${params}`, { signal });
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// The reads of ADR 0058's Advanced instruments (VEY-186): a service's latency map, routes, and route; a route's
// requests, their dots, and where their time goes; a SQL Server's waits by hour and the statements that waited.
// ---------------------------------------------------------------------------------------------------------------------

// Imported here so the block stays together and the list at the top is left as it is.
import type { Advice, ChartLine, PlanWarning } from "./types";

/** One step of a latency heat map: how many requests fell in each duration bucket. */
export interface LatencyColumn {
  /** The start of the step. */
  at: string;
  /** The requests per duration bucket, one per bound and one past the last. */
  counts: number[];
  /** The requests in the step. */
  requests: number;
  /** The step's 95th percentile in milliseconds; null without requests. */
  p95Ms: number | null;
}

/** A service's or route's latency heat map: steps across, duration buckets up. */
export interface LatencyMap {
  /** The range's name, or `custom`. */
  range: string;
  /** The width of a step in seconds. */
  bucketSeconds: number;
  /** The upper bounds of the duration buckets in milliseconds; the last bucket has none. */
  boundsMs: number[];
  /** One column per step, oldest first. */
  columns: LatencyColumn[];
  /** The requests over the window. */
  requests: number;
  /** The most requests in one cell, for the colour scale. */
  maxCount: number;
  /** The start of the window. */
  from: string;
  /** The end of the window. */
  to: string;
}

/** A route of a service over a window, as the routes table lists it. */
export interface RouteRow {
  /** The HTTP method, or null when the SDK sends none. */
  method: string | null;
  /** The route template, or `(none)`. */
  route: string;
  /** The requests over the window, or the pick. */
  requests: number;
  /** The requests per minute. */
  requestsPerMinute: number;
  /** The share of requests answered with a 5xx status; null without requests. */
  errorRatio: number | null;
  /** The median in milliseconds. */
  p50Ms: number | null;
  /** The 95th percentile in milliseconds. */
  p95Ms: number | null;
  /** The 99th percentile in milliseconds. */
  p99Ms: number | null;
  /** The time spent answering it in seconds, estimated from the histogram. */
  totalSeconds: number;
  /** Its share of the service's time. */
  shareOfTime: number | null;
  /** The requests per minute in the period before, of equal length. */
  usualRequestsPerMinute: number | null;
  /** The 95th percentile in the period before. */
  usualP95Ms: number | null;
  /** The 95th percentile per step over the whole window, for the sparkline. */
  p95: ChartLine;
}

/** Every route of a service, sorted on the server. */
export interface RouteTable {
  /** The range's name, or `custom`. */
  range: string;
  /** The width of a sparkline step in seconds. */
  bucketSeconds: number;
  /** The order, such as `-p95`. */
  sort: string;
  /** How many routes the service has; at most 500 are listed, 5 in Simple. */
  total: number;
  /** The routes. */
  routes: RouteRow[];
  /** The start of the window. */
  from: string;
  /** The end of the window. */
  to: string;
  /** The start of the pick the figures cover; the window's start without one. */
  pickFrom: string;
  /** The end of the pick. */
  pickTo: string;
}

/** One route's figures and charts. */
export interface RouteFigures {
  /** Its row, as the routes table lists it. */
  row: RouteRow;
  /** The 5xx share in the period before. */
  usualErrorRatio: number | null;
  /** p50, p95, and p99 per step, in milliseconds. */
  latency: ChartLine[];
  /** Requests per minute per step: ok, 4xx, and 5xx. */
  requests: ChartLine[];
  /** The range's name, or `custom`. */
  range: string;
  /** The width of a step in seconds. */
  bucketSeconds: number;
  /** The start of the window. */
  from: string;
  /** The end of the window. */
  to: string;
}

/** The call a request waited on longest. */
export interface RequestWait {
  /** `service`, `host`, or `database`. */
  kind: string;
  /** What it called. */
  target: string;
  /** The service called, when it is one. */
  service: string | null;
  /** How many calls. */
  calls: number;
  /** Their time in milliseconds. */
  ms: number;
}

/** One request of a route, from its server span. */
export interface RouteRequest {
  /** Its trace. */
  traceId: string;
  /** Its server span. */
  spanId: string;
  /** When it started. */
  start: string;
  /** How long it took in milliseconds. */
  durationMs: number;
  /** Whether it failed. */
  failed: boolean;
  /** Its HTTP status. */
  statusCode: number | null;
  /** The instance that answered it. */
  instance: string | null;
  /** Its environment. */
  environment: string | null;
  /** The spans of its trace. */
  spans: number | null;
  /** What it waited on longest. */
  waitingOn: RequestWait | null;
}

/** A route's requests, slowest or newest first. */
export interface RouteRequests {
  /** The requests read. */
  read: number;
  /** The most read: the newest within the window. */
  maxRead: number;
  /** `slowest` or `newest`. */
  order: string;
  /** The requests. */
  requests: RouteRequest[];
}

/** One dot of a route's request chart. */
export interface RequestPoint {
  /** Its trace, opened when the dot is. */
  traceId: string;
  /** Its server span. */
  spanId: string;
  /** When it started. */
  start: string;
  /** How long it took in milliseconds. */
  durationMs: number;
  /** Whether it failed. */
  failed: boolean;
}

/** A route's requests as dots: every failed and slow one, and a sample of the rest, chosen on the server. */
export interface RequestPoints {
  /** The dots. */
  points: RequestPoint[];
  /** The requests read. */
  read: number;
  /** The most read. */
  maxRead: number;
  /** The 95th percentile of those read, the line slow dots are above. */
  p95Ms: number | null;
  /** The failed requests read. */
  failed: number;
  /** The slow requests read. */
  slow: number;
}

/** One part of where a route's time goes. */
export interface TimePart {
  /** `service`, `host`, `database`, `own`, or `others`. */
  kind: string;
  /** What it called. */
  target: string;
  /** The service called, when it is one. */
  service: string | null;
  /** Calls per request. */
  callsPerRequest: number;
  /** Milliseconds per request. */
  msPerRequest: number;
  /** Milliseconds per request in the period before. */
  usualMsPerRequest: number | null;
  /** The most calls one request made. */
  mostPerRequest: number;
  /** Whether requests call it many times alike: an N+1. */
  nPlusOne: boolean;
  /** How many targets the part adds up; more than one for `others`. */
  targets: number;
  /** For a statement: whether it is named by its `db.query.summary` rather than its text. */
  summarized?: boolean;
}

/** Where a route's time goes, against the period before. */
export interface RouteTime {
  /** The requests read. */
  requests: number;
  /** The requests read in the period before. */
  usualRequests: number;
  /** The most read per period. */
  maxRequests: number;
  /** The average request in milliseconds. */
  averageMs: number | null;
  /** The average in the period before. */
  usualAverageMs: number | null;
  /** The parts, the largest first. */
  parts: TimePart[];
}

/** One row of the waits heat map: a wait type or category. */
export interface WaitRow {
  /** The type or category. */
  key: string;
  /** Its category. */
  category: string;
  /** What it means, in plain words. */
  simple: string;
  /** The wait types it adds up. */
  types: string[];
  /** The seconds waited over the window. */
  seconds: number;
  /** The average seconds per step with data. */
  averageSeconds: number | null;
  /** The seconds waited per step; null where the server sent nothing. */
  cells: (number | null)[];
  /** Whether only idle waits of the server's own tasks make it up. */
  system: boolean;
}

/** A SQL Server's waits per step, a row per wait type or category, the most waited first. */
export interface WaitsByHour {
  /** The range's name, or `custom`. */
  range: string;
  /** The width of a step in seconds. */
  bucketSeconds: number;
  /** `type` or `category`. */
  group: string;
  /** The start of every step, oldest first. */
  starts: string[];
  /** The rows. */
  rows: WaitRow[];
  /** How many rows there are before the limit. */
  total: number;
  /** The most seconds in one cell, for the colour scale. */
  maxSeconds: number;
  /** The start of the window. */
  from: string;
  /** The end of the window. */
  to: string;
}

/** The session a waiting statement was blocked by most often. */
export interface WaitBlocker {
  /** Its session. */
  sessionId: number;
  /** Its program. */
  program: string;
  /** Its host. */
  host: string;
  /** Its statement's query hash. */
  queryHash: string;
  /** Its statement, in words. */
  name: string;
  /** Its statement's text, or "hidden for your teams". */
  text: string;
  /** The reads it was seen blocking in. */
  samples: number;
}

/** A statement that waited in the pick. */
export interface WaitedStatement {
  /** Its query hash, which opens it on the Queries tab; empty for a command SQL Server gives none, as a backup. */
  queryHash: string;
  /** Its database. */
  database: string;
  /** What it does, in words; for a command, the command itself. */
  name: string;
  /** Its text, or "hidden for your teams". */
  text: string;
  /** The seconds it waited, estimated from reads every 30 seconds. */
  waitedSeconds: number;
  /** The reads it was seen waiting in. */
  samples: number;
  /** The sessions seen waiting on it. */
  sessions: number;
  /** Its runs over the pick, when the server reported them. */
  runs: number | null;
  /** The average wait per run in milliseconds. */
  averageWaitMs: number | null;
  /** The longest wait seen in milliseconds. */
  longestWaitMs: number;
  /** The wait types it waited on, the most seen first. */
  waitTypes: string[];
  /** Its plan hashes, each opening its plan. */
  plans: string[];
  /** The session that blocked it most often. */
  blockedBy: WaitBlocker | null;
  /** What its plans show. */
  findings: PlanWarning[];
  /** The tuning advisor's advice. */
  advice: Advice[];
  /** The command, such as `BACKUP DATABASE`, when SQL Server gives the work no query hash; empty for a statement. */
  command: string;
  /** The program that ran it most often, such as SQL Server Agent's job step. */
  program: string;
}

/** The statements that waited in a pick of the waits heat map. */
export interface WaitedStatements {
  /** The start of the pick. */
  from: string;
  /** The end of the pick. */
  to: string;
  /** The wait types picked; empty for every type. */
  types: string[];
  /** The waiting session reads read. */
  read: number;
  /** The most read, the newest first. */
  maxRead: number;
  /** The order, such as `-waited`. */
  sort: string;
  /** The statements. */
  statements: WaitedStatement[];
}

/** Which requests of a route: the service, and optionally its route, method, environment, window, and filters. */
export interface RouteRequestQuery {
  /** The service. */
  service: string;
  /** The route template. */
  route?: string;
  /** The HTTP method. */
  method?: string;
  /** The environment. */
  environment?: string;
  /** The start of the window, ISO 8601; the last hour by default. */
  from?: string;
  /** The end of the window. */
  to?: string;
  /** Only failed requests. */
  failed?: boolean;
  /** Only requests at least this long, in milliseconds. */
  minDurationMs?: number;
  /** Only requests at most this long. */
  maxDurationMs?: number;
}

/**
 * A query string of the values given; those left empty are left out, so the server applies its defaults. Arrays
 * repeat the parameter.
 */
function instrumentQuery(values: Record<string, string | number | boolean | string[] | undefined | null>): string {
  const params = new URLSearchParams();

  for (const [name, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      value.forEach((one) => params.append(name, one));
    } else if (value !== undefined && value !== null && value !== "" && value !== false) {
      params.set(name, String(value));
    }
  }

  const search = params.toString();

  return search ? `?${search}` : "";
}

/** The address of one of a service's route instruments. */
function servicePath(service: string, path: string, query: string): string {
  return `/api/v1/metrics/services/${encodeURIComponent(service)}${path}${query}`;
}

/** The query parameters of a route's requests. */
function requestParams(query: RouteRequestQuery): Record<string, string | number | boolean | undefined> {
  return {
    service: query.service,
    route: query.route,
    method: query.method,
    environment: query.environment,
    from: query.from,
    to: query.to,
    failed: query.failed,
    minDurationMs: query.minDurationMs,
    maxDurationMs: query.maxDurationMs,
  };
}

/** The reads of ADR 0058's Advanced instruments, as documented in docs/api/rest.md. */
export const instrumentsApi = {
  /**
   * A service's latency heat map, or one route's: requests per step and duration bucket. `steps` asks for about one
   * step per pixel; the server keeps it to 12–1,000 and to ADR 0015's steps.
   */
  latencyMap: (
    service: string,
    range: MetricRange,
    options: { environment?: string; route?: string; method?: string; steps?: number } = {},
    signal?: AbortSignal,
  ) =>
    request<LatencyMap>(servicePath(service, "/latency-map", instrumentQuery({ ...rangeParams(range), ...options })), {
      signal,
    }),

  /**
   * Every route of a service with its figures and sparkline, sorted on the server by `route`, `requests`, `errors`,
   * `p50`, `p95`, `p99`, or `share` (a minus in front for descending). A pick narrows the figures to part of the range.
   */
  serviceRoutes: (
    service: string,
    range: MetricRange,
    options: {
      environment?: string;
      steps?: number;
      sort?: string;
      pickFrom?: string;
      pickTo?: string;
      /** The shortest duration of picked heat map cells, in milliseconds. */
      pickLowMs?: number;
      /** The longest duration of picked heat map cells, in milliseconds; none for no upper bound. */
      pickHighMs?: number;
      simple?: boolean;
    } = {},
    signal?: AbortSignal,
  ) =>
    request<RouteTable>(servicePath(service, "/routes", instrumentQuery({ ...rangeParams(range), ...options })), {
      signal,
    }),

  /** One route's figures and charts, against the period before. */
  serviceRoute: (
    service: string,
    route: string,
    range: MetricRange,
    options: { environment?: string; method?: string; steps?: number } = {},
    signal?: AbortSignal,
  ) =>
    request<RouteFigures>(
      servicePath(service, "/route", instrumentQuery({ route, ...rangeParams(range), ...options })),
      { signal },
    ),

  /** A route's requests, `slowest` (default) or `newest` first, with what each waited on longest. */
  routeRequests: (query: RouteRequestQuery & { order?: "slowest" | "newest"; limit?: number }, signal?: AbortSignal) =>
    request<RouteRequests>(
      `/api/v1/traces/requests${instrumentQuery({ ...requestParams(query), order: query.order, limit: query.limit })}`,
      { signal },
    ),

  /** A route's requests as dots for its chart: every failed and slow one, and a sample of the rest. */
  routeRequestPoints: (query: RouteRequestQuery, signal?: AbortSignal) =>
    request<RequestPoints>(`/api/v1/traces/requests/points${instrumentQuery(requestParams(query))}`, { signal }),

  /** Where a route's time goes per request, against the period before. */
  routeTime: (
    query: Omit<RouteRequestQuery, "failed" | "minDurationMs" | "maxDurationMs">,
    signal?: AbortSignal,
    parts?: "all",
  ) =>
    request<RouteTime>(`/api/v1/traces/requests/time${instrumentQuery({ ...requestParams(query), parts })}`, {
      signal,
    }),

  /** A SQL Server's waits per step by wait `type` (default) or `category`; a week of hours by default. */
  waitsByHour: (
    engine: string,
    server: string,
    range: MetricRange | undefined,
    options: { steps?: number; group?: "type" | "category"; system?: boolean; limit?: number } = {},
    signal?: AbortSignal,
  ) =>
    request<WaitsByHour>(
      databasePath(engine, server, "/waits", {
        ...(range ? rangeParams(range) : {}),
        steps: options.steps?.toString(),
        group: options.group,
        system: options.system ? "true" : undefined,
        limit: options.limit?.toString(),
      }),
      { signal },
    ),

  /**
   * The statements that waited in a pick of the waits heat map, sorted on the server by `waited`, `runs`, `average`,
   * `longest`, `sessions`, or `plans` (a minus in front for descending).
   */
  waitedStatements: (
    engine: string,
    server: string,
    pick: { from: string; to: string; types?: string[]; sort?: string; limit?: number },
    signal?: AbortSignal,
  ) =>
    request<WaitedStatements>(
      `/api/v1/metrics/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}/waits/statements${instrumentQuery(
        { from: pick.from, to: pick.to, type: pick.types, sort: pick.sort, limit: pick.limit },
      )}`,
      { signal },
    ),
};
