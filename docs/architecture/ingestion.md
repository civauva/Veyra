# Ingestion

How a log record or a metric point travels from an application into PostgreSQL, and when it can be lost.

Status: logs, metrics (ADR 0010), and traces (ADR 0014) work end to end.

```mermaid
flowchart LR
  SDK[OTel SDK or Collector] -- "OTLP/gRPC :4317" --> GRPC[gRPC service]
  SDK -- "OTLP/HTTP :4318, /v1/logs or /v1/metrics" --> HTTP[HTTP endpoint]
  GRPC --> KEY{Ingestion key valid?}
  HTTP --> KEY
  KEY -- no --> R401[401 / UNAUTHENTICATED]
  KEY -- yes --> MAP[Map OTLP to LogRecord<br/>apply the key's environments]
  MAP --> Q{Room in the queue?}
  Q -- no --> R503[503 + Retry-After / UNAVAILABLE<br/>sender retries]
  Q -- yes --> OK[200, partial success if refused] --> QUEUE[(Bounded queue<br/>in memory)]
  QUEUE --> W[Writer: batches up to 5,000<br/>binary COPY, retries]
  W --> PG[(storage.log_record<br/>daily partitions)]
  PG --> API[GET /api/v1/logs]
```

## Receiving

- **Transports.** OTLP/gRPC on port 4317 and OTLP/HTTP on port 4318, as the OTLP specification defines them. The
  HTTP endpoints `/v1/logs` and `/v1/metrics` also answer on the main port 8080, so remote senders can reach it through Caddy with
  TLS. Caddy forwards gRPC calls to port 4317 as well. See [`docs/api/otlp.md`](../api/otlp.md).
- **Formats.** Protobuf and OTLP/JSON, optionally gzipped. Bodies are limited to 16 MB, also after decompression.
- **Keys.** Every request needs an ingestion key in `Authorization: Bearer` (ADR 0008). A key limited to some
  environments has the records for other environments refused, and the sender learns about it through OTLP partial
  success.
- **Wrong keys.** After 20 wrong keys from one address in a minute, that address gets `429` or `RESOURCE_EXHAUSTED`
  for the rest of the minute, before any database lookup.
- **What a key may send.** A key of one of Veyra's agents is marked as one when it is checked, from the Agents
  module's list of keys, read with the key once per cache period. Only an agent's key may send a connection probe's
  answer (ADR 0028). A browser key may send neither audit records nor any of the agents' records (database activity,
  bookmarks, Windows service events, probe answers), since anyone who loads the page has it. Such records are refused,
  told to the sender as rejected through OTLP partial success, and counted on the Data flow screen
  (`forbiddenLastHour`). Activity rows and service events are still accepted from ordinary keys, which a Collector of
  one's own uses ([SQL Server](../integrations/sqlserver.md#with-your-own-collector)).
- **Browsers.** Web apps send to `/v1/logs`, `/v1/traces`, and `/v1/metrics` on port 8080, the address servers use,
  with a browser app's send key, `vbk_…`; `OtlpHttpEndpoint` hands a `vbk_` request to `BrowserHttpEndpoint`, which
  also answers `/browser/v1/*` (ADR 0038, ADR 0087). The request's `Origin` must be one of the app's sites, or a local
  one when the app allows local development, and a preflight is answered for any app's site. Bodies are limited to 256 KB. Each app has limits per visitor and per app,
  in records a minute, counted in memory. A visitor is one IPv4 address, or one IPv6 /64 network, the block a home or
  a phone is given. At most 50,000 visitors of one app are counted in a minute; that app's new visitors are then
  refused until the minute ends, and other apps are not affected. Before the pipeline, `BrowserScrubber` sets every resource's service and
  environment to the app's, keeps only the resource attributes that describe the app, strips query strings from URLs,
  masks e-mail addresses and secrets, shortens user agents, drops end users, client addresses, and Veyra's own
  attributes, and marks every resource `telemetry.sdk.language` `webjs`. `/browser/v1/*` never accepts a server's key.
- **Browser metrics.** Browsers send metrics as deltas, or cumulative, which `BrowserCumulativeDeltas` turns into
  deltas per page load first: it keeps each stream's last point, at most 50,000 for 30 minutes (ADR 0087).
  `BrowserMetricAccumulator` adds every visitor's delta
  histograms into one running cumulative histogram per app, metric, page, and bounds, kept in memory, and passes it on
  as if one sender sent it (ADR 0042).
  At most 10,000 running histograms are kept; points of new series beyond that are refused. A restart starts them
  again with a new start time, which reading treats as a restart.

## Mapping

`OtlpLogMapper` turns each OTLP record into one `LogRecord`:

- **Time.** The record's time, else its observed time, else the time Veyra received it.
- **Block and environment.** Each record belongs to the block its resource names (ADR 0018), by the first of:
  `service.name`; `db.system.name` with `server.address` (SQL Server's `service.instance.id` stands in for the
  address); `container.name`; `host.name`; else `unknown_service`. `TelemetryBlock.Of` in `Veyra.Core` decides it,
  for logs and metrics alike. The environment comes from `deployment.environment.name`, or the older
  `deployment.environment`. A record keeps `host.name` too.
- **Events.** A record with an OTLP `event_name`, such as a database's `db.server.query_sample`, keeps it as the
  attribute `event.name`.
- **Templates.** A line's message template, `{OriginalFormat}` from Microsoft.Extensions.Logging or
  `message_template.text` from Serilog's OpenTelemetry sink, is taken off its attributes and kept as `LogTemplate`.
  Its event type is the 64-bit FNV-1a hash of the text, which allocates nothing and never changes (ADR 0060, section
  6). The line stores the type; the text is stored once per type in `storage.log_event_type`, upserted per batch with
  its first and last time seen. A line without a template has no type.
- **Values.** Attribute and body values that are not strings become text; arrays and maps become JSON. The
  instrumentation scope name is kept as the attribute `otel.scope.name`. A map with the same key twice, which is
  invalid OTLP, keeps the last value.
- **Limits.** A log line or an audit record keeps at most 128 attributes, values up to 4 KB, an
  `exception.stacktrace` up to 32 KB, and a body up to 64 KB; the rest is cut off. The rows of the agents' database
  reads are not log lines and keep their whole body, since a query plan or a deadlock graph is only useful whole; the
  Collector template caps those itself.
- **IDs.** Trace and span IDs become lower-case hex; all-zero IDs mean none.

## Buffering and backpressure

- **Bounded queue.** Accepted records wait in an in-memory queue limited to `Veyra:Ingestion:MaxQueueLength` records,
  10,000 by default. A record keeps its place until it is written, not just read.
- **Backpressure.** When a request does not fit, Veyra answers `503` with `Retry-After: 1` over HTTP and `UNAVAILABLE`
  over gRPC. OTLP senders retry those with back-off, so a slow or unavailable database slows senders down instead of
  exhausting Veyra's memory.
- **Writing.** One background writer takes everything waiting, up to 5,000 records, and stores it with one binary
  `COPY`. A failed write is retried with pauses that double up to 30 seconds. The batch is never dropped while
  Veyra runs.
- **Seeing it.** The Overview's **Data flow** tab shows each queue's depth, the requests refused for a full queue
  and the records they held, and the senders they came from, as Veyra counts them in memory (ADR 0045).

## Metrics

Metrics take the same path as logs, with the same keys, environment limits, and backpressure, but their own queue
and writer (ADR 0010).

- **Mapping.** `OtlpMetricMapper` turns each OTLP data point into one `MetricPoint`: gauges, sums with their
  temporality and whether they only grow, and explicit-bucket histograms with their bounds and counts. Service,
  environment, and `host.name` come from the resource, as for logs.
- **Refused.** Exponential histograms, summaries, and delta histograms are refused and reported through OTLP partial
  success, with the reason. So are points for an environment the key does not allow.
- **Queue.** `Veyra:Ingestion:MaxMetricQueueLength` points, 50,000 by default. A request that does not fit gets
  `503` or `UNAVAILABLE`, as for logs.
- **Writing.** One background writer takes up to 10,000 points, finds or creates their series, and stores the points
  with one binary `COPY`, retrying like the log writer.
- **Series limit.** Each distinct set of name and attributes is one series in `storage.metric_series`. At most
  `Veyra:Storage:MaxMetricSeries` (50,000) exist; points of new series beyond it are dropped when written, with a
  warning in Veyra's log that names the metric. Known series keep arriving.

## Traces

Traces take the same path as logs, with the same keys, environment limits, and backpressure, but their own queue and
writer (ADR 0014). Veyra stores what it receives and does not sample; sampling happens in the SDKs or the Collector
([traces integration](../integrations/traces.md)).

- **Mapping.** `OtlpSpanMapper` turns each OTLP span into one `Span`: IDs as lower-case hex, the duration to the
  microsecond, the status, and service, environment, and `host.name` from the resource.
- **Limits.** A span keeps at most 128 attributes, 128 events, and 32 links, attribute values up to 4 KB, and exception
  stack traces up to 32 KB. What is left out is counted on the span, so the trace view can say so.
- **Refused.** Spans without a trace ID, a span ID, or a start time cannot be placed in a trace and are reported
  through OTLP partial success; so are spans for an environment the key does not allow.
- **Queue.** `Veyra:Ingestion:MaxSpanQueueLength` spans, 50,000 by default, a few seconds of a busy service. A request
  that does not fit gets `503` or `UNAVAILABLE`, as for logs.
- **Writing.** One background writer takes up to 5,000 spans and stores them with one binary `COPY`, retrying like the
  log writer. A batch is written as it arrives; nothing waits for the rest of a trace.

## Live streams

Once a batch is stored, its writer hands it to `ILiveTelemetry` in `Veyra.Core` (ADR 0022). The Query module's hub
implements it and serves `GET /api/v1/live` and `GET /api/v1/logs/stream` from it
([REST API](../api/rest.md#live-get-apiv1live-and-get-apiv1logsstream)).

```mermaid
flowchart LR
  W[Writer: batch stored] -- "records / counts" --> H[Live hub<br/>counts per second]
  H -- "batch, if anyone follows logs" --> P[(Waiting batches<br/>64, oldest dropped)]
  P --> M[Hub loop: match each listener's filter]
  M --> L1[(Listener queue<br/>1,000, oldest dropped)]
  L1 --> S[SSE stream to the browser]
```

- **After the write.** Only stored batches are handed over, so a retried batch is never shown twice. Logs hand over
  their records; spans and metric points only their count per environment, for the rates.
- **Never in the way.** The writer's call only counts and queues; it never waits for a listener. Matching against the
  listeners runs on the hub's own loop. A failure in the hand-off is logged and the batch stays written.
- **Bounded.** At most 64 batches wait for the hub's loop, and at most 1,000 records wait for each listener. When
  either is full, the oldest goes; the listeners it would have reached get a `skipped` event with how many. Without
  anyone following logs, records are only counted.
- **Listeners.** At most `Veyra:Query:LiveListeners` streams (50) are open on one instance, set on the Settings
  screen. One more is answered `503`. One person may hold at most 10 of them; one more of theirs is answered `429`,
  so a single account cannot take every place.
- **Rates.** Each signal is counted per environment and second, over the last ten whole seconds. Points that the
  series limit later drops are counted too: the rate says what arrives.
- **Lost for Live only.** Records a listener skipped are still stored and searchable; Live shows that it skipped them.

## When data can be lost

Veyra answers success once records are queued, before they are written. That keeps senders fast, and it means:

- **Crash or kill.** Records in the queue are lost if the process dies. At most `MaxQueueLength` records are at
  risk, usually far fewer.
- **Stop while the database is down.** On a normal stop, Veyra keeps retrying the current batch until the host stops
  it, then logs how many records it gives up.
- **Refused records.** Records and points refused for their environment, and metric points of a kind Veyra does not
  store, are dropped by design, and reported to the sender.
- **Too many series.** Points of new series beyond the series limit are dropped and logged, but not reported to the
  sender, which got its answer when they were queued.
- **Browsers over a limit.** A browser request over its app's limit per visitor or per app, or from a site the app
  does not list, is refused whole with `429` or `403` and never queued. The browser SDK drops it. Settings → Browser
  apps counts these refusals per app over the last hour, in memory, so a restart starts the counts again.
- **Audit records.** Log records whose `event.name` starts with `Veyra:Ingestion:AuditPrefix` (`audit.`) go to a
  queue of their own and only to the audit trail (ADR 0041). Its writer chains them at once and, on a stop, writes
  what is queued first, so only a crash in that moment loses them. Audit records from a browser key are refused (see
  Receiving).
- **Dropped by rule (ADR 0060, section 7).** Before a batch of log lines is queued, lines below their ingestion
  key's lowest level are removed (lines without a level are kept), then lines an Admin's drop rule matches, on
  Settings → Logs. The sender is not told: they count as accepted. Rules are read from `ingestion.drop_rule` at
  start, at once when saved, and every 5 minutes; each is compiled once, so a line costs one match per rule that is
  on, with its words split once for all rules that need them. Matching 200,000 lines against 20 rules took about
  1.3 µs a line, and against 50 about 1.6 µs, on one core of a developer machine. Data flow counts the dropped lines
  in memory per rule and key over the last hour.
- **Not lost: wrong clocks.** Records with a timestamp far in the past or future land in the default partition and
  are kept and searchable.

## Storage

- **Table.** `storage.log_record`, partitioned by day in UTC, with indexes for time, service, trace, words by hour,
  and attributes. See the migrations `V0001__create_log_record.sql` and `V0005__index_words_by_hour.sql` in
  `Veyra.Storage`.
- **Words by hour (ADR 0016).** Each word of a body is indexed with the UTC hour of its record, as
  `storage.log_terms(body, timestamp)` builds it, for example `deadlock@498452`. A word search walks the hours of its
  window newest first, looking up only each hour's keys, and stops when the page is full, so it takes the same time
  however long ago a word last appeared. Word counts look the words up in every hour of the window.
- **Indexed properties (ADR 0060, ADR 0063).** `storage.log_indexed_property` holds the attributes Veyra indexes: the
  ones an Admin pinned on Settings → Logs, and the ones Veyra chose, up to `Storage:IndexedLogProperties` (5 by
  default, at most 10), each with why. Each day's partition gets a btree index per property, named
  `log_record_YYYYMMDD_prop_<hash>`: a
  text property on `(substr(attributes ->> 'X', 1, 200) COLLATE "C", timestamp)`, which serves equality, lists,
  prefixes, and comparisons by character: it holds a value's first 200 characters, since a longer value such as a
  stack trace would not fit a btree entry and would fail its batch's write, and a query checks the whole value after
  the index found its start; and a number property on `(storage.as_number(attributes ->> 'X'), timestamp)`. The
  background step that builds the word index also builds these with `CREATE INDEX CONCURRENTLY`, newest day first,
  new days included, and drops those of a removed property. Which days have which index is kept in memory; a query
  writes a property's terms on the index's own expression, and the planner counts them as indexed, only when every
  day of its range has the index. See `V0021__log_indexed_property.sql`. Each index slows storing a line by about 5 to
  10%, and ten double it (`scripts/benchmark/property-index-cost.sql`), which is why there are at most 10.
- **Property uses (ADR 0063).** When a log query is planned, each attribute it compares or matches by a prefix is a
  use, of the kind the term asks for. Uses are counted in memory, a query repeated within a minute once, and the storage
  step adds them each minute to `storage.log_property_use`, one row per day, name, and kind, kept 30 days. Once an hour
  it then chooses: a property qualifies when queries asked for it on 2 of the last 7 days, or 3 were refused in one day;
  the strongest fill the budget after the pinned ones; one replaces a chosen property only with at least as many days
  and twice the queries, at most one a day; a chosen property no query asked for in 30 days is dropped; forbidden
  ones, in `storage.log_property_forbidden`, never qualify. Each change is logged with its reason. See
  `V0023__log_property_choice.sql`.
- **Property catalog (ADR 0060).** `storage.log_property_hour` holds, per hour, environment, and block, each attribute
  name the records carried, how many carried it, and up to 20 of its newest values of at most 100 characters. The log
  writer adds each batch in the same transaction as its `COPY`, one row per hour, block, and name, in one order so two
  writers never deadlock. The query bar's suggestions read it, never the records, over at most the newest 24 hours of
  a range. It has the daily partitions of the records and is dropped with them. See `V0022__log_property_hour.sql`.
- **Group counts (ADR 0060 section 8).** As each batch is written, in the same transaction, the writer counts its
  lines per minute and per hour by environment, service, and level and by one host or chosen property value each, in
  `storage.log_group_count_minute` and `_hour`, and adds each chosen Number property's values per hour into
  logarithmic buckets of about 4.4% in `storage.log_number_hour`, with their sum, least, and greatest. A host or
  property keeps at most 1,000 values an hour per environment and service; the writer remembers the values of the
  newest hours in memory and counts the rest as one "other" value. A grouping by service, environment, level, host,
  or a chosen property reads these counts over any range after `storage.log_group_counts_started`, or after the
  property was chosen; the counts are not filled in for older lines. Each has the records' daily partitions and is
  dropped with them. See `V0025__log_group_counts.sql`.
- **Event types (ADR 0060 section 6).** Each record stores its template's type in `event_type`, indexed with its
  time where it has one, per daily partition. The writer upserts the batch's distinct types into
  `storage.log_event_type`, one row per type with its template and first and last time seen, in the same transaction
  and in one order. The group counts count each line by its type as well, so the Event types list reads those hourly
  counts and never the records; "new" is read from the first time seen. Templates are few and are not dropped with
  the partitions. Lines a keep rule copies keep their type, with the same index on the kept table. See
  `V0027__log_event_types.sql` and `V0028__log_kept_event_type.sql`.
- **Partitions.** Created at startup and every hour, from yesterday to two days ahead.
- **Retention.** Every hour, daily partitions older than `LogRetentionDays` (14) are dropped, and old rows are deleted
  from the default partition. With `MaxLogStorageGigabytes` set, the oldest days are also dropped while log storage
  is over that budget, never today.
- **Keep rules (ADR 0060, section 7).** Before a day's partition is dropped, for its age or for the budget, the
  lines a keep rule matches are copied into `storage.log_record_kept` with `keep_until`, the day plus the days of the
  first rule they match, and their hour counts into `storage.log_kept_count_hour`. The copy reads the day by id in
  batches of 50,000 with a pause between them, notes each batch in `storage.log_keep_copy`, so a copy that stopped
  resumes without copying a line twice, and runs as one statement per batch. Both tables are partitioned by the month
  of `keep_until`; a month is dropped whole once every day of it has passed, so no kept line is ever deleted. A
  search, count, or histogram whose range starts before the normal retention also reads the kept lines, by the same
  indexes, leaving out a day still being copied, whose lines are read from its partition; other reads do not. Over
  `MaxLogStorageGigabytes`, kept lines count: the oldest normal days go first, then the kept month that would go
  first anyway. See `V0026__log_keep_rules.sql`.
- **Log storage.** The space logs take, which the Overview, the data flow, and the digest show, is measured from the
  daily partitions once a minute and shared by every caller (VEY-176); the budget and the retention come from the
  settings each time. Retention removing days measures anew.
- **Blocks (ADR 0018).** A log record's `service_name` holds the name of its block and `block_kind` its kind (1
  service, 2 host, 3 database, 4 container), so a database server's events are found through the same name and time
  index as a service's records. The per-minute and per-hour counts keep the kind too: error rates and the home count
  services only. Metric series have `block_kind` and `block_name` with an index of their own, which a database
  screen reads. Records and series stored before the migration `V0007__telemetry_blocks.sql` count as their service,
  or for host metrics their host.
- **Metrics.** `storage.metric_series` holds each series once; `storage.metric_point` holds the points in daily
  partitions, created and dropped like the log partitions, after `MetricRetentionDays` (30). Series without points
  for that long are deleted. See the migration `V0002__create_metrics.sql`. Rates of counters and percentiles of
  histograms are computed when read, in `Veyra.Query`.
- **Search.** Newest first with keyset paging, through `ILogSearch` in `Veyra.Core`, served by
  `GET /api/v1/logs` in `Veyra.Query`.
- **Spans (ADR 0014).** `storage.span` holds one row per span, partitioned by day on its start, with IDs as bytes. Its
  indexes find a trace's spans, a service's spans in a window, failed spans, and attributes; two partial indexes on
  root spans hold every column the trace list shows, so the list is read from them alone. Traces keep
  `TraceRetentionDays` (7), with an optional budget, `MaxTraceStorageGigabytes`, dropped by whole days like logs. See
  the migration `V0006__create_spans.sql`.
- **Trace reads.** Through `ITraceSearch` in `Veyra.Core`. The list pages by start time and span ID, and counts each
  listed trace's spans, failures, and services for that page only; the duration chart reads at most the newest 20,000
  traces; a trace opened with a known time reads its day and the days next to it first.
- **Log counts (ADR 0015).** `storage.log_count_minute` and `storage.log_count_hour` hold the number of records per
  minute and hour, by environment, service, and severity, in daily partitions dropped with the records. The writer adds
  each batch's counts in the same transaction as its `COPY`, so they are exact and current. The histogram, the home,
  and the error-rate rules read them; only the seconds at the edges of a window, and filters the counts do not hold
  (words, attributes, a trace), read the records. A word or an attribute is counted with 64 MB of work memory and
  four parallel workers, set for that one transaction, because a common one is on nearly every page of a day. See
  `V0003__create_log_counts.sql`.
- **Ingest counts (ADR 0023).** `storage.ingest_count_minute` holds, per minute, environment, and signal (`logs`,
  `spans`, `points`), how many were stored. The log, span, and metric writers each add their batch's counts in the
  same transaction as the batch, with one `INSERT … ON CONFLICT DO UPDATE` on the batch's few keys, so the counts are
  exact and current, and a batch that fails adds nothing. A record counts in the minute of its timestamp, a span in
  that of its start, a point in that of its time; metric points the series limit drops are not counted. The Overview
  reads them through `IIngestCounts` in `Veyra.Core`, adding the minutes up per step, hours included. The table has
  daily partitions, created with the others and dropped after 30 days, the longest range a screen offers, whatever
  the retention of the signals. Counting starts with the migration `V0010__create_ingest_counts.sql`; telemetry stored
  before it is not counted.
- **Call counts (ADR 0043).** `storage.call_minute` holds, per minute, environment, calling service, and target
  (another service, a database, a queue, or an HTTP host), the calls, their errors, and 14 latency buckets; a
  service's own requests are rows with the target kind `inbound`. The span writer adds them in the batch's
  transaction, as it adds the ingest counts, and they are kept 7 days, as the spans are. The topology reads them
  through `ICallCounts` in `Veyra.Core`, never the spans.
- **Service hosts (ADR 0068).** `storage.service_host` holds one row per environment, service, and host its spans
  named, with the minute they last named it. The span writer keeps it in the same transaction and moves `last_seen`
  only forward, so a row is rewritten at most once a minute; rows not seen for 7 days are deleted with the call
  counts' partitions. The map reads a day of it through `ICallCounts.ListHostsAsync` to frame services that send no
  metrics on their hosts.
- **Job runs (ADR 0027).** `storage.job_run` holds one row per run of a job: its source (`trace` or `sqlagent`),
  block, environment, name, run ID, start, duration, status, steps, records, retries, trace, and message. The span
  writer adds a run for each root span of the batch that carries one of `Jobs:NameAttributes`, in the transaction of
  the batch's `COPY`, after the copy, so its steps (the root's direct children, at most 100) are read from the spans
  already stored and those of the batch; the steps are kept with the run, because the spans go after 7 days. The
  activity writer adds a SQL Server Agent run for each job history row of step 0, in the batch that stores the row;
  its steps stay in `storage.db_record` and are read from there. A unique index on the job and the run makes a resent
  span or row an update, and lists a job's runs newest first; a second index on the start serves windows of every job,
  added up per job in the database. Daily partitions, created at startup and every hour, are dropped after
  `JobRunRetentionDays` (30). Read through `IJobRuns` in `Veyra.Core`. See `V0012__create_job_runs.sql`; runs that
  arrived before it are not in the table.
- **Metric rollups (ADR 0015).** `storage.metric_rollup_5m` and `storage.metric_rollup_1h` hold one row per series
  and 5 minutes or hour: the number of points, the sum of their values, and the last point as stored. A background job
  rolls up every finished 5 minutes once it is 2 minutes old, and every finished hour; reads take the newest minutes
  from the points, so charts stay current. A point that arrives for a time already rolled up marks its hour in
  `storage.metric_rollup_dirty`; the hour is read from the points until the job rolls it up again, so late points
  are never missing. A read uses a rollup when each of its rows falls into one bucket: buckets that are whole
  multiples of it, or one bucket over the whole read, such as a statement's total over a range ending now (VEY-65),
  starting on its boundary. See `V0004__create_metric_rollups.sql`.
- **Metric windows (ADR 0022).** Every metrics endpoint takes `from` and `to`, or a `range` ending now, up to 31 days.
  `Veyra.Query` chooses the step: whole minutes up to six hours, read from the points and the 5-minute rollups, and
  whole hours beyond, read from the hourly rollups. Buckets start on multiples of their width, so every rollup row
  falls into one bucket, and the step keeps a line at most 180 points (72 for overview cards and resource lists).
- **Inventory (ADR 0022).** `IMetricSearch.ListBlocksAsync` lists every block that has series kept, grouped through the
  `metric_series_block` index: per environment, and per host for a container, with the hosts its series name, its
  instances, its newest resource attributes, and when it was last seen. Retention deletes series it no longer keeps
  points for, so this is everything Veyra knows. The Resources lists read it, so a host that stopped stays listed as
  silent until its metrics age out. A window ending now is answered from one read shared for 10 seconds (VEY-172):
  callers that ask while it runs wait for it, so the burst of lists, the map, and incidents an Overview reads at once
  costs one read instead of one each, which on a one-processor server queued and took ten times as long. A new series,
  and retention deleting series, drop the shared read, so a block that starts sending is listed at once. A window that
  ended more than a minute ago is read as it was then, once for every kind with that end and shared the same way
  (VEY-174), as an Overview over a chosen range asks for several kinds at once. Only the last such end is kept.
- **Upgrading.** Records and points written before counts and rollups existed are listed in
  `storage.log_count_backfill` and `storage.metric_rollup_backfill`. A background job counts and rolls them up a day
  at a time, newest first; until a day is done, it is read from its records and points, so nothing is wrong meanwhile,
  only slower. Days written before the index of words by hour are listed in `storage.log_terms_backfill`; the same job
  builds it on each with `CREATE INDEX CONCURRENTLY`, newest first, so ingestion never waits, and a day not yet done
  is searched and counted the old way. When none is left, the job drops the old word index.
- **Speed.** Every request has a budget (ADR 0015), checked by the benchmark in `scripts/benchmark` and by plan
  tests that fail when a query stops reading its counts, rollups, or partitions.
