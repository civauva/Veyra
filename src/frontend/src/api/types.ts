/**
 * Types of the Veyra REST API, as described in docs/api/rest.md. Field names match the JSON the API sends.
 */

/** A log severity, from the least to the most severe. */
export type Severity = "Unspecified" | "Trace" | "Debug" | "Information" | "Warning" | "Error" | "Fatal";

/** The severities a person can choose as a minimum, in order. */
export const selectableSeverities: readonly Severity[] = ["Debug", "Information", "Warning", "Error"];

/** A role from ADR 0008. Each includes everything the one before it can do. */
export type Role = "Viewer" | "Editor" | "Admin";

/** Whether the sign-in page offers single sign-on (VEY-13). */
export interface SingleSignOnOffer {
  /** Whether it is on and set up. */
  enabled: boolean;
  /** The provider's name on the button, such as `Microsoft`. */
  name: string;
}

/** What an Admin's test sign-in came to (VEY-13): who the provider said signed in, and what Veyra would do. */
export interface SingleSignOnTest {
  /** The provider's issuer. */
  issuer: string;
  /** The person's subject at the provider. */
  subject: string;
  /** The email it sent, or null. */
  email: string | null;
  /** The name it sent, or null. */
  name: string | null;
  /** The values of the roles claim it sent. */
  roles: string[];
  /** The role Veyra would give, or null when it would refuse. */
  role: Role | null;
  /** Whether the person has a Veyra user already. */
  existing: boolean;
  /** Why Veyra would refuse, as the sign-in page names it, or null. */
  problem: string | null;
  /** Whether single sign-on is switched on, so people may use it now. */
  enabled: boolean;
}

/** One record of the audit trail (VEY-100, ADR 0041). */
export interface AuditRecord {
  /** Its number in the chain. */
  sequence: number;
  /** When Veyra stored and chained it. */
  chainedAt: string;
  /** When it happened, as the sender recorded it. */
  time: string;
  /** The application that sent it. */
  service: string;
  /** Its environment, or null. */
  environment: string | null;
  /** What happened, such as `audit.role.granted`. */
  action: string;
  /** Who did it, or null. */
  actor: string | null;
  /** What it was done to, or null. */
  target: string | null;
  /** Whether it worked, or null. */
  outcome: string | null;
  /** The record's text. */
  body: string;
  /** The trace it happened in, or null. */
  traceId: string | null;
  /** The span it happened in, or null. */
  spanId: string | null;
  /** Every attribute; empty in a list, whole for one record. */
  attributes: Record<string, string>;
  /** The sender's resource attributes; empty in a list, whole for one record. */
  resourceAttributes: Record<string, string>;
  /** The hash of the record before it. */
  previousHash: string;
  /** Its own hash. */
  hash: string;
}

/** A check of the audit trail's hash chain (ADR 0041). */
export interface AuditCheck {
  /** When it ran. */
  at: string;
  /** How many records it read. */
  records: number;
  /** Whether every hash matched and no number was missing. */
  intact: boolean;
  /** The first record that did not match, or null. */
  firstBad: number | null;
  /** The newest record checked, or null. */
  lastSequence: number | null;
  /** Its hash, to copy elsewhere, or null. */
  lastHash: string | null;
}

/** A page of the audit trail, newest first (ADR 0041). */
export interface AuditPage {
  /** The records of the page. */
  records: AuditRecord[];
  /** The sequence number to ask for the next page with, or null at the end. */
  next: number | null;
  /** The latest check of the chain, or null before the first. */
  check: AuditCheck | null;
}

/** The signed-in user. */
export interface Session {
  /** The user's ID. */
  id: string;
  /** The email address the user signs in with. */
  email: string;
  /** The name shown in the UI. */
  displayName: string;
  /** What the user may do. */
  role: Role;
  /** The IANA time zone the user picked on the Account page, or null to use the browser's (VEY-22). */
  timeZone: string | null;
  /** Which look of the app to draw (ADR 0021). */
  look: LookChoice;
  /** Whether the person may read the audit trail: an Admin, or someone an Admin named (ADR 0041). */
  mayReadAudit?: boolean;
  /**
   * Whether dashboards show the panels that have nothing in the range (ADR 0054); they are hidden when false or left
   * out, as by servers older than the choice.
   */
  showEmptyPanels?: boolean;
  /**
   * Whether a list opened from the menu that holds only one item opens that item's page instead (VEY-202); off when
   * false or left out, as by servers older than the choice.
   */
  openOnlyItem?: boolean;
  /** The things the person pinned to the menu, as ids `kind:environment:name`, in the order pinned (ADR 0058). */
  pins?: string[];
  /** What the person may see and do (ADR 0047); left out by servers older than teams, when the role decides. */
  access?: AccessSummary;
  /**
   * The Admin who is viewing Veyra as this person (ADR 0047), while a read-only preview is on; left out otherwise.
   * Every change is refused with 403 until the preview ends.
   */
  previewBy?: { id: string; displayName: string };
}

/** A part of Veyra a team may open (ADR 0047). */
export type AccessAreaName =
  | "overview"
  | "logs"
  | "traces"
  | "metrics"
  | "databases"
  | "jobs"
  | "uptime"
  | "alerts"
  | "issues"
  | "topology"
  | "topology-maps"
  | "data-flow"
  | "integrations"
  | "settings"
  | "users"
  | "audit-trail";

/**
 * How far a person may go in an area. Topology, Data flow, Integrations, Settings, Users, and Audit trail take none
 * or view only in a team: only Admins change them, and the server answers 400 for edit there.
 */
export type AreaLevelName = "none" | "view" | "edit";

/** A kind of sensitive data a team shows or hides (ADR 0047). */
export type SensitiveKind = "sql-text" | "log-bodies" | "request-details";

/** What the signed-in person may see and do, from their role and teams (ADR 0047). */
export interface AccessSummary {
  /** Whether they are an Admin, who has every area and every block. */
  isAdmin: boolean;
  /** Their level per area; areas left out are none. An Admin has every area at edit. */
  areas: Partial<Record<AccessAreaName, AreaLevelName>>;
  /** Whether every team keeps them to the Simple view: the toggle is hidden and Topology and Data flow answer 403. */
  simpleOnly: boolean;
  /** Whether they see SQL statement text. */
  showSqlText: boolean;
  /** Whether they see log message bodies. */
  showLogBodies: boolean;
  /** Whether they see request details: attributes of logs and spans. */
  showRequestDetails: boolean;
  /** The environments they see, or null for every one. */
  environments: string[] | null;
  /** The systems (`system:<catalog id>`) and blocks (`kind:environment:name`) they see, or null for every one. */
  blocks: string[] | null;
  /** Their teams' names. */
  teams: string[];
}

/** One member of a team. */
export interface TeamMember {
  /** The person's ID. */
  userId: string;
  /** Whether their single sign-on group put them in, rather than an Admin by hand. */
  fromGroup: boolean;
}

/** A team from `GET /api/v1/teams` (ADR 0047): what its members see and may open. */
export interface Team {
  /** Its ID. */
  id: string;
  /** Its name, unique among the teams. */
  name: string;
  /** What it is for, or null. */
  description: string | null;
  /** Whether it is Everyone (today's access), which can be changed or left but not deleted. */
  builtIn: boolean;
  /** Its level per area; areas left out are none. */
  areas: Partial<Record<AccessAreaName, AreaLevelName>>;
  /** Whether it keeps its members to the Simple view. */
  simpleOnly: boolean;
  /** Whether it shows SQL statement text. */
  showSqlText: boolean;
  /** Whether it shows log message bodies. */
  showLogBodies: boolean;
  /** Whether it shows request details. */
  showRequestDetails: boolean;
  /** The environments it sees, or null for every one. */
  environments: string[] | null;
  /** The systems and blocks it sees, or null for every one. */
  blocks: string[] | null;
  /** The single sign-on group whose members it follows, or null. */
  singleSignOnGroup: string | null;
  /** Its members. */
  members: TeamMember[];
}

/** A team as an Admin makes or changes it (`POST /api/v1/teams`, `PUT /api/v1/teams/{id}`); members stay apart. */
export interface TeamRequest {
  /** Its name, 1 to 100 characters. */
  name: string;
  /** What it is for, at most 500 characters, or null. */
  description: string | null;
  /** Its level per area; view-only areas take none or view. */
  areas: Partial<Record<AccessAreaName, AreaLevelName>>;
  /** Whether it keeps its members to the Simple view. */
  simpleOnly: boolean;
  /** Whether it shows SQL statement text. */
  showSqlText: boolean;
  /** Whether it shows log message bodies. */
  showLogBodies: boolean;
  /** Whether it shows request details. */
  showRequestDetails: boolean;
  /** The environments it sees, at most 50, or null for every one. */
  environments: string[] | null;
  /** The systems and blocks it sees, at most 500, or null for every one. */
  blocks: string[] | null;
  /** The single sign-on group whose members it follows, or null. */
  singleSignOnGroup: string | null;
}

/** A person's effective access and where it comes from, from `GET /api/v1/users/{id}/access` (ADR 0047). */
export interface UserAccess {
  /** What they may see and do. */
  access: AccessSummary;
  /** Their teams. */
  teams: { id: string; name: string }[];
  /** Per area they may open, the teams that give that level; empty lists for an Admin, whose role gives it. */
  areaFrom: Partial<Record<AccessAreaName, string[]>>;
  /** Per sensitive kind, the teams that show it; an empty list when it is hidden. */
  sensitiveFrom: Record<SensitiveKind, string[]>;
  /** Each environment or block in their scope and the teams that give it; empty when they see everything. */
  scopeFrom: Record<string, string[]>;
}

/** The person's look, the instance's default, and whether people may choose (VEY-71). */
export interface LookChoice {
  /** The look the person picked, or null when they have not; kept even while choosing is off. */
  chosen: string | null;
  /** The look an Admin set for the instance. */
  default: string;
  /** Whether people may choose; when not, everyone sees the default. */
  mayChoose: boolean;
}

/** One stored log record. */
export interface LogEntry {
  /** The storage ID; only orders records with equal timestamps. */
  id: number;
  /** When the event happened, in ISO 8601 UTC. */
  timestamp: string;
  /** When the sender observed it. */
  observedTimestamp: string;
  /** The coarse severity. */
  severity: Severity;
  /** The severity as the sender wrote it. */
  severityText: string | null;
  /** The message; "hidden for your teams" when the person's teams hide log message bodies (ADR 0047). */
  body: string;
  /** The service that wrote the record. */
  serviceName: string;
  /** The environment, for example "production". */
  environment: string | null;
  /** The trace the record belongs to, in lower-case hex. */
  traceId: string | null;
  /** The span the record belongs to, in lower-case hex. */
  spanId: string | null;
  /** The record's own attributes. */
  attributes: Record<string, string>;
  /** The attributes of the resource that wrote it. */
  resourceAttributes: Record<string, string>;
  /** The host that wrote it, from the resource (ADR 0024); null or missing when the sender named none. */
  hostName?: string | null;
  /**
   * True when the person's teams hide request details (ADR 0047): the attributes and resource then hold only the keys
   * that say what sent the record and where it ran. Left out by servers older than teams.
   */
  attributesHidden?: boolean;
  /**
   * The line's event type: the hash of its message template, in 16 lower-case hex digits, as `type:` takes it
   * (ADR 0060 section 6). Null or missing when the sender sent no template.
   */
  eventType?: string | null;
  /**
   * The line's message template, such as "Order {OrderId} paid"; null or missing without one, or when the person's
   * teams hide log message bodies (ADR 0047).
   */
  template?: string | null;
}

/** One event type: a message template with how many lines it wrote over the window (ADR 0060 section 6). */
export interface LogEventType {
  /** The type, in 16 lower-case hex digits, as `type:` takes it. */
  type: string;
  /** The template; null when the person's teams hide log message bodies (ADR 0047). */
  template: string | null;
  /** When Veyra first stored a line of this type, in ISO 8601 UTC. */
  firstSeen: string;
  /** When Veyra last stored a line of this type. */
  lastSeen: string;
  /** Whether the type was first seen inside the window. */
  new: boolean;
  /** How many lines of the type the window holds. */
  records: number;
  /** The lines per bucket, one for each of the list's bucket starts. */
  buckets: number[];
}

/** The event types a query's lines fall into, as `GET /api/v1/logs/event-types` answers. */
export interface LogEventTypes {
  /** The types, in the order asked for: newest first, or most lines first. */
  items: LogEventType[];
  /** Whether more types matched than were listed. */
  more: boolean;
  /** Since when Veyra has kept event types, in ISO 8601 UTC; null before the first. */
  since: string | null;
  /** How long one bucket of the trends is, in seconds. */
  bucketSeconds: number;
  /** When each bucket starts. */
  bucketStarts: string[];
}

/** How many lines like an opened one came in one hour or day (ADR 0062). */
export interface LineCount {
  /** The start of the hour or day, in ISO 8601 UTC. */
  at: string;
  /** How many came. */
  count: number;
}

/** The deadlock a deadlock victim's line lost, on the SQL Server that recorded it (ADR 0062). */
export interface LineDeadlock {
  /** The server's engine, as its route names it. */
  engine: string;
  /** The server's name. */
  server: string;
  /** The deadlock. */
  deadlock: Deadlock;
}

/** What a known error in a line means and how to fix it, from Veyra's catalogue (ADR 0062). */
export interface LineDiagnosis {
  /** The catalogue entry, such as `sqlserver-deadlock-victim`. */
  id: string;
  /** What happened, in one sentence. */
  headline: string;
  /** Why it happened. */
  meaning: string;
  /** The steps that fix it, in order. */
  fix: string[];
  /** The SQL Server session the message names, or null. */
  session: number | null;
  /** The deadlock it lost, or null when none was found or the person may not see the server. */
  deadlock: LineDeadlock | null;
}

/** How often the service wrote lines like an opened one: lines with the same fixed parts (ADR 0062). */
export interface LineHistory {
  /** The query that finds them in Explore. */
  query: string;
  /** The 24 hours up to the line's own, oldest first. */
  hours: LineCount[];
  /** The last 14 days, oldest first. */
  days: LineCount[];
  /** When the first of them came in those days, or null. */
  firstSeen: string | null;
  /** The service's version on that first line, from `service.version`, or null. */
  firstVersion: string | null;
  /** The service's version on this line, or null. */
  version: string | null;
}

/** What Veyra knows about an opened line beyond what it carries (ADR 0062); a part it could not read is null. */
export interface LineInsight {
  /** What its error means and how to fix it. */
  diagnosis: LineDiagnosis | null;
  /** How often lines like it came. */
  history: LineHistory | null;
}

/** One page of log records. */
export interface LogsPage {
  /** The records, newest first. */
  items: LogEntry[];
  /** Pass it as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}

/** One bar of the log histogram. */
export interface HistogramBucket {
  /** The start of the bucket, in ISO 8601 UTC. */
  start: string;
  /** All matching records in the bucket. */
  total: number;
  /** Matching records at Error or worse. */
  errors: number;
  /** Matching records per level, by severity name (ADR 0024); missing levels have none. */
  levels?: Partial<Record<Severity, number>>;
}

/** How many records a service wrote in the window. */
export interface ServiceCount {
  /** The service name. */
  name: string;
  /** The number of matching records. */
  count: number;
}

/** Record counts over the time window, from `GET /api/v1/logs/summary`. */
export interface LogSummary {
  /** The bucket width in seconds. */
  bucketSeconds: number;
  /** The buckets, oldest first, one per interval even when empty. */
  buckets: HistogramBucket[];
  /** The busiest services, most first. Ignores the service filter. */
  services: ServiceCount[];
  /** The matching records of the whole window, added up on the server (VEY-68). */
  total: number;
  /** Those at Error or worse (VEY-68). */
  errors: number;
  /** The matching records of the whole window per level, by severity name (ADR 0024). */
  levels?: Partial<Record<Severity, number>>;
}

/** The field a term of a log query filters on (ADR 0024). */
export type LogQueryField =
  "service" | "environment" | "host" | "level" | "trace" | "span" | "stack" | "attribute" | "type" | "text";

/** One term of a log query, as the server located it in the text (`GET /api/v1/logs/parse`). */
export interface LogQueryTerm {
  /** What the term filters on; `text` for a word or a quoted phrase of the message. */
  field: LogQueryField;
  /**
   * `:` for "is", `!=` for "is not", `>`, `>=`, `<`, `<=` for comparisons (`level>=` is "this level or worse"),
   * `in` for a list, `has` for "carries the attribute"; null for a word or phrase of the message (ADR 0060).
   */
  op: LogQueryOp | null;
  /** The value, without quotes; for `in`, the values joined by commas. */
  value: string;
  /** The attribute's name, for an attribute term; null for the others. */
  key?: string | null;
  /** Where the term starts in the text, counted in characters from 0. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
  /** The values of an `in [...]` list; missing or null for other terms. */
  values?: string[] | null;
  /** Whether an unquoted `*` in the value matches anything (ADR 0060). */
  wildcard?: boolean;
  /** Whether the term stands under a `NOT` or `-`, so the lines must not match it. */
  negated?: boolean;
  /** Whether an `OR` stands over the term, so it is one of several alternatives. */
  alternative?: boolean;
}

/** The operators of a log query's term (ADR 0060). */
export type LogQueryOp = ":" | "!=" | ">" | ">=" | "<" | "<=" | "in" | "has";

/** A part of a log query's tree (ADR 0060): an `and`, an `or`, a `not`, or a term, and where it stands. */
export interface LogQueryNode {
  /** What the part is. */
  kind: "and" | "or" | "not" | "term";
  /** Where it starts in the text, brackets included. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
  /** The parts below an `and`, an `or`, or a `not`; null for a term. */
  operands: LogQueryNode[] | null;
  /** For a term, its index in `terms`; null otherwise. */
  term: number | null;
}

/** The terms of a parsed log query. */
export interface LogQueryParse {
  /** The terms in the order written. */
  terms: LogQueryTerm[];
  /** The tree of `AND`, `OR`, and `NOT` over the terms; null for an empty query. */
  tree?: LogQueryNode | null;
  /** Whether every term is ANDed plainly with `:` or `level>=` and no wildcard, so the chips alone can show it. */
  plain?: boolean;
  /** What the query counts after its terms, written after `|` (ADR 0060 section 1); null or missing without one. */
  stage?: LogQueryStage | null;
}

/** A field a log query's stage counts by or measures (ADR 0060 section 1). */
export interface LogQueryStageField {
  /** What the field is; `attribute` for a record's property. */
  field: "service" | "environment" | "host" | "level" | "attribute" | "text";
  /** The field as written; for a property, its name. */
  name: string;
  /** Where it starts in the query. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
}

/** What a measure of a log query's stage works out (ADR 0060 section 1). */
export type LogMeasureKind = "count" | "avg" | "min" | "max" | "p50" | "p90" | "p95" | "p99";

/** The measure of a log query's stage, such as `p95 of Elapsed`. */
export interface LogQueryMeasure {
  /** What it works out. */
  kind: LogMeasureKind;
  /** The measured property. */
  field: LogQueryStageField;
  /** Where it starts in the query. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
}

/** What a log query counts after its terms, such as `| count by Tenant, p95 of Elapsed` (ADR 0060 section 1). */
export interface LogQueryStage {
  /** The fields counted by, in order; empty for a measure alone. */
  groupBy: LogQueryStageField[];
  /** The measure, or null to count lines. */
  measure: LogQueryMeasure | null;
  /** Where the stage starts in the query, at its `|`. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
}

/** A measured property's figures over some lines; the percentiles within 2.2% when read from the counts. */
export interface LogNumberSummary {
  /** How many lines carried a number. */
  count: number;
  /** Their average. */
  avg: number;
  /** The least. */
  min: number;
  /** The greatest. */
  max: number;
  /** The median. */
  p50: number;
  /** The 90th percentile. */
  p90: number;
  /** The 95th percentile. */
  p95: number;
  /** The 99th percentile. */
  p99: number;
}

/** One group of a grouping of log lines (ADR 0060 section 8). */
export interface LogGroup {
  /** The value of each field counted by, in order; null for lines without an environment. Empty for the rest. */
  values: (string | null)[];
  /** How many lines. */
  records: number;
  /** The measure's figures over its lines; null without a measure. */
  measure: LogNumberSummary | null;
}

/** One bucket of a grouping's chart. */
export interface LogGroupBucket {
  /** When it starts, as an ISO instant. */
  start: string;
  /** The lines of each listed group, in the groups' order. */
  records: number[];
  /** The lines of the rest. */
  rest: number;
  /** The measure per listed group, null where a group has no lines; null without a measure. */
  measures: (number | null)[] | null;
}

/** A grouping of log lines, from `GET /api/v1/logs/groups` (ADR 0060 section 8). */
export interface LogGroups {
  /** `counts` when read from the counts kept as lines arrive, `records` when read from the lines. */
  source: "counts" | "records";
  /** The width of the chart's buckets. */
  bucketSeconds: number;
  /** What was counted by and measured. */
  stage: LogQueryStage;
  /** The groups with the most lines, most first, at most 20. */
  groups: LogGroup[];
  /** The other groups summed, without values; null when every group is listed. */
  rest: LogGroup | null;
  /** The chart's buckets, oldest first. */
  buckets: LogGroupBucket[];
  /** Every line counted, the rest included. */
  total: number;
  /** Whether a property had more values in an hour than the counts keep, so some of its lines are in the rest. */
  moreValues: boolean;
}

/** A name or a value the query bar may complete, from `GET /api/v1/logs/suggestions` (ADR 0060). */
export interface LogSuggestion {
  /** The property's name, or one of its values. */
  text: string;
  /** How many lines carried the name in the range read; null for a value. */
  records: number | null;
}

/** What the query bar may complete. */
export interface LogSuggestions {
  /** At most 20: names most lines first, values most recently seen first. */
  items: LogSuggestion[];
}

/**
 * Why the server refused a log query instead of running it slowly (`422`, ADR 0060), and how to ask instead.
 */
export interface LogQueryRefusal {
  /** What the query would do, ready to show. */
  title: string;
  /** How to ask instead, each ready to show; may be empty, as when a query ran past its time. */
  hints: string[];
  /** The longest range ending where the query's ends that would fit, in seconds; null when none would. */
  rangeSeconds: number | null;
}

/** The signals Explore shows under one query, one tab each (ADR 0058). */
export type ExploreSignal = "logs" | "traces" | "metrics";

/** A term of Explore's query that one signal cannot use, where it is, and why. */
export interface ExploreRefusal {
  /** Where the term starts in the text, counted in characters from 0. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
  /** Why the signal cannot use it, ready to show. */
  reason: string;
}

/** Whether one signal can read Explore's query. */
export interface ExploreSignalUse {
  /** Whether it can use every term, so its tab reads and counts. */
  usable: boolean;
  /** The terms it cannot use, in the order written. */
  refusals: ExploreRefusal[];
}

/** Explore's query parsed once for every signal (`GET /api/v1/explore/parse`, ADR 0058). */
export interface ExploreParse {
  /** The terms in the order written. */
  terms: LogQueryTerm[];
  /** How each signal reads them. */
  signals: Record<ExploreSignal, ExploreSignalUse>;
  /** The tree of `AND`, `OR`, and `NOT` over the terms (ADR 0060); null for an empty query. */
  tree?: LogQueryNode | null;
  /** Whether every term is ANDed plainly, so the chips alone can show the query. */
  plain?: boolean;
  /** What the query counts after its terms, for the Logs tab's groups (ADR 0060 section 8); null without one. */
  stage?: LogQueryStage | null;
}

/** How many records a tab of Explore holds for its query: the total its own list reads (ADR 0058). */
export interface ExploreCount {
  /** How many match, or how many were counted when the count stops at its bound. */
  count: number;
  /** Whether more match than were counted, so the tab shows the count with a plus, such as "3,200+". */
  more: boolean;
  /** The most the count reads, or null when it counts every one. */
  bound: number | null;
}

/** A saved view of a screen's query (ADR 0024): the query, not the time range. */
export interface SavedView {
  /** The view's ID. */
  id: string;
  /** Its name. */
  name: string;
  /** The screen it belongs to; `logs` in this version. */
  screen: string;
  /** The query text. */
  query: string;
  /** Whether everyone may open it. */
  shared: boolean;
  /** Whether the signed-in person owns it, and so may change or delete it. */
  mine: boolean;
  /** Who owns it, for a view shared by someone else. */
  ownerName: string | null;
}

/** What a person sends to save a view. */
export interface SavedViewInput {
  /** The name, 1 to 80 characters. */
  name: string;
  /** The screen it belongs to. */
  screen: string;
  /** The query text. */
  query: string;
  /** Whether everyone may open it. */
  shared: boolean;
}

/** An ingestion key, without its secret. */
export interface IngestionKey {
  /** The key's ID. */
  id: string;
  /** What the key is for. */
  name: string;
  /** The start of the key, safe to show. */
  displayPrefix: string;
  /** The environments the key may send data for; null means all. */
  environments: string[] | null;
  /** When the key was created. */
  createdAt: string;
  /** When the key stops working by itself. */
  expiresAt: string | null;
  /** When the key was revoked. */
  revokedAt: string | null;
  /** When a sender last used it. */
  lastUsedAt: string | null;
  /** The lowest level of log line the key keeps (ADR 0060, section 7); lower lines are dropped. Null keeps all. */
  minimumLevel?: Severity | null;
}

/** A newly created ingestion key, with the secret that is shown only once. */
export interface CreatedIngestionKey {
  /** The key's ID. */
  id: string;
  /** What the key is for. */
  name: string;
  /** The start of the key. */
  displayPrefix: string;
  /** The full key to configure in the sender. */
  secret: string;
}

/**
 * How serious an alert is (ADR 0061): Critical (red) means act now, Warning (amber) needs care within a day, Advice
 * (blue) is a recommendation that is never sent and never counts against health.
 */
export type AlertSeverity = "Advice" | "Warning" | "Critical";

/**
 * The built-in alert rules (ADR 0012, ADR 0018) and the unit of their measurements: `error-rate` a ratio of records
 * from 0 to 1, `latency-p95` seconds, `disk-space` a share of a disk from 0 to 1, `disk-filling` days until a disk
 * is full, `container-restarts` restarts in 15 minutes, `container-memory` a share of a container's memory limit
 * from 0 to 1, `db-blocking` sessions, `db-deadlocks` deadlocks, `db-long-query` and `db-backup-age` seconds,
 * `db-agent-job` 1 for a failed run, `db-connections` a share of the server's maximum connections from 0 to 1, and
 * `db-wraparound` a database's transaction ID age of the wraparound limit from 0 to 1, and `agent-loss` the times a
 * Veyra agent refused or dropped telemetry in 10 minutes (ADR 0032), `agent-outdated` the releases an agent is behind
 * the one this Veyra installs (VEY-127), `n-plus-one` the most calls of one database
 * statement in one request of a route (ADR 0035), and `new-issue` 1 for a new issue or 2 for one that came back after
 * it was resolved (ADR 0036), `uptime-down` the seconds an uptime check has been down, and `certificate-expiry` the
 * days before an HTTPS check's certificate expires (ADR 0049), and `job-failed` 1 for a traced job whose latest
 * finished run failed and 0 once a later run succeeded (ADR 0059). The catalog rules (ADR 0020) word themselves from
 * {@link CatalogRule}. A rule on a person's own log query (ADR 0060) is `log:` and its ID, see {@link LogRuleKey}.
 */
export type AlertRule =
  | LogRuleKey
  | "error-rate"
  | "latency-p95"
  | "n-plus-one"
  | "disk-space"
  | "disk-filling"
  | "container-restarts"
  | "container-memory"
  | "agent-loss"
  | "agent-outdated"
  | "not-reporting"
  | "uptime-down"
  | "certificate-expiry"
  | "new-issue"
  | "job-failed"
  | "db-blocking"
  | "db-deadlocks"
  | "db-long-query"
  | "db-backup-age"
  | "db-agent-job"
  | "db-connections"
  | "db-wraparound"
  | "db-head-blocker"
  | "db-open-transaction"
  | "db-tempdb-session"
  | "db-plan-regression"
  | "db-offline"
  | "db-log-full"
  | "db-vlf-count"
  | "db-volume-space"
  | "db-log-backup-age"
  | "db-log-chain"
  | "db-checkdb-age"
  | "db-damaged-pages"
  | "db-cpu"
  | "db-cpu-other"
  | "db-workers"
  | "db-grants-pending"
  | "db-os-memory-low"
  | "db-memory-dump"
  | "db-agent-stopped"
  | "db-restart"
  | "db-unsupported"
  | "db-job-overrun"
  | "db-job-late"
  | "db-severe-error"
  | "db-memory-error"
  | "db-login-failures"
  | "db-ag-unhealthy"
  | "db-ag-queue"
  | "db-ag-sync"
  | "db-ag-failover"
  | "db-logshipping";

/**
 * The rule name of the alerts of a rule on a log query (ADR 0060): `log:` and the rule's ID. Its measurement is the
 * lines the query matched in the rule's window.
 */
export type LogRuleKey = `log:${string}`;

/** How a catalog rule's values are shown (ADR 0020). */
export type CatalogUnit = "seconds" | "ratio" | "count" | "bytes" | "days" | "flag";

/**
 * A catalog rule as the screens word its alerts (ADR 0020): one entry instead of words written per rule, from
 * `GET /api/v1/alerts/catalog`.
 */
export interface CatalogRule {
  /** The rule's name as alerts store it, such as `db-head-blocker`. */
  id: AlertRule;
  /** Its name on screens, such as "Head blocker". */
  name: string;
  /** What it watches. */
  description: string;
  /** How its values are shown. */
  unit: CatalogUnit;
  /** For a count, what is counted, in the singular. */
  noun: string | null;
  /** What is wrong, with `{server}`, `{part}`, and `{value}` to fill in. */
  headline: string;
  /** Where it stands once resolved, with the same placeholders. */
  recovery: string;
  /** What a part of the server is for this rule, such as "Database", or null. */
  partLabel: string | null;
  /** Whether a lower value is worse. */
  lowerIsWorse: boolean;
  /** Whether it runs. */
  enabled: boolean;
  /** The warning level in its unit, or null for none. */
  warning: number | null;
  /** The critical level in its unit. */
  critical: number;
  /** What its alert means and why it matters, with `{server}` and `{part}` to fill in (VEY-60). */
  meaning: string;
  /** What to do to resolve its alert, in order. */
  steps: FixStep[];
}

/**
 * One thing a person does to resolve an alert (VEY-60). In a script, `{part}` is filled in so that it is safe inside
 * `N'…'`, and `[{part}]` as a bracketed name.
 */
export interface FixStep {
  /** What to do and why, with `{server}` and `{part}` to fill in. */
  text: string;
  /** A query or command to run, or null. */
  script: string | null;
}

/**
 * What a block is (ADR 0018): a service seen in its logs or metrics, a host, a database server named by its engine
 * and server such as `microsoft.sql_server sql-prod-01`, a container, or an uptime check named within its environment
 * (ADR 0049).
 */
export type BlockKind = "service" | "host" | "database" | "container" | "check";

/** What an alert is about (ADR 0012). */
export interface AlertBlock {
  /** A service or a host. */
  kind: BlockKind;
  /** The service or host name. */
  name: string;
  /** The part of the block, for example a disk's mount point; null for none. */
  part: string | null;
  /** The block's identity on the home, for example `host:production/web-01`. */
  id: string;
}

/** The weather of an environment: clear without alerts, showers with warnings only, storm with any critical. */
export type ConditionKind = "Clear" | "Showers" | "Storm";

/** The state of one block, set only by alerts. Advice counts against nothing, so a block with only advice is Ok. */
export type BlockHealth = "Ok" | "Warning" | "Critical" | "Unknown";

/**
 * The state of one area of a thing's page from the open alerts that belong to it (ADR 0058, ADR 0061): its dot is red
 * when critical, amber at warning, and blue when only advice is open.
 */
export type AreaHealth = "Ok" | "Advice" | "Warning" | "Critical";

/** One environment pill. */
export interface HomeEnvironment {
  /** The environment name. */
  name: string;
  /** Its weather. */
  condition: ConditionKind;
  /** The share of its records that are errors right now, from 0 to 1; null without records. */
  errorRatio: number | null;
}

/** The environment switcher's list from `GET /api/v1/home/environments` (VEY-67). */
export interface EnvironmentChoices {
  /** The choice of every environment together, with the worst weather of any; null when the search leaves it out. */
  all: { condition: ConditionKind } | null;
  /** The environments whose names hold the search, by name. */
  environments: HomeEnvironment[];
}

/** One alert in the Needs you pane, or one resolved recently. */
export interface HomeAlert {
  /** Its number in the Needs you pane, from 1; null when resolved. */
  n: number | null;
  /** The alert ID. */
  id: string;
  /** The block it is about, for example `service:production/payments-gateway` or `host:production/web-01`. */
  block: string;
  /** The service name, for service alerts; null for host alerts. */
  service: string | null;
  /** What it is about: a service or a host (ADR 0012). */
  kind: BlockKind;
  /** The service or host name. */
  name: string;
  /** The part of the block, for example a disk's mount point; null for none. */
  part: string | null;
  /** The environment; null when the sender set none. */
  environment: string | null;
  /** The rule that raised it. */
  rule: AlertRule;
  /** The current, or last, severity. */
  severity: AlertSeverity;
  /** The latest measurement, in the rule's unit (see {@link AlertRule}). */
  value: number;
  /** The worst measurement while it was open. */
  peak: number;
  /** The threshold of its severity. */
  threshold: number;
  /** The window the rule measures over, in seconds. */
  windowSeconds: number;
  /** When it opened. */
  since: string;
  /** When it resolved; null while open. */
  resolvedAt: string | null;
  /**
   * The incident it is in while that incident is not resolved (ADR 0026), so the Overview shows the alerts of one
   * incident as one line (ADR 0058); null or missing otherwise.
   */
  incidentId?: string | null;
  /** The thing it is about, `kind:environment:name` as its page names it (ADR 0058); null or missing when unknown. */
  thing?: string | null;
}

/** One monitored thing: a service seen in its logs, or a host with an open alert. */
export interface HomeBlock {
  /** Stable identity. */
  id: string;
  /** What it is. */
  kind: BlockKind;
  /** The display name. */
  name: string;
  /** Its environment. */
  environment: string | null;
  /** Its state, from its open alerts only. */
  health: BlockHealth;
  /** The alerts behind the state. */
  alertIds: string[];
  /** Its records in the last five minutes; 0 for hosts. */
  records: number;
  /** Its error records in the last five minutes; 0 for hosts. */
  errors: number;
  /** The share of errors; null without records. */
  errorRatio: number | null;
}

/** The expected load of a coming hour. */
export interface ExpectedHour {
  /** The start of the hour. */
  start: string;
  /** Its usual record count relative to an average hour; null while still learning. */
  load: number | null;
}

/** Log storage and when it reaches its budget. */
export interface HomeStorage {
  /** All stored logs, indexes included. */
  usedBytes: number;
  /** The configured budget; null when none is set. */
  budgetBytes: number | null;
  /** The average size of a full day; null before the first full day. */
  dailyBytes: number | null;
  /** How many whole days are kept before today. */
  retentionDays: number;
  /** Days until the budget is reached; null when it is not reached or not known. */
  daysUntilBudget: number | null;
  /** Whether the budget is reached before retention removes old days; null when not known. */
  reachesBudget: boolean | null;
}

/** The home snapshot from `GET /api/v1/home` (docs/api/rest.md). */
export interface HomeSnapshot {
  /** The environment shown; null for all. */
  environment: string | null;
  /** When the snapshot was taken. */
  at: string;
  /** Every environment seen recently, by name. */
  environments: HomeEnvironment[];
  /** The weather, where it is, and the error ratio behind it. */
  condition: { kind: ConditionKind; over: string | null; errorRatio: number | null };
  /** Blocks per state, for the master lights. */
  counts: { critical: number; warning: number; ok: number; unknown: number };
  /** Open alerts, numbered: criticals first, then oldest first. */
  alerts: HomeAlert[];
  /** Alerts resolved in the last 24 hours, newest first. */
  resolved: HomeAlert[];
  /** Every service seen in the last hour or with an open alert, by name, then every host with an open alert. */
  blocks: HomeBlock[];
  /** The key metrics over the last few minutes. */
  metrics: {
    errorRatio: number | null;
    ingestPerSecond: number;
    records: number;
    windowSeconds: number;
    /** HTTP request durations from metrics; null when no service sends them. */
    latency: HomeLatency | null;
  };
  /** The past hours observed and the coming hours expected. */
  hourly: {
    observed: HistogramBucket[];
    expected: ExpectedHour[];
    daysOfHistory: number;
    /** The records of the observed hours, added up on the server (VEY-68). */
    records: number;
    /** The records at Error or worse of the observed hours (VEY-68). */
    errors: number;
    /** The average records of an hour past, without the hour still filling, which scales the expected hours. */
    averageRecords: number;
  };
  /**
   * Log storage and its outlook; null for a person whose teams see only some environments or blocks, as it covers the
   * whole installation (ADR 0047).
   */
  storage: HomeStorage | null;
  /** Every disk watched through host metrics: those that fill soonest first, then the fullest. */
  disks: HomeDisk[];
  /** What the dashboards show of the estate, worked out on the server (VEY-68). */
  estate: HomeEstate;
}

/** How many blocks are at each health. */
export interface HealthCounts {
  /** With an open critical alert. */
  critical: number;
  /** With an open warning and no critical alert. */
  warning: number;
  /** Without an open alert. */
  ok: number;
  /** Whose health is not known. */
  unknown: number;
}

/** The home's estate, outlook, and counts, worked out on the server so the dashboards only lay them out (VEY-68). */
export interface HomeEstate {
  /** The services, by name. */
  services: HomeBlock[];
  /** The same services, criticals first, then warnings, then the rest, for a home with room for only some. */
  servicesWorstFirst: HomeBlock[];
  /** How many services are at each health. */
  serviceCounts: HealthCounts;
  /** The hosts that have an open alert or report disks, by name. */
  hosts: HomeHostTile[];
  /** How many hosts are at each health. */
  hostCounts: HealthCounts;
  /** The database servers that have an open alert, by name. */
  databases: HomeBlock[];
  /** How many database servers are at each health. */
  databaseCounts: HealthCounts;
  /** The disks that fill within 30 days and have no open alert. */
  diskOutlook: HomeDiskOutlook;
  /** How many of the open alerts the home tells are critical, and how many warnings. */
  alertCounts: { criticals: number; warnings: number };
}

/** One host tile of the home. */
export interface HomeHostTile {
  /** The host name. */
  name: string;
  /** Its worst state from its open alerts. */
  health: BlockHealth;
  /** The disk it draws: the one that fills soonest within 30 days, or else its fullest; null without disk metrics. */
  disk: HomeDisk | null;
  /** Whether that disk fills within 30 days, so the tile says when instead of how full. */
  filling: boolean;
}

/** The home's disk outlook. */
export interface HomeDiskOutlook {
  /** The disks that fill within 30 days and have no open alert, the soonest first. */
  filling: HomeDisk[];
  /** How many hosts report disks. */
  hosts: number;
  /** Whether disks fill within 30 days but every one has an open alert, which Needs you tells instead. */
  allAlerted: boolean;
}

/** How fast the environment answers HTTP requests over the last five minutes. */
export interface HomeLatency {
  /** The 95th percentile of every service together, in seconds. */
  p95Seconds: number;
  /** The service with the highest 95th percentile. */
  slowestService: string;
  /** Its 95th percentile, in seconds. */
  slowestP95Seconds: number;
  /** How many services sent request durations. */
  services: number;
}

/** A disk watched through host metrics. */
export interface HomeDisk {
  /** The host. */
  host: string;
  /** Where the filesystem is mounted. */
  mountpoint: string;
  /** The share in use, from 0 to 1. */
  ratio: number;
  /** When it is full at the pace of the last day, in days; null when it is not filling. */
  daysUntilFull: number | null;
}

/** What changed about an alert. */
export type AlertEventKind = "Opened" | "Escalated" | "Eased" | "Resolved" | "Ignored";

/** How a notification channel delivers. */
export type ChannelKind = "Webhook" | "Email";

/**
 * Where one message to one channel stands. Skipped marks a message that was not sent because nothing needed it any
 * more, with its reason (ADR 0064).
 */
export type DeliveryState = "Pending" | "Sent" | "Failed" | "Skipped";

/** How a channel is told (ADR 0064): one message per incident, or one per alert event. */
export type ChannelSendMode = "Incident" | "Alert";

/** What an incident message tells a channel (ADR 0064). */
export type IncidentNotice = "Opened" | "Worsened" | "Reminder" | "Acknowledged" | "Resolved";

/** The waits a channel may keep before sending a level, in minutes; 0 sends at once (ADR 0064). */
export type ChannelWaitMinutes = 0 | 2 | 5 | 15;

/** How often a channel is reminded of an unacknowledged Critical incident, in hours; 0 never (ADR 0064). */
export type ChannelRemindHours = 0 | 1 | 4 | 12 | 24;

/**
 * The area an alert belongs to, which a channel may take or leave (ADR 0065): Services (except jobs'), Databases
 * (except SQL Agent jobs'), Hosts and their disks, Containers, Uptime checks and certificates, Jobs, and Veyra's own.
 */
export type ChannelArea = "Services" | "Databases" | "Hosts" | "Containers" | "Uptime" | "Jobs" | "Veyra";

/** Who a shared channel is for (ADR 0065). */
export interface ChannelAudience {
  /** The team's ID, or null for everyone. A team's channel hears only of the blocks the team sees. */
  team: string | null;
}

/**
 * A channel's quiet hours (ADR 0065): a Warning due in them waits until they end; a Critical always goes at once. They
 * may cross midnight, as 22:00 until 07:00 does.
 */
export interface ChannelQuietHours {
  /** When they start, `HH:mm`. */
  from: string;
  /** When they end, `HH:mm`. */
  until: string;
  /** The IANA time zone the times are in, such as `Europe/Berlin`. */
  timeZone: string;
  /** Whether Saturdays and Sundays are quiet all day too. */
  weekends: boolean;
}

/** One message to one channel: about an alert event, or about an incident (ADR 0064). */
export interface AlertDelivery {
  /** The channel's ID. */
  channelId: string;
  /** The channel's name. */
  channelName: string;
  /** Webhook or email. */
  channelKind: ChannelKind;
  /** Pending, sent, or failed for good. */
  state: DeliveryState;
  /** How many tries were made. */
  attempts: number;
  /** When the last try ended. */
  lastAttemptAt: string | null;
  /** The HTTP status of the last webhook try. */
  lastStatus: number | null;
  /** Why the last try failed. */
  lastError: string | null;
  /** When the next try is due, while pending. */
  nextAttemptAt: string | null;
  /** When the channel accepted it. */
  sentAt: string | null;
  /** Why it was not sent, such as "resolved within the wait", for a skipped message; null otherwise (ADR 0064). */
  skipReason: string | null;
  /** What an incident message tells; null for a message about an alert event (ADR 0064). */
  notice: IncidentNotice | null;
}

/** One change of an alert, with the messages it caused. */
export interface AlertEvent {
  /** What changed. */
  kind: AlertEventKind;
  /** The severity after the change; for resolved, the last one. */
  severity: AlertSeverity;
  /** The measurement that caused it, in the rule's unit. */
  value: number;
  /** When it happened. */
  at: string;
  /** One message per channel. */
  deliveries: AlertDelivery[];
  /** Who ignored it, for an ignored alert (ADR 0031); null or absent when a rule changed it. */
  by?: string | null;
}

/** A rule ignored on one target, on one part of it or on every part (ADR 0031). */
export interface AlertIgnore {
  /** The ignore's ID, to undo it. */
  id: string;
  /** The rule it quiets. */
  rule: AlertRule;
  /** The kind of block. */
  kind: BlockKind;
  /** The block's name, as its alerts name it. */
  name: string;
  /** The part it covers, such as a disk; null for every part. */
  part: string | null;
  /** When it ends; null until someone undoes it. */
  until: string | null;
  /** When it was made. */
  at: string;
  /** Who made it. */
  by: string;
}

/** What to ignore, and for how long (ADR 0031). */
export interface AlertIgnoreRequest {
  /** The rule. */
  rule: AlertRule;
  /** The kind of block. */
  kind: BlockKind;
  /** The block's name. */
  name: string;
  /** The part, to ignore one line only; null for every part. */
  part: string | null;
  /** How many hours; null until someone undoes it. */
  hours: number | null;
}

/** One point of the alert's error-rate chart. */
export interface AlertPoint {
  /** The end of the bucket. */
  at: string;
  /** Records in the bucket. */
  total: number;
  /** Error records in the bucket. */
  errors: number;
  /** Records in the rule's window ending here. */
  windowTotal: number;
  /** Error records in that window. */
  windowErrors: number;
  /** The error ratio the rule saw here; null without records. */
  ratio: number | null;
}

/** The most frequent error messages of the alert. */
export interface MessageGroup {
  /** The message. */
  message: string;
  /** How many records have it. */
  count: number;
  /** The oldest of them. */
  first: string;
  /** The newest of them. */
  last: string;
}

/** The disk of a disk alert, with its week and the host's other disks. */
export interface AlertDisk {
  /** The disk's mount point. */
  mountpoint: string;
  /** The share in use now; null when the host no longer reports it. */
  ratio: number | null;
  /** The bytes in use now. */
  usedBytes: number | null;
  /** The disk's size. */
  totalBytes: number | null;
  /** When it is full at the pace of the last day; null when not filling. */
  daysUntilFull: number | null;
  /** The width of each point. */
  bucketSeconds: number;
  /** The start of the chart: a week before the alert opened. */
  from: string;
  /** The end of the chart. */
  to: string;
  /** The share in use per point; null where nothing was measured. */
  points: { at: string; ratio: number | null }[];
  /** Every disk of the host now, fullest first. */
  disks: { mountpoint: string; ratio: number; daysUntilFull: number | null }[];
}

/** One route of a latency alert's service while it was open. */
export interface AlertRoute {
  /** The HTTP method, when sent. */
  method: string | null;
  /** The route template. */
  route: string;
  /** Requests per second. */
  requestsPerSecond: number;
  /** The 95th percentile, in seconds. */
  p95Seconds: number | null;
  /** The share of 5xx answers. */
  serverErrorRatio: number | null;
}

/** The request durations of a latency alert's service around the alert. */
export interface AlertLatency {
  /** The width of each point. */
  bucketSeconds: number;
  /** The start of the first point. */
  from: string;
  /** The end of the last point. */
  to: string;
  /** The median, the 95th percentile, and the requests per point. */
  points: { at: string; p50Seconds: number | null; p95Seconds: number | null; requests: number }[];
  /** Its routes while the alert was open, slowest first. */
  routes: AlertRoute[];
}

/** One alert from `GET /api/v1/alerts/{id}` (docs/api/rest.md). */
export interface AlertDetails {
  /** The alert ID. */
  id: string;
  /** The channels it told, each once, in the order they were first told (VEY-68). */
  told: { id: string; name: string }[];
  /** The rule that raised it. */
  rule: AlertRule;
  /** The environment; null when the sender set none. */
  environment: string | null;
  /** What it is about. */
  block: AlertBlock;
  /** The service, for service alerts; null for host alerts. */
  service: string | null;
  /** The severity now, or the last one. */
  severity: AlertSeverity;
  /** The highest severity it ever had. */
  worst: AlertSeverity;
  /** The latest measurement, in the rule's unit. */
  value: number;
  /** The worst measurement: the highest, or for days until full the lowest. */
  peak: number;
  /** When the peak was measured; null for alerts from before Veyra recorded it. */
  peakAt: string | null;
  /** The threshold of the current severity. */
  threshold: number;
  /** The rule's advice threshold; null for a rule without advice (ADR 0061). */
  adviceThreshold: number | null;
  /** The rule's warning threshold; null for a rule without warnings. */
  warningThreshold: number | null;
  /** The rule's critical threshold; null for a rule without critical alerts. */
  criticalThreshold: number | null;
  /** Where a warning of the rule ends. */
  clearThreshold: number;
  /** Whether a lower measurement is worse, as for days until full. */
  lowerIsWorse: boolean;
  /** The rule's window in seconds. */
  windowSeconds: number;
  /** For the error-rate rule, the fewest records before it judges a service; otherwise null. */
  minimumRecords: number | null;
  /** For the latency rule, the fewest requests before it judges a service; otherwise null. */
  minimumRequests: number | null;
  /** When it opened. */
  openedAt: string;
  /** When it was last measured. */
  updatedAt: string;
  /** When it resolved; null while open. */
  resolvedAt: string | null;
  /** What happened, oldest first. */
  events: AlertEvent[];
  /** For the error-rate rule, the error rate around the alert; otherwise null. */
  series: { bucketSeconds: number; from: string; to: string; points: AlertPoint[] } | null;
  /** For the error-rate rule, the most frequent error messages; otherwise empty. */
  topErrors: MessageGroup[];
  /** For the disk rules, the disk; otherwise null. */
  disk: AlertDisk | null;
  /** For the latency rule, the request durations; otherwise null. */
  latency: AlertLatency | null;
  /**
   * For a database server's severe error, memory error, and failed login rules, the errors they counted, newest
   * first; otherwise null or absent (VEY-61).
   */
  serverErrors?: ServerError[] | null;
  /** The incident the alert belongs to (ADR 0026); null or absent when it belongs to none. */
  incidentId?: string | null;
  /** That incident's key, such as "INC-42". */
  incidentKey?: string | null;
  /**
   * What Veyra saw of the machine and SQL Server's memory over the alert's last day, for a low-memory alert; otherwise
   * null or absent (VEY-106).
   */
  memory?: MemoryDetails | null;
  /**
   * For a database server or host that stopped reporting, why, as the Veyra agent tells it now; otherwise null or
   * absent (VEY-249).
   */
  silence?: SilenceDetails | null;
  /**
   * For a failed traced job, the job's id as the Jobs list gives it, so the alert opens the job's own page (ADR 0059);
   * otherwise null or absent.
   */
  jobId?: string | null;
  /**
   * For an alert on a log query, its rule and the lines it matched around the alert (ADR 0060); otherwise null or
   * absent.
   */
  logRule?: LogRuleDetails | null;
}

/** When a rule on a log query alerts: on more matching lines than its count, or on fewer (ADR 0060). */
export type LogRuleComparison = "above" | "below";

/** A rule's level as the editor sends it (ADR 0061). */
export type LogRuleSeverity = "critical" | "warning" | "advice";

/** An alert rule on a person's own log query (ADR 0060 section 5), from `GET /api/v1/alerts/log-rules`. */
export interface LogRule {
  /** Its ID. */
  id: string;
  /** The rule name of its alerts, `log:` and its ID. */
  rule: LogRuleKey;
  /** Its name. */
  name: string;
  /** The log query whose lines count. */
  query: string;
  /** The only environment whose lines count, or null for every one. */
  environment: string | null;
  /** What its alert is on. */
  subjectKind: "service" | "host";
  /** The service's or host's name. */
  subjectName: string;
  /** How far back it counts, 1 to 60 minutes. */
  windowMinutes: number;
  /** Whether it alerts on more lines than its count or on fewer. */
  comparison: LogRuleComparison;
  /** The count it compares with. */
  threshold: number;
  /** Its level. */
  severity: LogRuleSeverity;
  /** What its alert means. */
  meaning: string;
  /** How to fix what it found. */
  fix: string;
  /** Whether it is checked. */
  enabled: boolean;
  /** The channels it sends to; none means every channel that wants its level. */
  channels: string[];
  /** Its version, one more with every change of the query or the environment. */
  version: number;
  /** When its version began. */
  versionSince: string;
  /** Why its query no longer parses; null when it parses. */
  broken: string | null;
  /** The level of its open alert, or null when none is open. */
  open: AlertSeverity | null;
  /** When it was saved first. */
  createdAt: string;
  /** Who saved it first. */
  createdBy: string;
  /** When it was saved last. */
  updatedAt: string;
  /** Who saved it last. */
  updatedBy: string;
}

/** The rules on log queries the person sees, and how many Veyra keeps at most. */
export interface LogRuleList {
  /** The rules, by name. */
  rules: LogRule[];
  /** The most rules Veyra keeps, a setting. */
  limit: number;
}

/** A rule on a log query as the editor saves it; every field is checked on the server. */
export interface LogRuleInput {
  /** Its name. */
  name: string;
  /** The log query whose lines count. */
  query: string;
  /** The only environment whose lines count; empty for every one. */
  environment: string | null;
  /** What its alert is on. */
  subjectKind: "service" | "host";
  /** The service's or host's name. */
  subjectName: string;
  /** How far back it counts, 1 to 60 minutes. */
  windowMinutes: number;
  /** Whether it alerts on more lines than its count or on fewer. */
  comparison: LogRuleComparison;
  /** The count it compares with. */
  threshold: number;
  /** Its level. */
  severity: LogRuleSeverity;
  /** What its alert means. */
  meaning: string;
  /** How to fix what it found. */
  fix: string;
  /** Whether it is checked. */
  enabled: boolean;
  /** The channels it sends to; empty for every channel that wants its level. */
  channels: string[];
}

/** The lines a rule on a log query matched up to one point of its alert's chart. */
export interface LogRulePoint {
  /** The end of the bucket. */
  at: string;
  /** The lines it matched in the bucket. */
  lines: number;
  /** The lines it matched in its window ending here: what it compared with its count. */
  windowLines: number;
}

/** What an alert on a log query counted: its rule as it is now and the lines around the alert. */
export interface LogRuleDetails {
  /** The rule's ID. */
  id: string;
  /** Its name. */
  name: string;
  /** Its query, which opens the lines in Explore. */
  query: string;
  /** Whether it alerts on more lines than its count or on fewer. */
  comparison: LogRuleComparison;
  /** What its alert means. */
  meaning: string;
  /** How to fix what it found. */
  fix: string;
  /** The width of each point in seconds. */
  bucketSeconds: number;
  /** The start of the first point. */
  from: string;
  /** The end of the last point. */
  to: string;
  /** One point per bucket, oldest first. */
  points: LogRulePoint[];
}

/** One window of a rule's preview. */
export interface LogWindow {
  /** The start of the window. */
  start: string;
  /** The lines the query matched in it. */
  lines: number;
  /** Whether the rule's count was passed in it. */
  passes: boolean;
}

/** The preview of a rule on a log query: the last 24 hours, window by window (ADR 0060 section 5). */
export interface LogWindows {
  /** The length of each window. */
  windowSeconds: number;
  /** The start of the first window. */
  from: string;
  /** The end of the last window. */
  to: string;
  /** Every window, oldest first. */
  windows: LogWindow[];
  /** The lines matched over the 24 hours. */
  lines: number;
  /** How many windows passed the count. */
  passing: number;
  /** How many times the rule would have alerted. */
  firings: number;
}

/** What Veyra saw of a database server's machine and memory over a low-memory alert's last day (VEY-106). */
export interface MemoryDetails {
  /** The machine's memory in bytes, or null when not sent. */
  machineBytes: number | null;
  /** Its free memory now, or when the alert resolved. */
  freeBytes: number | null;
  /** The least free memory in any minute of the day. */
  freeLowestBytes: number | null;
  /** The memory SQL Server aims for now. */
  targetBytes: number | null;
  /** The lowest it aimed for: it shrinks when the machine signals low memory. */
  targetLowestBytes: number | null;
  /** The memory SQL Server holds now. */
  committedBytes: number | null;
  /** The minutes of the day in which the machine signalled low memory. */
  flagMinutes: number;
  /** How many separate times the signal came on. */
  flagTimes: number;
  /** The most minutes in a row it stayed on. */
  longestMinutes: number;
  /** SQL Server's max server memory in MB, or null when it is not set (no limit) or was not read. */
  maxServerMemoryMegabytes: number | null;
  /** Whether the setting was read at all. */
  maxServerMemoryRead: boolean;
  /** The max server memory to set in MB, or null when the setting already leaves the machine room. */
  suggestedMaxMegabytes: number | null;
  /** The statements that set the suggestion, or null without one. */
  script: string | null;
}

/** One error a database server's error alert counted (VEY-61). */
export interface ServerError {
  /** When the server was read with it, within a minute of when it happened. */
  at: string;
  /** SQL Server's error number, such as 824. */
  error: number;
  /** Its severity, from 0 to 25. */
  severity: number;
  /** What SQL Server said, or what Veyra says of an event without a message. */
  message: string;
}

/** One alert in the list of `GET /api/v1/alerts`. */
export interface AlertListItem {
  /** The alert ID. */
  id: string;
  /** The rule that raised it. */
  rule: AlertRule;
  /** The environment; null when the sender set none. */
  environment: string | null;
  /** What it is about. */
  block: AlertBlock;
  /** The severity now, or the last one. */
  severity: AlertSeverity;
  /** The highest severity it ever had. */
  worst: AlertSeverity;
  /** The latest measurement. */
  value: number;
  /** The worst measurement. */
  peak: number;
  /** When the peak was measured, if known. */
  peakAt: string | null;
  /** The threshold of the current severity. */
  threshold: number;
  /** The rule's window in seconds. */
  windowSeconds: number;
  /** When it opened. */
  openedAt: string;
  /** When it was last measured. */
  updatedAt: string;
  /** When it resolved; null while open. */
  resolvedAt: string | null;
  /**
   * For a database server, the area of its screen the alert belongs to, such as `blocking` (VEY-68); null for other
   * blocks.
   */
  area: string | null;
  /** The incident the alert belongs to (ADR 0026); null when it belongs to none. */
  incidentId?: string | null;
  /** That incident's key, such as "INC-42". */
  incidentKey?: string | null;
  /**
   * The area of its thing's page the alert belongs to (ADR 0058), such as `routes` or `backups`, as the page's strip
   * counts it (VEY-201); `now` for an alert without an area of its own.
   */
  pageArea: string;
}

/** How one area of a database server is, from its open alerts, as `GET /api/v1/alerts/areas` ranks it (VEY-68). */
export interface AlertAreaState {
  /** The area, by its tab's name in the address. */
  area: string;
  /** Critical, Warning, Advice, or Ok, from its worst open alert. */
  health: AreaHealth;
  /** Its open alerts, the critical ones first. */
  alerts: AlertListItem[];
}

/** One page of `GET /api/v1/alerts`, newest first. */
export interface AlertList {
  /** The alerts. */
  items: AlertListItem[];
  /** The cursor of the next page; null on the last. */
  next: string | null;
}

/** The counts of `GET /api/v1/alerts/summary` over the last days. */
export interface AlertSummary {
  /** The start of the period: midnight in the zone the request named, UTC when it named none. */
  from: string;
  /** Now. */
  to: string;
  /** Alerts open now. */
  open: number;
  /** Open alerts at critical. */
  openCriticals: number;
  /** Open alerts at warning. */
  openWarnings: number;
  /** Open alerts at advice, which count against nothing (ADR 0061). */
  openAdvice: number;
  /** Every alert open at some time in the period. */
  total: number;
  /** Those that were critical at some time. */
  criticals: number;
  /** Those that resolved. */
  resolved: number;
  /** The median time from open to resolved, in seconds; null when none resolved. */
  medianSeconds: number | null;
  /** Alerts per built-in rule, every rule listed. */
  rules: {
    rule: AlertRule;
    count: number;
    enabled: boolean;
    adviceThreshold: number | null;
    warningThreshold: number | null;
    criticalThreshold: number | null;
    windowSeconds: number;
    /** How many of its alerts are open now, so its card stands out (VEY-235); none when left out. */
    open?: number;
    /** How many of those are critical. */
    openCritical?: number;
    /** How many of those are warnings. */
    openWarning?: number;
  }[];
  /** One entry per day in the zone the request named, oldest first. */
  days: { date: string; count: number; worst: AlertSeverity | null }[];
}

/** The filters of the Alerts screen, as `GET /api/v1/alerts` takes them. */
export interface AlertQuery {
  /** How many days back. */
  days: number;
  /** Open, resolved, or all alerts. */
  state: "open" | "resolved" | "all";
  /** Only these rules; empty for all. */
  rules: AlertRule[];
  /** Only alerts whose worst level was this one (ADR 0061); left out for every level. */
  severity?: AlertSeverity;
  /** Only alerts whose service, host, or disk holds this text. */
  text: string;
  /** Only alerts of this environment, the one chosen in the top bar; null for all. */
  environment: string | null;
  /** Only alerts about this kind of block. */
  kind?: BlockKind;
  /** Only alerts about the block of exactly this name, for a block's own screen (VEY-68). */
  block?: string;
  /** Only alerts about exactly this part, such as a disk or a container's host (VEY-68). */
  part?: string;
  /** `worst` lists critical alerts first, each the oldest first; the newest first otherwise (VEY-68). */
  order?: "newest" | "worst";
  /** The most alerts on the page, up to 200; 50 when left out. */
  limit?: number;
  /**
   * Only the alerts that opened on this day of the person's zone, as `2026-11-10`: a day picked on the alerts per
   * day (ADR 0058). Alerts opened before the period count on its first day.
   */
  day?: string;
  /**
   * Only the alerts that opened in this window, as a chart's range marks them (VEY-232); the server then leaves
   * `days` aside.
   */
  window?: { from: string; to: string };
}

/** A channel's deliveries on one UTC day. */
export interface ChannelDay {
  /** The day, `YYYY-MM-DD`. */
  day: string;
  /** Messages the channel accepted. */
  sent: number;
  /** Messages whose last try failed. */
  failed: number;
  /** Messages not sent because nothing needed them any more, such as a blip that resolved within the wait (ADR 0064). */
  skipped: number;
}

/** A notification channel from `GET /api/v1/notification-channels`. */
export interface NotificationChannel {
  /** The channel ID. */
  id: string;
  /** Its name. */
  name: string;
  /** Webhook or email. */
  kind: ChannelKind;
  /** Whether it receives anything. */
  enabled: boolean;
  /** Whether it hears of critical alerts. */
  sendCritical: boolean;
  /** Whether it hears of warnings. Advice is never sent. */
  sendWarning: boolean;
  /** Whether it hears that alerts it was told about resolved. */
  sendResolved: boolean;
  /** The start of the webhook URL; the URL itself is never sent back. */
  webhookUrlHint: string | null;
  /** The email addresses. */
  emailRecipients: string[] | null;
  /** When it was added. */
  createdAt: string;
  /** When it was last changed. */
  updatedAt: string;
  /** Whether an email channel receives the weekly digest (ADR 0037). */
  sendDigest: boolean;
  /** Whether it hears one message per incident or one per alert event (ADR 0064). */
  send: ChannelSendMode;
  /** How long a Critical waits before it is sent, in minutes; a blip shorter than that sends nothing. */
  waitCriticalMinutes: ChannelWaitMinutes;
  /** How long a Warning waits before it is sent, in minutes. */
  waitWarningMinutes: ChannelWaitMinutes;
  /** How often an unacknowledged Critical incident is sent again, in hours; 0 never, and always 0 for every alert. */
  remindHours: ChannelRemindHours;
  /** Who it is for: everyone, or one team (ADR 0065). */
  audience: ChannelAudience;
  /**
   * The name of its team; null both for everyone and for a team that was deleted, which `audience.team` still names.
   * A channel whose team was deleted hears nothing until a team is picked.
   */
  teamName: string | null;
  /** The areas it hears of; empty for all (ADR 0065). */
  areas: ChannelArea[];
  /** Its quiet hours, or null for none (ADR 0065). */
  quietHours: ChannelQuietHours | null;
  /** What it did over the last 14 days. */
  activity: {
    days: ChannelDay[];
    sent: number;
    failed: number;
    lastAttemptAt: string | null;
    lastError: string | null;
    lastStatus: number | null;
    nextAttemptAt: string | null;
  };
}

/** The SMTP server email channels use. It is set in the environment, not on the screen. */
export interface EmailServer {
  /** Whether a server is set. */
  configured: boolean;
  /** Its host name. */
  host: string | null;
  /** Its port. */
  port: number;
  /** How the connection is secured. */
  security: "Auto" | "StartTls" | "SslOnConnect" | "None";
  /** The sender address. */
  from: string | null;
}

/** A channel as entered, to create, change, or test it. */
export interface ChannelInput {
  /** The name, unique ignoring case. */
  name: string;
  /** Webhook or email. */
  kind: ChannelKind;
  /** Whether it receives anything. */
  enabled: boolean;
  /** Whether it hears of critical alerts. */
  sendCritical: boolean;
  /** Whether it hears of warnings. Advice is never sent. */
  sendWarning: boolean;
  /** Whether it hears of resolutions. */
  sendResolved: boolean;
  /** The webhook URL; null keeps the stored one when changing a webhook. */
  webhookUrl: string | null;
  /** The email addresses. */
  emailRecipients: string[] | null;
  /** Whether an email channel receives the weekly digest; a webhook never does. */
  sendDigest: boolean;
  /** One message per incident, or one per alert event (ADR 0064). */
  send: ChannelSendMode;
  /** How long a Critical waits before it is sent, in minutes. */
  waitCriticalMinutes: ChannelWaitMinutes;
  /** How long a Warning waits before it is sent, in minutes. */
  waitWarningMinutes: ChannelWaitMinutes;
  /** How often an unacknowledged Critical incident is sent again, in hours; 0 never, and 0 when send is Alert. */
  remindHours: ChannelRemindHours;
  /** Who it is for: everyone, or one team (ADR 0065). */
  audience: ChannelAudience;
  /** The areas it hears of; empty for all (ADR 0065). */
  areas: ChannelArea[];
  /** Its quiet hours, or null for none (ADR 0065). */
  quietHours: ChannelQuietHours | null;
}

/** The answer of `GET /api/v1/notification-channels`: the email server, the shared channels, and the personal ones. */
export interface ChannelList {
  /** The SMTP server email channels send through. */
  emailServer: EmailServer;
  /** The shared channels; personal channels are not listed (ADR 0065). */
  channels: NotificationChannel[];
  /** How many people get their own emails, from My notifications on their account (ADR 0065). */
  personalChannels: number;
}

/** What a person's own emails are about (ADR 0065): the things they follow, or everything their teams see. */
export type NotifyAbout = "Following" | "Everything";

/** A person's quiet hours, in their account's time zone (ADR 0065). */
export interface MyQuietHours {
  /** When they start, `HH:mm`. */
  from: string;
  /** When they end, `HH:mm`. */
  until: string;
  /** Whether Saturdays and Sundays are quiet all day too. */
  weekends: boolean;
}

/**
 * The signed-in person's own emails, from `GET` and `PUT /api/v1/account/notifications` (ADR 0065). They go to the
 * account's address, and never name a block the person cannot see.
 */
export interface MyNotifications {
  /** Whether they get email at all. */
  enabled: boolean;
  /** What I follow, or everything my teams see. */
  about: NotifyAbout;
  /** Whether Critical incidents are sent. */
  sendCritical: boolean;
  /** Whether Warning incidents are sent. */
  sendWarning: boolean;
  /** Whether resolutions are sent, of incidents they were told about. */
  sendResolved: boolean;
  /** Their quiet hours, or null for none. */
  quietHours: MyQuietHours | null;
}

/** The kinds of thing a person can follow (ADR 0065), as thing ids name them. */
export type FollowKind = "service" | "host" | "database" | "container" | "check";

/** A thing a person can follow, as following and unfollowing name it (ADR 0065). */
export interface Follow {
  /** Its kind. */
  kind: FollowKind;
  /** Its environment; empty for a host, database server, or container that names none. */
  environment: string;
  /** Its name; for a database server its engine and server, for a check the id its page's address uses. */
  name: string;
}

/** The kinds of thing that take a display name (ADR 0072); an uptime check has a name of its own. */
export type DisplayNameKind = "service" | "host" | "database" | "container";

/** A thing's display name, from `GET /api/v1/display-names` (ADR 0072): a label, never a rename. */
export interface DisplayName {
  /** The thing's kind. */
  kind: DisplayNameKind;
  /** Its name in telemetry, which stays its identity; for a database server its engine and server. */
  name: string;
  /** What people see instead, such as `Orders database`. */
  displayName: string;
}

/** What `GET /api/v1/display-names` answers: the names of the things the person may see. */
export interface DisplayNameList {
  /** The display names. */
  items: DisplayName[];
}

/** A thing the signed-in person follows, from `GET /api/v1/account/follows` (ADR 0065). */
export interface FollowedThing extends Follow {
  /**
   * What people call it, as the server names it: an uptime check's name, a database server's server, otherwise its
   * name.
   */
  title: string;
}

/** The weekly digest as it would go out now, from `GET /api/v1/digest/preview` (ADR 0037). */
export interface DigestPreview {
  /** The start of the week it covers: seven days ago. */
  from: string;
  /** The end of the week: now. */
  to: string;
  /** The email's subject. */
  subject: string;
  /** The email's plain-text body. */
  body: string;
  /** The names of the email channels that receive it. */
  channels: string[];
}

/** How a test message went. */
export interface SendResult {
  /** Whether the channel accepted it. */
  succeeded: boolean;
  /** The HTTP status of a webhook's answer. */
  status: number | null;
  /** Why it failed. */
  error: string | null;
}

/** One point of a chart line. */
export interface ChartPoint {
  /** The start of the bucket. */
  at: string;
  /** The value; null when there was nothing to compute it from. */
  value: number | null;
}

/** One line of a chart: one value per bucket, oldest first. */
export interface ChartLine {
  /** What the line shows, for example `user` or `p95`. */
  label: string;
  /** The last value that is not null. */
  latest: number | null;
  /** The points. */
  points: ChartPoint[];
}

/** One mounted filesystem of a host. */
export interface MetricDisk {
  /** Where it is mounted. */
  mountpoint: string;
  /** The device. */
  device: string | null;
  /** Space in use, in bytes. */
  usedBytes: number;
  /** Space in use plus free space, in bytes. */
  totalBytes: number;
  /** The share in use, from 0 to 1. */
  ratio: number;
  /** When it is full at the pace of the last day; null when it is not filling. */
  daysUntilFull: number | null;
}

/** A host on the Metrics overview. */
export interface HostCard {
  /** From `host.name`. */
  name: string;
  /** The environment its metrics name, if any. */
  environment: string | null;
  /** The operating system. */
  os: string | null;
  /** How many CPUs report time. */
  cpus: number | null;
  /** Total memory in bytes. */
  memoryBytes: number | null;
  /** When a point last arrived. */
  lastSeen: string;
  /** CPU in use over the last five minutes, from 0 to 1. */
  cpuRatio: number | null;
  /** Memory in use, from 0 to 1. */
  memoryRatio: number | null;
  /** The one-minute load average. */
  load: number | null;
  /** The disk with the highest share in use. */
  fullestDisk: MetricDisk | null;
  /** The disk that is full soonest, within 30 days. */
  fillingDisk: MetricDisk | null;
  /** CPU in use over the window. */
  cpu: ChartLine;
}

/** A service on the Metrics overview. */
export interface ServiceCard {
  /** From `service.name`. */
  name: string;
  /** From `deployment.environment.name`. */
  environment: string | null;
  /** The SDK's language, for example `.NET`. */
  runtime: string | null;
  /** How many instances send metrics. */
  instances: number;
  /** When a point last arrived. */
  lastSeen: string;
  /** Requests per second over the last five minutes. */
  requestsPerSecond: number | null;
  /** Their 95th percentile duration, in seconds. */
  p95Seconds: number | null;
  /** The share answered with a 5xx status. */
  serverErrorRatio: number | null;
  /** CPU in use, from 0 to 1. */
  cpuRatio: number | null;
  /** Memory in bytes. */
  memoryBytes: number | null;
  /** The 95th percentile over the window. */
  latency: ChartLine;
}

/** How much metric data is stored. */
export interface MetricUsage {
  /** Stored series; null for a person whose teams see only some environments or blocks (ADR 0047). */
  series: number | null;
  /** The series limit. */
  maxSeries: number;
  /** Points received per second; null for a person whose teams see only some environments or blocks. */
  pointsPerSecond: number | null;
  /** Disk space in bytes; null for a person whose teams see only some environments or blocks. */
  usedBytes: number | null;
  /** Days of points kept. */
  retentionDays: number;
  /** Metric names seen within the window. */
  names: number;
}

/** A range of the shared time (ADR 0022) that ends now. */
export type MetricPreset = "15m" | "1h" | "6h" | "24h" | "7d" | "30d";

/**
 * The range a metrics screen shows (ADR 0022): a preset ending now, or a window of the person's own written
 * `from~to`, two ISO instants, so it stays one string that keys and links can carry.
 */
export type MetricRange = MetricPreset | `${string}~${string}`;

/** The range a metrics answer covers: the preset asked for, or `custom` for a window of `from` and `to`. */
export type AnsweredRange = MetricPreset | "custom";

/** The figures over the Metrics overview's cards (VEY-67). */
export interface MetricsSummary {
  /** Hosts listed. */
  hosts: number;
  /** Listed hosts with a disk that is full within 30 days at the pace of its last day. */
  fillingDisks: number;
  /** Services listed. */
  services: number;
  /** Database servers listed. */
  databases: number;
  /** Containers listed. */
  containers: number;
  /** Listed containers that restarted within the range. */
  restarting: number;
  /** Whether anything sent metrics recently, listed or not: false shows how to start sending. */
  anySent: boolean;
}

/** What the Metrics overview is asked for (VEY-67); the server keeps only the cards that match. */
export interface MetricsOverviewChoices {
  /** Text a card's name must hold, in any case; empty for every card. */
  search: string;
  /** The environment chosen in the top bar, or null for all. */
  environment: string | null;
  /** The service Explore's `service:` term names, exactly; none for every one (ADR 0058). */
  service?: string | null;
  /** The host Explore's `host:` term names, exactly; none for every one (ADR 0058). */
  host?: string | null;
}

/** The Metrics overview from `GET /api/v1/metrics/overview`: the cards that match its choices. */
export interface MetricsOverview {
  /** When it was put together. */
  at: string;
  /** The window of the lines. */
  range: AnsweredRange;
  /** The start of the window the answer covers, as an ISO instant (ADR 0022). */
  from: string;
  /** The end of the window the answer covers: now, or the `to` asked for (ADR 0022). */
  to: string;
  /** The width of each point. */
  bucketSeconds: number;
  /** How much metric data is stored. */
  usage: MetricUsage;
  /** The figures over the cards, counted by the server over the cards it lists (VEY-67). */
  summary: MetricsSummary;
  /** The hosts that match the search and the environment. */
  hosts: HostCard[];
  /** The services. */
  services: ServiceCard[];
  /** The database servers (ADR 0018). */
  databases: DatabaseCard[];
  /** The Docker containers, by name and host (ADR 0018). */
  containers: ContainerCard[];
}

/**
 * A Docker container on the Metrics overview and on its host's screen, from the Collector's `docker_stats` receiver
 * (ADR 0018).
 */
export interface ContainerCard {
  /** From `container.name`. */
  name: string;
  /** The host it runs on, from `host.name`; null when the Collector did not add it. */
  host: string | null;
  /** The environment its metrics name, if any. */
  environment: string | null;
  /** The image, from `container.image.name`. */
  image: string | null;
  /** The short container ID, as Docker shows it. */
  id: string | null;
  /** When a point last arrived. */
  lastSeen: string;
  /** CPU in use over the last five minutes, in percent of one CPU: above 100 when it uses more than one. */
  cpuPercent: number | null;
  /** Memory in use now, in bytes, without the page cache. */
  memoryBytes: number | null;
  /** Its memory limit in bytes; Docker reports the host's memory for a container without one. */
  memoryLimitBytes: number | null;
  /** Memory in use of its limit, from 0 to 1. */
  memoryRatio: number | null;
  /** Restarts within the range; null when the container sends no restart count. */
  restarts: number | null;
  /** Docker's count of its restarts since it was created. */
  restartsTotal: number | null;
  /** How long it has run since it last started, in seconds. */
  uptimeSeconds: number | null;
  /** CPU in use over the range, in percent of one CPU. */
  cpu: ChartLine;
}

/** A database server on the Metrics overview, and the head of its screen (ADR 0018). */
export interface DatabaseCard {
  /** The engine, as `db.system.name` spells it, such as `microsoft.sql_server`. */
  engine: string;
  /** The server, as `server.address` names it, such as `sql-prod-01`. */
  server: string;
  /** The environment; null when the server sent none. */
  environment: string | null;
  /** When the server last sent a point. */
  lastSeen: string;
  /** The logical CPUs SQL Server sees. */
  cpus: number | null;
  /** The memory SQL Server uses, in bytes. */
  memoryBytes: number | null;
  /** How long the machine has been up, in seconds. */
  uptimeSeconds: number | null;
  /** Batch requests per second now. */
  batchRequests: number | null;
  /** User connections now. */
  connections: number | null;
  /** Sessions blocked now. */
  blocked: number | null;
  /** Deadlocks in the last 15 minutes. */
  deadlocks: number | null;
  /** Page life expectancy now, in seconds. */
  pageLifeSeconds: number | null;
  /** The longest running query now, of any database, in seconds. */
  longestQuerySeconds: number | null;
  /** How many databases the server has. */
  databases: number;
  /** The longest any database has gone without a full backup, in seconds. */
  oldestBackupSeconds: number | null;
  /** SQL Agent jobs whose last run failed. */
  failedJobs: number;
  /** Batch requests per second over the window; for PostgreSQL, transactions committed or rolled back per second. */
  requests: ChartLine;
  /** The server's maximum connections; null where the engine does not say it, as only PostgreSQL does. */
  maxConnections: number | null;
  /** Committed transactions per second now, of every database (PostgreSQL). */
  commitsPerSecond: number | null;
  /** Rolled back transactions per second now, of every database (PostgreSQL). */
  rollbacksPerSecond: number | null;
  /** The highest transaction ID age of any database, of the wraparound limit, from 0 to 1 (PostgreSQL). */
  wraparoundRatio: number | null;
}

/** One database of a server. */
export interface DatabasePart {
  /** The database name. */
  name: string;
  /** Its data and log files together, in bytes. */
  sizeBytes: number | null;
  /** Its log files, in bytes. */
  logBytes: number | null;
  /** How much it grew over the last day, in bytes; null without a day of points. */
  growthBytesPerDay: number | null;
  /** Seconds since its last full backup; null when it has never had one. */
  backupAgeSeconds: number | null;
  /** The average time of a file read or write over the window, in seconds. */
  ioLatencySeconds: number | null;
  /** The longest query running in it now, in seconds. */
  longestQuerySeconds: number | null;
  /** Connections to it now (PostgreSQL). */
  connections: number | null;
  /** The age of its oldest unfrozen transaction ID, in transactions (PostgreSQL). */
  transactionIdAge: number | null;
  /** That age of the wraparound limit of 2^31, from 0 to 1 (PostgreSQL). */
  wraparoundRatio: number | null;
  /** Live rows of all its tables (PostgreSQL). */
  liveRows: number | null;
  /** Dead rows of all its tables, left behind until a vacuum clears them (PostgreSQL). */
  deadRows: number | null;
  /** Dead rows of all its rows, from 0 to 1 (PostgreSQL). */
  deadRowsRatio: number | null;
  /** How many times its tables were vacuumed over the last day (PostgreSQL). */
  vacuums: number | null;
  /** Whether the engine keeps it for itself, such as master or postgres (VEY-64); hidden unless asked. */
  system: boolean;
}

/** A PostgreSQL table with dead rows, which updates and deletes leave behind until a vacuum clears them. */
export interface DatabaseTable {
  /** The database it is in. */
  database: string;
  /** Its schema. */
  schema: string | null;
  /** The table name. */
  name: string;
  /** Its live rows now. */
  liveRows: number | null;
  /** Its dead rows now. */
  deadRows: number | null;
  /** Dead rows of all its rows, from 0 to 1. */
  deadRowsRatio: number | null;
  /** How many times it was vacuumed over the last day. */
  vacuums: number | null;
  /** Whether it is a catalog table, or in a database the engine keeps for itself (VEY-64). */
  system: boolean;
}

/** The last run of a SQL Agent job. */
export interface AgentJob {
  /** The job name. */
  name: string;
  /** Whether the last run failed. */
  failed: boolean;
  /** When the last run started; null when not sent. */
  lastRun: string | null;
  /** How long the last run took, in seconds. */
  durationSeconds: number | null;
  /** Whether SQL Server set it up for a feature of its own, such as policy management (VEY-64). */
  system: boolean;
}

/** A request running now for longer than ten seconds. */
export interface RunningQuery {
  /** The session ID. */
  session: string | null;
  /** The database it runs in. */
  database: string | null;
  /** The login that runs it. */
  user: string | null;
  /** How long it has been running, in seconds. */
  elapsedSeconds: number;
  /** Running, runnable, or suspended. */
  status: string | null;
  /** What it waits on now, such as `LCK_M_U`; null when it does not wait. */
  wait: string | null;
  /** The session that blocks it; null when nothing does. */
  blockedBy: string | null;
  /** The statement. */
  text: string;
}

/** One of the queries with the most total time in the server's latest report. */
export interface TopQuery {
  /** The statement. */
  text: string;
  /** Its total elapsed time, in seconds. */
  totalSeconds: number;
  /** How many times it ran. */
  executions: number;
  /** Its CPU time, in seconds. */
  workerSeconds: number | null;
  /** Its pages read from memory. */
  logicalReads: number | null;
  /** The database it ran in, when the agent said. */
  database: string | null;
  /** Whether it is the server's own housekeeping rather than an application's work (VEY-64). */
  system: boolean;
}

/** What Veyra's agent itself asked of a server over the range, kept out of the top queries. */
export interface AgentWork {
  /** How many different statements of the agent ran. */
  statements: number;
  /** Their total elapsed time, in seconds. */
  totalSeconds: number;
}

/** One database server's screen from `GET /api/v1/metrics/databases/{engine}/{server}` (ADR 0018). */
export interface DatabaseMetrics {
  /** The head of the screen. */
  card: DatabaseCard;
  /** The figures the Overview tab tells beside its weather, worked out on the server from the lists sent (VEY-68). */
  overview: DatabaseOverview;
  /** The window. */
  range: AnsweredRange;
  /** The start of the window the answer covers, as an ISO instant (ADR 0022). */
  from: string;
  /** The end of the window the answer covers: now, or the `to` asked for (ADR 0022). */
  to: string;
  /** The width of a point of the lines, in seconds. */
  bucketSeconds: number;
  /** Batch requests per second; for PostgreSQL, transactions committed or rolled back per second. */
  requests: ChartLine;
  /** User connections; for PostgreSQL, the connections to every database. */
  connections: ChartLine;
  /** Sessions blocked. */
  blocked: ChartLine;
  /** Deadlocks per point. */
  deadlocks: ChartLine;
  /** Page life expectancy in seconds. */
  pageLife: ChartLine;
  /** The longest running query in seconds, of any database. */
  longestQuery: ChartLine;
  /** Seconds waited per second, one line per wait category, the largest first. */
  waits: ChartLine[];
  /** The server's databases, the largest first. */
  databases: DatabasePart[];
  /** SQL Agent jobs, the failed ones first. */
  jobs: AgentJob[];
  /** Requests running for longer than ten seconds now, the longest first. */
  running: RunningQuery[];
  /** The statements with the most total time over the range, the agent's own left out. */
  topQueries: TopQuery[];
  /** What Veyra's agent itself asked of the server over the range; null when nothing. */
  agentWork: AgentWork | null;
  /** The server's maximum connections over the range; null where the engine does not say it. */
  maxConnections: ChartLine | null;
  /** Committed transactions per second of every database (PostgreSQL); null for other engines. */
  commits: ChartLine | null;
  /** Rolled back transactions per second of every database (PostgreSQL); null for other engines. */
  rollbacks: ChartLine | null;
  /** The tables with the most dead rows now, the most first (PostgreSQL); empty for other engines. */
  tables: DatabaseTable[];

  /** The server's own databases, left out of `databases` unless System is on (VEY-66). */
  hiddenDatabases: HiddenRows;
  /** The jobs SQL Server set up itself, left out of `jobs`. */
  hiddenJobs: HiddenRows;
  /** The server's own statements, left out of `topQueries`. */
  hiddenTopQueries: HiddenRows;
  /** The catalog's tables, left out of `tables` (PostgreSQL). */
  hiddenTables: HiddenRows;
}

/** One host's metrics from `GET /api/v1/metrics/hosts/{host}`. */
export interface HostMetrics {
  /** The card numbers. */
  card: HostCard;
  /** How many of its disks fill at the pace of the last week, counted on the server (VEY-68). */
  fillingDisks: number;
  /** How many of its containers restarted within the range, counted on the server (VEY-68). */
  restartingContainers: number;
  /** The window. */
  range: AnsweredRange;
  /** The start of the window the answer covers, as an ISO instant (ADR 0022). */
  from: string;
  /** The end of the window the answer covers: now, or the `to` asked for (ADR 0022). */
  to: string;
  /** The width of each point. */
  bucketSeconds: number;
  /** CPU in use: total, user, system, wait. */
  cpu: ChartLine[];
  /** Memory: used, cache. */
  memory: ChartLine[];
  /** Every filesystem, fullest first. */
  disks: MetricDisk[];
  /** Bytes per second: received, sent. */
  network: ChartLine[];
  /** Bytes per second: read, written. */
  diskIo: ChartLine[];
  /** Load averages: 1m, 5m, 15m. */
  load: ChartLine[];
  /** The Docker containers on the host that sent within the range, by name (ADR 0018). */
  containers: ContainerCard[];
  /** The programs on the host, those using most memory first (VEY-107, ADR 0040); null when it sends none. */
  programs?: HostPrograms | null;
}

/** One program on a host: its processes added up (VEY-107, ADR 0040). */
export interface HostProgram {
  /** The program's executable name, such as `sqlservr.exe`. */
  name: string;
  /** The memory it uses now, in bytes; null when it did not send in the last five minutes. */
  memoryBytes: number | null;
  /** The most it used in the range, in bytes. */
  peakMemoryBytes: number | null;
  /** How much its memory grew in the range, from its first to its latest point. */
  memoryChangeBytes: number | null;
  /** Its share of the host's CPUs in the last five minutes, from 0 to 1; null when the host's CPUs are unknown. */
  cpuRatio: number | null;
  /** How many processes of it run now. */
  processes: number | null;
  /** Its memory over the range, in bytes. */
  memory: ChartLine;
  /** Its share of the host's CPUs over the range. */
  cpu: ChartLine;
}

/** The programs on a host, those using most memory first (VEY-107, ADR 0040). */
export interface HostPrograms {
  /** The programs shown, at most twenty. */
  programs: HostProgram[];
  /** How many more programs sent in the range. */
  othersCount: number;
  /** The memory the others use now, added up; null without any. */
  othersMemoryBytes: number | null;
}

/** One HTTP route of a service over the last five minutes. */
export interface MetricRoute {
  /** The HTTP method. */
  method: string | null;
  /** The route template. */
  route: string;
  /** Requests per second. */
  requestsPerSecond: number;
  /** The 95th percentile duration, in seconds. */
  p95Seconds: number | null;
  /** The share answered with a 5xx status. */
  serverErrorRatio: number | null;
  /**
   * Why the route is behind one of the service's open alerts (VEY-201): `errors` when its 5xx share is at or past the
   * error alert's threshold, `slow` when its p95 is at or past the latency alert's; empty otherwise. The server lists
   * marked routes first.
   */
  marks: RouteMark[];
}

/** Why a route is behind one of its service's open alerts (VEY-201). */
export type RouteMark = "errors" | "slow";

/** One service's metrics from `GET /api/v1/metrics/services/{service}`. */
export interface ServiceMetrics {
  /** The card numbers. */
  card: ServiceCard;
  /** The window. */
  range: AnsweredRange;
  /** The start of the window the answer covers, as an ISO instant (ADR 0022). */
  from: string;
  /** The end of the window the answer covers: now, or the `to` asked for (ADR 0022). */
  to: string;
  /** The width of each point. */
  bucketSeconds: number;
  /** The instances. */
  instanceNames: string[];
  /** Request duration in seconds: p50, p95, p99. */
  latency: ChartLine[];
  /** Requests per second: ok, 4xx, 5xx. */
  requests: ChartLine[];
  /** The busiest routes. */
  routes: MetricRoute[];
  /** Up to five routes, the slowest first by p95, from every route and not only the busiest (VEY-68). */
  slowestRoutes: MetricRoute[];
  /** CPU from 0 to 1, and memory in bytes. */
  resources: ChartLine[];
  /** Runtime: gc per minute, queue, threads. */
  runtime: ChartLine[];
}

/** The kinds of metric Veyra stores. */
export type MetricKind = "Gauge" | "Sum" | "Histogram";

/** One metric name from `GET /api/v1/metrics/names`. */
export interface MetricNameInfo {
  /** The metric name. */
  name: string;
  /** Gauge, sum, or histogram. */
  kind: MetricKind;
  /** The unit as sent. */
  unit: string;
  /** The description as sent. */
  description: string;
  /** How many series have the name. */
  series: number;
  /** The services or hosts that send it. */
  sources: string[];
}

/** One metric charted, from `GET /api/v1/metrics/chart`. */
export interface MetricChart {
  /** The metric name. */
  name: string;
  /** Gauge, sum, or histogram. */
  kind: MetricKind;
  /** The unit of the lines. */
  unit: string;
  /** What the lines show. */
  show: "value" | "rate" | "p50" | "p95" | "p99";
  /** The attribute the lines are split by. */
  split: string | null;
  /** The attributes it can be split by. */
  splitKeys: string[];
  /** The width of each point. */
  bucketSeconds: number;
  /** At most eight lines. */
  lines: MetricChartLine[];
}

/**
 * One line of a metric's chart, with its figures over the window, read with the points (ADR 0029); its `latest` is its
 * last value in the window.
 */
export interface MetricChartLine extends ChartLine {
  /** Its average over the window; null when it has no value. */
  average: number | null;
  /** Its highest value in the window; null when it has no value. */
  highest: number | null;
}

/** What follows a correct password when the session does not start yet (ADR 0011). */
export type SignInNext = "code" | "setup";

/** The answer of the password step: a session, or the step that comes next. */
export type PasswordStep = { session: Session; next?: undefined } | { session?: undefined; next: SignInNext };

/** What a person needs to add Veyra to an authenticator app. Shown once. */
export interface SecondFactorSetup {
  /** The secret in Base32, for typing it in by hand. */
  secret: string;
  /** The otpauth address the QR code shows. */
  uri: string;
}

/** A switched-on second factor. */
export interface SecondFactorInfo {
  /** When it was switched on. */
  since: string;
  /** Recovery codes not used yet. */
  recoveryCodesLeft: number;
}

/** How a session was signed in. */
export type SessionMethod = "Password" | "Code" | "RecoveryCode" | "Provider";

/** One signed-in browser. */
export interface SessionInfo {
  /** The session ID, for ending it. */
  id: string;
  /** The browser and system, for example "Firefox on Ubuntu". */
  browser: string;
  /** The address it was signed in from. */
  address: string | null;
  /** When it was signed in. */
  startedAt: string;
  /** The last request, to within five minutes. */
  lastActiveAt: string;
  /** How it was signed in. */
  method: SessionMethod;
  /** Whether it is the session making the request. */
  current: boolean;
}

/** How a sign-in attempt ended. */
export type SignInOutcome =
  | "SignedIn"
  | "SignedInWithCode"
  | "SignedInWithRecoveryCode"
  | "WrongPassword"
  | "WrongCode"
  | "Locked"
  | "SwitchedOff";

/** One sign-in attempt. */
export interface SignInAttempt {
  /** When it happened. */
  at: string;
  /** How it ended. */
  outcome: SignInOutcome;
  /** The client address. */
  address: string | null;
  /** The browser and system. */
  browser: string;
  /** Whether the account had not signed in from this address before. */
  newAddress: boolean;
}

/** What changed on an account. */
export type UserEventKind =
  | "Added"
  | "RoleChanged"
  | "SwitchedOff"
  | "SwitchedOn"
  | "PasswordChanged"
  | "PasswordReset"
  | "SecondFactorOn"
  | "SecondFactorOff"
  | "SecondFactorRemoved"
  | "RecoveryCodesReplaced"
  | "SessionsEnded"
  | "TeamChanged";

/** One change to an account. */
export interface UserEvent {
  /** When it happened. */
  at: string;
  /** What changed. */
  kind: UserEventKind;
  /** Who changed it, or null when Veyra did. */
  by: string | null;
  /** What it changed to: the old and new role, the team, or a count. */
  detail: string | null;
}

/** A person, as the Users list shows them. */
export interface UserSummary {
  /** Whether they may read the audit trail besides the Admins (ADR 0041); Admins always may. */
  auditor?: boolean;
  /** The person's ID. */
  id: string;
  /** The email address they sign in with. */
  email: string;
  /** The name shown in the UI. */
  displayName: string;
  /** What they may do. */
  role: Role;
  /** Whether they are switched off. */
  disabled: boolean;
  /** When the account was added. */
  createdAt: string;
  /** When they last signed in, or null if never. */
  lastSignInAt: string | null;
  /** When a lock after wrong attempts ends, or null. */
  lockedUntil: string | null;
  /** When their second factor was switched on, or null. */
  secondFactorSince: string | null;
  /** How many browsers are signed in now. */
  activeSessions: number;
  /** The newest activity of any session, or null. */
  lastActiveAt: string | null;
}

/** Which people the Users screen lists, one chip each (VEY-67). */
export type UserShow = "everyone" | "nofactor" | "locked" | "off";

/** What the Users screen is asked for (VEY-67); the server keeps only the people that match. */
export interface UserListChoices {
  /** Text a name or email must hold, in any case; empty for everyone. */
  search: string;
  /** The chip. */
  show: UserShow;
}

/** The Users screen from `GET /api/v1/users` (VEY-67): the people that match, and every figure the screen shows. */
export interface UserList {
  /** The people the search and the chip keep, ordered by email. */
  people: UserSummary[];
  /** How many of the people that match the search each chip would list. */
  counts: Record<"everyone" | "noFactor" | "locked" | "off", number>;
  /** The rings and the second-factor note, over everyone whatever the search. */
  posture: UserPosture;
  /** How many people hold each role, switched off or not. */
  roles: { admins: number; editors: number; viewers: number };
}

/** How well everyone's accounts are protected, counted by the server (VEY-67). */
export interface UserPosture {
  /** Everyone, switched off or not. */
  people: number;
  /** People who use a second factor. */
  withSecondFactor: number;
  /** People who signed in within the last 30 days. */
  recentSignIns: number;
  /** Admins who are not switched off. */
  admins: number;
  /** Of those Admins, the ones with a second factor. */
  adminsWithSecondFactor: number;
  /** People who can sign in but have no second factor. */
  missing: number;
  /** Of those, the Admins. */
  missingAdmins: number;
}

/** One person in full, for the person panel. */
export interface UserDetail {
  /** The account, as the list shows it. */
  user: UserSummary;
  /** The name of the Admin who added the account, or null. */
  addedBy: string | null;
  /** The second factor when it is on, or null. */
  secondFactor: SecondFactorInfo | null;
  /** Whether the policy requires one of this person. */
  secondFactorRequired: boolean;
  /** Active sessions, most recently active first. */
  sessions: SessionInfo[];
  /** The latest sign-in attempts, newest first. */
  signIns: SignInAttempt[];
  /** Successful sign-ins within 30 days. */
  signedInLast30Days: number;
  /** Failed attempts within 30 days. */
  failedLast30Days: number;
  /** Changes to the account, newest first. */
  events: UserEvent[];
  /** Every sign-in attempt of the last 14 days, counted per day on the viewer's calendar (VEY-68). */
  signInDays: SignInDays;
}

/** A person's sign-in attempts per day, counted on the server over every attempt (VEY-68). */
export interface SignInDays {
  /** Fourteen days, the oldest first, today last. */
  days: SignInDay[];
  /** Attempts of the fourteen days that signed in. */
  signedIn: number;
  /** Attempts of the fourteen days that did not. */
  failed: number;
}

/** One day of a person's sign-in attempts. */
export interface SignInDay {
  /** The day on the viewer's calendar, `YYYY-MM-DD`. */
  day: string;
  /** Attempts that signed in, a recovery code included. */
  signedIn: number;
  /** Attempts that did not. */
  failed: number;
}

/** The signed-in person's own account. */
export interface Account {
  /** The person's ID. */
  id: string;
  /** The email address. */
  email: string;
  /** The name shown in the UI. */
  displayName: string;
  /** What the person may do. */
  role: Role;
  /** When the account was added. */
  createdAt: string;
  /** When the person last signed in. */
  lastSignInAt: string | null;
  /** Whether the account has a local password it can change. */
  hasPassword: boolean;
  /** The second factor when it is on, or null. */
  secondFactor: SecondFactorInfo | null;
  /** Whether an Admin requires one of this person. */
  secondFactorRequired: boolean;
  /** The IANA time zone the person picked, or null to use the browser's (VEY-22). */
  timeZone: string | null;
  /** Active sessions, the current one marked. */
  sessions: SessionInfo[];
  /** The latest sign-in attempts, newest first. */
  signIns: SignInAttempt[];
}

/** Who must sign in with a second factor. */
export type SecondFactorPolicy = "Nobody" | "Admins" | "Everyone";

/** A new person, as an Admin adds them. */
export interface NewUser {
  /** The email address they sign in with. */
  email: string;
  /** The name shown in the UI; the email when empty. */
  displayName: string;
  /** What they may do. */
  role: Role;
  /** The first password. */
  password: string;
  /** The teams to put them in, by ID (ADR 0047); without any they see nothing until they join one. */
  teams?: string[];
}

/** Changes to a person; fields left out stay as they are. */
export interface UserChanges {
  /** The new role. */
  role?: Role;
  /** Whether they are switched off. */
  disabled?: boolean;
  /** Whether they may read the audit trail besides the Admins (ADR 0041). */
  auditor?: boolean;
}

/** What a span does in its trace (ADR 0014). */
export type SpanKind = "Unspecified" | "Internal" | "Server" | "Client" | "Producer" | "Consumer";

/** How a span ended; unset counts as success. */
export type SpanStatus = "Unset" | "Ok" | "Error";

/** Why a trace failed, from its deepest failed span. */
export interface TraceCause {
  /** The service of that span. */
  service: string;
  /** Its name. */
  spanName: string;
  /** Its exception message, or else its status message, or else its name. */
  message: string;
}

/** How many spans of a trace one service sent. */
export interface TraceShare {
  /** The service. */
  service: string;
  /** Its spans in the trace. */
  spans: number;
}

/** One trace of the list, from its root span. */
export interface TraceItem {
  /** The trace ID, 32 lower-case hex characters. */
  traceId: string;
  /** The root span's ID. */
  rootSpanId: string;
  /** The root span's name, which names the request or job. */
  name: string;
  /** The service that received the request. */
  service: string;
  /** Its environment, or null. */
  environment: string | null;
  /** When it started, in ISO 8601 UTC. */
  start: string;
  /** How long it took, in milliseconds. */
  durationMs: number;
  /** Whether the request failed. */
  failed: boolean;
  /** How many spans of it have arrived. */
  spans: number;
  /** How many of them failed. */
  failedSpans: number;
  /** Why it failed, or null when no span failed. */
  cause: TraceCause | null;
  /** The services it went through, most spans first. */
  services: TraceShare[];
}

/** A page of the trace list, newest first. */
export interface TracesPage {
  /** The traces. */
  items: TraceItem[];
  /** Pass it as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
  /**
   * How many of the newest traces of the window the page was chosen among, when it is ordered or filtered by span
   * count and the window held more (VEY-165, ADR 0057); null or absent when the whole window was read.
   */
  newestRead?: number | null;
}

/** One trace on the duration chart. */
export interface TraceDurationPoint {
  /** The trace ID, so a click opens it. */
  traceId: string;
  /** When it started, in ISO 8601 UTC. */
  start: string;
  /** How long it took, in milliseconds. */
  durationMs: number;
  /** Whether it failed. */
  failed: boolean;
}

/** The durations of the newest traces of a window. */
export interface TraceDurations {
  /** Every failed and slow trace read, and an even sample of the rest, oldest first. */
  points: TraceDurationPoint[];
  /** How many traces were read. */
  read: number;
  /** The most one request reads; when `read` reaches it, older traces of the window are left out. */
  maxRead: number;
  /** The 95th percentile of the durations read, in milliseconds, or null when there were none. */
  p95Ms: number | null;
  /** How many traces read failed, counted on the server though the points hold fewer (VEY-68). */
  failed: number;
  /** How many traces read did not fail and took at least the 95th percentile (VEY-68). */
  slow: number;
}

/** A service that received requests in the window. */
export interface TraceService {
  /** The service. */
  service: string;
  /** How many of the traces read it received. */
  traces: number;
  /** The 95th percentile of their durations, in milliseconds; null without traces (ADR 0029). */
  p95Ms: number | null;
  /** How many of them failed (ADR 0029). */
  failed: number;
}

/** The figures of the traces of a window under the list's filters, from `GET /api/v1/traces/summary` (ADR 0029). */
export interface TracesSummary {
  /** The traces of the window. */
  traces: number;
  /** The traces of the period of the same length before it, for the change; null when nothing was kept then. */
  previousTraces: number | null;
  /** The traces that failed. */
  failed: number;
  /** The traces that took at least the window's 95th percentile. */
  slow: number;
  /** The median duration, in milliseconds; null without traces. */
  p50Ms: number | null;
  /** The 95th percentile of the durations, in milliseconds; null without traces. */
  p95Ms: number | null;
  /** The services that sent traces in the window. */
  services: number;
  /**
   * How many of the newest traces of the window the figures were counted among, when a span count filter is on and
   * the window held more (VEY-165, ADR 0057); null or absent when the whole window was counted.
   */
  newestRead?: number | null;
}

/** A moment during a span; an exception is an event named `exception`. */
export interface TraceSpanEvent {
  /** When it happened, in ISO 8601 UTC. */
  timestamp: string;
  /** What happened. */
  name: string;
  /** Its attributes, such as `exception.message`. */
  attributes: Record<string, string>;
}

/** A pointer from a span to another span. */
export interface TraceSpanLink {
  /** The other span's trace. */
  traceId: string;
  /** The other span. */
  spanId: string;
  /** The link's attributes. */
  attributes: Record<string, string>;
}

/** One span of a trace. */
export interface TraceSpan {
  /** The span ID, 16 lower-case hex characters. */
  spanId: string;
  /** The parent's span ID, or null for the root. */
  parentSpanId: string | null;
  /** What the operation is. */
  name: string;
  /** What it does in its trace. */
  kind: SpanKind;
  /** When it started, in ISO 8601 UTC. */
  start: string;
  /** How long it took, in milliseconds. */
  durationMs: number;
  /** How it ended. */
  status: SpanStatus;
  /** Why it failed, when the sender said; "hidden for your teams" when the person's teams hide request details. */
  statusMessage: string | null;
  /** The service that sent it. */
  service: string;
  /** Its environment, or null. */
  environment: string | null;
  /** The host it ran on, or null. */
  host: string | null;
  /** Its attributes. */
  attributes: Record<string, string>;
  /** The attributes of the resource that sent it. */
  resourceAttributes: Record<string, string>;
  /** Moments during the span, oldest first. */
  events: TraceSpanEvent[];
  /** Pointers to other spans. */
  links: TraceSpanLink[];
  /** How much the sender or Veyra's limits left out. */
  dropped: { attributes: number; events: number; links: number };
  /** How many ancestors it has among the spans sent; 0 for the root and for a span whose parent is missing. */
  depth: number;
  /** How many of its direct children were sent. */
  children: number;
  /** True when it names a parent that has not arrived (ADR 0014). */
  missingParent: boolean;
  /**
   * True when the person's teams hide request details (ADR 0047): the attributes, resource, and those of its events
   * and links then hold only the keys that say what sent it and where it ran. Left out by servers older than teams.
   */
  attributesHidden?: boolean;
  /**
   * Set when the row stands for ten or more runs like it under one parent, such as one query per item of a loop
   * (VEY-166); the other runs are read a page at a time with `api.traceRuns`. Null or left out otherwise.
   */
  fold?: TraceFold | null;
  /** The layer it is drawn in (ADR 0086). */
  layer?: TimeLayer | null;
}

/** What a folded row of the waterfall stands for (VEY-166). */
export interface TraceFold {
  /** How many runs the row stands for, its own included. */
  count: number;
  /** How long they took together, in milliseconds. */
  totalMs: number;
  /** The median run, in milliseconds. */
  medianMs: number;
  /** The slowest run, in milliseconds. */
  maxMs: number;
  /** The slowest run. */
  slowestSpanId: string;
  /** How many of the runs failed. */
  failed: number;
  /** When the last run ended, in ISO 8601 UTC. */
  until: string;
}

/** One page of the runs a folded row stands for (VEY-166). */
export interface SpanRuns {
  /** How many runs the row stands for. */
  total: number;
  /** The page, in the order asked for. */
  runs: TraceSpan[];
}

/** A whole trace: every span that has arrived, by start time. */
export interface Trace {
  /** The trace ID. */
  traceId: string;
  /** The spans; with `errorsOnly`, only the failed ones and the spans above them (VEY-67). */
  spans: TraceSpan[];
  /** The figures of every span, whatever the view, worked out by the server. */
  summary: TraceSummary;
}

/** The figures of a whole trace, worked out by the server (VEY-67). */
export interface TraceSummary {
  /** When the first span started. */
  start: string;
  /** From the start of the first span to the end of the last, in milliseconds. */
  durationMs: number;
  /** How many spans have arrived. */
  spans: number;
  /** How many of them ended in an error. */
  failed: number;
  /** How many name a parent that has not arrived. */
  missingParents: number;
  /** The services of those spans, by name. */
  missingParentServices: string[];
  /** The spans per service, most first, then by name. */
  services: TraceShare[];
  /** The IDs of the spans on the critical path. */
  criticalPath: string[];
  /** The ID of the failed span that most likely caused the failure, or null when nothing failed. */
  cause: string | null;
  /** The N+1s: a database statement that ran ten or more times under one span, the longest first (VEY-99). */
  repeats: TraceRepeat[];
  /**
   * What the failure means and how to fix it, when a failed span carries an error Veyra knows (VEY-217); null when
   * none does or the person's teams hide message bodies.
   */
  diagnosis?: TraceDiagnosis | null;
  /** Where the time went, from the click to the screen when a browser started it (ADR 0086); null without spans. */
  split?: TimeSplit | null;
}

/** What a failed trace's error means and how to fix it (VEY-217), from the catalogue of known errors (ADR 0062). */
export interface TraceDiagnosis {
  /** The catalogue entry, such as `sqlserver-request-cancelled`. */
  id: string;
  /** What happened, in one sentence. */
  headline: string;
  /** Why it happened. */
  meaning: string;
  /** The steps that fix it, in order. */
  fix: string[];
  /** The failed span that carries the error. */
  spanId: string;
}

/** An N+1 in one trace: one database statement run again and again under one span (VEY-99). */
export interface TraceRepeat {
  /** The span the statements ran under. */
  parentSpanId: string;
  /** The statement: its `db.query.summary`, else its text, else the span's name. */
  statement: string;
  /** How many times it ran there. */
  count: number;
  /** How long the runs took together, in milliseconds. */
  totalMs: number;
  /** The median run, in milliseconds. */
  medianMs: number;
  /** The slowest run, in milliseconds. */
  maxMs: number;
  /** The first run, which is the waterfall's folded row when the runs fold (VEY-166). */
  firstSpanId: string;
  /** The slowest run. */
  slowestSpanId: string;
  /** The `telemetry.sdk.language` of the service that ran it, such as `dotnet`; null when the SDK did not say. */
  language: string | null;
  /** The database it ran on, such as `mssql`, when the span said. */
  dbSystem: string | null;
}

/** A database statement or an outgoing host a route's requests called (VEY-99). */
export interface RouteCall {
  /** The statement or the host. */
  target: string;
  /** How many of the route's requests read made the call. */
  requests: number;
  /** How many times it was called, in all. */
  calls: number;
  /** Calls per request of the route. */
  callsPerRequest: number;
  /** The most times one request called it. */
  mostPerRequest: number;
  /** How long the calls took together, in milliseconds. */
  totalMs: number;
  /** The 95th percentile of one call, in milliseconds. */
  p95Ms: number;
  /** Whether one request called it ten or more times: an N+1. */
  nPlusOne: boolean;
}

/** One route of a service with what its requests called (VEY-99). */
export interface RouteCallsRoute {
  /** The route, or `(none)`. */
  route: string;
  /** The HTTP method, or null. */
  method: string | null;
  /** How many of its requests were read. */
  requests: number;
  /** How long all their calls took together, in milliseconds. */
  totalMs: number;
  /** Whether one of its statements is an N+1. */
  nPlusOne: boolean;
  /** The five statements that took longest together. */
  statements: RouteCall[];
  /** How many different statements its requests ran. */
  statementCount: number;
  /** The five outgoing hosts that took longest together. */
  hosts: RouteCall[];
  /** How many different hosts its requests called. */
  hostCount: number;
}

/** What a service's requests called, route by route, from its newest traces in the window (VEY-99, ADR 0035). */
export interface RouteCalls {
  /** How many requests were read. */
  requests: number;
  /** The most read; when `requests` equals it, older ones were left out. */
  maxRequests: number;
  /** The routes, those whose calls took longest first. */
  routes: RouteCallsRoute[];
}

/** A stored N+1: a statement one request of a route ran ten times or more, since when, and whether it is gone. */
export interface NPlusOneFinding {
  /** The service's environment, or null. */
  environment: string | null;
  /** The service. */
  service: string;
  /** The route's HTTP method, or null. */
  method: string | null;
  /** The route. */
  route: string;
  /** The repeated statement, cut to 500 characters. */
  statement: string;
  /** When a read first found it. */
  firstSeen: string;
  /** When a read last found it. */
  lastSeen: string;
  /** The most calls in one request any read found. */
  mostCalls: number;
  /** The most calls in one request in the latest read that found it. */
  latestCalls: number;
  /** How many reads, five minutes apart, found it. */
  reads: number;
  /** When a read found it no longer repeated, or null while it is found. */
  goneAt: string | null;
  /** When it was found again after it was gone, or null. */
  cameBackAt: string | null;
}

/** A service's stored N+1 findings in a window (VEY-99, ADR 0039). */
export interface NPlusOneFindings {
  /** Whether findings are kept now; when not, nothing new is found until an Admin turns them on. */
  kept: boolean;
  /** Those still found first, then the newest. */
  findings: NPlusOneFinding[];
}

/** The sections of the Settings screen, in the order it shows them (ADR 0017). */
export type SettingSection =
  "Data" | "Appearance" | "Rules" | "Email" | "Security" | "Ingestion" | "Advanced" | "AiAccess";

/** How a setting is edited. */
export type SettingKind = "WholeNumber" | "Number" | "Ratio" | "Duration" | "Switch" | "Text" | "Choice" | "Secret";

/** Where a setting's default comes from. */
export interface SettingSource {
  /** `code`, `file` (appsettings.json), `environment`, or `configuration` for any other source. */
  kind: "code" | "file" | "environment" | "configuration";
  /** The variable or file that sets it; null for the code. */
  name: string | null;
}

/** One setting on the Settings screen. Values are in configuration form: a ratio from 0 to 1, a duration d.hh:mm:ss. */
export interface Setting {
  /** The configuration key, such as `Veyra:Storage:LogRetentionDays`. */
  key: string;
  /** The section that shows it. */
  section: SettingSection;
  /** The card it sits on. */
  group: string;
  /** A short name. */
  label: string;
  /** What it does. */
  help: string;
  /** How it is edited. */
  kind: SettingKind;
  /** The unit shown; for a ratio the shown value is a percentage, for a duration this unit. */
  unit: string | null;
  /** The lowest value allowed, in the unit shown. */
  minimum: number | null;
  /** The highest value allowed, in the unit shown. */
  maximum: number | null;
  /** The values a choice can take. */
  choices: string[];
  /** What changing it can do beyond itself. */
  effect: "None" | "DeletesData" | "MayLockOut";
  /** Whether it may be left empty. */
  optional: boolean;
  /** Whether it shows only in the Advanced view. */
  advanced: boolean;
  /** The variable in deploy/.env that gives its first value. */
  environmentVariable: string | null;
  /** The value in effect; always null for a secret. */
  value: string | null;
  /** Whether it has a value; for a secret, the only thing shown. */
  isSet: boolean;
  /** The value without a saved one; always null for a secret. */
  default: string | null;
  /** Where the default comes from. */
  defaultSource: SettingSource;
  /** Whether a value is saved on the Settings screen. */
  saved: boolean;
  /** Who saved it last. */
  savedBy: string | null;
  /** When it was saved last, in ISO 8601. */
  savedAt: string | null;
}

/** A value set where Veyra is installed, shown read-only. */
export interface SystemSetting {
  /** What it is. */
  label: string;
  /** Its value, without passwords. */
  value: string;
  /** Where it is set. */
  source: string;
}

/** Every setting, and the version to save changes from. */
export interface SettingsPage {
  /** The settings version; a save from an older one is refused. */
  version: number;
  /** Every setting, in screen order. */
  settings: Setting[];
  /** What is set where Veyra is installed. */
  system: SystemSetting[];
  /** How many alert rules there are, counted on the server (VEY-68). */
  rules: number;
  /** How many of them are switched on now (VEY-68). */
  rulesOn: number;
}

/** How many monitored servers and agents there are and how they stand, counted on the server (VEY-68). */
export interface AgentsSummary {
  /** The SQL Servers agents read. */
  sqlServers: number;
  /** The PostgreSQL servers agents read. */
  postgresServers: number;
  /** The servers whose monitoring fails and needs a look. */
  needLook: number;
  /** The active agents. */
  agents: number;
  /** Those online now. */
  agentsOnline: number;
}

/** What the Settings screen is asked to list (VEY-67). */
export interface SettingsListingChoices {
  /** Words a setting's label, card, help, or key must all hold; empty lists the section. */
  search: string;
  /** The section, such as `Data`. */
  section: string;
  /** The view: the Simple view keeps a section to its basics. */
  view: "simple" | "advanced";
  /** An alert rule, such as `db-log-backup-age`: only its settings, in either view (VEY-235). */
  rule?: string;
}

/** What the Settings screen lists, from `GET /api/v1/settings/listing` (VEY-67). */
export interface SettingsListing {
  /** The keys of the settings to show, in screen order. */
  keys: string[];
  /** The sections of the list, by name. */
  sections: string[];
}

/** One change to send: a value in configuration form, or null to reset to the default. */
export interface SettingChangeInput {
  /** The configuration key. */
  key: string;
  /** The new value; null resets it. */
  value: string | null;
}

/** The review of changes before they are saved. */
export interface SettingsReview {
  /** Why they cannot be saved; empty when they can. */
  problems: { key: string | null; message: string }[];
  /** What they will do. */
  notes: { key: string; text: string; risky: boolean }[];
  /** The changes that would change something, from and to in configuration form. */
  changes: { key: string; from: string | null; to: string | null }[];
  /** Whether saving needs an explicit confirmation. */
  confirmationRequired: boolean;
}

/** What kind of monitored system a change in the settings history is about. */
export type MonitoringSubject = "SqlServer" | "PostgresServer" | "Agent" | "Telemetry" | "Overview";

/** One change in the settings history: to a setting, or to a monitored system or agent (ADR 0019). */
export interface SettingHistoryItem {
  /** The change's number. */
  id: number;
  /** The setting, or the name of the monitored system. */
  key: string;
  /** Its label, its key when Veyra no longer has it, or the monitored system's name. */
  label: string;
  /** Its card, or the kind of monitored system, such as "SQL Server". */
  group: string | null;
  /** Its section; Databases or Agents for a monitored system. */
  section: SettingSection | "Databases" | "Agents" | null;
  /** The value before; null for a secret, a monitored system, or when none was saved. */
  oldValue: string | null;
  /** The value after; null for a secret, a monitored system, or when reset. */
  newValue: string | null;
  /** Whether its values are hidden. */
  secret: boolean;
  /** How it came to change; a monitored system is Added, Changed, or Removed. */
  kind: "Changed" | "Reset" | "Reverted" | "Imported" | "Added" | "Removed" | "Cleared";
  /** The kind of monitored system; absent or null for a setting. */
  subject?: MonitoringSubject | null;
  /** For a monitored system, the fields a change touched, never their values. */
  fields?: string[] | null;
  /** The account that saved it, when it still exists. */
  changedBy: string | null;
  /** Who saved it. */
  changedByName: string;
  /** When, in ISO 8601. */
  changedAt: string;
  /** The imported file's name. */
  origin: string | null;
  /** Whether it can be set back. */
  canRevert: boolean;
}

/** A page of the settings history. */
export interface SettingsHistory {
  /** The changes, newest first. */
  changes: SettingHistoryItem[];
  /** The value of `before` for the next page; null on the last. */
  next: number | null;
}

/** Saved settings in a file, as exported and imported. */
export interface SettingsFile {
  /** Always `veyra-settings`. */
  format: string;
  /** The file format's version; 1. */
  formatVersion: number;
  /** When it was exported. */
  exportedAt: string | null;
  /** The saved values by key. */
  values: Record<string, string>;
}

/** Where a Veyra agent runs (ADR 0019). */
export type AgentPlacement = "BuiltIn" | "Remote";

/** How an agent stands; the first that applies wins, in this order. */
export type AgentState = "NotConnected" | "Offline" | "ConfigurationFailed" | "Unhealthy" | "Online";

/** A Veyra agent: the official OpenTelemetry Collector, run and configured by Veyra. */
export interface Agent {
  /** The agent's ID. */
  id: string;
  /** Its name, such as "Built in". */
  name: string;
  /** Where it runs. */
  placement: AgentPlacement;
  /** How it stands. */
  state: AgentState;
  /** The Collector's version, once the agent has said. */
  version: string | null;
  /** The machine or container it runs on, once the agent has said. */
  hostName: string | null;
  /** Its operating system, once the agent has said. */
  operatingSystem: string | null;
  /** When it last polled, in ISO 8601; null for never. */
  lastSeenAt: string | null;
  /** Why its configuration failed or its Collector is unhealthy, in the Collector's words. */
  error: string | null;
  /** How many SQL Servers it reads. */
  servers: number;
  /** When it was set up, in ISO 8601. */
  createdAt: string;
  /** Whether it has been installed: an agent added on the Agents page has no key until its installer used a code. */
  installed: boolean;
  /** When its open one-time code stops working, in ISO 8601; null when it has none. */
  codeExpiresAt: string | null;
  /** Whether it reads its host's CPU, memory, disks, and network. */
  host: boolean;
  /** Whether it reads the Windows Event Log's errors; Windows only. */
  eventLog: boolean;
  /** Whether it reads IIS; Windows only. */
  iis: boolean;
  /** Whether it reads the Docker containers' stats and logs; Linux only. */
  docker: boolean;
  /** The environment its host belongs to, such as `production`. */
  hostEnvironment: string;
  /** The version of the Collector and the supervisor this Veyra installs and tests (VEY-127). */
  expectedVersion: string;
  /** How {@link Agent.version} stands against {@link Agent.expectedVersion}; null until the agent says (VEY-127). */
  versionState: AgentVersionState | null;
  /**
   * The CPU its Collector used over its last minute, in cores: 0.1 is a tenth of one core. Null until it sent two
   * measurements, or when it sent none in the last five minutes (VEY-135, ADR 0077).
   */
  cpuCores: number | null;
  /** Its Collector's resident memory, in bytes; null as {@link Agent.cpuCores} is. */
  memoryBytes: number | null;
}

/** How an agent's version stands against the one Veyra pins (VEY-127): the same, older, or newer. */
export type AgentVersionState = "Current" | "Outdated" | "Newer";

/** A one-time code that installs an agent in another network. */
export interface AgentCode {
  /** The code, such as `K7QM-4TWX-9PRA`. Shown once: only its hash is kept. */
  code: string;
  /** When it stops working, in ISO 8601. */
  expiresAt: string;
}

/** An agent just added on the Agents page, with the code that installs it. */
export interface AddedAgent extends AgentCode {
  /** The agent, not installed yet. */
  agent: Agent;
}

/** How the agent's connection to a SQL Server is encrypted. */
export type SqlServerEncryption = "Required" | "TrustServerCertificate" | "Off";

/** The kind of SQL Server it is: one you run, an Azure SQL Managed Instance, or an Azure SQL Database. */
export type SqlServerPlatform = "SqlServer" | "ManagedInstance" | "AzureSqlDatabase";

/** How a SQL Server's monitoring stands; the first that applies wins, in this order. */
export type SqlServerState =
  | "AgentNotConnected"
  | "AgentOffline"
  | "ConfigurationFailed"
  | "LoginFailed"
  | "Unreachable"
  | "CertificateRejected"
  | "GrantMissing"
  | "Failing"
  | "Receiving"
  | "WaitingForData";

/** What every database server a Veyra agent reads has, SQL Server or PostgreSQL. Its password is never sent back. */
export interface MonitoredServer {
  /** The server's ID. */
  id: string;
  /** Its name in Veyra, its database block, such as `sql-prod-01`. */
  name: string;
  /** The host name or IP address the agent connects to. */
  address: string;
  /** The TCP port. */
  port: number;
  /** The environment its telemetry is filed under. */
  environment: string;
  /** The agent that reads it. */
  agentId: string;
  /** That agent's name. */
  agentName: string;
  /** The SQL login or PostgreSQL role the agent signs in with. */
  login: string;
  /** How the connection is encrypted. */
  encryption: SqlServerEncryption;
  /** How its monitoring stands. */
  state: SqlServerState;
  /** The error behind the state, as the agent or the server gave it. */
  detail: string | null;
  /** When that error or the last data was seen, in ISO 8601. */
  since: string | null;
  /** When it was added, in ISO 8601. */
  createdAt: string;
  /** When it was last changed, in ISO 8601. */
  changedAt: string;
}

/** A SQL Server a Veyra agent reads. Its password is never sent back. */
export interface SqlServer extends MonitoredServer {
  /** The kind of SQL Server it is. */
  platform: SqlServerPlatform;
  /** The one database it is read in, for an Azure SQL Database; otherwise null. */
  database: string | null;
  /** The named instance (`HOST\INSTANCE`, ADR 0028), read through the SQL Server Browser; null for the port. */
  instance?: string | null;
  /** How the agent signs in (ADR 0028); SQL authentication when the server did not say. */
  authentication?: SqlServerAuthentication;
  /** Each module's switch and interval (ADR 0028). */
  modules?: IntegrationModule[];
  /** The integration template's version it is read with, such as `0.2.0` (ADR 0028). */
  version?: string;
  /** Whether its agent keeps the parameter values in the plans it sends (VEY-163). */
  keepPlanValues?: boolean;
}

/**
 * How the agent signs in to a SQL Server (ADR 0028): a SQL login and password, a domain login and password over NTLM
 * from any agent, or the agent's own service account, only on a Windows agent.
 */
export type SqlServerAuthentication = "sql" | "ntlm" | "integrated";

/** One module of an integration as a server stores it (ADR 0028): whether it is read and how often. */
export interface IntegrationModule {
  /** The module, such as `core`, `activity`, `queries`, `storage`, `backups`, `jobs`, `events`. */
  id: string;
  /** Whether it is read; Core always is. */
  enabled: boolean;
  /** How often it is read, in seconds, one of the module's choices. */
  intervalSeconds: number;
}

/** A module of the SQL Server template as the catalog describes it (`GET /api/v1/integrations/modules/sqlserver`). */
export interface IntegrationModuleInfo {
  /** Its ID. */
  id: string;
  /** Its name, such as "Activity and blocking". */
  name: string;
  /** What it reads, such as "Live sessions, blocking chains, deadlocks". */
  description: string;
  /** The interval a new server takes, in seconds. */
  defaultIntervalSeconds: number;
  /** The intervals it may be read at, in seconds, shortest first. */
  choices: number[];
  /** Whether it cannot be switched off, as Core. */
  required: boolean;
}

/** An integration (ADR 0028): a monitored SQL Server with its template version and modules. */
export interface IntegrationItem {
  /** The server's ID. */
  id: string;
  /** Its kind; SQL Server only for now. */
  kind: "sqlserver";
  /** Its name in Veyra, such as `sql-prod-01`. */
  name: string;
  /** The environment its telemetry is filed under. */
  environment: string;
  /** The agent that reads it. */
  agent: { id: string; name: string };
  /** The template version it is read with. */
  version: string;
  /** The current template version Veyra ships. */
  latestVersion: string;
  /** How its monitoring stands, as on the Settings screen. */
  state: SqlServerState;
  /** Each module's switch and interval. */
  modules: IntegrationModule[];
  /** When it was added, in ISO 8601. */
  createdAt: string;
  /** When it was last changed, in ISO 8601. */
  changedAt: string;
}

/** The integrations (`GET /api/v1/integrations`). */
export interface IntegrationList {
  /** Every integration, as the server orders them. */
  items: IntegrationItem[];
}

/** The connection a probe tries, unsaved (ADR 0028), or a saved server's by its ID alone for Validate now. */
export interface ProbeInput {
  /** The agent that runs the probe. */
  agentId?: string | null;
  /** A saved server to probe with its stored connection; null for an unsaved one. */
  serverId?: string | null;
  /** The kind of SQL Server. */
  platform?: SqlServerPlatform;
  /** The host name or IP address. */
  address?: string;
  /** The TCP port, for a default instance. */
  port?: number | null;
  /** The named instance, or null for the port. */
  instance?: string | null;
  /** How the agent signs in. */
  authentication?: SqlServerAuthentication;
  /** The login, the domain login, or the service account. */
  login?: string;
  /** The password; null for integrated authentication. */
  password?: string | null;
  /** How the connection is encrypted. */
  encryption?: SqlServerEncryption;
  /** The database, for an Azure SQL Database. */
  database?: string | null;
}

/** Where a probe stands. */
export type ProbeState = "pending" | "succeeded" | "failed";

/** Why a probe failed (ADR 0028). */
export type ProbeFailure =
  "no-agent" | "agent-offline" | "unreachable" | "login-failed" | "certificate" | "timed-out" | "other";

/** What a probe read of the server. */
export interface ProbeResult {
  /** The version number, such as `16.0.4135.4`. */
  version: string;
  /** The cumulative update, such as `CU14`, or null. */
  updateLevel: string | null;
  /** The edition, such as `Enterprise Edition`. */
  edition: string;
  /** The platform it runs on, such as `Windows` or `Linux`. */
  platform: string;
  /** How many databases it has. */
  databases: number;
  /** Their names. */
  databaseNames: string[];
  /** The permissions the login lacks; empty when none. */
  missingPermissions: string[];
}

/** A probe through the agent (`GET /api/v1/integrations/probes/{id}`, ADR 0028). */
export interface Probe {
  /** Its ID. */
  id: string;
  /** Where it stands. */
  state: ProbeState;
  /** When it started, in ISO 8601. */
  startedAt: string;
  /** When it ended, or null while pending. */
  finishedAt: string | null;
  /** Why it failed, or null. */
  error: { reason: ProbeFailure; message: string } | null;
  /** What it read, or null unless it succeeded. */
  result: ProbeResult | null;
}

/** How the agent's remote configuration stands. */
export type CollectorConfigState = "applied" | "applying" | "failed" | "unknown";

/** One entry of an integration's monitoring history. */
export interface IntegrationHistoryItem {
  /** When, in ISO 8601. */
  at: string;
  /** Who, or null for Veyra itself. */
  by: string | null;
  /** What changed, such as `version`, `modules`, `created`. */
  kind: string;
  /** The value before, such as `0.1.0`, or null. */
  from: string | null;
  /** The value after, or null. */
  to: string | null;
}

/** One integration's package page (`GET /api/v1/integrations/sqlserver/{id}`, ADR 0028). */
export interface IntegrationDetails {
  /** The integration. */
  integration: IntegrationItem;
  /** The template and the login. */
  package: {
    /** The package's name, such as `veyra-sqlserver-integration`. */
    name: string;
    /** The version the server is read with. */
    version: string;
    /** The current version. */
    latestVersion: string;
    /** The version before the current one, to roll back to; null when Veyra ships only one. */
    previousVersion: string | null;
    /** When the version was set, in ISO 8601. */
    setAt: string;
    /** Who set it, or null for Veyra itself. */
    setBy: string | null;
    /** The agent's Collector version, once it said. */
    collectorVersion: string | null;
    /** The Collector versions the template states it works with, such as `otelcol-contrib ≥ 0.140.0`. */
    collectorCompatibility: string;
    /** The least SQL Server version the template supports, such as `SQL Server 2016`. */
    minimumSqlServer: string;
    /** The login the agent signs in with. */
    login: string;
    /** How it signs in. */
    authentication: SqlServerAuthentication;
    /** The permissions the login lacks; empty when none. */
    loginLacks: string[];
    /** The kind of SQL Server, so the grants script fits it: an Azure SQL Database has a contained user. */
    platform: SqlServerPlatform;
    /** The database an Azure SQL Database is read in; null for the other kinds. */
    database: string | null;
    /** Whether the agent keeps the parameter values in the plans it sends (VEY-163). */
    keepPlanValues: boolean;
  };
  /** The agent's Collector, from OpAMP. */
  collector: {
    agentId: string;
    agentName: string;
    /** Whether OpAMP reports it healthy. */
    healthy: boolean;
    /** When the Collector started, or null. */
    startedAt: string | null;
    /** How long it has run, or null. */
    uptimeSeconds: number | null;
    /** When it last reported, or null. */
    lastSeenAt: string | null;
    /** The remote configuration's status. */
    configState: CollectorConfigState;
    /** Why the configuration failed, or null. */
    configError: string | null;
  };
  /** The configuration validation: the last probe of the saved server. */
  validation: { lastProbe: Probe | null };
  /** Each module with what it collected over the window. */
  modules: {
    id: string;
    name: string;
    enabled: boolean;
    intervalSeconds: number;
    /** Metric series it wrote in the window. */
    series: number;
    /** Points it wrote in the window. */
    points: number;
    /** Points over the window, oldest first. */
    line: (number | null)[];
  }[];
  /** The integration's reads with the time SQL Server spends per run, from the statement statistics. */
  checks: { name: string; module: string; secondsPerRun: number | null; runs: number; ok: boolean }[];
  /** What the installation still lacks. */
  nextSteps: { id: string; text: string; done: boolean; link: string | null }[];
  /** The monitoring history, newest first. */
  history: IntegrationHistoryItem[];
}

/**
 * How the agent's connection to a PostgreSQL server is encrypted: `Required` checks the certificate and the server's
 * name (sslmode verify-full), `TrustServerCertificate` takes any certificate (require), `Off` sends no TLS (disable).
 */
export type PostgresEncryption = SqlServerEncryption;

/**
 * A PostgreSQL server a Veyra agent reads (VEY-33), with the same fields and states as a SQL Server. Its login is the
 * role the agent signs in as. Its password is never sent back.
 */
export type PostgresServer = MonitoredServer;

/** A PostgreSQL server as the Settings screen sends it, to add one or to change one. */
export interface PostgresServerInput {
  /** Its name in Veyra: letters, digits, dots, dashes, and underscores, at most 63. */
  name: string;
  /** The host name or IP address the agent connects to. */
  address: string;
  /** The TCP port, from 1 to 65535. */
  port: number;
  /** The environment its telemetry is filed under, such as `production`. */
  environment: string;
  /** The agent that reads it; null for the built-in agent. */
  agentId: string | null;
  /** The role the agent signs in as: letters, digits, underscores, dots, and dashes. */
  login: string;
  /** The role's password, without spaces, quotes, or backslashes; null when changing keeps the stored one. */
  password: string | null;
  /** How the connection is encrypted. */
  encryption: PostgresEncryption;
}

/** A SQL Server as the Settings screen sends it, to add one or to change one. */
export interface SqlServerInput {
  /** Its name in Veyra: letters, digits, dots, dashes, and underscores, at most 63. */
  name: string;
  /** The host name or IP address the agent connects to. */
  address: string;
  /** The TCP port, from 1 to 65535. */
  port: number;
  /** The environment its telemetry is filed under, such as `production`. */
  environment: string;
  /** The agent that reads it; null for the built-in agent. */
  agentId: string | null;
  /** The SQL login the agent signs in with. */
  login: string;
  /** The login's password; null when changing a server keeps the stored one. */
  password: string | null;
  /** How the connection is encrypted. */
  encryption: SqlServerEncryption;
  /** The kind of SQL Server it is. */
  platform: SqlServerPlatform;
  /** The database to read, for an Azure SQL Database; null for the other kinds. */
  database: string | null;
  /** The named instance, or null to connect to the port (ADR 0028); the stored one when left out. */
  instance?: string | null;
  /** How the agent signs in (ADR 0028); the stored one, or SQL authentication, when left out. */
  authentication?: SqlServerAuthentication;
  /** Each module's switch and interval (ADR 0028); the stored ones, or the defaults, when left out. */
  modules?: IntegrationModule[];
  /** Whether its agent keeps the parameter values in plans (VEY-163); the stored choice, or off, when left out. */
  keepPlanValues?: boolean | null;
}

/** A wait type explained (ADR 0020): its category, words for the Simple view, and what it means and usually causes. */
export interface WaitTerm {
  /** The wait type, such as `LCK_M_U`. */
  type: string;
  /** Its category, such as Lock or Disk I/O. */
  category: string;
  /** A few words for the Simple view, such as "waits for a lock". */
  simple: string;
  /** What it means. */
  meaning: string;
  /** What usually causes it. */
  causes: string;
}

/** Something a finding offers to do (ADR 0020). Veyra never changes a server; it offers what a person runs. */
export interface FindingAction {
  /** `copy` a statement, open a program's `logs`, or open a `session`. */
  kind: "copy" | "logs" | "session";
  /** The button's words. */
  label: string;
  /** The statement, the program, or the session ID. */
  value: string;
  /** For `copy`, who should run it and what it does. */
  hint: string | null;
}

/** One thing Veyra found on a database server, in words for anyone and in SQL Server's terms (ADR 0020). */
export interface Finding {
  /** What kind of finding, such as `blocking`. */
  kind: string;
  /** How bad it is. */
  severity: "ok" | "caution" | "warning";
  /** One sentence, for anyone. */
  title: string;
  /** Why it matters and what usually causes it. */
  detail: string;
  /** The same in SQL Server's terms. */
  advanced: string;
  /** The session it is about, when it is about one. */
  session: number | null;
  /** What can be done. */
  actions: FindingAction[];
}

/** A session in a blocking chain, with the sessions that wait for it. */
export interface BlockingNode {
  /** The session's ID; its details are among the live view's sessions. */
  session: number;
  /** How many wait for it, directly or through others. */
  waiting: number;
  /** The sessions that wait for it directly, the longest waiting first. */
  children: BlockingNode[];
}

/** One busy session of a SQL Server in its live view (ADR 0020). */
export interface LiveSession {
  /** SQL Server's session ID. */
  id: number;
  /** `running`, `runnable`, or `suspended` for a request; `sleeping` without one. */
  status: "running" | "runnable" | "suspended" | "sleeping";
  /** The request's command, such as `UPDATE`; empty without a request. */
  command: string;
  /** The database it works in. */
  database: string;
  /** The client program. */
  program: string;
  /** The client machine. */
  host: string;
  /** The login. */
  login: string;
  /** The session it waits for, or null. */
  blockedBy: number | null;
  /** How many wait for it, directly or through others. */
  blocking: number;
  /** What it waits on, or null. */
  waitType: string | null;
  /** How long it has waited on that, in seconds. */
  waitSeconds: number;
  /** The resource it waits for, or null. */
  waitResource: string | null;
  /** How long the request has run, in seconds; 0 without a request. */
  elapsedSeconds: number;
  /** CPU time in seconds. */
  cpuSeconds: number;
  /** Logical reads. */
  reads: number;
  /** Writes. */
  writes: number;
  /** Space it holds in tempdb. */
  tempdbBytes: number;
  /** Memory granted to the request. */
  grantBytes: number;
  /** Memory the request asked for. */
  grantRequestedBytes: number;
  /** Whether the request still waits for its memory. */
  grantWaiting: boolean;
  /** How long its oldest transaction has been open, in seconds, or null without one. */
  transactionSeconds: number | null;
  /** Whether its open transaction changed data. */
  changedData: boolean;
  /** How many transactions it has open. */
  openTransactions: number;
  /** Its isolation level in words. */
  isolation: string;
  /** How far a long operation has come, from 0 to 100, or null. */
  percentComplete: number | null;
  /** SQL Server's estimate of the time a long operation still needs, in seconds. */
  remainingSeconds: number;
  /** The statement's query hash, or null. */
  queryHash: string | null;
  /** The statement's plan hash, or null. */
  planHash: string | null;
  /** Seconds since its last request ended. */
  idleSeconds: number;
  /** Seconds since it logged in. */
  connectedSeconds: number;
  /** What the statement does, in words, such as "Update of Orders by CustomerId". */
  name: string;
  /** The statement running now; without a request, the last batch it sent. */
  text: string;
}

/** The numbers at the top of the Live tab. */
export interface LiveTiles {
  /** Batch requests per second now, or null. */
  batchRequests: number | null;
  /** Batch requests per second over the last 15 minutes. */
  batchRequestsLine: ChartLine;
  /** Sessions waiting for another session now. */
  blocked: number;
  /** Blocked sessions over the last 15 minutes. */
  blockedLine: ChartLine;
  /** The longest running request now, in seconds, or 0. */
  longestRequestSeconds: number;
  /** The oldest open transaction now, in seconds, or null. */
  oldestTransactionSeconds: number | null;
  /** The session that holds it. */
  oldestTransactionSession: number | null;
  /** The session that runs the longest request, or null; the whole server's, so a filter can leave it out (VEY-66). */
  longestRequestSession: number | null;
  /** Requests waiting for memory to run. */
  grantsWaiting: number;
  /** The share of tempdb still free, from 0 to 1, or null. */
  tempdbFreeRatio: number | null;
  /** The size of tempdb's data files. */
  tempdbSizeBytes: number;
}

/** Whether a SQL Server is watched now (ADR 0085): its agent reads the live view every few seconds for a while. */
export interface SqlServerWatch {
  /** The server's name. */
  server: string;
  /** Whether it can be watched: its agent reads Activity and blocking. */
  available: boolean;
  /** Why it cannot be watched, or null. */
  reason: string | null;
  /** Whether a watch runs now. */
  watching: boolean;
  /** When the running watch was started or last extended. */
  startedAt: string | null;
  /** Who started or last extended it. */
  startedBy: string | null;
  /** When it ends by itself. */
  until: string | null;
  /** How often the live view is read while it runs, in seconds. */
  intervalSeconds: number;
  /** How long a watch lasts from a start or an extension, in minutes. */
  lengthMinutes: number;
}

/** A SQL Server's Live tab (ADR 0020): its newest read, or the read at a chosen moment. */
export interface DatabaseLive {
  /** The engine. */
  engine: string;
  /** The sessions with a request running now, the longest first, picked on the server (VEY-68). */
  running: LiveSession[];
  /** The server's name. */
  server: string;
  /** Its environment. */
  environment: string | null;
  /** When the read was made, or null when there is none. */
  sampledAt: string | null;
  /** How old the read is, in seconds. */
  ageSeconds: number | null;
  /** The moment asked for, or null for now. */
  at: string | null;
  /** The numbers at the top. */
  tiles: LiveTiles;
  /** What Veyra found, the worst first. */
  findings: Finding[];
  /** The blocking chains. */
  blocking: BlockingNode[];
  /** The busy sessions, the longest running first. */
  sessions: LiveSession[];
  /** Every wait type the sessions wait on, explained. */
  waits: Record<string, WaitTerm>;
  /**
   * The sessions of the listed chains that do not meet the filters, so a chain still names who blocks whom (VEY-66);
   * empty without filters.
   */
  chained: LiveSession[];
}

/** What a list left out because System is off (VEY-66): the server filters, and the screen only says so. */
export interface HiddenRows {
  /** How many rows were left out. */
  count: number;
  /** The names among them an alert can be about, such as `msdb` or a job's name, at most 20. */
  names: string[];
}

/** What the server ranks a Queries tab's statements by before it keeps the top 100 (VEY-66). */
export type QuerySort = "totalTime" | "cpu" | "reads" | "runs" | "timePerRun";

/** The Live tab's filters, sent to the server, which lists only the sessions with every value given (VEY-66). */
export interface LiveFilterValues {
  /** The database a session uses. */
  database?: string;
  /** The program that opened it. */
  program?: string;
  /** The machine it comes from. */
  host?: string;
  /** Its login. */
  login?: string;
  /** The wait type its request waits on. */
  wait?: string;
}

/** A SQL Server's Jobs tab from `GET .../jobs` (ADR 0020, area 10). */
export interface AgentJobsView {
  /** The jobs, those that need a look first. */
  jobs: AgentJobView[];
  /** The jobs SQL Server set up itself, left out unless System is on. */
  hiddenJobs: HiddenRows;
  /** How many enabled jobs are listed before the Simple view keeps those that need a look (VEY-67). */
  enabled: number;
}

/** A problem a plan or a statement's history shows, with what to do (ADR 0020, area 4). */
export interface PlanWarning {
  /** `implicit-conversion`, `spill`, `no-join-predicate`, `missing-index`, or `regression`. */
  kind: string;
  /** How bad it is. */
  severity: "caution" | "warning";
  /** One line. */
  title: string;
  /** Why it matters. */
  detail: string;
  /** What to do, in words. */
  fix: string;
  /** A statement for a DBA to run, or null. */
  script: string | null;
}

/** An index a piece of tuning advice adds or extends (ADR 0044). */
export interface AdviceIndex {
  /** The database; empty when the plan does not name it. */
  database: string;
  /** The table, as `schema.table`. */
  table: string;
  /** The key columns, in order. */
  keys: string[];
  /** The columns to include. */
  includes: string[];
  /** The existing index to extend instead of adding one, or null to add one. */
  extends: string | null;
}

/** One piece of tuning advice for a statement (ADR 0044). */
export interface Advice {
  /** The rule, such as `key-lookup`, `large-scan`, or, merged on the server's list, `index`. */
  kind: string;
  /** How bad it is: warnings first. */
  severity: "caution" | "warning";
  /** One line. */
  title: string;
  /** Why it costs time. */
  why: string;
  /** What to do, in words. */
  fix: string;
  /** A statement for a DBA to review and run, or null. */
  script: string | null;
  /** The share of the server's statement time it can save at most, from 0 to 1. */
  share: number;
  /** The index it adds or extends, or null. */
  index: AdviceIndex | null;
}

/** A statement a tuning fix helps. */
export interface TuningStatement {
  /** Its query hash, which opens its page. */
  queryHash: string;
  /** What it does, in a few words. */
  name: string;
  /** Its time over the range. */
  seconds: number;
}

/** One fix on a server's tuning list, with the statements it helps (ADR 0044). */
export interface TuningItem {
  /** The advice; for an index merged from several statements, its kind is `index`. */
  advice: Advice;
  /** The statements it helps, the busiest first. */
  statements: TuningStatement[];
  /** Their time over the range: what the fix can save at most. */
  seconds: number;
  /** That time's share of the server's statement time, from 0 to 1. */
  share: number;
}

/** A SQL Server's tuning list over the range: what to do first (ADR 0044). */
export interface Tuning {
  /** The range read. */
  range: string;
  /** The fixes, the worst and most helpful first: five in Simple, at most 20 in Advanced. */
  items: TuningItem[];
  /** How many of the busiest statements were advised on, at most 30. */
  statementsRead: number;
  /** The server's statement time over the range, without its own and the agent's. */
  serverSeconds: number;
  /** The start of the period read. */
  from: string;
  /** The end of the period read. */
  to: string;
}

/** One statement over the range, for the Queries tab. */
export interface QueryRow {
  /** Its query hash, which opens its page. */
  queryHash: string;
  /** Its database, or null. */
  database: string | null;
  /** What it does, in words. */
  name: string;
  /** The statement. */
  text: string;
  /** Its time over the range, all runs together. */
  totalSeconds: number;
  /** Runs over the range. */
  executions: number;
  /** CPU over the range. */
  cpuSeconds: number;
  /** Logical reads over the range. */
  reads: number;
  /** Time per run. */
  perRunSeconds: number;
  /** How many plans it used. */
  plans: number;
  /** What its plans and history show. */
  findings: PlanWarning[];
  /** Whether it is the server's own housekeeping rather than an application's work (VEY-64). */
  system: boolean;
}

/** A SQL Server's Queries tab. */
export interface DatabaseQueries {
  /** The range: the preset asked for, or `custom`. */
  range: string;
  /** The start of the window the answer covers, as an ISO instant (ADR 0022). */
  from: string;
  /** The end of the window the answer covers: now, or the `to` asked for (ADR 0022). */
  to: string;
  /** The databases that do not keep Query Store, picked on the server (VEY-68). */
  queryStoreOff: QueryStoreState[];
  /** The statements by total time; Veyra's agent left out. */
  statements: QueryRow[];
  /** Statements of Veyra's agent. */
  agentStatements: number;
  /** Their time. */
  agentSeconds: number;
  /** Each user database and whether it keeps Query Store. */
  queryStore: QueryStoreState[];
  /** The server's own statements, left out unless System is on (VEY-66). */
  hiddenStatements: HiddenRows;
  /** The busiest statement over the range, which the Simple view names when none shows a problem (VEY-67). */
  busiest: QueryRow | null;
}

/** Whether a database keeps Query Store (ADR 0020). */
export interface QueryStoreState {
  /** The database. */
  database: string;
  /** Whether it is on. */
  on: boolean;
  /** The statement a DBA runs to turn it on, or null. */
  script: string | null;
}

/** A statement's plan in one Query Store interval. */
export interface QueryStoreInterval {
  /** Start. */
  start: string;
  /** End. */
  end: string;
  /** The plan hash. */
  plan: string;
  /** Runs. */
  runs: number;
  /** Seconds per run. */
  perRunSeconds: number;
  /** CPU seconds per run. */
  cpuPerRunSeconds: number;
  /** Reads per run. */
  readsPerRun: number;
  /** The wait category it waited on most. */
  topWait: string;
  /** Its waits, in seconds. */
  waitSeconds: number;
}

/** What a statement waited on, by category. */
export interface QueryWait {
  /** The category. */
  category: string;
  /** Seconds. */
  seconds: number;
}

/** One operator of a plan. */
export interface PlanOperator {
  /** Depth in the plan's tree. */
  depth: number;
  /** What it does, such as Key Lookup. */
  physical: string;
  /** Its logical operation. */
  logical: string;
  /** The table and index, or null. */
  target: string | null;
  /** Its own share of the plan's cost, from 0 to 1. */
  costShare: number;
  /** Rows expected. */
  estimatedRows: number;
  /** Whether the plan warns about it. */
  warned: boolean;
}

/** A plan a statement used. */
export interface QueryPlan {
  /** The plan hash. */
  hash: string;
  /** Runs on it. */
  runs: number;
  /** Seconds per run. */
  perRunSeconds: number;
  /** CPU seconds per run. */
  cpuPerRunSeconds: number;
  /** Reads per run. */
  readsPerRun: number;
  /** First reported. */
  firstSeen: string;
  /** Last reported. */
  lastSeen: string;
  /** Whether Veyra holds its XML. */
  captured: boolean;
  /** Its operators. */
  operators: PlanOperator[];
  /** Its warnings. */
  warnings: PlanWarning[];
}

/** A statement in one bucket. */
export interface QueryPoint {
  /** The bucket's start. */
  start: string;
  /** Runs. */
  runs: number;
  /** Seconds per run, or null. */
  perRunSeconds: number | null;
  /** CPU seconds per run, or null. */
  cpuPerRunSeconds: number | null;
  /** Reads per run, or null. */
  readsPerRun: number | null;
  /** The plan that ran most, or null. */
  plan: string | null;
}

/** A program and machine that ran a statement. */
export interface SessionCaller {
  /** The program. */
  program: string;
  /** The machine. */
  host: string;
  /** The login. */
  login: string;
  /** How many live reads saw it. */
  samples: number;
}

/** A statement's page (ADR 0020, area 4). */
export interface DatabaseQuery {
  /** Its query hash. */
  queryHash: string;
  /** How many reads saw any program run it, added up on the server (VEY-68). */
  callerSamples: number;
  /** Its database, or null. */
  database: string | null;
  /** The tuning advisor's advice for it, the worst first (ADR 0044). */
  advice: Advice[];
  /** What it does, in words. */
  name: string;
  /** The statement. */
  text: string;
  /** The range: the preset asked for, or `custom`. */
  range: string;
  /** The start of the window the answer covers, as an ISO instant (ADR 0022). */
  from: string;
  /** The end of the window the answer covers: now, or the `to` asked for (ADR 0022). */
  to: string;
  /** Its totals. */
  totals: QueryRow;
  /** Each bucket. */
  points: QueryPoint[];
  /** Its plans, the latest first. */
  plans: QueryPlan[];
  /** What its plans and history show. */
  findings: PlanWarning[];
  /** Who runs it. */
  callers: SessionCaller[];
  /** Its Query Store intervals, oldest first. */
  history: QueryStoreInterval[];
  /** What it waited on, the most first. */
  waits: QueryWait[];
}

/** A blocking episode: one session holding others up (ADR 0020, area 5). */
export interface BlockingEpisode {
  /** The first read that saw it. */
  start: string;
  /** The last read that saw it. */
  end: string;
  /** The head blocker's session. */
  head: number;
  /** Its program. */
  program: string;
  /** Its machine. */
  host: string;
  /** Whether it slept with an open transaction. */
  sleeping: boolean;
  /** What its statement does, in words. */
  headName: string;
  /** Its statement or last batch. */
  headText: string;
  /** The most sessions waiting in one read. */
  mostWaiting: number;
  /** The longest wait, in seconds. */
  longestWaitSeconds: number;
  /** The programs that waited. */
  waitingPrograms: string[];
  /** One sentence for anyone. */
  summary: string;
}

/** A session caught in a deadlock. */
export interface DeadlockProcess {
  /** Its ID in the graph. */
  id: string;
  /** Its session. */
  session: number;
  /** Its program. */
  program: string;
  /** Its machine. */
  host: string;
  /** Its login. */
  login: string;
  /** Its database. */
  database: string;
  /** Whether SQL Server ended it. */
  victim: boolean;
  /** The lock it waited for. */
  waits: string;
  /** What its statement does, in words. */
  name: string;
  /** Its statement. */
  text: string;
}

/** A locked resource of a deadlock. */
export interface DeadlockResource {
  /** What is locked. */
  kind: string;
  /** The table and index. */
  target: string;
  /** Who held it, with the mode. */
  holders: string[];
  /** Who waited for it, with the mode. */
  waiters: string[];
}

/** A deadlock SQL Server broke. */
export interface Deadlock {
  /** What identifies it. */
  key: string;
  /** When. */
  at: string;
  /** One sentence for anyone. */
  summary: string;
  /** The sessions. */
  processes: DeadlockProcess[];
  /** The resources. */
  resources: DeadlockResource[];
}

/** A SQL Server's Blocking tab. */
export interface DatabaseBlocking {
  /** The range: the preset asked for, or `custom`. */
  range: string;
  /** The start of the window the answer covers, as an ISO instant (ADR 0022). */
  from: string;
  /** The end of the window the answer covers: now, or the `to` asked for (ADR 0022). */
  to: string;
  /** The episodes, the newest first. */
  episodes: BlockingEpisode[];
  /** The deadlocks, the newest first. */
  deadlocks: Deadlock[];
}

/** One data or log file of a database (ADR 0020). */
export interface DatabaseFile {
  /** Its logical name. */
  name: string;
  /** `data` or `log`. */
  type: string;
  /** Its volume. */
  volume: string;
  /** Its size. */
  sizeBytes: number;
  /** How it grows. */
  growth: string;
  /** Its maximum. */
  maxSize: string;
}

/** One database in full (ADR 0020, areas 6 to 8). */
export interface DatabaseStorage {
  /** Its name. */
  name: string;
  /** Its state. */
  state: string;
  /** Its recovery model. */
  recoveryModel: string;
  /** Its compatibility level. */
  compatibility: string;
  /** Its page verify option. */
  pageVerify: string;
  /** Whether auto close is on. */
  autoClose: boolean;
  /** Whether auto shrink is on. */
  autoShrink: boolean;
  /** Whether read committed snapshot is on. */
  readCommittedSnapshot: boolean;
  /** Whether it is encrypted. */
  encrypted: boolean;
  /** What its log waits for to be reused. */
  logReuseWait: string;
  /** The share of its log in use, or null. */
  logUsedRatio: number | null;
  /** Its virtual log files, or null. */
  virtualLogFiles: number | null;
  /** Its files. */
  files: DatabaseFile[];
  /** Seconds since its last full backup, or null. */
  fullBackupAgeSeconds: number | null;
  /** Seconds since its last differential backup, or null. */
  diffBackupAgeSeconds: number | null;
  /** Seconds since its last log backup, or null in simple recovery. */
  logBackupAgeSeconds: number | null;
  /** Whether its log chain has a gap. */
  logChainBroken: boolean;
  /** How long its last full backup took, or null. */
  lastFullSeconds: number | null;
  /** How large it was, or null. */
  lastFullBytes: number | null;
  /** Where it went, or null. */
  lastFullDestination: string | null;
  /** Seconds since its last good CHECKDB, or null. */
  checkdbAgeSeconds: number | null;
  /** Damaged pages not yet repaired. */
  damagedPages: number;
  /** What Veyra makes of it. */
  findings: PlanWarning[];
  /** Whether the engine keeps the database for itself, such as master or msdb (VEY-64). */
  system: boolean;
}

/** A volume that holds database files. */
export interface DatabaseVolume {
  /** Its mount point. */
  volume: string;
  /** Its size. */
  sizeBytes: number;
  /** Its free space. */
  freeBytes: number;
  /** The share in use. */
  usedRatio: number;
  /** Days until full at the pace of the last week, or null. */
  daysUntilFull: number | null;
}

/** The figures a database server's Overview tab tells beside its weather (VEY-68). */
export interface DatabaseOverview {
  /** The wait that took the most time over the range, with its share from 0 to 1; null when nothing waited. */
  topWait: { label: string; share: number } | null;
  /** The databases, tempdb aside, without a full backup within 26 hours. */
  lateBackups: string[];
  /** The jobs whose last run failed. */
  failedJobs: AgentJob[];
  /** The database oldest to transaction ID wraparound (PostgreSQL); null where the engine has none. */
  oldestWraparound: DatabasePart | null;
}

/** A SQL Server's databases and volumes in full. */
export interface StorageView {
  /** Its databases. */
  databases: DatabaseStorage[];
  /** Its volumes. */
  volumes: DatabaseVolume[];
  /** Server-wide findings. */
  findings: PlanWarning[];
  /** The server's own databases, left out unless System is on (VEY-66). */
  hiddenDatabases: HiddenRows;
  /** The findings on those databases, left out with them. */
  hiddenFindings: HiddenRows;
  /**
   * The server's findings and the listed databases' in one list, the warnings first, each with its database, for the
   * Needs doing panel (VEY-68).
   */
  needsDoing: StorageFinding[];
}

/** One finding of the Storage tab's Needs doing list (VEY-68). */
export interface StorageFinding {
  /** What Veyra found, with the statement to run. */
  finding: PlanWarning;
  /** The database it is about, or null for the server's own finding. */
  database: string | null;
}

/** One index with its use since SQL Server started (ADR 0020, area 9). */
export interface IndexInfo {
  /** The database. */
  database: string;
  /** The table. */
  table: string;
  /** The index. */
  name: string;
  /** Its type. */
  type: string;
  /** Its key columns. */
  keys: string;
  /** Its included columns. */
  include: string;
  /** Its size. */
  sizeBytes: number;
  /** Reads by users. */
  reads: number;
  /** Writes by users. */
  writes: number;
  /** Lock escalations. */
  escalations: number;
  /** Whether it is in a database the engine keeps for itself (VEY-64). */
  system: boolean;
}

/** A SQL Server's index and statistics advice. */
export interface IndexAdvice {
  /** The findings, with the statements to run. */
  findings: PlanWarning[];
  /** The largest indexes. */
  indexes: IndexInfo[];
  /** The indexes of the server's own databases, left out with their findings unless System is on (VEY-66). */
  hiddenIndexes: HiddenRows;
}

/** A wait type over the range, explained (ADR 0020, area 2). */
export interface WaitTypeTotal {
  /** The type explained. */
  term: WaitTerm;
  /** Seconds waited on it over the range. */
  seconds: number;
  /** Whether it is a background task's idle waiting, which says nothing about the load (VEY-64). */
  system: boolean;
}

/** A SQL Server as a whole (ADR 0020, areas 1, 2, and 14). */
export interface ServerView {
  /** Its version. */
  version: string;
  /** Its cumulative update. */
  updateLevel: string;
  /** Its edition. */
  edition: string;
  /** How long it has run, in seconds, or null. */
  uptimeSeconds: number | null;
  /** Whether the version is out of support. */
  unsupported: boolean;
  /** SQL Server's share of the CPU now, or null. */
  sqlCpu: number | null;
  /** Others' share of the CPU now, or null. */
  otherCpu: number | null;
  /** Tasks waiting for a CPU, or null. */
  runnable: number | null;
  /** The share of worker threads in use, or null. */
  workers: number | null;
  /** The memory SQL Server aims to use, or null. */
  memoryTarget: number | null;
  /** The memory it uses, or null. */
  memoryCommitted: number | null;
  /** The machine's free memory, or null. */
  osMemoryFree: number | null;
  /** Whether the machine signals low memory. */
  osMemoryLow: boolean;
  /** Requests waiting for memory, or null. */
  grantsWaiting: number | null;
  /** Memory dumps in the last day, or null. */
  dumpsDay: number | null;
  /** Whether SQL Server Agent does not run; null when there is none. */
  agentStopped: boolean | null;
  /** Batch requests per second now, or null. */
  requests: number | null;
  /** Usual for this hour of the week, or null. */
  requestsUsual: number | null;
  /** SQL Server's CPU over the range. */
  sqlCpuLine: ChartLine;
  /** Others' CPU over the range. */
  otherCpuLine: ChartLine;
  /** The wait types with the most time, explained. */
  waits: WaitTypeTotal[];
  /** What Veyra makes of it. */
  findings: PlanWarning[];
  /** The idle waits of the server's background tasks, left out unless System is on (VEY-66). */
  hiddenWaits: HiddenRows;
}

/** One step of a SQL Agent job run. */
export interface AgentJobStep {
  /** Its number. */
  id: number;
  /** Its name. */
  name: string;
  /** Whether it succeeded. */
  succeeded: boolean;
  /** How long it took, in seconds. */
  seconds: number;
  /** Its message. */
  message: string;
}

/** One run of a SQL Agent job. */
export interface AgentJobRun {
  /** When it started. */
  at: string;
  /** Whether it succeeded. */
  succeeded: boolean;
  /** How long it took, in seconds. */
  seconds: number;
  /** SQL Server Agent's message. */
  message: string;
  /** Its steps. */
  steps: AgentJobStep[];
}

/** A SQL Agent job in full (ADR 0020, area 10). */
export interface AgentJobView {
  /** The job. */
  name: string;
  /** Whether its last run failed. */
  failed: boolean;
  /** When its last run started, or null. */
  lastRun: string | null;
  /** How long it took, or null. */
  lastSeconds: number | null;
  /** How long it has run now, or null. */
  runningSeconds: number | null;
  /** When it runs next, or null. */
  nextRun: string | null;
  /** Whether it did not start when scheduled. */
  late: boolean;
  /** Its usual duration, or null. */
  usualSeconds: number | null;
  /** Its runs of the last week. */
  runs: AgentJobRun[];
  /** Whether SQL Server set it up for a feature of its own, such as policy management (VEY-64). */
  system: boolean;
  /** Whether it needs a look: it failed, is late, or runs at least twice its usual time (VEY-67). */
  needsLook: boolean;
}

/** A SQL Server event from system_health (ADR 0020, area 11). */
export interface ServerEvent {
  /** When. */
  at: string;
  /** The event's name. */
  name: string;
  /** How bad it is. */
  severity: "ok" | "caution" | "warning";
  /** What it means, for anyone. */
  words: string;
  /** The error number, or 0. */
  error: number;
  /** SQL Server's severity, or 0. */
  errorSeverity: number;
  /** The wait type of a long wait. */
  wait: string;
  /** SQL Server's message. */
  message: string;
}

/** A server's availability (ADR 0020, area 12). */
export interface AvailabilityView {
  /** What is not well, in words, worked out on the server (VEY-68). */
  trouble: string[];
  /** Its Availability Group replicas. */
  replicas: { group: string; replica: string; role: string; healthy: boolean }[];
  /** Its Availability Group databases with their queues. */
  databases: {
    group: string;
    replica: string;
    database: string;
    queueBytes: number;
    lagSeconds: number;
    synchronizing: boolean;
  }[];
  /** Its log-shipped databases. */
  logShipping: { database: string; side: string; behind: boolean; delaySeconds: number | null }[];
  /** The nodes of its failover cluster. */
  nodes: { node: string; state: string; owner: boolean }[];
}

/** A server's configuration and security posture (ADR 0020, area 13). */
export interface ConfigurationView {
  /** The settings worth knowing. */
  settings: { name: string; value: string; recommended: string }[];
  /** Settings off their recommended values and security findings, with their fix. */
  findings: PlanWarning[];
  /** The members of the sysadmin role. */
  sysadmins: string[];
  /** Changes of the last 30 days, the newest first. */
  changes: { at: string; item: string; from: string; to: string }[];
}

/** A permission the monitoring login lacks (VEY-58). */
export interface PermissionGap {
  /** The permission, such as `VIEW SERVER STATE` or `SELECT ON msdb.dbo.sysjobs`. */
  permission: string;
  /** The tabs it leaves empty, by their names in the address. */
  tabs: string[];
  /** What Veyra cannot read without it, in words. */
  reads: string;
}

/** What the monitoring login may not read on a server, and the statements that grant it (VEY-58). */
export interface PermissionsView {
  /** Whether the agent reported the login's permissions within the last 15 minutes. */
  reported: boolean;
  /** The login the agent signs in as, or null when nothing was reported. */
  login: string | null;
  /** What the agent reads: `sqlserver`, `managed-instance`, or `azure-sql-database`; null when nothing was reported. */
  platform: string | null;
  /** Each missing permission with the tabs it leaves empty. */
  gaps: PermissionGap[];
  /** The statements that grant every missing permission, or null for none. */
  script: string | null;
}

/** What an installed agent reads of the machine it runs on. */
export interface AgentHostInput {
  /** Whether to read the host's CPU, memory, disks, and network. */
  host: boolean;
  /** Whether to read the Windows Event Log's errors; Windows only, and only with the host. */
  eventLog: boolean;
  /** Whether to read IIS; Windows only, and only with the host. */
  iis: boolean;
  /** Whether to read the Docker containers' stats and logs; Linux only, and only with the host. */
  docker: boolean;
  /** The environment the host belongs to: letters, digits, dots, dashes, underscores. */
  environment: string;
}

/** One thing a search found (ADR 0022). */
export interface SearchItem {
  /** What it is. */
  kind: "service" | "host" | "container" | "server" | "database" | "operation";
  /** Its name. */
  name: string;
  /** Its health from the alert rules, or null when it has none. */
  health?: BlockHealth | null;
  /** A short figure about it, worded by the server. */
  detail: string;
  /** For a database server or a database: its engine, as `db.system.name` spells it. */
  engine?: string;
  /** For a database: its server. For a server: the same as its name. */
  server?: string;
  /** For an operation: the service it belongs to. */
  service?: string;
  /** For an operation: how many traces it has in the window. */
  count?: number;
}

/** One group of a search's answer. */
export interface SearchGroup {
  /** Up to five matches, best first, as the server ranks them. */
  items: SearchItem[];
  /** Whether the group ran out of time and holds only what it found by then. */
  partial: boolean;
}

/** The answer of `GET /api/v1/search`: every signal searched at once, each group ranked by the server. */
export interface SearchResults {
  /** The words searched. */
  query: string;
  /** Services. */
  services: SearchGroup;
  /** Hosts and containers. */
  hosts: SearchGroup;
  /** Database servers and databases. */
  databases: SearchGroup;
  /** Trace operations. */
  traces: SearchGroup;
  /** How many log records hold the words in the window; the count is null when the person's teams hide log bodies. */
  logs: { count: number | null; partial: boolean };
}

/** A name with a share, such as the busiest host and its CPU. */
export interface NamedRatio {
  /** The name. */
  name: string;
  /** The share, from 0 to 1. */
  ratio: number;
}

/** How many things of each kind a person sees (ADR 0058); null for a kind whose area they may not view. */
export interface ThingCounts {
  /** Services that send telemetry. */
  services: number | null;
  /** Database servers. */
  databases: number | null;
  /** Hosts. */
  hosts: number | null;
  /** Containers. */
  containers: number | null;
  /** Jobs. */
  jobs: number | null;
  /** Uptime checks. */
  checks: number | null;
}

/** A pinned thing's state, for its dot in the menu (ADR 0058). */
export interface ThingState {
  /** The thing's id, `kind:environment:name`. */
  id: string;
  /** Its health from its open alerts. */
  health: BlockHealth;
}

/** One area of a thing's page, with its state (ADR 0058). */
export interface ThingAreaState {
  /** The area, such as `now`, `routes`, or `backups`. */
  area: string;
  /** Its health from the thing's open alerts that belong to it; Advice when only advice is open. */
  health: AreaHealth;
  /** How many open alerts belong to it. */
  alerts: number;
}

/** What a thing's page reads first (ADR 0058): its state and its areas, Now first, then worst first. */
export interface ThingSummary {
  /** Its kind, as the address says it. */
  kind: string;
  /** Its name. */
  name: string;
  /** Its environment; null for none. */
  environment: string | null;
  /** Its health. */
  health: BlockHealth;
  /** Its open critical alerts. */
  criticals: number;
  /** Its open warnings. */
  warnings: number;
  /** Its areas, Now first, then worst first. */
  areas: ThingAreaState[];
}

/**
 * Where a row of the Advice list comes from (ADR 0067): an open Advice-level alert, an N+1 finding of a route, a SQL
 * Server finding (configuration, security, storage, indexes, waits, live), or the tuning advisor's advice.
 */
export type AdviceSource = "Alert" | "NPlusOne" | "SqlServer" | "Tuning";

/** The kinds of thing advice can be about, as the Advice list's `kind` filter names them (ADR 0067). */
export type AdviceKind = "service" | "host" | "database" | "container" | "check" | "job";

/** The Advice list's orders: severity, then impact, then newest (the default); or newest first. */
export type AdviceSort = "impact" | "newest";

/** One recommendation of the Advice list (ADR 0067): what, why, how to fix it, and since when. */
export interface AdviceRow {
  /** Its id, unique across sources, such as `Tuning:3f2a…`. */
  id: string;
  /** Where it comes from. */
  source: AdviceSource;
  /** The thing it is about, by its id as pins name it, such as `database::microsoft.sql_server sql-01`. */
  thing: string;
  /** The thing's kind. */
  kind: AdviceKind;
  /** The thing's environment; empty for none. */
  environment: string;
  /** The thing's name; for a database server, its engine and server. */
  name: string;
  /** The part it is about: a database, an alert's part, or a route such as `GET /orders/{id}`; null for none. */
  part: string | null;
  /** What it recommends, in one line. */
  title: string;
  /** Why it matters. */
  why: string;
  /** How to fix it. */
  fix: string;
  /** A script that fixes it, for someone to review before running it; null when there is none. */
  script: string | null;
  /**
   * How much it matters: Warning for a SQL Server finding or tuning advice the source calls critical or a warning,
   * Advice otherwise. Advice is never sent and never counts against health (ADR 0061).
   */
  severity: "Warning" | "Advice";
  /** The share it may save, from 0 to 1, such as a tuning fix's share of statement time; null when unknown. */
  impact: number | null;
  /** When it was first seen. */
  since: string;
  /** When it came back after it had gone, keeping its first sighting; null when it never went. */
  cameBackAt: string | null;
  /** Where it opens in the app, without a time range: the alert, the route, the server's area, or the statement. */
  link: string;
}

/** A thing with advice, and how many rows it has under the list's filters other than the thing (ADR 0067). */
export interface AdviceThing {
  /** Its id, as pins name it. */
  thing: string;
  /** Its kind. */
  kind: AdviceKind;
  /** Its environment; empty for none. */
  environment: string;
  /** Its name. */
  name: string;
  /** How many rows it has. */
  count: number;
}

/** One page of the Advice list (`GET /api/v1/advice`, ADR 0067). */
export interface AdviceList {
  /** The rows of the page, in the order asked for. */
  rows: AdviceRow[];
  /** Every thing with rows under the filters other than `thing`, the most rows first, then by name. */
  things: AdviceThing[];
  /** How many rows match every filter. */
  total: number;
  /** The cursor of the next page; null on the last. */
  nextCursor: string | null;
}

/** What the Advice list is asked for (ADR 0067); every filter is a request parameter. */
export interface AdviceQuery {
  /** The sources to list; empty for every one. */
  sources: AdviceSource[];
  /** The kind of thing; null for every kind. */
  kind: AdviceKind | null;
  /** The environment; null for every one. */
  environment: string | null;
  /** One thing's id; null for every thing. */
  thing: string | null;
  /** The order. */
  sort: AdviceSort;
  /** The cursor of the page after the first; left out for the first. */
  cursor?: string | null;
  /** How many rows a page holds, 1 to 200; the server's 50 when left out. */
  limit?: number;
}

/** One thing of an incident's strip (ADR 0058), with the area of its page its alert is about. */
export interface IncidentThing {
  /** The thing's id, `kind:environment:name`, as its page names it; null for a check that no longer exists. */
  id: string | null;
  /** Its kind: `service`, `host`, `database`, `container`, or `check`. */
  kind: string;
  /** Its block's name as alerts name it; for a database server, its engine and server. */
  name: string;
  /** The name people say: a database server's server, a check's name. */
  label: string;
  /** The area of its page its leading alert is about, such as `blocking`. */
  area: string;
  /** The worst of its open alerts in the incident. */
  health: BlockHealth;
  /** How many of its alerts in the incident are open. */
  alerts: number;
  /** Its leading alert: the worst open one, and of those the first. */
  alertId: string;
  /** That alert's rule. */
  rule: AlertRule;
  /** That alert's severity. */
  severity: AlertSeverity;
  /** That alert's latest measurement, in the rule's unit. */
  value: number;
  /** The threshold of that alert's severity. */
  threshold: number;
  /** When its first alert in the incident opened. */
  openedAt: string;
  /** Whether it is the likely cause. */
  cause: boolean;
  /**
   * How it depends on the likely cause: `runs-on` its host, `calls` it, or `through` another thing of the incident;
   * null for the cause and for a thing that does not depend on it.
   */
  via: "runs-on" | "calls" | "through" | null;
  /** How many other things of the incident depend on it. */
  dependedOnBy: number;
  /** Whether the person may open its page. */
  opens: boolean;
}

/** An incident's row and strip (ADR 0058), in the shape of a thing's page. */
export interface IncidentSummary {
  /** The incident's id. */
  id: string;
  /** Its key, such as `INC-42`. */
  key: string;
  /** Its name: the headline of its first alert, or of the worst that joined later. */
  title: string;
  /** Where it stands. */
  state: IncidentState;
  /** The worst of its open alerts. */
  health: BlockHealth;
  /** The environment of its alerts; null for none. */
  environment: string | null;
  /** When its first alert opened. */
  openedAt: string;
  /** When its last alert resolved; null while any is open. */
  resolvedAt: string | null;
  /** When someone acknowledged it; null when nobody has. */
  acknowledgedAt: string | null;
  /** Who acknowledged it; null when nobody has. */
  acknowledgedBy: string | null;
  /** Its open critical alerts. */
  criticals: number;
  /** Its open warnings. */
  warnings: number;
  /**
   * Why the first thing is the likely cause: the most other things depend on it, or none depends on another and its
   * alert opened first.
   */
  causeReason: "depended-on" | "first-alert";
  /** The things, the likely cause first. */
  things: IncidentThing[];
}

/** One thing on Inventory's list (ADR 0058), worst first across the kinds. */
export interface ThingListItem {
  /** The thing's id, `kind:environment:name`, as its page and its pin name it. */
  id: string;
  /** Its kind. */
  kind: string;
  /** The name its page addresses it by: a database server's engine and server, a job's or check's id. */
  name: string;
  /** The name people know it by. */
  label: string;
  /** Where it is: a container's host, a job's service or server, a check's target, a server's engine; or null. */
  detail: string | null;
  /** Its environment; null for a host, container, or database server, which serve every one. */
  environment: string | null;
  /** Its health from its open alerts. */
  health: BlockHealth;
  /** Whether nothing arrived from it for longer than the setting allows. */
  silent: boolean;
  /** Its open critical alerts. */
  criticals: number;
  /** Its open warnings. */
  warnings: number;
  /** The rule of its worst open alert, or null without one. */
  rule: string | null;
  /** The area of its page that alert lights, or null without one. */
  area: string | null;
  /** When something last arrived from it, as ISO; null when not known. */
  lastSeen: string | null;
}

/** What every resource list asks for (ADR 0022): the shared window, the environment, the filters, and the page. */
export interface ResourceQuery {
  /** The window's start, as ISO. */
  from: string;
  /** The window's end, as ISO. */
  to: string;
  /** The chosen environment, or null for all. */
  environment: string | null;
  /** The filters, by their parameter name; empty values are left out. */
  filters: Record<string, string>;
  /** Where the next page starts, or null for the first. */
  cursor: string | null;
}

/** One page of a resource list: the header for the whole filtered set, the items worst first, and where to go on. */
export interface ResourcePage<THeader, TItem> {
  /** Figures for the whole filtered set, not only this page. */
  header: THeader;
  /** This page's items, worst first unless the person sorted by name. */
  items: TItem[];
  /** How many items the filters keep. */
  total: number;
  /** Where the next page starts, or null on the last. */
  next: string | null;
}

/** The figures of the Services screen's header. Every change is against the previous period of the same length. */
export interface ServicesHeader {
  /** Every service the filters keep. */
  total: number;
  /** Those without an open alert. */
  healthy: number;
  /** Those with an open critical alert. */
  critical: number;
  /** Those with an open warning and no critical alert. */
  warning: number;
  /** Those that sent nothing for the silence setting. */
  silent: number;
  /** Requests in the window, or null for services without HTTP metrics. */
  requests: number | null;
  /** The change of requests, as a ratio, or null without a previous period. */
  requestsChange: number | null;
  /** The share of requests answered with a server error in the window, or null without HTTP metrics. */
  errorRatio: number | null;
  /** The change of the error ratio, in percentage points as a ratio. */
  errorRatioChange: number | null;
  /** 95 of 100 requests were answered faster than this, or null without HTTP metrics. */
  p95Seconds: number | null;
  /** The change of the p95, as a ratio, or null without a previous period. */
  p95Change: number | null;
  /** Running copies of the services, from `service.instance.id`. */
  instances: number;
  /** The hosts they run on. */
  hosts: number;
}

/** One service of the Services screen. */
export interface ServiceRow {
  /** The service, by `service.name`. */
  name: string;
  /** Its environment, or null when it sends none. */
  environment: string | null;
  /** Its health from the alert rules. */
  health: BlockHealth;
  /** Whether nothing arrived for the silence setting (2 hours by default). */
  silent: boolean;
  /** Requests per minute in the window, or null without HTTP metrics. */
  requestsPerMinute: number | null;
  /** Its p95 latency, or null without HTTP metrics. */
  p95Seconds: number | null;
  /** Its share of server errors, or null. */
  errorRatio: number | null;
  /** Its running copies. */
  instances: number;
  /** The hosts it runs on, by `host.name`. */
  hosts: string[];
  /** When it last sent anything, as ISO, or null. */
  lastSeenAt: string | null;
  /** Requests per minute in each 24th of the window, for the row's line; null where nothing is known. */
  requests: (number | null)[];
}

/** The figures of the Hosts & containers screen's header. */
export interface HostsHeader {
  /** Every host and container seen while its metrics are kept. */
  known: number;
  /** Those that reported lately. */
  online: number;
  /** Containers among them. */
  containers: number;
  /** The average CPU use, from 0 to 1, or null. */
  cpuAverage: number | null;
  /** The busiest one, or null. */
  cpuBusiest: NamedRatio | null;
  /** The average memory use, from 0 to 1, or null. */
  memoryAverage: number | null;
  /** The fullest one, or null. */
  memoryFullest: NamedRatio | null;
  /** Disks that fill within 30 days. */
  disksFilling: number;
  /** The disk that fills first, or null. */
  disksFillingFirst: { host: string; mount: string; hoursLeft: number } | null;
}

/** One host or container of the Hosts & containers screen. */
export interface HostRow {
  /** Its name, by `host.name` or the container name. */
  name: string;
  /** Whether it is a host or a container. */
  kind: "host" | "container";
  /** Its operating system, for a host, or null. */
  os: string | null;
  /** For a container: the host it runs on. */
  parent: string | null;
  /** Its health from the alert rules. */
  health: BlockHealth;
  /** Whether it reported nothing lately. */
  silent: boolean;
  /** Its CPU use, from 0 to 1, or null. */
  cpuRatio: number | null;
  /** Its memory use, from 0 to 1, or null. */
  memoryRatio: number | null;
  /** How full its fullest disk is, or null. */
  fullestDiskRatio: number | null;
  /** What runs on it: services, or database servers. */
  runs: string[];
  /** How many things run on it. */
  runsCount: number;
  /** When it last reported, as ISO, or null. */
  lastSeenAt: string | null;
}

/** The figures of the Databases screen's header. */
export interface DatabasesHeader {
  /** Every database server Veyra watches. */
  servers: number;
  /** Those that sent nothing lately. */
  silent: number;
  /** Their databases, with or without the system ones as the filter says. */
  databases: number;
  /** The size of every database together, or null. */
  dataBytes: number | null;
  /** How much they grow per day together, or null. */
  growthBytes: number | null;
  /** Databases whose last full backup is late. */
  lateBackups: number;
  /** The first late one, or null. */
  lateBackupFirst: { server: string; database: string } | null;
  /** Blocking chains now, across the servers. */
  blockingChains: number;
  /** The server with the most, or null. */
  blockingServer: string | null;
}

/** One database server of the Databases screen. */
export interface DatabaseServerRow {
  /** Its engine, as `db.system.name` spells it. */
  engine: string;
  /** Its name in Veyra. */
  server: string;
  /** Its version in words, or null. */
  version: string | null;
  /** Its health from the alert rules. */
  health: BlockHealth;
  /** Whether it sent nothing lately. */
  silent: boolean;
  /** Its databases. */
  databases: number;
  /** Their size together, or null. */
  sizeBytes: number | null;
  /** Their growth per day, or null. */
  growthBytesPerDay: number | null;
  /** The age of its oldest last full backup, or null. */
  lastFullBackupAgeSeconds: number | null;
  /** Its databases with a late backup. */
  lateBackups: number | null;
  /** Its blocking chains now. */
  blockingChains: number | null;
  /** Its CPU use, from 0 to 1, or null. */
  cpuRatio: number | null;
}

/** A figure and its change against the period before (ADR 0022), as the server works it out. */
export interface FigureChange {
  /** The change: relative for a count, in ratio units for a ratio; null without a previous period. */
  change: number | null;
}

/**
 * The thing a red or amber figure opens (ADR 0058), as `kind:environment:name`, worked out by the server from the
 * whole lists; null when there is none.
 */
export interface FigureThing {
  /** The thing, read with `readThingId`. */
  thing: string | null;
}

/** The header figures of the Overview (ADR 0023). */
export interface OverviewFigures {
  /** Services by health; silent ones sent nothing lately. Its thing is the worst service. */
  services: FigureThing & { healthy: number; total: number; critical: number; warning: number; silent: number };
  /** Hosts that reported lately, of every host Veyra knows. Its thing is the first silent host. */
  hosts: FigureThing & { online: number; known: number };
  /** Database servers Veyra watches and their databases, system ones left out. */
  databases: { servers: number; databases: number };
  /** HTTP requests in the window; null without HTTP metrics. */
  requests: FigureChange & { count: number | null };
  /** The share of requests answered with a server error; null without HTTP metrics. Its thing has the most errors. */
  errorRatio: FigureChange & FigureThing & { value: number | null };
  /** Open alerts by severity. Its thing is the worst open alert's. */
  openAlerts: FigureThing & { critical: number; warning: number };
  /** Job runs in the window: the share that succeeded, null without runs. Its thing is the latest failed job. */
  jobs: FigureThing & { succeededRatio: number | null; runs: number; failed: number };
  /** The share of the last days without an open critical alert on any service; null without services. */
  availability: FigureChange & { ratio: number | null; days: number };
}

/** A series of the Overview: equal steps across the window. */
export interface OverviewSeries<TPoint> {
  /** The width of each step, in seconds. */
  stepSeconds: number;
  /** The steps, oldest first. */
  points: TPoint[];
}

/** One step of the request activity. */
export interface ActivityPoint {
  /** The step's start, as ISO. */
  at: string;
  /** Requests in the step, or null where unknown. */
  requests: number | null;
  /** Server errors in the step, or null where unknown. */
  errors: number | null;
}

/** One step of the telemetry that arrived. */
export interface IngestionPoint {
  /** The step's start, as ISO. */
  at: string;
  /** Log records. */
  logs: number;
  /** Spans. */
  spans: number;
  /** Metric points. */
  points: number;
}

/** One step of the hosts' resources. */
export interface HostTrendPoint {
  /** The step's start, as ISO. */
  at: string;
  /** The average CPU use across hosts, from 0 to 1, or null. */
  cpu: number | null;
  /** The average memory use across hosts, or null. */
  memory: number | null;
  /** The fullest disk across hosts, or null. */
  disk: number | null;
}

/** The latest run of a job, such as a SQL Server Agent job. */
export interface PipelineRun {
  /** The job's name. */
  name: string;
  /** The server it runs on. */
  server: string;
  /** The server's engine; null for a job recognised from traces, which runs in a service. */
  engine: string | null;
  /** When it last ran, as ISO, or null. */
  lastRunAt: string | null;
  /** How long the last run took, or null. */
  durationSeconds: number | null;
  /** How the last run ended, or that it runs now. */
  status: "Succeeded" | "Failed" | "Running";
  /** Its runs in the window. */
  runs: number;
  /** Those that failed. */
  failedRuns: number;
  /** The job's ID, for its own screen (ADR 0027); missing from servers older than job runs. */
  jobId?: string;
}

/** An agent as the Overview shows it. */
export interface CollectorHealth {
  /** Its name. */
  name: string;
  /** Its state, as the Agents page says it. */
  state: AgentState;
  /** When it last reported, as ISO, or null. */
  lastSeenAt: string | null;
  /** The Collector version it runs, or null. */
  version: string | null;
  /** Its exporter queue, or null until agents report it (ADR 0023). */
  queue: number | null;
}

/** One database among every server's databases. */
export interface DatabaseAcross {
  /** The database. */
  name: string;
  /** Its server. */
  server: string;
  /** The server's engine. */
  engine: string;
  /** Its state, such as Online, or null where the engine does not report it. */
  state: string | null;
  /** Its size, or null. */
  sizeBytes: number | null;
  /** Its growth per day, or null. */
  growthBytesPerDay: number | null;
  /** The age of its last full backup, or null. */
  lastFullBackupAgeSeconds: number | null;
  /** Whether that backup is late. */
  late: boolean;
  /** Its connections, where the engine reports them per database, or null. */
  connections: number | null;
}

/** The answer of `GET /api/v1/overview` (ADR 0023): the whole environment on one screen. */
export interface Overview {
  /** The window's start. */
  from: string;
  /** The window's end. */
  to: string;
  /** The header figures; null when no tile on the board asked for them (ADR 0046). */
  figures: OverviewFigures | null;
  /** Requests and server errors across services; null when no tile asked. */
  activity: OverviewSeries<ActivityPoint> | null;
  /**
   * Telemetry that arrived, by signal; null when no tile asked, and for a person whose teams see only some blocks, as
   * it is counted per environment, not per block (ADR 0047).
   */
  ingestion: OverviewSeries<IngestionPoint> | null;
  /** The hosts' resources; null when no tile asked. */
  hostTrends: OverviewSeries<HostTrendPoint> | null;
  /** The latest runs of the jobs, failed ones first; null when no tile asked. */
  pipelines: PipelineRun[] | null;
  /** The agents; null for anyone but an Admin, and when no tile asked. */
  collectors: CollectorHealth[] | null;
  /** Every server's databases, worst first, as one page; null when no tile asked. */
  databases: { items: DatabaseAcross[]; total: number } | null;
  /** The Services list's first page, as the list answers it, for Applications; null when no tile asked (VEY-173). */
  applications: ResourcePage<ServicesHeader, ServiceRow> | null;
  /** The Hosts and containers list's first page, for Infrastructure; null when no tile asked (VEY-173). */
  infrastructure: ResourcePage<HostsHeader, HostRow> | null;
  /**
   * What needs you across every kind, as Inventory lists it in Simple, and how many are fine: the Simple board's one
   * list (ADR 0082); null when the board did not name `needsYou`.
   */
  needsYou: OverviewNeedsYou | null;
}

/** What needs you on the Simple Overview (ADR 0082), worked out on the server from Inventory's list (ADR 0058). */
export interface OverviewNeedsYou {
  /** How many things need you: an open critical alert or warning, or silence. */
  total: number;
  /** The worst of them, worst first, as many as the tile asked for. */
  items: ThingListItem[];
  /** How many things of each kind are fine; null for a kind whose area the person may not view. */
  fine: ThingCounts;
}

/**
 * A tile of the Overview board (ADR 0046). `needsYou` is the Simple board's own list (ADR 0082): the read builds it,
 * but no saved board holds it.
 */
export type OverviewTileId =
  | "figures"
  | "needs"
  | "needsYou"
  | "activity"
  | "ingestion"
  | "applications"
  | "infrastructure"
  | "databases"
  | "pipelines"
  | "uptime"
  | "hostTrends"
  | "collectors"
  | "topology"
  | "dataFlow"
  | "topologyMap"
  | "logGroups";

/**
 * A size a tile is made for: a span on the board's 12 columns. small 4, medium 6, wide 8, full 12, one row each;
 * tall 4, large 8, and fullTall 12, two rows each.
 */
export type OverviewTileSize = "small" | "medium" | "wide" | "full" | "tall" | "large" | "fullTall";

/** A tile's height as a share of the visible page, lowest first (ADR 0050). */
export type OverviewTileHeight = "quarter" | "third" | "half" | "twoThirds" | "threeQuarters" | "page";

/** One tile on a board, at one of its sizes. */
export interface OverviewTile {
  /** Which tile. */
  tile: OverviewTileId;
  /** Its size. */
  size: OverviewTileSize;
  /** Its height as a share of the page; missing or null for the height its row gives it. */
  height?: OverviewTileHeight | null;
  /** The log query of a tile pinned from Explore, with what it counts (ADR 0060 section 8); missing for every other tile. */
  query?: string | null;
}

/** A tile the board may hold, with the sizes it is made for; the first is the size a newly added tile gets. */
export interface OverviewTileKind {
  /** The tile. */
  id: OverviewTileId;
  /** Its sizes. */
  sizes: OverviewTileSize[];
  /** Whether only the Advanced view shows it. */
  advancedOnly: boolean;
  /** The heights it may have as a share of the page; empty for a tile that fits its content (ADR 0050). */
  heights: OverviewTileHeight[];
  /** Whether it is pinned from the screen it shows, with a query, instead of added on Customize. */
  pinned?: boolean;
}

/** The board a person's Advanced Overview shows, and what Customize may put on it (ADR 0046). */
export interface OverviewLayout {
  /** The tiles in board order. */
  tiles: OverviewTile[];
  /** Whose board it is: the person's own, the default an Admin set, or Veyra's. */
  source: "own" | "default" | "veyra";
  /** Every tile and its sizes. */
  catalog: OverviewTileKind[];
  /** The most tiles a board holds. */
  most: number;
}

/** One figure of a SQL Server's overview (ADR 0025): its value now, a line over the range, and its change. */
export interface ServerFigure {
  /** The value now; null when the server did not send it. */
  value: number | null;
  /** The value over the range, one point per step. */
  line: (number | null)[];
  /** The change against the period before: relative for an amount, in ratio units for a ratio; null without one. */
  change: number | null;
}

/** The machine a SQL Server runs on, and the instance (ADR 0025). */
export interface ServerMachine {
  /** The SQL Server version, such as "16.0.4135.4". */
  version: string | null;
  /** The cumulative update, such as "CU14". */
  updateLevel: string | null;
  /** The edition, such as "Enterprise Edition". */
  edition: string | null;
  /** The operating system, such as "Windows Server 2022". */
  osName: string | null;
  /** Its release, such as "21H2". */
  osRelease: string | null;
  /** The logical CPUs SQL Server sees. */
  cpus: number | null;
  /** The machine's physical memory in bytes. */
  memoryBytes: number | null;
  /** When the instance started. */
  startedAt: string | null;
  /** How long it has run, in seconds. */
  uptimeSeconds: number | null;
  /** Its databases, system ones left out unless asked for. */
  databases: number;
  /** The platform, such as "box", "managed-instance", or "azure-sql-database". */
  platform: string | null;
}

/** A blocking chain from the latest live read (ADR 0025). */
export interface ServerBlockingChain {
  /** The session at the head of the chain. */
  headSessionId: number;
  /** Its database. */
  database: string | null;
  /** Its login. */
  login: string | null;
  /** The machine it came from. */
  host: string | null;
  /** What it waits for, when it waits itself. */
  waitType: string | null;
  /** How long the longest blocked session has waited, in seconds. */
  waitSeconds: number | null;
  /** How many sessions wait behind it, directly or not. */
  blockedCount: number;
  /** The statement it runs. */
  statement: string | null;
  /** The sessions it blocks directly. */
  blocked: { sessionId: number; waitType: string | null; waitSeconds: number | null }[];
}

/** A monitoring area of a SQL Server (ADR 0025); `error-watch` is the login script's veyra_errors session (VEY-249). */
export type ServerArea =
  | "activity"
  | "waits"
  | "queries"
  | "storage"
  | "backups"
  | "jobs"
  | "events"
  | "error-watch"
  | "configuration"
  | "availability";

/**
 * Why a database server or host stopped reporting (VEY-249): the agent cannot reach the server, the server refuses the
 * agent, the agent stopped, the agent never connected, or nothing is known.
 */
export type SilenceCause = "unreachable" | "refused" | "agent-stopped" | "not-set-up" | "no-figures";

/** Why a database server or host stopped reporting, told now from the Veyra agent's state (VEY-249). */
export interface SilenceDetails {
  /** When its figures last arrived; null for never, or long ago. */
  lastFiguresAt: string | null;
  /** Why, as far as Veyra can tell. */
  cause: SilenceCause;
  /** The error the agent logged, such as `connection refused`; otherwise null. */
  detail: string | null;
  /** The agent that reads it or runs on the host; null when none does. */
  agent: string | null;
  /** When that agent last connected to Veyra. */
  agentLastSeenAt: string | null;
  /** For a host whose agent stopped, the database servers it reads, as blocks; otherwise empty. */
  servers: string[];
}

/** A monitoring area of a SQL Server and whether its data arrives (ADR 0025). */
export interface ServerCoverage {
  /** The area. */
  area: ServerArea;
  /** Whether data arrived lately. */
  delivering: boolean;
  /** When data last arrived. */
  lastSeen: string | null;
  /** The permission the monitoring login lacks for it, when that is why it is silent. */
  missingPermission: string | null;
}

/** A core counter of a SQL Server, averaged over the range (ADR 0025). */
export interface ServerCounter {
  /** Which counter. */
  name: "batchRequests" | "compilations" | "pageLife" | "waits";
  /** Its average over the range. */
  value: number | null;
  /** Its unit in words, such as "per second". */
  unit: string;
  /** The change against the period before. */
  change: number | null;
}

/** A SQL Server's overview, in one read (`GET …/overview`, ADR 0025). */
export interface ServerOverview {
  /** The window, as ISO instants. */
  from: string;
  /** Its end. */
  to: string;
  /** The machine and the instance. */
  machine: ServerMachine;
  /** The header figures. */
  figures: {
    cpu: ServerFigure;
    sqlMemory: ServerFigure;
    sessions: ServerFigure;
    blocked: ServerFigure;
    size: ServerFigure;
    lastFullBackupSeconds: ServerFigure;
    batchRequests: ServerFigure;
    volumeFree: ServerFigure & { volume: string | null };
  };
  /** CPU, memory, and waits over the range. */
  performance: {
    bucketSeconds: number;
    starts: string[];
    cpu: (number | null)[];
    sqlMemoryRatio: (number | null)[];
    waitMsPerSecond: (number | null)[];
  };
  /** The core counters, with their change. */
  counters: ServerCounter[];
  /** Reads and writes in bytes per second. */
  io: {
    readBytesPerSecond: number | null;
    writeBytesPerSecond: number | null;
    readLine: (number | null)[];
    writeLine: (number | null)[];
  };
  /** The top wait types of the range, idle ones left out. */
  waits: { totalSeconds: number; types: { type: string; category: string | null; seconds: number; share: number }[] };
  /** Sizes, growth, the largest databases, and the volumes. */
  storage: {
    totalBytes: number | null;
    growth24hBytes: number | null;
    growth7dBytes: number | null;
    growth30dBytes: number | null;
    line: (number | null)[];
    largest: { database: string; bytes: number; growth24hBytes: number | null; growth7dBytes: number | null }[];
    volumes: { name: string; sizeBytes: number; freeBytes: number; freeRatio: number; daysUntilFull: number | null }[];
  };
  /** Each database. */
  inventory: {
    database: string;
    dataBytes: number | null;
    logBytes: number | null;
    growthPerDayBytes: number | null;
    state: string | null;
    recoveryModel: string | null;
  }[];
  /** Blocking now and over the range. */
  blocking: { chains: ServerBlockingChain[]; blockedLine: (number | null)[]; deadlocks: number };
  /** Which monitoring areas deliver data. */
  coverage: ServerCoverage[];
}

/** A backup type as SQL Server records it. */
export type BackupType = "full" | "differential" | "log";

/** How many backups of one type ran on a day, and how long they took together. */
export interface BackupDayType {
  /** How many ran. */
  count: number;
  /** Their seconds together. */
  seconds: number;
}

/** A SQL Server's backups (`GET …/backups`, ADR 0025). */
export interface ServerBackups {
  /** The window. */
  from: string;
  /** Its end. */
  to: string;
  /** Whether the platform backs up by itself, as Azure SQL Database and Managed Instance do. */
  selfManaged: boolean;
  /** The backups of the window, newest first, at most 500. */
  backups: {
    database: string;
    type: BackupType;
    startedAt: string;
    finishedAt: string;
    seconds: number;
    bytes: number | null;
    compressedBytes: number | null;
    copyOnly: boolean;
    device: string | null;
  }[];
  /** Each day of the window, oldest first. */
  days: { day: string; full: BackupDayType; differential: BackupDayType; log: BackupDayType }[];
  /** The last 7 days per database. */
  grid: {
    days: string[];
    databases: { database: string; cells: { full: boolean; differential: boolean; log: number }[] }[];
  };
  /** Each database's freshness against the backup rules, worst first. */
  freshness: {
    database: string;
    fullAgeSeconds: number | null;
    diffAgeSeconds: number | null;
    logAgeSeconds: number | null;
    recoveryModel: string | null;
    state: "ok" | "warning" | "critical" | "ignored";
    policy: string;
  }[];
}

/** Where an incident stands (ADR 0026). */
export type IncidentState = "open" | "acknowledged" | "resolved";

/** An incident: related alerts grouped into one thing to work on (ADR 0026). */
export interface IncidentItem {
  /** The incident's ID. */
  id: string;
  /** Its number. */
  number: number;
  /** Its key, such as "INC-42". */
  key: string;
  /** Its title: the headline of its first or worst alert. */
  title: string;
  /** Its environment. */
  environment: string | null;
  /** The worst severity of its alerts. */
  severity: AlertSeverity;
  /** Where it stands. */
  state: IncidentState;
  /** When its first alert opened. */
  openedAt: string;
  /** When someone acknowledged it. */
  acknowledgedAt: string | null;
  /** Who acknowledged it. */
  acknowledgedBy: string | null;
  /** When its last alert resolved. */
  resolvedAt: string | null;
  /**
   * Since when it has had no open alert, while it waits to resolve (ADR 0064); null while an alert is open, and once
   * resolved.
   */
  quietSince: string | null;
  /** When a quiet incident resolves unless a related alert opens first; null when it is not quiet. */
  resolvesAt: string | null;
  /** How many alerts it holds. */
  alertCount: number;
  /** The blocks its alerts are about. */
  blocks: AlertBlock[];
}

/** One page of incidents. */
export interface IncidentPage {
  /** The incidents, open first, then newest. */
  items: IncidentItem[];
  /** Pass it as `cursor` for the next page; null on the last one. */
  next: string | null;
}

/** One moment of an incident's own timeline: its alerts' events, their notifications, and acknowledgements. */
export interface IncidentMoment {
  /** When it happened. */
  at: string;
  /** What happened. */
  kind: "opened" | "escalated" | "eased" | "resolved" | "acknowledged" | "unacknowledged";
  /** The alert it happened to. */
  alertId: string | null;
  /** That alert's rule. */
  rule: AlertRule | null;
  /** That alert's block. */
  block: AlertBlock | null;
  /** The severity after it. */
  severity: AlertSeverity | null;
  /** The measure then. */
  value: number | null;
  /** Who did it, for an acknowledgement. */
  actor: string | null;
  /** The notifications it sent. */
  deliveries: AlertDelivery[];
}

/** An incident with its alerts, figures, and timeline (`GET /api/v1/incidents/{id}`). */
export interface IncidentDetails {
  /** The incident. */
  incident: IncidentItem;
  /** Its alerts, as the alert list shows them. */
  alerts: AlertListItem[];
  /** Its figures. */
  figures: {
    firstDetectedAt: string;
    durationSeconds: number;
    affectedBlocks: number;
    leading: {
      alertId: string;
      rule: AlertRule;
      value: number;
      threshold: number;
      peak: number;
      peakAt: string | null;
    };
  };
  /** Its own timeline, oldest first. */
  timeline: IncidentMoment[];
  /** Its own messages to channels set to one message per incident, oldest first (ADR 0064). */
  messages: AlertDelivery[];
  /** The runbook links of its rules that have one. */
  runbooks: { rule: AlertRule; url: string }[];
}

/** One step of an incident's execution path. */
export interface IncidentStep {
  /** The step's name: a span's or a job step's. */
  name: string;
  /** The service that ran it. */
  service: string | null;
  /** How long it took, in milliseconds. */
  durationMs: number | null;
  /** How it ended. */
  status: "ok" | "error" | "unset";
  /** Its status message. */
  detail: string | null;
}

/** A moment from another signal, on an incident's timeline. */
export interface IncidentSignal {
  /** When it happened. */
  at: string;
  /** What kind of moment. */
  kind: "job-failed" | "config-change" | "deadlock" | "first-error";
  /** The block it happened on. */
  block: AlertBlock;
  /** What happened, in words. */
  title: string;
  /** More about it. */
  detail: string | null;
}

/** A chart of an affected block. */
export interface IncidentChart {
  /** Its title. */
  title: string;
  /** The block it is about. */
  block: AlertBlock;
  /** The unit of its values. */
  unit: "ratio" | "ms" | "count" | "bytes" | "percent";
  /** Its lines. */
  lines: ChartLine[];
}

/**
 * What surrounds an alert (`GET /api/v1/alerts/{id}/context`, ADR 0029): the blocks it touches with their state now,
 * and the warnings and worse they logged from an hour before it opened until it closed or now.
 */
export interface AlertContext {
  /** The window looked at. */
  from: string;
  /** Its end. */
  to: string;
  /** Warnings and worse from those blocks, newest first, at most 50, with the total. */
  logs: IncidentContext["logs"];
  /** The alert's block and the blocks related to it, each with its state now. */
  components: IncidentContext["components"];
}

/** What surrounds an incident (`GET /api/v1/incidents/{id}/context`, ADR 0026). */
export interface IncidentContext {
  /** The window looked at. */
  from: string;
  /** Its end. */
  to: string;
  /** The path that failed, from a trace or a job run. */
  executionPath: {
    source: "trace" | "job";
    traceId: string | null;
    jobName: string | null;
    steps: IncidentStep[];
  } | null;
  /** The exception behind it. */
  exception: {
    type: string | null;
    message: string;
    stackTrace: string | null;
    service: string | null;
    traceId: string | null;
    source: "trace" | "logs";
  } | null;
  /** Moments from other signals. */
  timeline: IncidentSignal[];
  /** Charts of the affected blocks, at most 4. */
  charts: IncidentChart[];
  /** Warnings and worse from the affected blocks. */
  logs: { items: LogEntry[]; query: string; total: number | null };
  /** The affected blocks and those related to them. */
  components: {
    block: AlertBlock;
    health: "ok" | "warning" | "critical" | "silent";
    inIncident: boolean;
    relation: "affected" | "host" | "runs-on-host";
  }[];
}

/** Where a job's runs come from (ADR 0027): root spans carrying a job name, or SQL Server Agent's history. */
export type JobSource = "trace" | "sqlagent";

/** How a job run ended, or that it runs now. */
export type JobRunStatus = "succeeded" | "failed" | "running";

/** Which jobs the list keeps: those whose latest run failed, those running now, or every job. */
export type JobStatusFilter = "failing" | "running" | "all";

/** The latest run of a job. */
export interface JobLastRun {
  /** When it started, as ISO. */
  startedAt: string;
  /** How long it took, or null while it runs or when unknown. */
  durationSeconds: number | null;
  /** How it ended, or that it runs now. */
  status: JobRunStatus;
}

/** One job of `GET /api/v1/jobs` (ADR 0027): its source, block, environment, and name make it one job. */
export interface JobListItem {
  /** Its opaque, URL-safe ID, for `GET /api/v1/jobs/{id}`. */
  id: string;
  /** Its name, such as `CustomerSync` or `Nightly backup`. */
  name: string;
  /** Where its runs come from. */
  source: JobSource;
  /** The service or database server it runs on. */
  block: AlertBlock;
  /** Its environment, or null when the telemetry names none. */
  environment: string | null;
  /** Its latest run, or null when none is kept. */
  lastRun: JobLastRun | null;
  /** Its runs in the window. */
  runs: number;
  /** Those that failed. */
  failed: number;
  /** The share of the window's finished runs that succeeded, from 0 to 1; null without one. */
  successRatio: number | null;
  /** How long a run usually takes: the median of the window, or null. */
  usualSeconds: number | null;
  /** The statuses of the latest 20 runs, oldest first. */
  recent: JobRunStatus[];
  /** Whether a run is going on now. */
  running: boolean;
}

/** The figures over the jobs the list keeps. */
export interface JobListFigures {
  /** The jobs. */
  jobs: number;
  /** Their runs in the window. */
  runs: number;
  /** Those that failed. */
  failed: number;
  /** The share of finished runs that succeeded, from 0 to 1; null without one. */
  successRatio: number | null;
  /** Runs going on now. */
  running: number;
}

/** The answer of `GET /api/v1/jobs` (ADR 0027): failing jobs first, then by name. */
export interface JobList {
  /** The window's start. */
  from: string;
  /** Its end. */
  to: string;
  /** The figures over the jobs listed. */
  figures: JobListFigures;
  /** The jobs. */
  items: JobListItem[];
}

/** What the jobs list is asked for; the server filters, counts, and orders (ADR 0027). */
export interface JobQuery {
  /** The window's start, as ISO. */
  from: string;
  /** Its end. */
  to: string;
  /** The environment of the top bar, or null for all. */
  environment: string | null;
  /** One source only, or null for both. */
  source: JobSource | null;
  /** Words the job's name or block must contain; empty for any. */
  q: string;
  /** Which jobs. */
  status: JobStatusFilter;
}

/** One step of a job run: a direct child of the run's root span, or a SQL Server Agent job step. */
export interface JobStep {
  /** Its name. */
  name: string;
  /** How long it took, or null. */
  durationSeconds: number | null;
  /** How it ended; unknown when the telemetry did not say. */
  status: JobRunStatus | "unknown";
  /** What it reported, such as the error, or null. */
  message: string | null;
}

/** One run of a job, as the job's screen lists it. */
export interface JobRun {
  /** The run's ID: the pipeline run ID, the trace ID, or SQL Server Agent's instance ID. */
  runId: string;
  /** When it started, as ISO. */
  startedAt: string;
  /** How long it took, or null while it runs. */
  durationSeconds: number | null;
  /** How it ended, or that it runs now. */
  status: JobRunStatus;
  /** What it reported, such as the error of a failed run, or null. */
  message: string | null;
  /** The trace of a traced run, or null. */
  traceId: string | null;
  /** Whether the trace's spans are still kept (7 days, ADR 0014); the run itself is kept 30 days. */
  traceKept: boolean;
  /** The records it processed, or null when the run did not say. */
  recordsProcessed: number | null;
  /** The records it expected to process, or null. */
  recordsTotal: number | null;
  /** How often it retried, or null. */
  retries: number | null;
  /** Its steps, in the order they ran. */
  steps: JobStep[];
}

/** The figures of one job over the window. */
export interface JobFigures {
  /** Its runs. */
  runs: number;
  /** Those that failed. */
  failed: number;
  /** The share of finished runs that succeeded, from 0 to 1; null without one. */
  successRatio: number | null;
  /** The median duration, or null. */
  medianSeconds: number | null;
  /** The 95th percentile duration, or null. */
  p95Seconds: number | null;
  /** The records its runs processed, or null when none said. */
  recordsProcessed: number | null;
}

/** One run's duration, for the chart. */
export interface JobDuration {
  /** When it started, as ISO. */
  at: string;
  /** How long it took, or null while it runs. */
  seconds: number | null;
  /** How it ended, or that it runs now. */
  status: JobRunStatus;
}

/** The answer of `GET /api/v1/jobs/{id}` (ADR 0027): one job over the window. */
export interface JobDetails {
  /** The window's start. */
  from: string;
  /** Its end. */
  to: string;
  /** The job, as the list shows it. */
  job: JobListItem;
  /** Its figures. */
  figures: JobFigures;
  /** Each run's duration, oldest first. */
  durations: JobDuration[];
  /** Its runs, newest first. */
  runs: JobRun[];
}

/** The Veyra that answers (VEY-82). */
export interface About {
  /** Its release, such as `0.4.1`. */
  version: string;
  /** Which build of the app it serves; an open page that loaded another one offers to reload. */
  build: string;
}

/** One part of a release's notes, such as what was added. */
export interface ReleaseSection {
  /** Its heading: Added, Changed, Fixed, or Removed. */
  title: string;
  /** Each change in a sentence. */
  items: string[];
}

/** The notes of one release, as CHANGELOG.md has them (VEY-82). */
export interface Release {
  /** The release, such as `0.4.1`. */
  version: string;
  /** The day it was released, as `YYYY-MM-DD`, or null. */
  date: string | null;
  /** A sentence on the release as a whole, or null. */
  summary: string | null;
  /** What changed, by kind. */
  sections: ReleaseSection[];
}

/** Where a service's repository is kept (ADR 0034). */
export type CodeProvider = "GitHub" | "GitLab" | "AzureDevOps" | "Bitbucket";

/** A code source: the repository that explains a service's stack traces (ADR 0034). Its token never comes back. */
export interface CodeSource {
  /** The code source's ID. */
  id: string;
  /** The service it explains, by the name the service sends. */
  service: string;
  /** Where the repository is kept. */
  provider: CodeProvider;
  /** The provider's own server, or null for its cloud. */
  serverUrl: string | null;
  /** The repository as the provider names it, such as `shop/api`. */
  repository: string;
  /** The branch read when a record names no commit. */
  branch: string;
  /** The build machine's folder that traces put in front of the repository's paths. */
  tracePrefix: string;
  /** The folder in the repository the traces' paths start in. */
  repositoryFolder: string;
  /** Whether a token is stored. */
  hasToken: boolean;
  /** When it was added. */
  createdAt: string;
  /** When it was last changed. */
  updatedAt: string;
}

/** A code source as Settings sends it. */
export interface CodeSourceInput {
  /** The service, by the name it sends. */
  service: string;
  /** Where the repository is kept. */
  provider: CodeProvider;
  /** The provider's own server; null or empty for its cloud. */
  serverUrl: string | null;
  /** The repository as the provider names it. */
  repository: string;
  /** The branch read when a record names no commit. */
  branch: string;
  /** The build machine's folder in front of the repository's paths in traces. */
  tracePrefix: string;
  /** The folder in the repository the traces' paths start in. */
  repositoryFolder: string;
  /** A read-only token: null keeps the stored one, empty removes it. */
  token: string | null;
}

/** The lines around a stack frame, read by the server from the service's repository (ADR 0034). */
export interface CodeView {
  /** The service whose code source was read. */
  service: string;
  /** Where the repository is kept. */
  provider: CodeProvider;
  /** The repository. */
  repository: string;
  /** The file's path in the repository. */
  path: string;
  /** The commit or branch read. */
  revision: string;
  /** Whether the revision is the record's commit, so the lines are the ones that ran. */
  isCommit: boolean;
  /** The frame's line. */
  line: number;
  /** The number of the first of `lines`. */
  firstLine: number;
  /** Seven lines before the frame's line, the line, and seven after. */
  lines: string[];
}

/** Why the code around a frame could not be shown, as the server says (ADR 0034). */
export type CodeProblem = "NoSource" | "NotFound" | "OutOfRange" | "TooLarge" | "Refused" | "Failed";

/** Where an issue stands (ADR 0036). */
export type IssueState = "Open" | "Resolved" | "Ignored";

/** An issue: errors of one kind from one place in one environment, with its figures of the window (VEY-98). */
export interface IssueItem {
  /** The issue's ID. */
  id: number;
  /** The environment, or null for records that name none. */
  environment: string | null;
  /** The service. */
  service: string;
  /** The exception's type. */
  type: string;
  /** The function it was caught in, or null. */
  function: string | null;
  /** The message with its values taken out. */
  message: string;
  /** Open, resolved, or ignored. */
  state: IssueState;
  /** Its errors in the window. */
  count: number;
  /** Its errors in all, as long as it has been kept. */
  occurrences: number;
  /** The users it reached in the window. */
  users: number;
  /** Its errors in up to 24 equal parts of the window, oldest first. */
  trend: number[];
  /** When its first error happened. */
  firstSeen: string;
  /** When its latest error happened. */
  lastSeen: string;
  /** The release of its first error, or null. */
  firstVersion: string | null;
  /** The release of its latest error, or null. */
  lastVersion: string | null;
  /** Whether it first appeared in its service's latest release. */
  newInRelease: boolean;
  /** When someone last resolved, ignored, or reopened it. */
  stateChangedAt: string | null;
  /** Who did. */
  stateChangedBy: string | null;
  /** The latest release when it was resolved. */
  resolvedVersion: string | null;
  /** When it came back after being resolved, or null. */
  regressedAt: string | null;
  /** The release it came back in. */
  regressedVersion: string | null;
}

/** An issue's page (VEY-98): the issue, its routes, and the log query of its errors. */
export interface IssueDetails {
  /** The issue with its figures of the window. */
  issue: IssueItem;
  /** The routes it happened on, the most first. */
  routes: { route: string; count: number; lastSeen: string }[];
  /** The log query that finds its errors (ADR 0024). */
  query: string;
}

/** What a browser app sent over the last hour, counted in memory since Veyra started (ADR 0038). */
export interface BrowserTraffic {
  /** Records, spans, and points queued for storage. */
  taken: number;
  /** Refused because their request came from a site the app does not list. */
  refusedByOrigin: number;
  /** Refused because a visitor or the whole app was over its limit. */
  refusedByLimit: number;
}

/** When and from which site a front end's records were last taken and last refused (ADR 0087). */
export interface BrowserTrafficSeen {
  /** When records were last queued for storage; null if never since Veyra started. */
  takenAt: string | null;
  /** The site they came from. */
  takenOrigin: string | null;
  /** When records were last refused because of their site; null if never. */
  refusedAt: string | null;
  /** The site they came from, as the browser said it. */
  refusedOrigin: string | null;
}

/** A front end on the Front ends page in Inventory: a browser app as everyone who sees it may read it (ADR 0087). */
export interface FrontEnd {
  /** Its ID, the same as its browser app's. */
  id: string;
  /** What people call it. */
  name: string;
  /** The service its telemetry is written as, whose page is its page. */
  service: string;
  /** The environment it is written as. */
  environment: string;
  /** The websites it runs on, as origins. */
  origins: string[];
  /** Whether it also runs on a developer's machine, on any port of localhost. */
  allowLocalDevelopment: boolean;
  /** What it sent over the last hour. */
  lastHour: BrowserTraffic;
  /** When it was last seen, and from where. */
  seen: BrowserTrafficSeen;
}

/** A web app that sends from the browser, without its send key (ADR 0038). */
export interface BrowserApp {
  /** The app's ID. */
  id: string;
  /** What people call the app. */
  name: string;
  /** The service Veyra writes its telemetry as, whatever the browser says. */
  service: string;
  /** The environment Veyra writes its telemetry as. */
  environment: string;
  /** The sites its requests may come from, as origins such as `https://app.example.com`. */
  origins: string[];
  /** Records a minute that one visitor, one client address, may send. */
  visitorRecordsPerMinute: number;
  /** Records a minute that the whole app may send. */
  appRecordsPerMinute: number;
  /** The start of its send key, such as `vbk_AbCdEfGh`. */
  displayPrefix: string;
  /** When the app was added. */
  createdAt: string;
  /** When its key was last replaced, or null. */
  keyReplacedAt: string | null;
  /** When a browser last sent with its key, or null. */
  lastUsedAt: string | null;
  /** What it sent over the last hour. */
  lastHour: BrowserTraffic;
  /** The share of clicks traced, 0 to 100, when an Admin fixed it; null when it adjusts itself (ADR 0086). */
  traceRatePercent?: number | null;
  /** Whether it also takes telemetry from any port of localhost, 127.0.0.1, and [::1] (ADR 0087). */
  allowLocalDevelopment?: boolean;
  /** When and from which site it was last seen (ADR 0087). */
  seen?: BrowserTrafficSeen;
}

/** What an Admin sets for a browser app. */
export interface BrowserAppInput {
  /** What people call the app. */
  name: string;
  /** The service Veyra writes its telemetry as. */
  service: string;
  /** The environment Veyra writes its telemetry as. */
  environment: string;
  /** The sites its requests come from, one to twenty origins. */
  origins: string[];
  /** Records a minute one visitor may send. */
  visitorRecordsPerMinute: number;
  /** Records a minute the whole app may send. */
  appRecordsPerMinute: number;
  /** The share of clicks traced, 0 to 100; null to let it adjust itself (ADR 0086). */
  traceRatePercent?: number | null;
  /** Whether it also takes telemetry from any port of localhost, 127.0.0.1, and [::1] (ADR 0087). */
  allowLocalDevelopment?: boolean;
}

/** A browser app with its new send key, shown once. */
export interface BrowserAppKey {
  /** The app. */
  app: BrowserApp;
  /** The full send key, for the app's configuration. */
  secret: string;
}

/** How Google rates a Core Web Vital at the 75th percentile (ADR 0042). */
export type WebVitalRating = "Good" | "NeedsImprovement" | "Poor";

/** One Core Web Vital at the 75th percentile. */
export interface WebVital {
  /** LCP, INP, CLS, or TTFB. */
  name: string;
  /** `ms` for the times; `1` for CLS, a score. */
  unit: string;
  /** The 75th percentile, or null without values. */
  p75: number | null;
  /** How Google rates it, or null without values. */
  rating: WebVitalRating | null;
  /** How many values were recorded. */
  count: number;
}

/** The Core Web Vitals of one page of a browser app. */
export interface WebVitalsPage {
  /** The page's route template, such as `/vehicles/{id}`, else its path. */
  page: string;
  /** About its page loads: the most values any of its vitals recorded. */
  loads: number;
  /** Its vitals, in the order LCP, INP, CLS, TTFB; only those it sent. */
  vitals: WebVital[];
}

/** A browser app's Core Web Vitals over the range, from `GET /api/v1/metrics/services/{service}/web-vitals`. */
export interface WebVitals {
  /** The whole app's vitals; empty when it sent none. */
  app: WebVital[];
  /** The pages with the most page loads, most first, at most 50. */
  pages: WebVitalsPage[];
}

/** What a node on the topology map is (ADR 0043): a Veyra agent is "agent"; a declared block is "external" by default. */
export type TopologyNodeKind = "service" | "database" | "external" | "host" | "container" | "agent" | "check";

/** How much a block, a system, or a declared dependency matters (ADR 0043, "Managing it by hand"). */
export type TopologyCriticality = "critical" | "normal" | "low";

/** A place on the topology map, in map units: the map's own coordinates, before any zoom. */
export interface TopologyPoint {
  /** From the map's left edge. */
  x: number;
  /** From the map's top edge. */
  y: number;
}

/** The size someone gave a block's card on the map, in map units (VEY-169), so a long name shows in full. */
export interface TopologySize {
  /** Across, 128 to 480. */
  width: number;
  /** Down, 62 to 240. */
  height: number;
}

/** The column a node sits in on the topology map, left to right: nobody calls it, a service, or data and outside. */
export type TopologyColumn = "entry" | "services" | "data";

/** How a node of the topology map stands, from its worst open alert. */
export type TopologyState = "ok" | "warning" | "critical" | "quiet";

/**
 * How the map is laid out (ADR 0074): `open`, drawn from what arrives; `fixed`, as arranged with nothing added; or
 * `fixed-new`, as arranged with new blocks taking a free place.
 */
export type TopologyLayout = "open" | "fixed" | "fixed-new";

/** One block on the topology map (ADR 0043). */
export interface TopologyNode {
  /** Stable ID: `${kind}:${environment ?? ""}:${name}`. */
  id: string;
  /** What it is. */
  kind: TopologyNodeKind;
  /** Its name, such as `orders-api`. */
  name: string;
  /** Its environment, or null when it has none. */
  environment: string | null;
  /** The host it runs on, or null. */
  host: string | null;
  /** The column it sits in. */
  column: TopologyColumn;
  /** Order within its column, top to bottom, as the server laid it out. */
  row: number;
  /** A short kind word shown above the name: "Service", "PostgreSQL", "SQL Server", "HTTP host", "Host", "Container". */
  label: string;
  /** Its worst open alert: ok, warning, or critical. */
  state: TopologyState;
  /** How many alerts are open on it. */
  alerts: number;
  /** Incoming calls per second (requests for a service, statements for a database), or null when unknown. */
  callsPerSecond: number | null;
  /** The share of incoming calls that failed, 0..1, or null. */
  errorRatio: number | null;
  /** The 95th percentile of an incoming call in milliseconds, or null. */
  p95Ms: number | null;
  /** The screen that shows it, such as `/services/orders-api?environment=production`, or null. */
  href: string | null;
  /** The ID of the system it belongs to, or null. */
  system: string | null;
  /** Its criticality, or null when nobody set one. */
  criticality: TopologyCriticality | null;
  /** Where someone pinned it, in map units, or null to let the layout place it. */
  pinned: TopologyPoint | null;
  /** True for a block only a declared edge names: no telemetry has seen it. Its label is "Declared". */
  declared: boolean;
  /** An uptime check's state (ADR 0049); null or left out for every other block. */
  check?: CheckState | null;
  /** The names of the blocks someone said are the same as this one (ADR 0055); null or left out for none. */
  standsFor?: string[] | null;
  /** The size someone gave its card (VEY-169); null or left out for the card's own size. */
  size?: TopologySize | null;
  /** When the map first saw it (ADR 0074); null or left out when not yet remembered. */
  firstSeen?: string | null;
  /** Whether it was seen before but not in the window (ADR 0074): drawn faded, with no figures or lines. */
  quiet?: boolean;
  /** When a quiet block was last seen. */
  lastSeen?: string | null;
  /**
   * Since when a block that stopped reporting has sent nothing, while its not-reporting alert is open (VEY-249); null
   * or left out otherwise.
   */
  silentSince?: string | null;
}

/**
 * What an edge of the topology map means: a call from traces, an agent reading a database, running on a host, or,
 * declared by hand, writing to or feeding another block.
 */
export type TopologyEdgeKind = "calls" | "reads" | "writes" | "runs-on" | "feeds";

/**
 * What a line of the topology map means: a kind of dependency, or an uptime check watching the service it checks
 * (VEY-150), which only the map draws and nobody declares.
 */
export type TopologyLineKind = TopologyEdgeKind | "watches";

/** One dependency on the topology map: `from` depends on `to`. */
export interface TopologyEdge {
  /** `${from}->${to}`. */
  id: string;
  /** The ID of the node that depends. */
  from: string;
  /** The ID of the node it depends on. */
  to: string;
  /** What the dependency is. */
  kind: TopologyLineKind;
  /** Calls per second over the window, or null for runs-on and reads. */
  callsPerSecond: number | null;
  /** The share of calls that failed, 0..1, or null. */
  errorRatio: number | null;
  /** The 95th percentile of one call in milliseconds, or null. */
  p95Ms: number | null;
  /** ok, degraded (at least 1 % errors), or failing (at least 5 %). */
  health: "ok" | "degraded" | "failing";
  /** Where it comes from: traces, hosts (host.name on metrics), agents, or declared by hand. */
  source: "traces" | "hosts" | "agents" | "declared" | "uptime";
  /** For a declared edge: its criticality, or null. */
  criticality: TopologyCriticality | null;
  /** For a declared edge: why it is there, or null. */
  note: string | null;
}

/** One sample call of a line (ADR 0069): the slowest or the newest failed call of a minute, which opens its trace. */
export interface TopologyFlowCall {
  /** When it started. */
  start: string;
  /** Its trace. */
  traceId: string;
  /** Its span. */
  spanId: string;
  /** How long it took. */
  durationMs: number;
  /** Whether it failed. */
  failed: boolean;
  /** Its name; a database statement is hidden for a person whose teams hide SQL text. */
  name: string;
  /** The route of the request it ran in, or null. */
  route: string | null;
  /** Its HTTP status code or error type, or null. */
  status: string | null;
  /** Why it failed, for a person who may see request details, or null. */
  message: string | null;
}

/** A line's calls in one step of the window (ADR 0069). */
export interface TopologyFlowStep {
  /** When the step starts. */
  start: string;
  /** How many calls started in it. */
  calls: number;
  /** How many of them failed. */
  errors: number;
  /** Their 95th percentile, or null. */
  p95Ms: number | null;
}

/** A line of the map opened (ADR 0069): `GET /api/v1/topology/flow`. */
export interface TopologyFlow {
  /** The line's ID, as the map answers it. */
  edge: string;
  /** The block that calls. */
  from: TopologyNode;
  /** The block it calls. */
  to: TopologyNode;
  /** What the line is. */
  kind: TopologyLineKind;
  /** Where it comes from. */
  source: TopologyEdge["source"];
  /** Its state. */
  health: TopologyEdge["health"];
  /** How critical someone said it is, or null. */
  criticality: TopologyCriticality | null;
  /** Why someone said it is there, or null. */
  note: string | null;
  /** How many calls it carried in the window. */
  calls: number;
  /** How many of them failed. */
  errors: number;
  /** Their 95th percentile, or null. */
  p95Ms: number | null;
  /** The same figures for the window of equal length a day earlier. */
  before: { calls: number; errors: number; p95Ms: number | null };
  /** How long each step is, in seconds. */
  stepSeconds: number;
  /** The steps with calls, oldest first. */
  steps: TopologyFlowStep[];
  /** Its failed calls, newest first, one per minute, at most 20. */
  failed: TopologyFlowCall[];
  /** Its slowest calls, at most 10; null in the Simple view. */
  slowest: TopologyFlowCall[] | null;
}

/** A frame around the nodes of one host, for Group by host, or of one system, for Group by system. */
export interface TopologyGroup {
  /** Its stable ID; a system's is its ID in the catalog, an environment's `environment:<name>`. */
  id: string;
  /** What groups the nodes: the host they run on, a system someone made, or their environment (ADR 0052). */
  kind: "host" | "system" | "environment";
  /** The host's, the system's, or the environment's name. */
  name: string;
  /** The IDs of the nodes that run on it or belong to it. */
  nodeIds: string[];
  /** A system's criticality, or a host's as set on its block (VEY-211), or null. */
  criticality?: TopologyCriticality | null;
  /** How many of its nodes have a critical alert open (ADR 0052). */
  criticals?: number;
  /** How many have a warning open, and no critical alert. */
  warnings?: number;
  /** How many have no alert open. */
  calm?: number;
  /** A host's own worst open alert; null for a system or an environment. */
  state?: TopologyState | null;
  /** How many alerts are open on a host itself. */
  alerts?: number;
}

/** A block someone hid: left out of the map's nodes and edges, listed for the "Hidden" tray. */
export interface TopologyHiddenNode {
  /** Its node ID. */
  id: string;
  /** Its name. */
  name: string;
  /** Its kind word, such as "Service". */
  label: string;
}

/** The focus of a block's Dependencies panel, and the blast radius on the map. */
export interface TopologyFocus {
  /** The ID of the focused node, or a host's (`host:<name>`) that stands for the blocks on it. */
  node: string;
  /** The blocks the focus stands for: the block alone, or every block that runs on the host (VEY-125). */
  members: string[];
  /** The callers that would break if it fails, followed upstream two hops. */
  blastRadius: string[];
  /** What it calls, which may be the cause, two hops downstream. */
  suspects: string[];
}

/** The topology map of a window, from `GET /api/v1/topology?from&to&environment&focus` (ADR 0043). */
export interface Topology {
  /** The window's start, as an ISO instant. */
  from: string;
  /** The window's end, as an ISO instant. */
  to: string;
  /** Every block seen in the window. */
  nodes: TopologyNode[];
  /** Every dependency seen in the window. */
  edges: TopologyEdge[];
  /** The hosts' frames. */
  groups: TopologyGroup[];
  /** With `?focus=<node id>`: only the node, two hops each way, and the focus; otherwise null and the whole map. */
  focus: TopologyFocus | null;
  /** The Simple strip: the blocks, the healthy ones, the degraded paths (degraded or failing edges), and the worst. */
  summary: {
    /** How many blocks the map has. */
    nodes: number;
    /** How many of them have no open alert. */
    healthy: number;
    /** How many edges are degraded or failing. */
    degradedEdges: number;
    /** The worst edge in words, such as "orders-api → orders-db · 4.2% errors", or null when none is degraded. */
    worstEdge: string | null;
  };
  /** Blocks someone hid: left out of nodes and edges, listed here for the "Hidden" tray. */
  hidden: TopologyHiddenNode[];
  /** Whether the person may edit the topology: Editors and Admins. */
  mayEdit: boolean;
  /**
   * With `?path=`: the way of an alert, from an entry block to the node and on along its failing dependencies
   * (ADR 0052); otherwise null.
   */
  path?: string[] | null;
  /** Where its groups stand and how large they are, per grouping, for the map and the city (VEY-224). */
  groupPlaces?: TopologyGroupPlace[];
  /** Where its blocks stand inside their groups, per grouping (VEY-224). */
  blockPlaces?: TopologyBlockPlace[];
  /** How the map is laid out (ADR 0074); left out means `open`. */
  layout?: TopologyLayout;
  /**
   * Since when the map remembers blocks (ADR 0074), or null before any. Blocks first seen in the day after it were there
   * before Veyra remembered them, so they are not new.
   */
  seenSince?: string | null;
}

/**
 * Where a group stands in one grouping's arrangement and how large it is, in map units (VEY-224): the map's frame and
 * the city's district.
 */
export interface TopologyGroupPlace {
  /** The grouping: `system`, `host`, or `environment`. */
  grouping: "system" | "host" | "environment";
  /** A system's ID, `host:<name>`, `environment:<name>`, `none`, or `outside`. */
  id: string;
  /** Its left edge. */
  x: number;
  /** Its top edge. */
  y: number;
  /** Its width, at least 160. */
  width: number;
  /** Its height, at least 120. */
  height: number;
  /** What an environment's group is called in both pictures, or null for its own name. */
  label: string | null;
}

/** Where a block stands inside its group in one grouping's arrangement, from the group's corner, in map units. */
export interface TopologyBlockPlace {
  /** The grouping. */
  grouping: "system" | "host" | "environment";
  /** The block's node ID. */
  id: string;
  /** The group it was placed in; the place counts only while it is still in it. */
  group: string;
  /** From the group's left edge. */
  x: number;
  /** From the group's top edge. */
  y: number;
}

/** A point on the city's ground, in tiles: `x` along a row of districts, `y` from the back to the front. */
export interface CityPoint {
  /** Along the row. */
  x: number;
  /** From the back. */
  y: number;
}

/** What a district of the city is: a group of the grouping, the blocks in none, or the outside. */
export type CityDistrictKind = "system" | "host" | "environment" | "none" | "outside";

/** A district of the city (ADR 0052). */
export interface CityDistrict {
  /** The group's ID, `none`, or `outside`. */
  id: string;
  /** What it is. */
  kind: CityDistrictKind;
  /** Its name, such as "Checkout", "No system", or "Outside". */
  name: string;
  /** The plot's left corner, in tiles. */
  x: number;
  /** The plot's back corner, in tiles. */
  y: number;
  /** The plot's width, in tiles. */
  width: number;
  /** The plot's depth, in tiles. */
  depth: number;
  /** The street in front of its row, in tiles; null for the outside. */
  street: number | null;
  /** Its blocks with a critical alert open. */
  criticals: number;
  /** Its blocks with a warning open, and no critical alert. */
  warnings: number;
  /** Its blocks with no alert open. */
  calm: number;
  /** A host's own worst open alert, by host; otherwise null. */
  state: TopologyState | null;
  /** A system's criticality, or null. */
  criticality: TopologyCriticality | null;
}

/** One block on its lot (ADR 0052); its figures are its node's in the model. */
export interface CityBuilding {
  /** The block's node ID. */
  nodeId: string;
  /** Its name. */
  name: string;
  /** Its kind, which gives its shape. */
  kind: TopologyNodeKind;
  /** The district it stands in. */
  district: string;
  /** Its lot in the district, from 0, three to a row. */
  lot: number;
  /** The lot's left corner, in tiles; a lot is two tiles square. */
  x: number;
  /** The lot's back corner, in tiles. */
  y: number;
  /** From 2 to 8, from its calls per second. */
  floors: number;
  /** The share of lit windows, from 0.15 to 0.9. */
  lit: number;
  /** Seen in the last 7 days but not in the window; Advanced only. */
  ghost: boolean;
  /** Pinned to its lot. */
  pinned: boolean;
}

/** The calls between two districts added up (`street`), or between two blocks of one district (`alley`). */
export interface CityStreet {
  /** Unique in the city. */
  id: string;
  /** A street between districts, or an alley inside one. */
  kind: "street" | "alley";
  /** The district the calls leave. */
  from: string;
  /** The district they reach. */
  to: string;
  /** The model's edges it carries. */
  edges: string[];
  /** Its calls per second added up; null without calls, and in the Simple view. */
  callsPerSecond: number | null;
  /** The share of those calls that failed; null without calls, and in the Simple view. */
  errorRatio: number | null;
  /** The worst of its edges. */
  health: "ok" | "degraded" | "failing";
  /** Its way along the streets, in tiles. */
  route: CityPoint[];
}

/** The grouping of the city's districts, the same choice as the map's (ADR 0052). */
export type CityGroup = "system" | "host" | "environment";

/** The city of a window, from `GET /api/v1/city` (ADR 0052). */
export interface City {
  /** The topology's one model, as `GET /api/v1/topology` answers it. */
  model: Topology;
  /** The grouping of the districts. */
  group: CityGroup;
  /** The districts, then the blocks in no group, then the outside. */
  districts: CityDistrict[];
  /** Every block on its lot, and the ghosts. */
  buildings: CityBuilding[];
  /** The streets and the alleys. */
  streets: CityStreet[];
  /** Where the users come in, or null without an entry block. */
  users: CityPoint | null;
  /** The city limits, in tiles. */
  limitX: number;
  /** The city's width with the outside, in tiles. */
  width: number;
  /** Its depth, in tiles. */
  depth: number;
  /** The way of the model's path from the users, or null. */
  pathRoute: CityPoint[] | null;
  /** Its blocks with a critical alert open: on fire. */
  criticals: number;
  /** Its blocks with a warning open, and no critical alert: glowing. */
  warnings: number;
  /** Its blocks with no alert open: calm. */
  calm: number;
}

/** A system of the topology catalog: blocks grouped by hand. */
export interface TopologySystem {
  /** Its ID, the client's own: a new one is any new string, such as "sys-1". */
  id: string;
  /** Its name, 1 to 100 characters, unique among the systems. */
  name: string;
  /** Its criticality, or null. */
  criticality: TopologyCriticality | null;
}

/** What someone set on one block in the topology catalog; a block with nothing set is left out. */
export interface TopologyNodeSetting {
  /** The block's node ID, `kind:environment:name`. */
  id: string;
  /** The ID of the system it belongs to, or null. */
  system: string | null;
  /** Its criticality, or null. */
  criticality: TopologyCriticality | null;
  /** Where it is pinned, in map units, or null. */
  pinned: TopologyPoint | null;
  /** Whether it is hidden from the map. */
  hidden: boolean;
  /** Whether it is pinned to its lot in the city: it keeps it for good (ADR 0052). False when left out. */
  cityPinned?: boolean;
  /** The node ID of the block it really is (ADR 0055); null or left out when it is itself. */
  sameAs?: string | null;
  /** The size of its card on the map (VEY-169); null or left out for the card's own size. */
  size?: TopologySize | null;
}

/** A dependency telemetry cannot see, declared by hand in the topology catalog. */
export interface TopologyDeclaredEdge {
  /** The node ID of the block that depends. */
  from: string;
  /**
   * The node ID of the block it depends on. It may name a block nobody has seen yet, such as `external::adyen.com`
   * for an outside host or queue, which the map then shows as a declared block.
   */
  to: string;
  /** What the dependency is. */
  kind: TopologyEdgeKind;
  /** Its criticality, or null. */
  criticality: TopologyCriticality | null;
  /** Why it is there, at most 500 characters, or null. */
  note: string | null;
}

/**
 * The dependency map's settings (ADR 0043, ADR 0079), read by `GET /api/v1/topology/catalog` and saved at once by
 * `PUT /api/v1/topology/catalog`, which replaces the saved one. The map reads only systems, hidden blocks, and same as;
 * the rest was drawn by hand before topology maps and is kept.
 */
export interface TopologyCatalog {
  /** The systems. */
  systems: TopologySystem[];
  /** What someone set on blocks. */
  nodes: TopologyNodeSetting[];
  /** The declared dependencies. */
  edges: TopologyDeclaredEdge[];
  /**
   * The catalog's version (ADR 0046): 0 before anyone saved it, one more with every save. A save sends back the
   * version it was made from, and is refused with 409 when the catalog moved on since.
   */
  version?: number;
  /** Who saved it last, or null before anyone did. */
  savedBy?: string | null;
  /** Where groups stand and how large they are, per grouping (VEY-224). */
  groupPlaces?: TopologyGroupPlace[];
  /** Where blocks stand inside their groups, per grouping (VEY-224). */
  blockPlaces?: TopologyBlockPlace[];
  /** How the map is laid out (ADR 0074), saved with the catalog; left out means `open`. */
  layout?: TopologyLayout;
  /** When it was saved last, or null. */
  savedAt?: string | null;
}

/** Health of one part of the data flow into Veyra (VEY-125 part 3), worst first: warning, caution, ok, unknown. */
export type FlowState = "warning" | "caution" | "ok" | "unknown";

/** Who sends telemetry to Veyra: apps with an OpenTelemetry SDK, Collectors, Veyra agents, or browser apps. */
export type SenderKind = "sdk" | "collector" | "agent" | "browser";

/** A signal as Veyra queues and stores it. */
export type FlowSignal = "logs" | "metrics" | "traces";

/** The five figures across the top of the data flow. */
export interface DataFlowFigures {
  /** Records accepted into the queues per second, as a 10-second average. */
  receivedPerSecond: number;
  /** Distinct senders seen in the last 10 minutes. */
  senders: number;
  /** Records stored per second, as a 10-second average. */
  storedPerSecond: number;
  /** The writers' average batch over the last minute, in records, or null without writes. */
  averageBatch: number | null;
  /** Requests refused in the last minute because a queue was full (HTTP 503, gRPC RESOURCE_EXHAUSTED). */
  refusedPerMinute: number;
  /** Why, in words, such as "traces queue is full", or null when nothing was refused. */
  refusedReason: string | null;
  /** Records dropped in the last hour: refused for a full queue, so lost unless the sender retried. */
  lostLastHour: number;
  /** The signal that lost the most in the last hour, or null. */
  lostSignal: FlowSignal | null;
  /** Seconds from received to searchable, from the queues' depth and the writers' pace; null without writes. */
  lagSeconds: number | null;
}

/** One kind of sender in the data flow. */
export interface DataFlowSender {
  /** The kind. */
  kind: SenderKind;
  /** "OTel SDKs", "Collectors", "Veyra agents", or "Browser apps". */
  label: string;
  /** How many distinct senders of this kind were seen in the last 10 minutes. */
  count: number;
  /** Up to 5 of their names, most active first: services, hosts, agents, or apps. */
  names: string[];
  /** The signals they sent in the last 10 minutes. */
  signals: FlowSignal[];
  /** Records accepted per second, as a 10-second average. */
  perSecond: number;
  /** Requests refused in the last minute for a full queue. */
  refusedPerMinute: number;
  /** How the kind stands: caution or warning while its requests are refused. */
  state: FlowState;
  /** The screen that lists them. */
  href: string;
}

/** Veyra's OTLP receiver in the data flow. */
export interface DataFlowReceiver {
  /** The ports Veyra listens on for OTLP, such as "HTTP 4318 · gRPC 4317", or null when unknown. */
  endpoints: string | null;
  /** Requests refused in the last hour for a missing or wrong ingestion key. */
  keysRefusedLastHour: number;
}

/** One signal's queue between the receiver and its writer. */
export interface DataFlowQueue {
  /** The signal it holds. */
  signal: FlowSignal;
  /** "Logs queue", "Metrics queue", or "Traces queue". */
  label: string;
  /** Records waiting now. */
  queued: number;
  /** The queue's limit, set in Settings → Ingestion. */
  capacity: number;
  /** How full it is: queued / capacity, from 0 to 1. */
  ratio: number;
  /** Records entering per second, as a 10-second average. */
  inPerSecond: number;
  /** Records stored per second from this queue, as a 10-second average. */
  outPerSecond: number;
  /** Records refused in the last hour because it was full. */
  droppedLastHour: number;
  /** Records dropped in the last hour before they were queued, by drop rules and keys' lowest levels. */
  ruleDroppedLastHour?: number;
  /** Caution from 80 % full or any drop in the last hour; warning from 95 % or a drop in the last minute. */
  state: FlowState;
}

/** The writers that drain the queues: one per signal, each writing batches with COPY. */
export interface DataFlowWriters {
  /** How many writers run. */
  count: number;
  /** The most records one batch writes. */
  maxBatch: number;
}

/** One signal's store in PostgreSQL. */
export interface DataFlowStore {
  /** The signal it keeps. */
  signal: FlowSignal;
  /** "Logs", "Metrics", or "Traces". */
  label: string;
  /** Its size in bytes, or null when unknown. */
  usedBytes: number | null;
  /** How many days it is kept. */
  retentionDays: number;
  /** A word on how it is kept, such as "daily partitions", "18.2k series", or "spans and job runs". */
  detail: string;
}

/** PostgreSQL in the data flow. */
export interface DataFlowStorage {
  /** The database's name, or null. */
  database: string | null;
  /** The whole database's size in bytes, or null when it cannot be read. */
  usedBytes: number | null;
  /** The stores, one per signal. */
  stores: DataFlowStore[];
}

/** What reads the stored telemetry: the screens, the alert rules, and the notifications. */
export interface DataFlowConsumers {
  /** Live streams (SSE) open now: screens following Live. */
  liveStreams: number;
  /** Open alerts. */
  openAlerts: number;
  /** How many of the open alerts are critical. */
  openCriticals: number;
  /** How often the alert rules are evaluated, in seconds. */
  evaluationSeconds: number;
  /** Notifications waiting to be sent. */
  pendingNotifications: number;
  /** Notifications that failed and will be tried again. */
  retryingNotifications: number;
}

/** One piece of Veyra's own background work that keeps the flow running. */
export interface DataFlowWork {
  /**
   * A stable ID: "alert-evaluation", "notification-delivery", "storage-maintenance", "issue-tracking", "digest",
   * "agent-probes", "access-cleanup", or "settings-refresh".
   */
  id: string;
  /** Its name, such as "Alert evaluation" or "Outbox delivery". */
  name: string;
  /** How often it runs, such as "every 30 s" or "hourly". */
  schedule: string;
  /** When it last finished a run, or null before its first. */
  lastRunAt: string | null;
  /** What its last run said, such as "1 retrying" or "dropped 3 partitions", or null. */
  detail: string | null;
  /** Ok after a good run; caution when its last run failed or it is two intervals overdue; unknown before its first. */
  state: FlowState;
}

/**
 * How telemetry moves through Veyra itself, from `GET /api/v1/data-flow` (VEY-125 part 3): senders, the OTLP receiver
 * and its queues, the PostgreSQL stores, what reads them, and Veyra's own background work. Figures are counted in
 * Veyra's memory since it started: rates over the last 10 seconds, counts over the last hour.
 */
export interface DataFlow {
  /** When this answer was made, as an ISO instant. */
  at: string;
  /** When Veyra started counting, as an ISO instant; the figures cover at most the time since. */
  since: string;
  /** The five figures across the top. */
  figures: DataFlowFigures;
  /** Each kind of sender, in the order sdk, collector, agent, browser; kinds never seen are listed with 0. */
  senders: DataFlowSender[];
  /** The OTLP receiver. */
  receiver: DataFlowReceiver;
  /** One queue per signal: logs, metrics, traces. */
  queues: DataFlowQueue[];
  /** The writers that drain the queues. */
  writers: DataFlowWriters;
  /** PostgreSQL. */
  storage: DataFlowStorage;
  /** What reads the stored telemetry. */
  consumers: DataFlowConsumers;
  /** Veyra's own background work. */
  work: DataFlowWork[];
}

/** What an uptime check checks (ADR 0049). */
export type CheckKind = "http" | "tcp" | "dns" | "ping" | "windows-service";

/** Whether an uptime check's target answers: waiting for its first run or event, up, down, or switched off. */
export type CheckState = "waiting" | "up" | "down" | "paused";

/** An uptime check (ADR 0049): what it checks, where it stands, and its uptime over the range asked for. */
export interface UptimeCheck {
  /** Its ID. */
  id: string;
  /** Its block, `check:{environment}/{name}`, as alerts name it. */
  blockId: string;
  /** The environment it belongs to. */
  environment: string;
  /** Its name, unique within the environment. */
  name: string;
  /** What it checks. */
  kind: CheckKind;
  /** A URL, a host and port, a name, a host, or the host a Windows service runs on. */
  target: string;
  /** The Windows service, by its key name or display name; null for the other kinds. */
  service: string | null;
  /** The HTTP statuses that count as up, such as `200-399`; null for the other kinds. */
  expectStatus: string | null;
  /** Text an HTTP answer must hold; null for none. */
  keyword: string | null;
  /** The address a DNS name must resolve to; null for any. */
  expectAddress: string | null;
  /** Seconds between runs. */
  intervalSeconds: number;
  /** Seconds a run may take. */
  timeoutSeconds: number;
  /** Failures in a row that make it down. */
  failuresToDown: number;
  /** Whether it runs. */
  enabled: boolean;
  /** Whether it is a block of the topology map. */
  onMap: boolean;
  /** The service or host it watches (VEY-150); null for neither. A Windows service always watches its host. */
  watches: CheckWatches | null;
  /** Where it stands. */
  state: CheckState;
  /** Since when it has been in that state; null while waiting. */
  since: string | null;
  /** Failures in a row since its last success. */
  failures: number;
  /** When it last ran, or when its service last sent an event. */
  lastRunAt: string | null;
  /** How long its target took to answer last time, in milliseconds. */
  lastMs: number | null;
  /** What its last run found wrong or answered, or what its service last did. */
  lastDetail: string | null;
  /** When its HTTPS server's certificate expires; null when unknown. */
  certificateExpiresAt: string | null;
  /** The share of the range it was not down, from 0 to 1; null when added after the range, or not asked for. */
  uptime: number | null;
  /** When it was added. */
  createdAt: string;
  /** Who added it. */
  createdBy: string;
  /** When it was last changed. */
  updatedAt: string;
  /** Who last changed it. */
  updatedBy: string;
}

/** The checks a list asked for, and how many of the checks in its environments are in each state. */
export interface UptimeCheckList {
  /** The checks: down first, then waiting, up, and paused, each by name. */
  checks: UptimeCheck[];
  /** How many are up, whatever state the list asked for. */
  up: number;
  /** How many are down. */
  down: number;
  /** How many wait for their first run or event. */
  waiting: number;
  /** How many are switched off. */
  paused: number;
}

/** A check's runs in one step of its response time chart. */
export interface ResponseTime {
  /** The start of the step. */
  at: string;
  /** The average response time of the runs that answered, in milliseconds; null for none. */
  ms: number | null;
  /** How many runs fell in the step. */
  runs: number;
  /** How many of them failed. */
  failed: number;
}

/** One check with its response time over the range. */
export interface UptimeCheckDetail {
  /** The check, with its uptime over the range. */
  check: UptimeCheck;
  /** The length of one step of the response time, in seconds. */
  stepSeconds: number;
  /** The steps that hold runs, oldest first. */
  responseTimes: ResponseTime[];
  /** How many outages overlap the range. */
  outages: number;
}

/** A time a check was down. */
export interface CheckOutage {
  /** When it went down. */
  startedAt: string;
  /** When it was up again; null while it is still down. */
  endedAt: string | null;
  /** How long it was down, or has been so far, in seconds. */
  seconds: number;
  /** What the run that made it down found wrong. */
  detail: string | null;
}

/** One run of a check, or one event of a Windows service. */
export interface CheckResult {
  /** When it ran, or when Windows wrote the event. */
  at: string;
  /** Whether the target answered as expected. */
  ok: boolean;
  /** How long the target took to answer, in milliseconds; null when unknown. */
  ms: number | null;
  /** What went wrong or what the target answered, or what the service did. */
  detail: string | null;
}

/** A page of a check's results, the newest first. */
export interface CheckResultPage {
  /** The results. */
  results: CheckResult[];
  /** The `before` to ask for the next page with; null on the last page. */
  next: string | null;
}

/** A check as an Editor sends it to be added or changed; left-out settings take their defaults. */
export interface CheckInput {
  /** The environment it belongs to. */
  environment: string;
  /** Its name. */
  name: string;
  /** What it checks. */
  kind: CheckKind;
  /** A URL, a host and port, a name, a host, or the host a Windows service runs on. */
  target: string;
  /** The Windows service. */
  service?: string | null;
  /** The HTTP statuses that count as up. */
  expectStatus?: string | null;
  /** Text an HTTP answer must hold. */
  keyword?: string | null;
  /** The address a DNS name must resolve to. */
  expectAddress?: string | null;
  /** Seconds between runs. */
  intervalSeconds?: number;
  /** Seconds a run may take. */
  timeoutSeconds?: number;
  /** Failures in a row that make it down. */
  failuresToDown?: number;
  /** Whether it runs. */
  enabled?: boolean;
  /** Whether it is a block of the topology map. */
  onMap?: boolean;
  /** The service or host it watches; null for neither. Ignored for a Windows service, which watches its host. */
  watches?: CheckWatches | null;
}

/** What an uptime check watches (VEY-150): a service that sends telemetry, or a host. */
export interface CheckWatches {
  /** `service` or `host`. */
  kind: "service" | "host";
  /** The service's `service.name`, or the host's name. */
  name: string;
}

/** Which uptime checks a list asks for; the server filters them. */
export interface UptimeQuery {
  /** The start of the range uptime is read over. */
  from: string;
  /** Its end. */
  to: string;
  /** Only this environment; null for every one the person sees. */
  environment: string | null;
  /** Only checks in this state; null for any. */
  state: CheckState | null;
  /** Words the name or target must hold; empty for any. */
  q: string;
  /** Only checks that watch this service or host; left out for any. */
  watches?: CheckWatches;
}

/** How an indexed log property's values are kept in its index (ADR 0060, section 4). */
export type LogPropertyKind = "Text" | "Number";

/**
 * An indexed log property (ADR 0063): chosen by Veyra from the queries people run, or pinned by an Admin, with why,
 * how much queries use it, and what its indexes cost so far.
 */
export interface LogIndexedProperty {
  /** The attribute's key, such as `Elapsed`. */
  name: string;
  /** Text serves equality, lists, prefixes, and comparisons with text; Number serves comparisons with a number. */
  kind: LogPropertyKind;
  /** Whether an Admin pinned it, so it is always indexed; otherwise Veyra chose it. */
  pinned: boolean;
  /** Why Veyra chose it, such as "Searched on 5 of the last 7 days, in 412 queries."; null when pinned. */
  reason: string | null;
  /** When it was chosen or pinned. */
  addedAt: string;
  /** Who pinned it; `Veyra` when chosen automatically. */
  addedBy: string;
  /** The days of logs whose partition has its index. */
  daysIndexed: number;
  /** The days of logs kept; the rest are still being indexed, newest first. */
  days: number;
  /** The room its indexes take on disk. */
  bytes: number;
  /** The days of the last week on which queries used it. */
  daysUsed: number;
  /** The queries of the last week that used it. */
  queries: number;
}

/** A property queries asked for that is not indexed (ADR 0063). */
export interface LogPropertyCandidate {
  /** The attribute's key. */
  name: string;
  /** The kind used most. */
  kind: LogPropertyKind;
  /** The days of the last week on which queries used it. */
  daysUsed: number;
  /** The queries of the last week that used it. */
  queries: number;
  /** The most refusals on one day of the last week. */
  mostRefusals: number;
  /** The records those queries checked one by one, or would have. */
  checkedRecords: number;
  /** Whether it qualifies, so only the budget keeps it out. */
  qualifies: boolean;
}

/** A property an Admin forbade indexing (ADR 0063). */
export interface LogPropertyForbidden {
  /** The attribute's key. */
  name: string;
  /** When it was forbidden. */
  at: string;
  /** Who forbade it. */
  by: string;
}

/** The choice of indexed log properties, as Settings → Logs shows it (ADR 0063). */
export interface LogIndexedProperties {
  /** The indexed properties: pinned first, then the most used. */
  items: LogIndexedProperty[];
  /** Properties asked for and not indexed, best first: those that qualify, then the rest. */
  candidates: LogPropertyCandidate[];
  /** The properties an Admin forbade. */
  forbidden: LogPropertyForbidden[];
  /** How many may be indexed, pinned ones first; 0 when only pinned ones are. */
  budget: number;
  /** The most the budget may be. */
  most: number;
}

/** A drop rule (ADR 0060, section 7): lines it matches are dropped before they are queued. */
export interface LogDropRule {
  /** The rule's ID. */
  id: string;
  /** The lines it drops, in the query language. */
  query: string;
  /** Whether it drops lines now. */
  enabled: boolean;
  /** Lines it dropped in the last hour. */
  droppedLastHour: number;
}

/** A keep rule (ADR 0060, section 7): lines it matches are kept longer than the normal retention. */
export interface LogKeepRule {
  /** The rule's ID. */
  id: string;
  /** The lines it keeps, in the query language. */
  query: string;
  /** How many days it keeps them. */
  days: number;
}

/** Settings → Logs: the drop and keep rules, with the retention they work against (ADR 0060, section 7). */
export interface LogKeeping {
  /** The drop rules, in order. */
  drop: LogDropRule[];
  /** The keep rules, in order: a line takes the days of the first rule it matches. */
  keep: LogKeepRule[];
  /** Lines dropped in the last hour because they were below their ingestion key's lowest level. */
  droppedBelowLevelLastHour: number;
  /** How many days every line is kept. */
  retentionDays: number;
  /** The logs' average size per day, or null when unknown. */
  dailyBytes: number | null;
  /** How many drop rules there may be. */
  mostDropRules: number;
  /** How many keep rules there may be. */
  mostKeepRules: number;
  /** The fewest days a keep rule keeps lines. */
  fewestKeepDays: number;
  /** The most days a keep rule keeps lines. */
  mostKeepDays: number;
}

/** A drop rule as saved: a new rule has no ID yet. */
export interface LogDropRuleInput {
  /** The rule's ID, or null for a new rule. */
  id: string | null;
  /** The lines it drops. */
  query: string;
  /** Whether it drops lines now. */
  enabled: boolean;
}

/** A keep rule as saved: a new rule has no ID yet. */
export interface LogKeepRuleInput {
  /** The rule's ID, or null for a new rule. */
  id: string | null;
  /** The lines it keeps. */
  query: string;
  /** How many days it keeps them. */
  days: number;
}

/**
 * The limits of one rule as they apply to a thing (ADR 0070), in the rule's unit: a ratio from 0 to 1, seconds, days,
 * or a count.
 */
export interface AlertLimit {
  /** The rule's name, such as `db-backup-age`. */
  rule: string;
  /** Where advice is raised; null when the rule raises none. */
  advice: number | null;
  /** Where a warning is raised; null when the rule raises none. */
  warning: number | null;
  /** Where a critical alert is raised; null when the rule raises none. */
  critical: number | null;
  /** How many minutes the rule measures over. */
  windowMinutes: number;
  /** Whether a lower value is worse, such as days left. */
  lowerIsWorse: boolean;
  /** Whether the rule runs at all. */
  enabled: boolean;
  /** Whether the rule is ignored on the whole thing now (ADR 0031). */
  ignored: boolean;
}

/** A page that belongs with a thing, with why (ADR 0070). */
export interface RelatedLink {
  /** What the link opens. */
  label: string;
  /** The app's path. */
  href: string;
  /** Why it belongs, in one line. */
  why: string;
  /** A number to show beside it; null for none. */
  count: number | null;
  /** `Editor` or `Admin` when only that role is sent it; otherwise null. */
  needs: "Editor" | "Admin" | null;
}

/** Who may act on one open alert on a thing (ADR 0070); its steps are its rule's guidance. */
export interface RelatedFix {
  /** The alert's ID. */
  alert: string;
  /** The rule's name. */
  rule: AlertRule;
  /** The part of the thing it is about; null for all of it. */
  part: string | null;
  /** What is wrong. */
  title: string;
  /** How bad it is. */
  severity: "Critical" | "Warning" | "Advice";
  /** Whether the person may acknowledge or ignore it. */
  mayAct: boolean;
  /** Who may, for a person who may not; null when they may. */
  who: string | null;
}

/** What belongs with a thing, for the Assistant's Related and What to do (ADR 0070). */
export interface AssistantRelated {
  /** At most eight links, the most relevant first. */
  related: RelatedLink[];
  /** Per open alert on the thing, who may act on it. */
  fixes: RelatedFix[];
}

/** What a topology map's zone stands for (ADR 0078). */
export type TopologyZoneKind = "plain" | "environment" | "network" | "system";

/** A block's kind and icon on a topology map (ADR 0078). */
export type TopologyMapBlockKind =
  "service" | "database" | "host" | "outside" | "check" | "network" | "user" | "vendor" | "other";

/** What a topology map's line stands for (ADR 0078). */
export type TopologyMapLineKind = "calls" | "reads" | "sends" | "depends";

/** A zone of a topology map: a named box, which may sit inside another. */
export interface TopologyZone {
  /** Its ID on the map. */
  id: string;
  /** Its name, such as "DMZ". */
  name: string;
  /** What it stands for. */
  kind: TopologyZoneKind;
  /** The zone it sits in, or null. */
  parent: string | null;
  /** Its left edge, in map units. */
  x: number;
  /** Its top edge, in map units. */
  y: number;
  /** Its width, in map units. */
  width: number;
  /** Its height, in map units. */
  height: number;
}

/** A block of a topology map: linked to a real block, or drawn only. */
export interface TopologyMapBlock {
  /** Its ID on the map. */
  id: string;
  /** Its name on the map. */
  name: string;
  /** Its kind and icon. */
  kind: TopologyMapBlockKind;
  /** The dependency map's block it stands for, such as `service:production:orders-api`, or null when drawn only. */
  link: string | null;
  /** The zone it is in, or null. */
  zone: string | null;
  /** Its left edge, in map units. */
  x: number;
  /** Its top edge, in map units. */
  y: number;
  /** Its criticality, or null. */
  criticality?: "critical" | "normal" | "low" | null;
  /** Why it is there, or null. */
  note?: string | null;
  /** Its width in map units, or null for the standard card (ADR 0080). */
  width?: number | null;
  /** Its height in map units, or null for the standard card. */
  height?: number | null;
  /** Whether Arrange and Group leave it where it is. */
  pinned?: boolean;
}

/** A line of a topology map between two of its blocks. */
export interface TopologyMapLine {
  /** Its ID on the map. */
  id: string;
  /** The block it starts from. */
  from: string;
  /** The block it goes to. */
  to: string;
  /** What it stands for. */
  kind: TopologyMapLineKind;
  /** Its criticality, or null. */
  criticality?: "critical" | "normal" | "low" | null;
  /** Why it is there, or null. */
  note?: string | null;
}

/** A topology map as people keep it (ADR 0078), saved whole with a version. */
export interface TopologyMapDocument {
  /** Its ID. */
  id: string;
  /** Its name. */
  name: string;
  /** Its zones. */
  zones: TopologyZone[];
  /** Its blocks. */
  blocks: TopologyMapBlock[];
  /** Its lines. */
  lines: TopologyMapLine[];
  /** The suggestions dismissed on it, as dependency map line IDs. */
  dismissed?: string[] | null;
  /** The version read; a save from an older one is refused. */
  version: number;
  /** Who saved it last. */
  savedBy?: string | null;
  /** When it was saved last. */
  savedAt?: string | null;
}

/** A topology map as the list of maps names it. */
export interface TopologyMapSummary {
  /** Its ID. */
  id: string;
  /** Its name. */
  name: string;
  /** How many zones it has. */
  zones: number;
  /** How many blocks it has. */
  blocks: number;
  /** How many of them are linked. */
  linked: number;
  /** Its version. */
  version: number;
  /** Who saved it last. */
  savedBy: string;
  /** When it was saved last. */
  savedAt: string;
}

/** How a topology map's block stands now. */
export interface TopologyMapBlockState {
  /** The block's ID on the map. */
  id: string;
  /** From its open alerts, or why it has no figures. */
  state: "ok" | "warning" | "critical" | "drawn" | "unseen" | "quiet" | "hidden";
  /** Its open alerts. */
  alerts: number;
  /** Its requests or calls a second. */
  callsPerSecond: number | null;
  /** The share of them that failed. */
  errorRatio: number | null;
  /** Their 95th percentile. */
  p95Ms: number | null;
  /** What the dependency map calls its kind. */
  label: string | null;
  /** Its page. */
  href: string | null;
  /** When it was last seen, when not seen in the range. */
  lastSeen: string | null;
  /** The system of the block it stands for, by name, for Group (ADR 0080). */
  system?: string | null;
  /** The host it runs on, for Group. */
  host?: string | null;
  /** Its environment, for Group. */
  environment?: string | null;
}

/** What was seen on a topology map's line. */
export interface TopologyMapLineState {
  /** The line's ID on the map. */
  id: string;
  /** Whether calls were seen between its blocks in the range. */
  seen: boolean;
  /** The dependency map's line it matches, which opens its calls. */
  edge: string | null;
  /** Its calls a second. */
  callsPerSecond: number | null;
  /** The share of them that failed. */
  errorRatio: number | null;
  /** Their 95th percentile. */
  p95Ms: number | null;
  /** Its health, when seen. */
  health: "ok" | "degraded" | "failing" | null;
}

/** A dependency seen that a topology map does not draw. */
export interface TopologyMapSuggestion {
  /** The dependency map's line ID. */
  edge: string;
  /** The calling block on the dependency map. */
  from: string;
  /** The called block on the dependency map. */
  to: string;
  /** The calling block's name. */
  fromName: string;
  /** The called block's name. */
  toName: string;
  /** The calling block on the topology map, or null when the caller is not on it (ADR 0080). */
  fromBlock: string | null;
  /** The called block on the topology map, or null when it is not on it. */
  toBlock: string | null;
  /** The line's kind on the dependency map. */
  kind: string;
  /** Its calls a second. */
  callsPerSecond: number | null;
}

/** A topology map as its page reads it: the map, how it stands, and what it does not draw. */
export interface TopologyMapView {
  /** The map as kept. */
  map: TopologyMapDocument;
  /** How each block stands. */
  blocks: TopologyMapBlockState[];
  /** What was seen on each line. */
  lines: TopologyMapLineState[];
  /** The dependencies seen that it does not draw, busiest first. */
  suggestions: TopologyMapSuggestion[];
  /** The start of the range. */
  from: string;
  /** The end of the range. */
  to: string;
  /** Blocks drawn only that a block seen is named like, to link them (ADR 0080). */
  matches: TopologyMapMatch[];
}

/** A block drawn only, and a block seen with the same name that it could be linked to (ADR 0080). */
export interface TopologyMapMatch {
  /** The block on the map. */
  block: string;
  /** The dependency map's block it could stand for. */
  link: string;
  /** That block's name. */
  name: string;
}

/** Blocks and lines of the dependency map to add to a topology map. */
export interface TopologyMapAddition {
  /** The topology map's version read. */
  version: number;
  /** The zone they go in, or null. */
  zone: string | null;
  /** The blocks, each with its name and place. */
  blocks: { link: string; name: string; x: number; y: number }[];
  /** The lines, by their ends on the dependency map. */
  lines: { from: string; to: string; kind: string }[];
}

/** What adding to a topology map came to. */
export interface TopologyMapAdded {
  /** The map as saved. */
  map: TopologyMapDocument;
  /** How many blocks were added. */
  blocks: number;
  /** How many lines were added. */
  lines: number;
  /** How many were on it already. */
  already: number;
}

/** How the environment stands, in words, at the top of the Overview (ADR 0081). */
export interface HeadlineVerdict {
  /** The colour of the hero: `ok`, `warning`, or `critical`. */
  level: "ok" | "warning" | "critical";
  /** The verdict, such as `Two things need you.`. */
  sentence: string;
  /** The worst of it in a second sentence; null when there is nothing to add. */
  detail: string | null;
}

/** A problem card on the Overview (ADR 0081): an open incident or an alert in none, led by its worst alert. */
export interface HeadlineProblem {
  /** The worst alert, which the card is about. */
  alert: HomeAlert;
  /** The incident; null for an alert in none. */
  incidentId: string | null;
  /** The incident's key, such as `INC-12`; null for an alert in none. */
  incidentKey: string | null;
  /** How many alerts are open in the problem. */
  alerts: number;
  /** The other things in the problem, by name. */
  others: string[];
  /** Who is on it; null when nobody is. */
  acknowledgedBy: string | null;
  /** Since when someone is on it. */
  acknowledgedAt: string | null;
}

/** A change of state since the last look (ADR 0081), a pin on the hero's timeline. */
export interface HeadlineChange {
  /** When it changed. */
  at: string;
  /** An alert opened or resolved, or a thing went quiet. */
  kind: "opened" | "resolved" | "quiet";
  /** The alert's level; null for a thing that went quiet. */
  level: "critical" | "warning" | null;
  /** The kind of block it is about, such as `service`. */
  thingKind: string;
  /** The block's name. */
  thing: string;
  /** The alert's rule; null for a thing that went quiet. */
  rule: AlertRule | null;
  /** The alert the pin opens; null for a thing that went quiet. */
  alertId: string | null;
  /** A thing that went quiet, `kind:environment:name`, whose page the pin opens; null for an alert. */
  thingId?: string | null;
}

/** Something not a problem yet but coming (ADR 0081). */
export interface HeadlineComing {
  /** What it is. */
  kind: "disk" | "certificate";
  /** The kind of thing it is on. */
  thingKind: "host" | "check";
  /** The host or check, as named. */
  name: string;
  /** A check's environment; null for a host. */
  environment: string | null;
  /** A check's id; null for a disk. */
  checkId: string | null;
  /** What it is, such as `Disk D: on sql-prod-01`. */
  title: string;
  /** When it becomes a problem, such as `full in about 6 days at this pace`. */
  detail: string;
  /** Days until then. */
  days: number;
}

/** The opening of the Overview in one read (ADR 0081). */
export interface Headline {
  /** When it was read. */
  at: string;
  /** Where the changes start: the last look, at most a day ago. */
  since: string;
  /** How things stand. */
  verdict: HeadlineVerdict;
  /** Every thing watched, for the ring. */
  ring: {
    total: number;
    healthy: number;
    warning: number;
    critical: number;
    silent: number;
    /** The things, worst first, at most 120. */
    things: ThingListItem[];
  };
  /** Whether the verdict can be trusted. */
  trust: {
    reporting: number;
    total: number;
    /** When the newest data arrived; null when none has. */
    newestAt: string | null;
    /** Agents online; null for a person who sees only some blocks. */
    agentsUp: number | null;
    agents: number | null;
  };
  /** The problem cards, worst first, at most two. */
  problems: HeadlineProblem[];
  /** The problems beyond the cards. */
  rest: { count: number; critical: number; warning: number; things: string[] };
  /** What changed since the last look, newest first; null in Simple. */
  changes: HeadlineChange[] | null;
  /** What is coming, nearest first. */
  comingUp: HeadlineComing[];
}

/** An AI agent key (ADR 0084): one agent reads Veyra over MCP as one team, for at most 90 days. */
export interface AgentKey {
  /** Its ID. */
  id: string;
  /** Its name, such as the agent and its person. */
  name: string;
  /** The team whose access the agent gets. */
  teamId: string;
  /** Whether it may see SQL text and plans, if its team may. */
  showSqlText: boolean;
  /** Whether it may see log message bodies, if its team may. */
  showLogBodies: boolean;
  /** Whether it may see request details, if its team may. */
  showRequestDetails: boolean;
  /** Whether it may read source code. */
  showSourceCode: boolean;
  /** The networks it may connect from; empty for any. */
  allowedNetworks: string[];
  /** When it stops. */
  expiresAt: string;
  /** The start of its secret, to tell keys apart. */
  displayPrefix: string;
  /** When it was made. */
  createdAt: string;
  /** When it was last used, or null. */
  lastUsedAt: string | null;
  /** When it was revoked, or null. */
  revokedAt: string | null;
  /** Whether it works. */
  state: "active" | "expired" | "revoked";
}

/** What a new AI agent key is made with. */
export interface AgentKeyInput {
  /** Its name. */
  name: string;
  /** The team whose access the agent gets. */
  teamId: string;
  /** Whether it may see SQL text and plans. */
  showSqlText: boolean;
  /** Whether it may see log message bodies. */
  showLogBodies: boolean;
  /** Whether it may see request details. */
  showRequestDetails: boolean;
  /** Whether it may read source code. */
  showSourceCode: boolean;
  /** How many days it lasts, 1 to 90. */
  expiresInDays: number;
  /** The networks it may connect from; empty for any. */
  allowedNetworks: string[];
}

/** A new AI agent key and its secret, shown once. */
export interface AgentKeyCreated {
  /** The key. */
  key: AgentKey;
  /** The full secret, for the agent's configuration. */
  secret: string;
}

/** One call an AI agent made to a tool (ADR 0084). */
export interface AgentCall {
  /** Its ID. */
  id: string;
  /** When. */
  at: string;
  /** The agent key. */
  keyId: string;
  /** The key's name. */
  keyName: string;
  /** The tool. */
  tool: string;
  /** The arguments the agent gave, as JSON text. */
  arguments: string;
  /** How it ended. */
  outcome: "answered" | "refused" | "failed";
  /** The HTTP status of the read behind it. */
  status: number;
  /** The rows of the answer's longest list. */
  rows: number;
  /** The size of what the agent got. */
  bytes: number;
  /** How many values were masked. */
  masked: number;
  /** Whether the answer was cut to fit. */
  truncated: boolean;
  /** How long it took. */
  durationMs: number;
  /** Exactly what the agent got: only when one call is opened, and only for 7 days. */
  answer: string | null;
}

/** A page of calls, newest first. */
export interface AgentCallPage {
  /** The calls. */
  items: AgentCall[];
  /** The cursor of the next page, or null on the last. */
  nextCursor: string | null;
}

/** The calls of one agent key or one tool over a window. */
export interface AgentActivityGroup {
  /** The key's ID, or the tool's name. */
  key: string;
  /** The key's name, or the tool's name. */
  name: string;
  /** Calls made. */
  calls: number;
  /** Calls refused or failed. */
  refused: number;
  /** Bytes the agent got. */
  bytes: number;
  /** Values masked. */
  masked: number;
  /** The latest call. */
  lastAt: string;
}

/** What AI agents did over a window, added up. */
export interface AgentActivityTotals {
  /** Calls made. */
  calls: number;
  /** Calls refused. */
  refused: number;
  /** Calls Veyra could not answer. */
  failed: number;
  /** Rows the agents got. */
  rows: number;
  /** Bytes the agents got. */
  bytes: number;
  /** Values masked. */
  masked: number;
  /** Per agent key, the most calls first. */
  agents: AgentActivityGroup[];
  /** Per tool, the most calls first. */
  tools: AgentActivityGroup[];
  /** Calls per hour with calls, oldest first. */
  hours: { hour: string; calls: number; refused: number }[];
}

/** The layer a span's time belongs to (ADR 0086). */
export type TimeLayer = "browser" | "network" | "backend" | "database" | "other";

/**
 * Where one trace's time went (ADR 0086): from the click to the screen, split by layer from the spans' durations only,
 * so no two machines' clocks are compared.
 */
export interface TimeSplit {
  /** The whole, from the root's start to its end, in milliseconds. */
  totalMs: number;
  /** The page's own work: handling the click and drawing the answer. */
  browserMs: number;
  /** The browser's part before the first call out of the page. */
  browserBeforeMs: number;
  /** The browser's part after the last answer came back, drawing it. */
  browserAfterMs: number;
  /** Between the page and the server: the call minus the server's own span. */
  networkMs: number;
  /** What the network time was spent on, when the browser measured it; null otherwise. */
  network: NetworkParts | null;
  /** The services' own work. */
  backendMs: number;
  /** The database statements. */
  databaseMs: number;
  /** Calls to what Veyra cannot see into, such as a payment service, a queue, or an untraced service. */
  otherMs: number;
  /** Where the trace starts: `click` in the page, `fetch` a call the page made, `server` on a server. */
  startsAt: "click" | "fetch" | "server";
  /** The action the click was, such as `Save order`, when a browser started it. */
  action: string | null;
  /** How many database statements ran. */
  statements: number;
  /** What the other calls went to, at most three, the longest first. */
  otherTargets: string[];
}

/** What a page's call spent on the network before it was sent, as the browser measured it (ADR 0086). */
export interface NetworkParts {
  /** Looking up the server's name. */
  dnsMs: number;
  /** Opening the connection. */
  connectMs: number;
  /** The TLS handshake, part of connecting. */
  tlsMs: number;
}

/** One click's split, shared out by layer, at a percentile (ADR 0086). */
export interface SplitShare {
  /** The whole, in milliseconds. */
  totalMs: number;
  /** The browser's part. */
  browserMs: number;
  /** The network's part. */
  networkMs: number;
  /** The services' part. */
  backendMs: number;
  /** The database's part. */
  databaseMs: number;
  /** Other calls' part. */
  otherMs: number;
}

/** One action of a browser app, from its newest click traces (ADR 0086). */
export interface ClickAction {
  /** The action, such as `Save order`. */
  action: string;
  /** The page it was clicked on most, as a route template, or null. */
  route: string | null;
  /** How many of its clicks were read. */
  traces: number;
  /** How many clicks those stand for, each sampled click counting as many as its rate stood for. */
  clicks: number;
  /** Whether enough clicks were read for a split at p50 and p95. */
  enough: boolean;
  /** The split of a typical click, or null when too few were read. */
  p50: SplitShare | null;
  /** The split of a slow click, or null when too few were read. */
  p95: SplitShare | null;
  /** The slowest click read, to open. */
  slowestTraceId: string | null;
  /** When the slowest click started, so its trace opens at the right time. */
  slowestStart: string | null;
}

/** A browser app's actions, from its newest click traces (ADR 0086). */
export interface ClickActions {
  /** The actions, the most clicked first. */
  actions: ClickAction[];
  /** How many click traces were read. */
  traces: number;
  /** The most read. */
  maxTraces: number;
  /** Whether the clicks were sampled at a rate; false when only failed, slow, and caught clicks arrived. */
  sampled: boolean;
  /** How many clicks an action needs for a split. */
  enoughFor: number;
}

/** A catch rule of a browser app (ADR 0086): which clicks it traces beyond its rate, until it caught enough. */
export interface CatchRule {
  /** The rule's ID. */
  id: string;
  /** The action it catches, or null for any. */
  action: string | null;
  /** The page it catches clicks on, or null for any. */
  route: string | null;
  /** Whether it catches only the clicks of the browser opened with its link. */
  onlyMine: boolean;
  /** It catches only clicks slower than this, when set. */
  slowerThanMs: number | null;
  /** Whether it catches only clicks that failed. */
  failedOnly: boolean;
  /** How many it catches before it ends, when set. */
  maxTraces: number | null;
  /** When it ends, whatever it caught. */
  endsAt: string;
  /** How many traces it caught, written every 10 seconds. */
  caught: number;
  /** Whether it still catches. */
  active: boolean;
  /** Who made it. */
  createdByName: string;
  /** When it was made. */
  createdAt: string;
  /** When someone stopped it early, if they did. */
  stoppedAt: string | null;
  /** Whether the person looking made it. */
  mine: boolean;
}

/** A browser app's catch rules: the active ones and those that ended in the last day (ADR 0086). */
export interface CatchRules {
  /** The rules, the newest first. */
  rules: CatchRule[];
  /** How many still catch. */
  active: number;
  /** How many may catch at once. */
  maxActive: number;
  /** Whether the service is a browser app, the only kind that can have rules. */
  browserApp: boolean;
}

/** A catch rule to make (ADR 0086). */
export interface CatchRuleInput {
  /** The browser app's service. */
  service: string;
  /** The browser app's environment. */
  environment: string;
  /** The action to catch; null for any. */
  action: string | null;
  /** The page to catch clicks on; null for any. */
  route: string | null;
  /** Whether to catch only the clicks of the browser opened with the rule's link. */
  onlyMine: boolean;
  /** Catch only clicks slower than this, 1 to 600,000 milliseconds; null for any. */
  slowerThanMs: number | null;
  /** Whether to catch only clicks that failed. */
  failedOnly: boolean;
  /** End after this many traces, 1 to 1,000; null to end only at its time. */
  maxTraces: number | null;
  /** How long it catches, 1 to 1,440 minutes. */
  minutes: number;
}

/** A catch rule just made (ADR 0086). */
export interface CreatedCatchRule {
  /** The rule. */
  rule: CatchRule;
  /** For a rule of one browser, the link that marks that browser tab, shown once; null otherwise. */
  link: string | null;
}
