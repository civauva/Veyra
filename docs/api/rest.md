| `GET /api/v1/traces/actions` | Viewer | One browser app's actions from its newest 200 click traces, split at p50 and p95 (ADR 0086) |
| `GET /api/v1/traces/catch-rules` | Viewer | A browser app's catch rules, active and ended in the last day (ADR 0086) |
| `POST /api/v1/traces/catch-rules` | Editor | Makes a catch rule; one of a single browser comes with its link, once |
| `POST /api/v1/traces/catch-rules/{id}/stop` | Editor | Stops a catch rule at once |
# REST API

The API the Veyra UI uses, and that scripts can use too. All paths start with `/api/v1`. JSON uses camelCase,
times are ISO 8601 in UTC, enums are strings, and errors are problem details (RFC 9457).

## Signing in

Everything except the endpoints marked **open** requires a session (ADR 0008):

1. `POST /api/v1/session` with `{"email", "password"}` sets the session cookie and answers `200` with the user.
2. An account with a second factor answers `202` with `{"next": "code"}` instead, and a short-lived cookie for the
   next step (ADR 0011). `POST /api/v1/session/second-factor` with `{"code"}`, six digits from the authenticator
   app or a recovery code, then sets the session cookie. When an Admin requires a second factor the account does not
   have, `next` is `setup`: `POST /api/v1/session/second-factor/setup` returns the secret, and
   `POST /api/v1/session/second-factor/setup/confirm` with a working code starts the session and returns the ten
   recovery codes once. The next-step cookie lasts five minutes.
3. `GET /api/v1/session/antiforgery` returns `{"token"}`.
4. Every request that changes something sends that token in the `X-Veyra-Antiforgery` header.

Wrong codes count toward the account lock like wrong passwords, and an account takes at most five codes a minute,
whatever addresses they come from. A wrong password on the endpoints that ask for it again,
`PUT /api/v1/session/password`, `POST /api/v1/account/second-factor/off`, and `.../recovery-codes`, counts toward the
lock too, and they share sign-in's limit of ten attempts a minute per address, or per IPv6 /64 network, answering
`429` beyond it. Every sign-in is a session that the Account page and the Users screen list and can end; an ended
session is refused on its next request, as is one idle longer than **End idle sessions after** or older than **End
every session after** (30 days by default), however busy.

Sign-in needs HTTPS outside development, because the cookies are `Secure`. Over plain HTTP, `POST /api/v1/session`
and `GET /api/v1/session/antiforgery` answer `400` with a problem that says so, before the password is checked.

## Access

What a signed-in person may read is decided by their teams (ADR 0047) and checked on the server for every request:

- **Areas.** A request for an area the person may not open answers `403`.
- **Environments.** Every read answers only from the environments the person's teams see: lists, counts, charts,
  figures, the home snapshot, search, the topology, and the live streams (each stream keeps to the environments of
  the person who opened it). Records that name no environment are shown only to people who see every environment.
  A person whose teams see no environment gets empty answers.
- **Blocks.** Within those environments, a team may see only some blocks: systems of the topology catalog
  (`system:<id>`, every block the catalog puts in the system, now and later, so moving a block into a system shows it
  on the next request) and single services, hosts, database servers, and containers (`kind:environment:name`, as the
  topology names them). Teams combine grant by grant: a person sees what any one team grants, its blocks within its
  own environments, so a team that sees all of production beside a team that sees one system in staging gives all of
  production and only that system in staging. Every read keeps to them:
  - log records and spans by their service, or by the host they were sent from;
  - metric series, the Metrics and resource lists, and the home snapshot by the block each series or card is about;
  - jobs by the service or database server that runs them; issues and N+1 findings by their service; alerts and
    alert ignores by their subject; an incident is shown when any of its alerts is, with only those alerts and their
    moments, and its context keeps to the blocks seen;
  - the topology keeps the blocks seen and only the edges between two of them; an agent shows beside a database
    server seen; systems and host frames with no block seen are left out;
  - search, the Overview, and the log stream count and send only what the blocks hold. A host, database server, or
    container whose telemetry names no environment is seen when its block is listed in any environment.
- **Not found.** A request that names an environment outside the person's teams, as the `environment` parameter or
  as an `env:` term of a log query, answers `404` with the title `Not found.`, so nobody learns that it exists. So
  does a request for one thing outside the person's environments or blocks: a trace (only its spans of the person's
  environments and blocks are shown), an alert, an incident, an issue, a job, their contexts, an alert ignore, a host
  or service that is not theirs, the pages of a database server that is not theirs, and the code of a stack frame of
  a service they see in none of their environments (`GET /api/v1/code`).
- **Installation-wide figures.** Some figures cover the whole installation and cannot be split by environment or
  block. For a person whose teams see only some environments or blocks they are `null`: the metric storage of
  `GET /api/v1/metrics/overview` (`usage.series`, `usage.pointsPerSecond`, `usage.usedBytes`) and the log storage of
  `GET /api/v1/home` (`storage`). Ingestion is counted per environment, not per block: for a person who sees only
  some blocks, the Overview's `ingestion` is `null` and the rates of `GET /api/v1/live` are `null`.
- **The data flow** describes Veyra's own ingestion across every environment and block and cannot be split by them:
  `GET /api/v1/data-flow` answers `403` with the title `The data flow covers every environment.` to anyone who does
  not see every environment and every block.
- **Sensitive data.** Each team shows or hides SQL statement text, log message bodies, and request details; a person
  sees a kind when any of their teams shows it. A hidden text is replaced on the server by the exact string
  `hidden for your teams` (empty and `null` values stay as they are), in every answer, both export formats, and the
  live log stream:
  - **SQL text:** the `text` of the Queries tab's statements and its `busiest`, of a statement's page and its
    `totals`, of the Live tab's `sessions` and `chained`, and of a server's `running` and `topQueries`; the Blocking
    tab's `headText` and deadlock processes' `text`; the Overview's blocking chains' `statement`; the server's Jobs
    tab run and step `message` and its Events tab `message`; an alert's `serverErrors[].message`; a trace's N+1
    `repeats[].statement` and a route's database call `target` (the statement's `db.query.summary` when every call
    carried one); N+1 findings' `statement`; a SQL Agent job's messages on the Jobs screen and in an incident's
    context; and `db.query.text` and `db.statement` among attributes. A database span named after its statement is named by its
    `db.query.summary`, or `<db.system> query`, in a trace, the list's cause, and an incident's path. The names Veyra
    derives from a statement (such as `Update of Orders by CustomerId`), the advice, and the index scripts stay.
    `GET .../plans/{planHash}` answers `404`, since a plan holds the statement.
  - **Log message bodies:** a log record's `body`; a span's `statusMessage`; the trace list's cause `message`; an
    alert's `topErrors[].message`; in an incident's context, the exception's `message`, the first error's `detail` on
    the timeline, and the path's step `detail`; a job run's and its steps' `message`. Issue messages, whose values
    Veyra already removes, stay.
  - **Request details:** the attributes of log records and spans (their own, their resource's, and their events' and
    links'), and an incident exception's `stackTrace`. The keys that name what sent a record stay, as every screen
    shows them elsewhere: `service.*`, `deployment.environment*`, `host.name`, `host.id`, `container.*`,
    `k8s.*.name`, `telemetry.sdk.*`, `otel.scope.name`, `http.request.method`, `http.response.status_code`,
    `http.route`, `url.scheme`, `server.address`, `server.port`, `db.system*`, `db.operation*`, `db.query.summary`,
    `error.type`, `exception.type`, `code.function.name`, and `code.namespace`. Log records and spans then carry
    `attributesHidden: true`, so the app can say the rest is hidden.

  A search through a hidden kind would tell what it holds, so it is refused with `400`. For a person who cannot see
  log message bodies, any logs request with words or phrases (the `text` parameter, or bare words and quoted phrases
  in `q`) answers `400` with the title `Your teams hide log message bodies, so searching their text is off.` from
  `GET /api/v1/logs`, `/summary`, `/export`, and `/stream`, and the search across signals leaves the record count
  out (`logs.count` is `null`). For a person who cannot see request details, `stack:` terms and attribute filters on
  keys other than those that stay (`key:value` terms in `q`, the `attribute` parameter of the logs and traces
  endpoints) answer `400` with the title `Your teams hide request details, so filtering by them is off.` For a person
  who cannot see SQL text, a filter on `db.query.text` or `db.statement`, and `GET /api/v1/metrics/chart` split by
  `query_text`, answer `400` with the title `Your teams hide SQL statement text, so filtering by it is off.`

Admins, and people in a team that sees every environment and every block and shows every kind of sensitive data,
see everything.

## Endpoints

| Method and path | Who | What |
| --- | --- | --- |
| `GET /api/v1/setup` | open | Whether first-run setup is still needed |
| `POST /api/v1/setup` | open | Creates the first administrator with the token from the log |
| `POST /api/v1/session` | open | Signs in: a session, or the next step |
| `POST /api/v1/session/second-factor` | next step | Signs in with a code from the app or a recovery code |
| `POST /api/v1/session/second-factor/setup` | next step | Starts setting up a required second factor |
| `POST /api/v1/session/second-factor/setup/confirm` | next step | Confirms it, starts the session, returns recovery codes |
| `GET /api/v1/session` | signed in | The current user |
| `GET /api/v1/session/provider` | anyone | Whether the sign-in page offers single sign-on, and the provider's name |
| `GET /api/v1/session/provider/start` | anyone | Sends the browser to the provider; it comes back to `/signin-oidc`, then `/complete` |
| `GET /api/v1/session/provider/test` | Admin | A test sign-in through the provider that signs nobody in; then `test-result` |
| `DELETE /api/v1/session` | signed in | Signs out and ends the session |
| `GET /api/v1/session/antiforgery` | signed in | The antiforgery token |
| `PUT /api/v1/session/password` | signed in | Changes your own password; signs out every other browser |
| `GET /api/v1/account` | Viewer | Your account, second factor, sessions, and latest sign-ins |
| `POST /api/v1/account/second-factor` | Viewer | Starts setting up a second factor |
| `POST /api/v1/account/second-factor/confirm` | Viewer | Switches it on with a working code; returns recovery codes |
| `POST /api/v1/account/second-factor/recovery-codes` | Viewer | New recovery codes; needs the password |
| `POST /api/v1/account/second-factor/off` | Viewer | Switches the second factor off; needs the password |
| `DELETE /api/v1/account/sessions/{id}` | Viewer | Ends one of your sessions |
| `POST /api/v1/account/sessions/end-others` | Viewer | Ends every other session of yours |
| `PUT /api/v1/account/time-zone` | Viewer | Keeps the time zone your screens show times in, or clears it |
| `PUT /api/v1/account/look` | Viewer | Keeps the look of the app you picked, or clears it |
| `PUT /api/v1/account/panels` | Viewer | Hides the empty panels on your dashboards, or shows them all |
| `GET /api/v1/account/overview-seen` | Viewer | When you last looked at the Overview, where its changes start; null when never |
| `PUT /api/v1/account/overview-seen` | Viewer | Marks that you looked at the Overview now, by the server's clock |
| `PUT /api/v1/account/only-item` | Viewer | Opens the only item of a list opened from the menu, or lists it |
| `PUT /api/v1/account/pins/{thing}` | Viewer | Pins a thing to your menu, after your other pins; at most 10 |
| `DELETE /api/v1/account/pins/{thing}` | Viewer | Unpins a thing from your menu |
| `GET /api/v1/account/notifications` | Viewer | Whether and about what you get email of alerts |
| `PUT /api/v1/account/notifications` | Viewer | Keeps whether and about what you get email of alerts |
| `GET /api/v1/account/follows` | Viewer | The things you follow |
| `PUT /api/v1/account/follows/{kind}/{environment}/{name}` | Viewer | Follows a thing you can see |
| `DELETE /api/v1/account/follows/{kind}/{environment}/{name}` | Viewer | Stops following a thing |
| `GET /api/v1/about` | Viewer | The running version and the build of the app it serves (ADR 0030) |
| `GET /api/v1/about/releases` | Viewer | The release notes, newest first |
| `GET /api/v1/views` | Viewer | Your saved views of a screen, and those others shared |
| `POST /api/v1/views` | Viewer | Saves a view of yours |
| `PUT /api/v1/views/{id}` | Viewer | Changes one of your views |
| `DELETE /api/v1/views/{id}` | Viewer | Deletes one of your views |
| `GET /api/v1/logs` | Viewer | Searches log records |
| `GET /api/v1/logs/summary` | Viewer | Counts records over time, per level, and per service |
| `GET /api/v1/logs/windows` | Viewer | A rule's preview: the last day of a query in windows, and where the rule would have fired |
| `GET /api/v1/logs/parse` | Viewer | The terms of a log query and their places in the text |
| `GET /api/v1/logs/count` | Viewer | How many records match, the total of the histogram, for Explore's Logs tab |
| `GET /api/v1/logs/groups` | Viewer | The lines a query finds, counted by the fields after its `|`, with a chart |
| `GET /api/v1/logs/line` | Viewer | What an opened line's error means, the deadlock it lost, and how often lines like it came |
| `GET /api/v1/explore/parse` | Viewer | Explore's query: its terms, and for each signal the terms it cannot use and why |
| `GET /api/v1/logs/export` | Viewer | Every matching record as an NDJSON or CSV file |
| `GET /api/v1/logs/stream` | Viewer | New log records as they are written, as server-sent events |
| `GET /api/v1/logs/suggestions` | Viewer | Property names, or one property's recent values, for the query bar |
| `GET /api/v1/code` | Viewer | The lines around a stack frame, read from the service's repository |
| `GET /api/v1/code-sources` | Viewer | The repositories behind services' stack traces, without tokens |
| `POST /api/v1/code-sources` | Admin | Adds a code source |
| `PUT /api/v1/code-sources/{id}` | Admin | Changes a code source; a token left out stays |
| `DELETE /api/v1/code-sources/{id}` | Admin | Removes a code source |
| `GET /api/v1/log-properties` | Viewer | The indexed properties, pinned and chosen by Veyra, each with why, the days indexed, the room taken, and recent use; `candidates` next in line; `forbidden`; `budget`; `most` (10) |
| `POST /api/v1/log-properties` | Admin | Pins a property: `{"name": "Elapsed", "kind": "Number"}`; one chosen by Veyra becomes pinned; `409` when pinned already or 10 are |
| `DELETE /api/v1/log-properties?name=` | Admin | Unpins a property; its indexes are dropped, and Veyra builds them again only once queries ask for it |
| `POST /api/v1/log-properties/forbidden` | Admin | Forbids a property: `{"name": "user.email"}`; its indexes are dropped and never built again; `409` when forbidden already |
| `DELETE /api/v1/log-properties/forbidden?name=` | Admin | Allows a forbidden property again |
| `GET /api/v1/log-keeping` | Admin | The drop rules (`id`, `query`, `enabled`, `droppedLastHour`) and the keep rules (`id`, `query`, `days`), in order; `droppedBelowLevelLastHour`; `retentionDays`; `dailyBytes`; the limits (50 drop rules, 20 keep rules, 15 to 400 days) |
| `PUT /api/v1/log-keeping/drop` | Admin | Replaces the drop rules, in order: `[{"id": null, "query": "service:health-check", "enabled": true}]`; a rule without an id is new; `400` with what is wrong when a rule does not parse or there are more than 50 |
| `PUT /api/v1/log-keeping/keep` | Admin | Replaces the keep rules, in order: `[{"id": null, "query": "level>=error", "days": 90}]`; `400` when a rule does not parse, keeps lines outside 15 to 400 days, or there are more than 20 |
| `GET /api/v1/live` | Viewer | Events per second and a refresh tick, as server-sent events |
| `GET /api/v1/search` | Viewer | Services, hosts, databases, operations, and log records that match a text |
| `GET /api/v1/traces` | Viewer | Lists traces by their root spans, newest or worst first, a page at a time |
| `GET /api/v1/traces/durations` | Viewer | The durations of the newest traces, for the list's chart |
| `GET /api/v1/traces/services` | Viewer | The services that received requests in the window, with p95 and failures |
| `GET /api/v1/traces/routes` | Viewer | What one service's newest requests called, route by route, with N+1s |
| `GET /api/v1/traces/requests` | Viewer | One route's requests, slowest or newest first, with what each waited on (ADR 0058) |
| `GET /api/v1/traces/requests/points` | Viewer | One route's requests as dots: every failed and slow one, a sample of the rest |
| `GET /api/v1/traces/requests/time` | Viewer | Where one route's time goes per request, against the period before |
| `GET /api/v1/topology` | Viewer | Who calls whom in a window, with health; with `focus`, a block's or host's hops and blast radius |
| `GET /api/v1/city` | Viewer | The same model as the topology, laid out as a city: districts, lots, streets (ADR 0052) |
| `GET /api/v1/topology/flow` | Viewer | One line of the map: its calls per step, the day before, failed and slowest calls (ADR 0069) |
| `GET /api/v1/topology/catalog` | Viewer | The dependency map's settings: systems, hidden blocks, same as; and what was drawn before |
| `PUT /api/v1/topology/catalog` | Admin | Replaces the dependency map's settings at once, from the version it read |
| `GET /api/v1/topology/maps` | Topology maps view | The topology maps by name (ADR 0078); the first read makes the catalog into the first map |
| `POST /api/v1/topology/maps` | Topology maps edit | Makes an empty topology map with a name |
| `GET /api/v1/topology/maps/{id}` | Topology maps view | A topology map with its linked blocks' health, its lines' calls, suggestions, and blocks to link |
| `PUT /api/v1/topology/maps/{id}` | Topology maps edit | Saves a topology map whole, from the version it read |
| `POST /api/v1/topology/maps/{id}/add` | Topology maps edit | Adds blocks and lines of the dependency map to a topology map, linked |
| `DELETE /api/v1/topology/maps/{id}` | Topology maps edit | Deletes a topology map |
| `GET /api/v1/data-flow` | Viewer | How telemetry moves through Veyra now: senders, queues, stores, readers, work |
| `GET /api/v1/advice` | Viewer | Advice from alerts, N+1, SQL Server findings, and tuning, overall or for a thing |
| `GET /api/v1/findings/n-plus-one` | Viewer | One service's stored N+1 findings: since when, still found, gone, or back |
| `GET /api/v1/traces/summary` | Viewer | The figures of the window: traces, failed, slow, median, p95, services, period before |
| `GET /api/v1/traces/count` | Viewer | How many traces match, for Explore's Traces tab |
| `GET /api/v1/traces/{traceId}` | Viewer | One trace with the spans that have arrived and the figures of all of them |
| `GET /api/v1/traces/{traceId}/spans/{spanId}/runs` | Viewer | One page of the runs a folded row of the trace stands for |
| `GET /api/v1/metrics/overview` | Viewer | Every host, service, database server, and container that sent metrics, and metric storage use |
| `GET /api/v1/metrics/hosts/{host}` | Viewer | One host: CPU, memory, disks, network, disk I/O, load, containers, programs |
| `GET /api/v1/metrics/services/{service}` | Viewer | One service: latency, requests, routes, CPU, memory, runtime |
| `GET /api/v1/metrics/services/{service}/web-vitals` | Viewer | A browser app's Web Vitals at the 75th percentile, for the app and its 50 busiest pages (ADR 0042) |
| `GET /api/v1/metrics/services/{service}/latency-map` | Viewer | A service's or route's requests per step and duration bucket, for the latency heat map |
| `GET /api/v1/metrics/services/{service}/routes` | Viewer | Every route of a service with its figures and sparkline, sorted on the server |
| `GET /api/v1/metrics/services/{service}/route` | Viewer | One route's figures and charts, against the period before |
| `GET /api/v1/metrics/databases/{engine}/{server}/waits` | Viewer | A SQL Server's waits per step by wait type or category, for the waits heat map |
| `GET /api/v1/metrics/databases/{engine}/{server}/waits/statements` | Viewer | The statements that waited in a pick of the waits heat map |
| `GET /api/v1/metrics/names` | Viewer | Metric names seen in the range, for the metric browser |
| `GET /api/v1/metrics/chart` | Viewer | One metric as lines, optionally split by an attribute |
| `GET /api/v1/resources/services` | Viewer | Every known service, worst first, a page at a time, with the header strip |
| `GET /api/v1/resources/hosts` | Viewer | Every known host and container, worst first, a page at a time, with the header strip |
| `GET /api/v1/resources/databases` | Viewer | Every known database server, worst first, a page at a time, with the header strip |
| `GET /api/v1/things` | Viewer | Every thing you see, every kind together, worst first, a page at a time (ADR 0058) |
| `GET /api/v1/things/{kind}/summary` | Area of the kind | A thing's row and strip of areas, from its open alerts (ADR 0058) |
| `GET /api/v1/things/counts` | Viewer | How many things of each kind you see, for the menu |
| `GET /api/v1/things/states` | Viewer | The health of up to 20 things, for the dots of your pins |
| `GET /api/v1/overview` | Viewer | The Console Overview in one read: figures, activity, ingestion, jobs, collectors, lists |
| `GET /api/v1/overview/headline` | Viewer | The Overview's opening: the verdict, ring, problem cards, changes, and Coming up |
| `GET /api/v1/overview/layout` | Viewer | Your Overview board: your own, the default, or Veyra's, and the tiles it may hold |
| `PUT /api/v1/overview/layout` | Viewer | Saves your own Overview board |
| `DELETE /api/v1/overview/layout` | Viewer | Drops your own board, so you see the default again |
| `PUT /api/v1/overview/layout/default` | Admin | Sets the default board for everyone without their own |
| `DELETE /api/v1/overview/layout/default` | Admin | Drops the default, so everyone without their own sees Veyra's |
| `GET /api/v1/jobs` | Viewer | Every job from traces and SQL Server Agent, failing first, with its last run and run strip |
| `GET /api/v1/jobs/{id}` | Viewer | One job: its figures, durations, and runs of the window with steps, records, and retries |
| `GET /api/v1/uptime/checks` | Uptime view | The uptime checks, down first, with their uptime over the window (ADR 0049); `watches=service:name` or `host:name` keeps those that watch it (ADR 0051) |
| `GET /api/v1/uptime/checks/{id}` | Uptime view | One check with its uptime and response time over the window |
| `GET /api/v1/uptime/checks/{id}/outages` | Uptime view, Advanced | A check's outages in the window, newest first |
| `GET /api/v1/uptime/checks/{id}/results` | Uptime view, Advanced | A check's runs, or a Windows service's events, a page at a time |
| `POST /api/v1/uptime/checks` | Uptime edit | Adds a check; audited |
| `PUT /api/v1/uptime/checks/{id}` | Uptime edit | Changes, pauses, or resumes a check; audited |
| `DELETE /api/v1/uptime/checks/{id}` | Uptime edit | Deletes a check with its history; audited |
| `GET /api/v1/home` | Viewer | The home snapshot: weather, alerts, services, key metrics, hours, outlook |
| `GET /api/v1/home/environments` | Viewer | The environment switcher's list for what its find box holds |
| `GET /api/v1/alerts` | Viewer | The alerts of the last days, newest first, a page at a time, with filters |
| `GET /api/v1/alerts/summary` | Viewer | The counts of the last days: open, total, per rule, per day; the rules' thresholds |
| `GET /api/v1/alerts/areas` | Viewer | How each area of a database server is from its open alerts, the worst first |
| `GET /api/v1/alerts/ignores` | Viewer | The ignores that hold, of one rule or one target |
| `POST /api/v1/alerts/ignores` | Editor | Ignores a rule on one line or one target, for a while or until undone |
| `DELETE /api/v1/alerts/ignores/{id}` | Editor | Undoes an ignore |
| `GET /api/v1/alerts/log-rules` | Viewer | The rules on log queries the person's teams see, with the most Veyra keeps |
| `GET /api/v1/alerts/log-rules/{id}` | Viewer | One rule on a log query |
| `POST /api/v1/alerts/log-rules` | Editor | Adds a rule on a log query; audited |
| `PUT /api/v1/alerts/log-rules/{id}` | Editor | Changes a rule on a log query; audited |
| `DELETE /api/v1/alerts/log-rules/{id}` | Editor | Deletes a rule on a log query; its open alert resolves; audited |
| `GET /api/v1/alerts/{id}` | Viewer | One alert: timeline with notifications and the measure of its rule |
| `GET /api/v1/alerts/{id}/context` | Viewer | What surrounds an alert: its block and related blocks, and their logs |
| `GET /api/v1/incidents` | Viewer | The incidents of the last days, open and acknowledged first, then newest |
| `GET /api/v1/issues` | Viewer | The issues seen in a window, the most errors first |
| `GET /api/v1/audit` | Audit readers | The audit trail of a window, filtered, newest first; every read is recorded |
| `GET /api/v1/audit/{sequence}` | Audit readers | One audit record whole, with its attributes and hashes |
| `GET /api/v1/audit/export` | Audit readers | The audit records of a filter as CSV, at most 100,000 |
| `GET /api/v1/audit/check` | Audit readers | The latest check of the hash chain |
| `POST /api/v1/audit/check` | Admin | Checks the whole hash chain now |
| `GET /api/v1/issues/{id}` | Viewer | An issue with its routes and the log query of its errors |
| `POST /api/v1/issues/{id}/resolve` | Editor | Resolves an issue; it reopens as a regression when seen again |
| `POST /api/v1/issues/{id}/ignore` | Editor | Ignores an issue; its errors go on being counted |
| `POST /api/v1/issues/{id}/reopen` | Editor | Reopens a resolved or ignored issue |
| `GET /api/v1/incidents/{id}` | Viewer | One incident: its alerts, figures, timeline, and runbooks |
| `GET /api/v1/incidents/{id}/context` | Viewer | What surrounds an incident: failed path, exception, signals, charts, logs, components |
| `GET /api/v1/incidents/{id}/summary` | Viewer | An incident's row and strip: its state, and its things with the likely cause first |
| `POST /api/v1/incidents/{id}/acknowledge` | Editor | Records that you are on the incident |
| `DELETE /api/v1/incidents/{id}/acknowledge` | Editor | Takes the acknowledgement back |
| `GET /api/v1/users` | Users view | Lists the users a search and a chip keep, with the screen's counts |
| `GET /api/v1/users/{id}` | Users view | One user: sign-ins, sessions, and the history of the account |
| `GET /api/v1/users/{id}/access` | Users view | A person's effective access, and which team gives each part (ADR 0047) |
| `PUT /api/v1/users/{id}/teams` | Admin | Puts a person in exactly these teams |
| `GET /api/v1/teams` | Users view | Every team with its members, Everyone first |
| `POST /api/v1/teams` | Admin | Makes a team; `400` with the reason when it breaks a rule |
| `PUT /api/v1/teams/{id}` | Admin | Changes what a team sees or may open; its members stay |
| `DELETE /api/v1/teams/{id}` | Admin | Deletes a team; Everyone (today's access) answers `400` |
| `POST /api/v1/session/view-as/{id}` | Admin | Starts a read-only View as preview of a person |
| `DELETE /api/v1/session/view-as` | Signed in | Ends the preview |
| `POST /api/v1/users` | Admin | Creates a local user, in the `teams` given; in none they see nothing |
| `PATCH /api/v1/users/{id}` | Admin | Changes a user's role, disabled flag, or auditor flag |
| `POST /api/v1/users/{id}/password` | Admin | Sets a new password; lifts a lock and ends every session |
| `DELETE /api/v1/users/{id}/second-factor` | Admin | Removes a second factor, for a lost phone; ends every session |
| `GET /api/v1/settings` | Admin | Every setting with its value, default, and who saved it |
| `GET /api/v1/settings/listing` | Admin | Which settings and sections the screen lists for a search, section, view, or rule |
| `POST /api/v1/settings/review` | Admin | Checks changes and says what they will do; saves nothing |
| `PUT /api/v1/settings` | Admin | Saves changes, all or nothing, from a known version |
| `GET /api/v1/settings/history` | Admin | Changes, newest first |
| `POST /api/v1/settings/history/{id}/revert` | Admin | Sets a setting back to its value before a change |
| `GET /api/v1/settings/export` | Admin | Saved values as a JSON file, without secrets |
| `POST /api/v1/settings/import` | Admin | Reviews what a settings file would change |
| `POST /api/v1/settings/clear-telemetry` | Admin | Deletes all telemetry, once the site's host name is typed |
| `DELETE /api/v1/users/{id}/sessions` | Admin | Signs a user out everywhere |
| `DELETE /api/v1/users/{id}/sessions/{sessionId}` | Admin | Ends one session |
| `GET /api/v1/users/second-factor-policy` | Admin | Who must use a second factor |
| `PUT /api/v1/users/second-factor-policy` | Admin | Sets it: `Nobody`, `Admins`, or `Everyone` |
| `GET /api/v1/ingestion-keys` | Admin | Lists ingestion keys, without secrets |
| `POST /api/v1/ingestion-keys` | Admin | Creates a key; the response holds the secret once |
| `DELETE /api/v1/ingestion-keys/{id}` | Admin | Revokes a key |
| `DELETE /api/v1/ingestion-keys/{id}/permanently` | Admin | Deletes a revoked or expired key for good, so it leaves the list; `409` while the key still works (revoke it first), `404` for an unknown key |
| `PUT /api/v1/ingestion-keys/{id}/minimum-level` | Admin | Sets the lowest log level the key keeps: `{"level": "Warning"}`, or `null` for all; lower lines are dropped as they arrive, lines without a level kept; `404` for an unknown or revoked key |
| `GET /api/v1/front-ends` | Metrics view | The front ends the person's teams see, where each runs, its last hour, and when and from which site it was last taken and refused (ADR 0087) |
| `GET /api/v1/browser-apps` | Admin | Browser apps with their sites, limits, and last hour, without keys (ADR 0038) |
| `POST /api/v1/browser-apps` | Admin | Adds a browser app; the response holds its send key once |
| `PUT /api/v1/browser-apps/{id}` | Admin | Changes a browser app; its key stays |
| `POST /api/v1/browser-apps/{id}/key` | Admin | Gives a browser app a new send key, shown once; the old one stops at once |
| `DELETE /api/v1/browser-apps/{id}` | Admin | Removes a browser app; its key stops at once |
| `GET /api/v1/notification-channels` | Admin | The email server and every channel with 14 days of activity |
| `POST /api/v1/notification-channels` | Admin | Adds a channel |
| `PUT /api/v1/notification-channels/{id}` | Admin | Changes a channel; a webhook without `webhookUrl` keeps its URL |
| `DELETE /api/v1/notification-channels/{id}` | Admin | Deletes a channel and its delivery history |
| `POST /api/v1/notification-channels/{id}/test` | Admin | Sends a test message to a stored channel |
| `POST /api/v1/notification-channels/test` | Admin | Sends a test message to a channel as entered, before saving |
| `GET /api/v1/digest/preview` | Admin | The weekly digest of the last seven days as it would go out now |
| `GET /api/v1/agents` | Admin | Veyra's agents, the built-in one first, each with its state |
| `GET /api/v1/agents/summary` | Admin | How many servers and agents there are, those that need a look, and those online |
| `POST /api/v1/agents` | Admin | Adds an agent for another network; the answer holds its one-time code, once |
| `POST /api/v1/agents/{id}/code` | Admin | A new one-time code for an agent in another network |
| `PUT /api/v1/agents/{id}/host` | Admin | Sets what an installed agent reads of its own host |
| `DELETE /api/v1/agents/{id}` | Admin | Removes an agent in another network and revokes its key |
| `GET /api/v1/sql-servers` | Admin | The SQL Servers agents read, each with its state in words |
| `POST /api/v1/sql-servers` | Admin | Adds a SQL Server; its agent reads it within 30 seconds |
| `PUT /api/v1/sql-servers/{id}` | Admin | Changes a SQL Server; without `password` the stored one stays |
| `DELETE /api/v1/sql-servers/{id}` | Admin | Removes a SQL Server; the data it sent stays until retention |
| `GET /api/v1/integrations` | Admin | Every monitored SQL Server as an integration, with its template version and modules |
| `GET /api/v1/integrations/modules/sqlserver` | Admin | The SQL Server template's modules, their defaults, and their interval choices |
| `GET /api/v1/integrations/sqlserver/{id}` | Admin | An integration's package page: version, Collector, validation, modules, checks, next steps |
| `POST /api/v1/integrations/sqlserver/{id}/version` | Admin | Moves an integration to the current (Update) or previous (Roll back) template version |
| `POST /api/v1/integrations/probes` | Admin | Starts a connection probe through an agent: Test connection or Validate now |
| `GET /api/v1/integrations/probes/{id}` | Admin | A probe: pending, its result, or why it failed |
| `GET /api/v1/postgres-servers` | Admin | The PostgreSQL servers agents read, each with its state in words |
| `POST /api/v1/postgres-servers` | Admin | Adds a PostgreSQL server; its agent reads it within 30 seconds |
| `PUT /api/v1/postgres-servers/{id}` | Admin | Changes a PostgreSQL server; without `password` the stored one stays |
| `DELETE /api/v1/postgres-servers/{id}` | Admin | Removes a PostgreSQL server; the data it sent stays until retention |

## The version: `GET /api/v1/about` and `/about/releases`

`GET /api/v1/about` answers `{ "version": "0.4.1", "build": "3f9a1c0b2d4e" }`. `build` changes whenever the served
app changes: an open page compares it with the one it loaded and offers to reload (ADR 0030). Without a built app it is
the version.

`GET /api/v1/about/releases` answers the notes of `CHANGELOG.md`, newest first; the first is the running version:

```json
[
  {
    "version": "0.4.1",
    "date": "2026-11-27",
    "summary": "The Console look and its Overview, incidents, job runs, the SQL Server wizard, and release notes.",
    "sections": [{ "title": "Added", "items": ["Tiles open their details: every figure, chart, and row ..."] }]
  }
]
```

`date` and `summary` are `null` when the changelog gives none.

## Searching logs: `GET /api/v1/logs`

| Parameter | Default | Meaning |
| --- | --- | --- |
| `from`, `to` | the last hour | The time window, at most 31 days |
| `severity` | all | The lowest severity, for example `Warning` |
| `service` | all | Only these services; repeat for several |
| `text` | none | Words that must all appear in the message, ignoring case |
| `traceId` | none | Only records of this trace |
| `spanId` | none | Only records of this span, as a trace's chosen span asks (VEY-67) |
| `environment` | all | Only these environments; repeat for several |
| `attribute` | none | `key:value`, for example `http.route:/pay`; repeat to require several |
| `host` | all | Only these hosts, by `host.name`; repeat for several (ADR 0024) |
| `level` | all | Only exactly these levels, for example `Warning`; repeat for several. Beside `severity` (ADR 0024) |
| `q` | none | A query of the log bar, at most 2,000 characters (see [the query language](#the-query-language)) |
| `simple` | `false` | `true` for the Simple view: leaves out the Veyra agent's own lines (`otelcol-contrib`) unless `service` or `q` names it (ADR 0032). The counts, the export, and the live stream take it too |
| `limit` | 100 | Page size, 1 to `Veyra:Query:MaxPageSize` (1,000) |
| `cursor` | none | `nextCursor` from the previous page |
| `order` | `newest` | `newest` first, or `oldest` first, as a trace lists its records (VEY-68); not with words |

The answer is `{"items": [...], "nextCursor": "..."}`, in the order asked. `nextCursor` is `null` on the last page.
The order is part of the read, so `order=oldest` starts at the oldest record of the window however many newer ones
there are. `400` when `order` is neither, or is `oldest` with words in `text` or `q`.

Each record has `id`, `timestamp`, `observedTimestamp`, `severity`, `severityText`, `body`, `serviceName`,
`environment`, `hostName` (the resource's `host.name`, or `null`), `traceId`, `spanId`, `attributes`,
`resourceAttributes`, `eventType`, and `template`. `eventType` is the hash of the line's message template in 16
lower-case hex digits, as `type:` takes it, and `template` its text (ADR 0060 section 6); both are `null` for a line
without one, and `template` is `null` when the person's teams hide log messages (ADR 0047). The template is not
among the `attributes`.

### The query language

`q` is parsed on the server (ADR 0024) into the filters above, and ANDed with any of them given as their own
parameters. It is the same for `GET /api/v1/logs`, `/logs/summary`, `/logs/count`, `/logs/export`, and
`/logs/stream`. Traces read it too, for the terms they can use: see `GET /api/v1/traces` and
`GET /api/v1/explore/parse`.

- **Terms.** Terms are joined by `AND`, or by a space, which means the same, and by `OR` (ADR 0060). `AND` binds
  closer than `OR`, so `a b OR c` is `(a AND b) OR c`. Brackets group: `service:orders (timeout OR deadlock)`.
  `NOT term`, or `-term`, leaves out what the term matches; a record without the field passes the `NOT`. `AND`,
  `OR`, and `NOT` are upper case; in lower case they are words. At most 2,000 characters, 64 terms, and 8 levels of
  brackets.
- **Words.** A bare word, or a "quoted phrase", is matched against the message, ignoring case; a record needs every
  one. A phrase with a space in it must appear as written; its words also count as words, so the word index finds it.
- **Fields.** `field:value`, or `level>=value`. Field names are any case. A value with spaces is quoted:
  `service:"Orders API"`. Inside quotes, `\"` is a quote and `\\` a backslash. A bare value runs to the next space
  and may hold colons, as `url:http://shop:8080/cart` does.

| Term | Meaning | Same as |
| --- | --- | --- |
| `service:` | the service; repeated, any of them | `service` |
| `env:`, `environment:` | the environment; repeated, any of them | `environment` |
| `host:` | the host; repeated, any of them | `host` |
| `level:` | exactly this level; repeated, any of them | `level` |
| `level>=` | this level or worse | `severity` |
| `trace:` | the trace ID | `traceId` |
| `span:` | the span ID | `spanId` |
| `stack:` | the record's stack trace holds this phrase, ignoring case (ADR 0034); repeated, all of them | |
| `type:` | the record's event type, 16 hex digits; no wildcards (ADR 0060 section 6) | |
| any other `key:value` | a record attribute with exactly this value | `attribute` |

Levels are `trace`, `debug`, `info` or `information`, `warn` or `warning`, `err` or `error`, `fatal` or `critical`,
and `unspecified`, in any case.

**Operators** (ADR 0060). `=` means `:`.

| Written | Meaning | On |
| --- | --- | --- |
| `field!=value` | not this value; a record without the field passes | every field but words |
| `field>v`, `>=`, `<`, `<=` | compared: a level by how bad it is; a number as a number; other text by its characters | `level` and attributes |
| `field:pay*` | a wildcard: `*` is any run of characters, as many as wanted; a quoted `*` is a star | `service`, `env`, `host`, attributes, and words |
| `field in [a, b]` | any of the values | every field but words and `stack` |
| `has:key` | the record has the attribute, whatever its value | attributes |

A number is digits with an optional sign, point, and exponent of at most two digits, such as `2000`, `-1.5`, or
`1e3`; at most 32 characters. An attribute whose value is not a number never passes a comparison with one. A
wildcard word matches any one word of the message: `time*` finds `timeout`. Wildcards are not taken on `trace`,
`span`, and `stack`.

**Fast or refused.** Words, fields, attribute values, `in`, and `has:` are found through indexes or the counts. `NOT`,
`!=`, wildcards, and comparisons on attributes are tested on each record the other terms found. Before a query runs,
the server bounds how many records those are, exactly from the counts where it can and otherwise from PostgreSQL's
estimate. A query over `Veyra:Query:MaxCheckedRecords` (150,000 by default; Settings, Advanced, Log queries) is
answered `422` with hints instead of running slowly:

```json
{
  "title": "This query would check 1,440,000 records one by one; the most is 150,000.",
  "status": 422,
  "hints": [
    "Narrow the range to the last 2 hours.",
    "Add a service, such as service:orders.",
    "Ask an Admin to index the property Elapsed on Settings → Logs."
  ],
  "checkedRecords": 1440000,
  "limit": 150000,
  "rangeSeconds": 7200
}
```

`rangeSeconds` is the longest range, ending where the query's ends, that would fit, or `null`. A query with `OR`,
`NOT`, or the operators above also stops after 2 seconds, answered `422`; that only happens when the estimate was
wrong, and the server logs it.

**Indexed properties.** Veyra indexes the log attributes that queries compare or match by a prefix, up to the budget
`Storage:IndexedLogProperties` (5 by default, at most 10), each as text or as a number (ADR 0063). It chooses once an
hour from the queries people ran: a property qualifies when queries asked for it on 2 of the last 7 days, or 3 were
refused in one day. An Admin may pin a property, which counts first, or forbid one on Settings → Logs
(`/api/v1/log-properties`). Each day of logs then gets an index on the property and the time, built in the background
newest day first. On a range whose every day has the index, a text property serves equality, `in`, prefixes such as
`Tenant:ac*`, and comparisons with text, and a number property serves comparisons with a number, such as
`Elapsed>2000`; such terms are then found through the index and not tested record by record. A wildcard that starts
with `*`, `!=`, and `NOT` are still tested on each record. A refused query's hint says where each of its properties
stands: being indexed, indexed as the other kind, next in line, forbidden, or when Veyra would index it.

**ANDed with the parameters.** A field given both ways keeps only the values both allow: `service=orders` with
`q=service:payments` matches nothing, `level>=` and `severity` keep the worse of the two, and words are added to
`text`. Two different traces, spans, or values of one attribute match nothing.

**The time.** The query never holds the time: the window is `from` and `to`, the shell's range (ADR 0022). A `time:`
term is an error that says so.

**Errors.** A query that does not parse is answered `400` with a problem that says where and what was expected, so
the bar can underline it. `position` is a UTF-16 offset from 0, as JavaScript counts:

```json
{
  "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1",
  "title": "Expected a value after service:.",
  "status": 400,
  "position": 8,
  "expected": "a value"
}
```

**Stack traces.** `stack:"SettingsController.cs:line 161"` matches the records whose `exception.stacktrace`
holds the phrase. An opened log line writes the file's name and line as the trace does, so the same frame is found
whatever folder the build ran in. Like words and attributes, it counts raw records.

## The terms of a query: `GET /api/v1/logs/parse`

Takes `q` and answers its terms, in the order written, so the Console's chips show and edit the text without
interpreting it (ADR 0024):

```json
{
  "terms": [
    { "field": "service", "op": ":", "value": "Orders API", "start": 0, "end": 20, "key": null },
    { "field": "level", "op": ">=", "value": "warn", "start": 25, "end": 36, "key": null },
    { "field": "attribute", "op": ":", "value": "/pay", "start": 37, "end": 52, "key": "http.route" },
    { "field": "text", "op": null, "value": "timed out", "start": 53, "end": 64, "key": null }
  ]
}
```

That is `service:"Orders API" AND level>=warn http.route:/pay "timed out"`.

- `field` is `text` for a word or phrase, else `service`, `environment`, `host`, `level`, `trace`, `span`, or
  `attribute`. `env:` answers `environment`.
- `op` is `:`, `!=`, `>`, `>=`, `<`, `<=`, `in`, or `has`; `null` for a word or phrase. `key` is the attribute's
  key, `null` for other terms.
- `value` is without its quotes and escapes. `start` and `end` are UTF-16 offsets in `q`, `end` exclusive, so
  `q.slice(start, end)` is the term as written, quotes included. `AND`, `OR`, `NOT`, and brackets are not terms.
- `values` holds the values of an `in [...]` list; `wildcard` is `true` when the value has a `*` that matches;
  `negated` is `true` under a `NOT` or `-`; `alternative` is `true` inside an `OR`.
- `tree` is the query's shape (ADR 0060): nodes of `kind` `and`, `or`, `not`, or `term`, each with `start` and
  `end`; `operands` for the first three, and `term`, the index of the term in `terms`, for a term. `plain` is `true`
  when every term is joined by `AND` without the operators above, as traces and metrics need.
- `stage` is what the query counts after a `|` (ADR 0060 section 1), `null` without one: `groupBy`, the fields
  counted by, each with `field` (as a term's), `name` as written, `start`, and `end`; `measure`, `null` or a `kind`
  (`count`, `avg`, `min`, `max`, `p50`, `p90`, `p95`, `p99`) of a `field`, with its place; and the stage's own
  `start`, at its `|`, and `end`. `service:orders | count by Tenant, p95 of Elapsed` has one field and a measure.
  A search reads the terms; `GET /api/v1/logs/groups` reads the stage.
- An empty `q` has no terms. One that does not parse is `400`, as above.

## Suggestions for the query: `GET /api/v1/logs/suggestions`

What the query bar may complete (ADR 0060): without `property`, the names of the properties the records carried, most
records first; with `property`, that property's recent values, the most recently seen first. `prefix` keeps those that
start with it, ignoring case; `from`, `to`, `service`, and `environment` are those of `GET /api/v1/logs`. At most 20
are answered, from the property catalog, never from the records, so it answers within 30 ms. It reads the newest 24
hours of the range, kept to the person's environments and blocks (ADR 0047), and leaves out a property their teams
hide, with its values.

```json
{ "items": [{ "text": "Tenant", "records": 48210 }, { "text": "TraceLevel", "records": 112 }] }
```

A value has `"records": null`: only names are counted.

## An opened line: `GET /api/v1/logs/line`

Takes the line's `at` (its timestamp, as a page gave it) and `id`, and answers what Veyra knows about it beyond what
it carries (ADR 0062). A line the person may not see is `404`. Each part is `null` when Veyra could not read it, and
both are `null` for a person whose teams hide message bodies:

```json
{
  "diagnosis": {
    "id": "sqlserver-deadlock-victim",
    "headline": "SQL Server chose this request as a deadlock victim.",
    "meaning": "Session 55 and another session each held a lock the other needed. …",
    "fix": ["Retry the transaction when it fails with error 1205; …", "…"],
    "session": 55,
    "deadlock": { "engine": "microsoft.sql_server", "server": "VPOWER-SQL", "deadlock": { "key": "…", "…": "…" } }
  },
  "history": {
    "query": "service:vpower2-api env:production \"Controlling board data failed (Uid:\"",
    "hours": [{ "at": "2026-12-05T16:00:00+00:00", "count": 0 }],
    "days": [{ "at": "2026-11-23T00:00:00+00:00", "count": 0 }],
    "firstSeen": "2026-12-04T09:12:31.204+00:00",
    "firstVersion": "2.3.1",
    "version": "2.3.1"
  }
}
```

- `diagnosis` comes from Veyra's catalogue of known errors, matched on `exception.type`, `exception.message`, and the
  message, in English and German. `deadlock` is the deadlock whose victim was `session`, on a SQL Server of the line's
  environment within ten seconds of it, shaped as the Blocking area's; `null` without the Databases area or that
  server. Its statements are masked for a person whose teams hide SQL text.
- `history` counts the service's lines holding the message's fixed parts (`query`): `hours` are the 24 up to the
  line's own, `days` the last 14, oldest first. `firstSeen` is the first of them in those days, `firstVersion` its
  `service.version`, and `version` the line's. It is `null` when the message has no fixed part.

## Explore's query: `GET /api/v1/explore/parse`

Explore (ADR 0058) has one query for logs, traces, and metrics. This parses `q` once and says, for each signal,
whether it can use every term, and which it cannot, with the reason and the term's place, so a tab is greyed with
its reason instead of quietly reading without the term:

```json
{
  "terms": [
    { "field": "service", "op": ":", "value": "orders", "start": 0, "end": 14, "key": null },
    { "field": "level", "op": ">=", "value": "warn", "start": 15, "end": 26, "key": null }
  ],
  "signals": {
    "logs": { "usable": true, "refusals": [] },
    "traces": { "usable": false, "refusals": [{ "start": 15, "end": 26,
      "reason": "Traces have no level; level: is for log lines. A failed request shows as Failed." }] },
    "metrics": { "usable": true, "refusals": [] }
  }
}
```

| Term | Logs | Traces | Metrics |
| --- | --- | --- | --- |
| `service:`, `env:`, `host:` | yes | yes, the root span's | yes, one of each: a second is refused |
| `level:`, `level>=` | yes | refused | refused |
| `trace:` | yes | yes | refused |
| `span:`, `stack:` | yes | refused | refused |
| `key:value` | yes | yes, on any span of the trace; `http.route` on the root | refused: an attribute is not a metric label |
| words, "phrases" | yes, in the message | yes, in the request's name | refused |

- `terms` and `stage` are what `GET /api/v1/logs/parse` answers. One that does not parse is `400`, as above. A
  stage is for logs: Explore's Logs tab counts by it, and the other tabs read the terms before it.
- The person's teams count too (ADR 0047): words are refused for logs when the teams hide log bodies, and attributes
  and `stack:` when they hide request details, with the reason the list itself gives.
- It takes any signed-in person; reading each signal keeps to its own area, as its list does.

## Counting for Explore's tabs: `GET /api/v1/logs/count` and `/traces/count`

Each takes the same filters as its list, `q` included, and answers how many match in the window, for the number on
Explore's tab:

```json
{ "count": 3200, "more": true, "bound": 20000 }
```

- `/logs/count` is the `total` of `/logs/summary`, from the same counts, so it costs what the histogram does. `more`
  is always `false` and `bound` is `null`.
- `/traces/count` is the `traces` of `/traces/summary`, counted in one read of the root-span indexes, without the
  percentiles and the period before. With `minSpans` or `maxSpans` (ADR 0057), or a `key:value` in `q` that any span
  may carry (ADR 0058), it counts among the newest 20,000 traces of the window: `bound` is then 20,000, and `more` is `true` when the window held more. `count` is then how
  many of those matched, so the tab says "3,200+", and says it counted among the newest 20,000.
- Each keeps to its area: `/logs/count` takes the Logs area, `/traces/count` the Traces area.

## Counting by a property: `GET /api/v1/logs/groups`

Counts the lines a query finds by the fields after its `|` (ADR 0060 section 8), as Seq's `select count(*) group by`.
It takes the filters of `GET /api/v1/logs` without `limit` and `cursor`; `q` must have a stage, else it is `400`
with `position` at the end and `expected` `|`. It answers the 20 largest groups, the rest summed, and a chart of
about 40 buckets:

```json
{
  "source": "counts",
  "bucketSeconds": 3600,
  "stage": { "groupBy": [{ "field": "attribute", "name": "Tenant", "start": 26, "end": 32 }], "measure": null,
             "start": 15, "end": 32 },
  "groups": [{ "values": ["acme"], "records": 600, "measure": null }],
  "rest": { "values": [], "records": 20, "measure": null },
  "buckets": [{ "start": "2026-12-03T08:00:00Z", "records": [300], "rest": 10, "measures": null }],
  "total": 1000,
  "moreValues": false
}
```

- **Where it reads.** Service, environment, level, host, and the properties Veyra indexes (ADR 0063) are counted as
  lines are written, per minute and per hour, so a grouping by them, without words or other property terms, reads
  those counts over any range: `source` is `counts`. Anything else is read from the lines (`records`), over a day
  at most and within `Query.MaxCheckedRecords`; past either it is `422` with `hints`, as a refused search is, and
  the refusal counts towards what Veyra indexes.
- **Groups.** `values` are the group's values in the stage's order; an environment may be `null`. Lines without the
  host or property counted by are not in any group. A host or property keeps at most 1,000 values an hour; lines of
  the others go to the rest, and `moreValues` is `true`.
- **A measure.** With one, `records` is how many of a group's lines carried a number, and `measure` holds `count`,
  `avg`, `min`, `max`, `p50`, `p90`, `p95`, and `p99`; from the counts, the percentiles are within 2.2%.
  Each bucket's `measures` holds the measure's `kind` per group, `null` where a group had no number. Over more than
  a day the buckets are at least an hour wide.
- It keeps to the Logs area and the person's scope (ADR 0047); counting by or measuring what their teams hide is
  `400`, as a term on it is.

## Event types: `GET /api/v1/logs/event-types`

Lists the message templates a query's lines were written from, with their counts and trends (ADR 0060 section 6), for
Explore's Logs tab in Advanced. It needs the Logs area and the Advanced view.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `from`, `to` | the last 24 hours | The window, at most 31 days; read in whole hours |
| `severity`, `service`, `environment`, `level`, `q` | none | As for `GET /api/v1/logs` |
| `sort` | `newest` | `newest`: first seen latest first; `count`: most lines first |
| `limit` | 50 | How many types, 1 to 200 |

```json
{
  "items": [{ "type": "5f1c2a9be03d4471", "template": "Order {OrderId} created", "firstSeen": "2026-12-03T07:12:00Z",
              "lastSeen": "2026-12-03T09:58:00Z", "new": true, "records": 412, "buckets": [0, 12, 400] }],
  "more": false,
  "since": "2026-09-14T11:00:00Z",
  "bucketSeconds": 3600,
  "bucketStarts": ["2026-12-03T07:00:00Z", "2026-12-03T08:00:00Z", "2026-12-03T09:00:00Z"]
}
```

- **Where it reads.** Types are counted per hour as lines are written, so the list reads those counts over any range
  and never the lines. A query is counted by service, environment, and level only: words or property terms are
  `400`, as is a window past 31 days or a `sort` or `limit` out of range.
- **New** is `true` when the type was first seen inside the window, from the stored first-seen time. `since` is when
  Veyra stored its first type, since lines stored before have none; `null` before then.
- **Buckets.** One count per bucket of `bucketSeconds`, at least an hour, about 24 over the window.
- A type keeps at most 1,000 values an hour with the other counts, as `/logs/groups` says. `template` is `null` when
  the person's teams hide log messages (ADR 0047).

## Counting logs: `GET /api/v1/logs/summary`

Takes the same filters as `GET /api/v1/logs`, without `limit` and `cursor`, and answers with the counts behind the
Log Explorer's histogram, its levels, and its service filter:

```json
{
  "bucketSeconds": 120,
  "buckets": [
    {
      "start": "2026-11-09T06:34:00Z", "total": 118, "errors": 2,
      "levels": { "Information": 110, "Warning": 6, "Error": 2 }
    }
  ],
  "services": [{ "name": "payments-gateway", "count": 4812 }],
  "total": 4812,
  "errors": 61,
  "levels": { "Debug": 120, "Information": 4401, "Warning": 230, "Error": 58, "Fatal": 3 }
}
```

- `buckets` covers the whole window, oldest first, with empty buckets included. The width is the first of 30 s,
  1, 2, 5, 10, 15, and 30 min, 1, 2, 6, and 12 h, or 1 day that gives at most 40 buckets.
- Buckets are aligned to the clock, in UTC: the first starts with the window and ends at the first round time, the
  others start on whole multiples of the width. So there can be one bucket more than the window divided by the width.
  Counting reads counts kept per minute and hour (ADR 0015), so it takes the same time for an hour as for 14 days.
- `errors` counts records at `Error` or worse.
- `total` and `errors` add up the whole window on the server (VEY-68), so the screen counts nothing itself.
- `levels` (ADR 0024), in each bucket and for the whole window, counts the records per level, keyed by severity
  name: `Unspecified`, `Trace`, `Debug`, `Information`, `Warning`, `Error`, `Fatal`. A level without records is left
  out, so `{}` is an empty bucket.
- The minute and hour counts keep the severity and the environment, so `severity`, `level`, and `environment` are
  counted from them. Words, phrases, attributes, a trace, a span, or a host count the records of the window
  instead; a host through its own index on host and time.
- `services` lists the 50 busiest services, most first. It ignores the `service` filter, so the UI can show what
  else there is to pick.

## A rule's preview: `GET /api/v1/logs/windows`

How an alert rule on a log query would have fired over the last day (ADR 0060 section 5), for the rule's editor. It
takes `q`, the rule's query; `environment`; `window`, the rule's minutes, 1 to 60 (5 by default); `comparison`,
`above` (the default) or `below`; and `threshold`, the count:

```json
{
  "windowSeconds": 300,
  "from": "2026-12-06T10:01:00Z",
  "to": "2026-12-07T10:01:00Z",
  "windows": [{ "start": "2026-12-06T10:01:00Z", "lines": 3, "passes": false }],
  "lines": 412,
  "passing": 3,
  "firings": 1
}
```

- The day ends with the current minute. `windows` lie end to end, back from there, oldest first, so each is one
  check of the rule; a part window at the start is left out.
- `passes` is whether a window holds more lines than `threshold` (`above`) or fewer (`below`). `passing` counts
  those windows and `firings` the runs of them, each of which would have been one alert.
- It counts as `GET /api/v1/logs/summary` does, with one-minute buckets, through the same planner and budget: a
  query that would test too many lines is refused with `422` and how to ask instead.
- `400` with a problem when `q` is missing or does not parse, or `window`, `comparison`, or `threshold` is wrong.

## Exporting logs: `GET /api/v1/logs/export`

Takes the filters of `GET /api/v1/logs`, without `limit`, `cursor`, and `order`, and `format`: `ndjson` (the default)
or `csv`. It writes every matching record, newest first, as an attachment named like
`veyra-logs-20261126T120000Z.ndjson` (ADR 0024). Any Viewer may export.

- **How it is written.** The records are read page by page with the search's cursor and sent as they are read, so
  the export's memory stays that of one page whatever its size.
- **NDJSON**, `application/x-ndjson`: one record a line, shaped as `GET /api/v1/logs` shapes it.
- **CSV**, `text/csv; charset=utf-8`, RFC 4180 with CRLF line ends: a header row `timestamp`, `observedTimestamp`,
  `severity`, `severityText`, `serviceName`, `environment`, `hostName`, `traceId`, `spanId`, `body`, `attributes`,
  `resourceAttributes`, then one row per record. Times are ISO 8601; attributes are JSON text. A value that starts
  like a spreadsheet formula (`=`, `+`, `-`, `@`, a tab, or a carriage return) gets a leading `'`, so a spreadsheet
  shows it instead of running it.
- **The limit.** An export stops at `Veyra:Query:MaxExportRecords` records (100,000 by default; Settings, Advanced,
  Export). When more records match, the file ends with a line that says so: `{"truncated":true,"limit":100000}` in
  NDJSON, `# truncated at 100000 records` in CSV. A file without that line holds the whole result.
- `400` with a problem when a filter is wrong, `q` does not parse, or `format` is neither; once the file has started,
  a dropped connection simply ends it.

## Live: `GET /api/v1/live` and `GET /api/v1/logs/stream`

Both answer `text/event-stream` (server-sent events, ADR 0022) and run until the browser leaves. They open with the
comment line `: open`, send `: heartbeat` at least every 15 seconds so proxies keep the connection, and are sent
unbuffered with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`. Ingestion hands each batch it
has stored to them; a slow browser never slows ingestion (see [ingestion](../architecture/ingestion.md#live-streams)).

`GET /api/v1/live` takes `environment` (repeat for several; all by default, records without one included) and sends:

```text
event: rate
data: {"logs":12.4,"spans":3.1,"points":210}

event: tick
data: {"at":"2026-11-26T12:00:05+00:00"}
```

- `rate`, at once and then every second: what was written per second over the last ten whole seconds. The rates are
  counted per environment, so for a person whose teams see only some blocks `logs`, `spans`, and `points` are `null`
  (see [Access](#access)).
- `tick`, every 5 seconds: screens fetch again on it.

`GET /api/v1/logs/stream` takes the filters of `GET /api/v1/logs`: `severity`, `service`, `text`, `traceId`,
`spanId`, `environment`, `attribute`, `host`, `level`, and `q`. There is no window, page, or order: only records
written from now on are sent, filtered on the server, in the order written.

```text
event: record
data: {"id":5012,"timestamp":"…","observedTimestamp":"…","severity":"Error","severityText":"ERROR",
       "body":"payment declined","serviceName":"payments","environment":"production","hostName":"web-1",
       "traceId":null,"spanId":null,"attributes":{},"resourceAttributes":{"service.name":"payments"},
       "attributesHidden":false}

event: skipped
data: {"count":37}
```

- `record` is one record as `GET /api/v1/logs` shapes it, on one data line (wrapped above). Its `id` numbers the
  records written on this instance and grows in write order; it is not the storage ID.
- `skipped` says how many matching records were dropped since the last one because the browser fell behind: each
  stream keeps at most 1,000 records waiting and drops the oldest first.
- `text` matches the words of the message as letters and digits, ignoring case, as the word search does for
  ordinary words.

At most `Veyra:Query:LiveListeners` streams (50 by default, both kinds together) are open on one instance; one more
is answered `503` with a problem body until another closes. One person may hold at most 10; one more of theirs is
answered `429`. The setting is on the Settings screen under Advanced and
applies to the next stream that opens. `400` when an `attribute` is not `key:value`, or `q` does not parse.

## Search: `GET /api/v1/search`

| Parameter | Default | Meaning |
| --- | --- | --- |
| `q` | none | The text to find, in any case, at most 200 characters; empty or blank answers every group empty |
| `environment` | all | Only this environment; hosts, containers, and database servers without one are in every one |
| `from`, `to` | the last 24 hours | The window, at most 31 days |

```json
{
  "query": "pay",
  "services": {
    "items": [{ "kind": "service", "name": "Payments.API", "health": "Warning", "detail": "742 ms p95" }],
    "partial": false
  },
  "hosts": {
    "items": [{ "kind": "container", "name": "payments-5c2", "health": "Ok", "detail": "memory 64%" }],
    "partial": false
  },
  "databases": {
    "items": [{
      "kind": "database", "name": "PaymentsDB", "health": "Ok", "detail": "22 GB",
      "engine": "microsoft.sql_server", "server": "SQL-PROD-01"
    }],
    "partial": false
  },
  "traces": {
    "items": [{
      "kind": "operation", "name": "POST /payments", "service": "Payments.API", "count": 18,
      "detail": "18 in 24 h, 2 failed"
    }],
    "partial": false
  },
  "logs": { "count": 4812, "partial": false }
}
```

- **Groups.** Each holds up to 5 items. `kind` is `service`, `host`, `container`, `server` (a database server, named
  by its server), `database`, or `operation` (a root span's name, with its `service` and its traces in the window).
  `engine` and `server` are present for `server` and `database` items only.
- **Where names come from.** Services, hosts, containers, and database servers that sent metrics or logs in the
  window; databases named by their servers' metrics; operations from the root spans of the window.
- **Ranking.** Names that are the text come first, then names that start with it, then names that hold it, each by
  name, ignoring case. `%` and `_` are matched literally.
- **Health** comes from the open alerts (ADR 0007), as on the home: `Ok`, `Warning`, or `Critical`; advice leaves it
  `Ok`, and it is `null` when the group ran out of time before the alerts were read.
- **Detail.** A service's request latency at the 95th percentile over the last five minutes, else its log records in
  the window; a host's fullest disk; a container's memory in use of its limit; a server's databases; a database's
  size; an operation's traces and failures in the window. `null` when there is none.
- **Logs.** `count` is the number of records in the window whose message holds every word of `q`, counted through the
  word index (ADR 0016).
- **Speed.** Every group has 150 ms of its own and runs beside the others. A group that runs out answers with what it
  had found and `partial: true`; the operations and the log count are read newest hours first, so a partial count
  covers the most recent part of the window.
- `400` when the window is not positive or longer than 31 days, or `q` is longer than 200 characters.

## Traces: `/api/v1/traces`

Traces arrive over OTLP (ADR 0014) and are read here. Every endpoint takes the same window and filters:

| Parameter | Default | Meaning |
| --- | --- | --- |
| `from`, `to` | the last hour | The window, at most 31 days, on each trace's start |
| `service` | all | Only traces whose request came to this service; repeat for several |
| `environment` | all | Only traces of this environment; repeat for several |
| `failed` | `false` | Only traces whose request failed: the root span has error status |
| `minDurationMs`, `maxDurationMs` | none | Only traces that took at least, or at most, this long |
| `name` | none | Only traces whose name contains this, ignoring case |
| `attribute` | none | `key:value` the root span must have; repeat for several |
| `minSpans`, `maxSpans` | none | Only traces with at least, or at most, this many spans, among the newest 20,000 of the window (ADR 0057) |
| `q` | none | Explore's query (ADR 0058), ANDed with the parameters; see below |

`q` is the query language of the logs, read for traces: `service:`, `env:`, and `host:` keep to the root span's
service, environment, and host; `trace:` to one trace; and each word or phrase must be in the request's name,
ignoring case. `key:value` keeps to traces with a span that carries it, the root or any span under it, so a statement
or a host a request called finds its traces; each attribute may be on another span. `http.route` keeps to the root
span's route, as the `attribute` parameter keeps to root-span attributes. Only spans of the environments and blocks
your teams let you see count, so a value on another service's span never shows a trace. Such a term is looked for
among the newest 20,000 traces of the window, each through its trace ID, stopping at the first span that carries it,
so a value millions of spans carry reads as quickly as a rare one; `newestRead` and the count's `bound` say so, as
for span counts, and the list and `/traces/count` read the same traces. The query has no `NOT`, so a term never
excludes a trace a span of which carries it. `level:`, `level>=`, `span:`, and `stack:` are for log lines: a query
with one answers `400` with a problem whose title says why, as `GET /api/v1/explore/parse` does, so a term is never
ignored. A service, environment, or host the parameters already narrow keeps only the values both allow; one
outside the person's teams' scope is `404`, as the parameter is (ADR 0047).

### `GET /api/v1/traces`

Also takes `slow=true` (only traces at least as slow as the 95th percentile of `/durations`), `ok=true` (only traces
that neither failed nor were that slow; `400` with `failed` or `slow`), `order`, `limit` (1 to
`Veyra:Query:MaxPageSize`, default 50), and `cursor` from the previous page.

`order` is a column, with a minus in front for descending (ADR 0057):

| `order` | Order |
| --- | --- |
| `start`, `-start` | By the root span's start; `newest` (the default) is `-start` |
| `duration`, `-duration` | By how long the trace took, then by trace ID |
| `status`, `-status` | Failed traces last, or first, then by duration and trace ID; `worst` (ADR 0029) is `-status` |
| `name`, `-name` | By operation, A to Z or Z to A; within one, the newest first, or the oldest first |
| `service`, `-service` | By the service the request came to, as `name` |
| `spans`, `-spans` | By how many spans arrived, as `name`, among the newest 20,000 traces of the window |

Any other `order` answers `400` with a problem. A `cursor` continues the order and direction it came from; in any
other it answers `400`.

When the list is ordered or filtered by span count, or by a `key:value` any span may carry, `newestRead` says how many traces were read when that was the
whole 20,000: the list then holds only the newest of the window, and a narrower window reaches older ones.

```json
{
  "items": [{ "traceId": "4bf92f3577b34da6a3ce929d0e0e4736", "rootSpanId": "00f067aa0ba902b7",
              "name": "POST /api/checkout", "service": "checkout-web", "environment": "production",
              "start": "2026-11-09T12:00:00Z", "durationMs": 1840.2, "failed": true, "spans": 27, "failedSpans": 4,
              "cause": { "service": "psp-client", "spanName": "POST /authorize",
                         "message": "The PSP did not answer within 1.5 s" },
              "services": [{ "service": "payments-gateway", "spans": 12 }] }],
  "nextCursor": "MTc5NDIyNTYwMDAwMDAwMDA6MDBmMDY3YWEwYmE5MDJiNw"
}
```

- A trace is listed from its root span, so a trace whose root span has not arrived, or was not sampled, is not
  listed; it is still reached by its ID.
- `spans`, `failedSpans`, `cause`, and `services` are counted from the trace's other spans when the page is read.
  `cause` is the deepest failed span, preferring one with an exception: the cause rather than the requests that passed
  the failure on. Its `message` is the exception message, else the status message, else the span name.
- Pages by keyset in every order: the 20th page costs what the first does. Each order reads a root-span index, so a
  page is read in order from an index alone; by span count, from the newest 20,000 roots and their counts, kept per
  trace as the spans are stored (ADR 0057).

### `GET /api/v1/traces/durations`

```json
{ "points": [{ "traceId": "4bf9…", "start": "2026-11-09T12:00:00Z", "durationMs": 1840.2, "failed": true }],
  "read": 20000, "maxRead": 20000, "p95Ms": 420.5, "failed": 412, "slow": 950 }
```

Reads every trace of a window that holds at most 20,000, and of a busier one 20,000 spread over the whole of it: the
newest few of each of 200 equal slots, so the chart covers the window and not only its last hours. The cost is the
same however busy the window was; `read` says how many were read. `points` holds every failed trace, every trace at
least as slow as `p95Ms`, and an even sample of the rest, at most 1,500, oldest first. `failed` and `slow` count every
trace read that failed, and every one that did not fail and took at least `p95Ms` (VEY-68), though `points` may hold
fewer of them.

### `GET /api/v1/traces/services`

`[{ "service": "checkout-web", "traces": 695, "p95Ms": 412.5, "failed": 12 }]`: the services among the traces
`/durations` reads, most traces first, then by name. `p95Ms` is the 95th percentile of the service's
traces read, by nearest rank as `/durations` has it, and `failed` how many of them failed (ADR 0029). `order=slowest`
lists the highest `p95Ms` first instead; `order=traces` is the default, and any other `order` answers `400`. A
`service` filter is ignored, so the UI can show what else there is to pick.

### `GET /api/v1/traces/summary`

The figures of the window under the same filters (ADR 0029), counted on the server:

```json
{ "traces": 48210, "failed": 412, "slow": 2411, "p50Ms": 84.2, "p95Ms": 420.5, "services": 9,
  "previousTraces": 45120 }
```

- `traces`, `failed`, and `services` count every trace of the window, read from the root-span indexes alone.
- With `minSpans` or `maxSpans`, or a `key:value` any span may carry, every figure counts those that match among the
  newest 20,000 traces of the window, and
  `newestRead` says when all 20,000 were read.
- `p50Ms` and `p95Ms` are the median and 95th percentile of the traces `/durations` reads, by nearest rank, the same
  `p95Ms` as `/durations`; `null` when the window has no trace.
- `slow` counts the traces of the window at least as slow as `p95Ms`: the traces `slow=true` lists.
- `previousTraces` counts the traces of the equally long period just before `from`, under the same filters, for the
  change; `null` only when that period would start before the earliest time there is.

### `GET /api/v1/traces/{traceId}`

The spans that have arrived, in the waterfall's tree order, and the `summary` of all of them. `at`, when the trace
is known to have happened (from a log record or the list), makes Veyra read that day and the days next to it first;
without it every day kept is read. `errorsOnly=true` lists only the failed spans and every span above them
(VEY-67); the `summary` stays that of every span, so the screen's figures and timeline do not change. `400` when the
ID is not 32 hexadecimal characters, `404` when no span of it is stored.

```json
{ "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "spans": [{ "spanId": "00f067aa0ba902b7", "parentSpanId": null, "name": "POST /api/checkout", "kind": "Server",
              "start": "2026-11-09T12:00:00Z", "durationMs": 1840.2, "status": "Error", "statusMessage": "502",
              "service": "checkout-web", "environment": "production", "host": "web-02",
              "attributes": { "http.route": "/api/checkout" }, "resourceAttributes": { "service.name": "checkout-web" },
              "events": [{ "timestamp": "2026-11-09T12:00:01.7Z", "name": "exception",
                           "attributes": { "exception.type": "System.TimeoutException" } }],
              "links": [], "dropped": { "attributes": 0, "events": 0, "links": 0 },
              "depth": 0, "children": 2, "missingParent": false }],
  "summary": { "start": "2026-11-09T12:00:00Z", "durationMs": 1840.2, "spans": 5, "failed": 3,
               "missingParents": 1, "missingParentServices": ["inventory"],
               "services": [{ "service": "checkout-web", "spans": 1 }],
               "criticalPath": ["00f067aa0ba902b7"], "cause": "53995c3f42cd8ad8",
               "repeats": [{ "parentSpanId": "00f067aa0ba902b7", "statement": "SELECT customers", "count": 12,
                             "totalMs": 36.4, "medianMs": 2.9, "maxMs": 5.1, "firstSpanId": "a3ce929d0e0e4736",
                             "slowestSpanId": "b7ad6b7169203331", "language": "dotnet", "dbSystem": "mssql" }] } }
```

- `spans` come depth first from each root, children by start (VEY-68). A span whose parent has not arrived is a root
  of its own, after the real root, with `missingParent`. `depth` counts its ancestors among the spans sent and
  `children` its direct children, so the screen only hides the spans under a collapsed one. `attributes` and
  `resourceAttributes` come sorted by key.
- `summary.services` counts the spans per service, most first, then by name. `missingParents` counts the spans whose
  parent has not arrived, of the `missingParentServices`.
- `criticalPath` holds the spans that decided how long the request took: from the end of each span on the path, the
  children that finished before the time reached so far, newest first; a child that overlapped work on the path is
  left out.
- `cause` is the failed span none of whose children failed, a span with an exception first; `null` when nothing
  failed. The screen opens on it.
- `diagnosis` says what the failure means and how to fix it (VEY-217): the first error of the catalogue of opened
  lines (ADR 0062) in the cause's exceptions or status message, then in those of the other failed spans, latest first,
  as `id`, `headline`, `meaning`, `fix` (steps in order), and `spanId`, the span that carries it. It is `null` when no
  failed span carries a known error, and for a person whose teams hide message bodies (ADR 0047).
- `repeats` are the trace's N+1s (VEY-99, ADR 0035): client spans with a database attribute and the same statement
  under one parent, ten or more of them, the longest together first. The statement is the span's `db.query.summary`,
  else its `db.query.text` or `db.statement`, else its name. Each has the median and slowest run, the first and
  slowest run's span IDs, the service's `telemetry.sdk.language`, and the database system, so the screen can say
  how to fix it (VEY-166, ADR 0056).
- Ten or more children of one span that have no children of their own and did the same thing (the same service, kind,
  and statement, or name) are sent as their first run only, with `fold` (VEY-166, ADR 0056):

  ```json
  "fold": { "count": 4312, "totalMs": 21604.2, "medianMs": 4.8, "maxMs": 41.2, "slowestSpanId": "b7ad6b7169203331",
            "failed": 0, "until": "2026-11-09T12:00:49.6Z" }
  ```

  `fold` is `null` on other spans. The `summary` still counts every span.

### `GET /api/v1/traces/{traceId}/spans/{spanId}/runs`

One page of the runs a folded row stands for (VEY-166, ADR 0056). `spanId` is any of the runs, usually the row's
own. `order` is `start` (the default) or `slowest`; `offset` passes over runs; `limit` is 1 to 200, 50 by default.
`at` works as for the trace. The runs are spans as above, masked the same way. `400` for a malformed ID, order,
offset, or limit; `404` when the trace or the span is not stored.

```json
{ "total": 4312, "runs": [{ "spanId": "b7ad6b7169203331", "name": "SELECT Deployment", "durationMs": 41.2, "…": "…" }] }
```

## Where the time went: `GET /api/v1/traces/actions` and catch rules

A trace's `summary.split` says where its time went (ADR 0086): `totalMs`, `browserMs` with `browserBeforeMs` and
`browserAfterMs`, `networkMs` with `network` (`dnsMs`, `connectMs`, `tlsMs`) when the browser measured it,
`backendMs`, `databaseMs`, `otherMs`, `startsAt` (`click`, `fetch`, or `server`), `action`, `statements`, and
`otherTargets`. Each span has its `layer`. The split uses durations only: the network is the page's call minus the
server's span, and no two clocks are compared.

`GET /api/v1/traces/actions?service=shop-web&environment=production&from=…&to=…` reads one browser app's newest 200
click traces and answers its actions, the most clicked first: `traces`, `clicks` (each sampled click counting as many
as its rate stood for), `enough` (20 clicks or more), `p50` and `p95` split by layer, and the slowest click. `sampled`
is false when only failed, slow, and caught clicks arrived. It needs exactly one service; `400` otherwise.

`POST /api/v1/traces/catch-rules` takes `service`, `environment`, `action`, `route`, `onlyMine`, `slowerThanMs` (1 to
600,000), `failedOnly`, `maxTraces` (1 to 1,000), and `minutes` (1 to 1,440, 30 when left out). It answers `201` with
the rule and, for `onlyMine`, `link`: the app's first site with `?veyra-catch=<code>`, shown only now. `404` when the
service is no browser app the person sees; `409` when the app has 10 active rules. `GET` lists them with what each
caught, written every 10 seconds; `POST …/{id}/stop?service=…&environment=…` stops one.

## What a service's requests called: `GET /api/v1/traces/routes`

Takes `service` (exactly one), `environment`, and the window (`from`, `to`; the last hour by default). It takes no `q`:
the routes are read by the service and the environment alone, so a query is refused with `400` instead of being
ignored. It reads
the service's newest 2,000 requests, its server spans whether or not a trace starts with them, and its own client spans
of those traces while each request ran (ADR 0035). A client span with a database attribute is a statement, named as
above; any other is a call to its `server.address`.

```json
{
  "requests": 40,
  "maxRequests": 2000,
  "routes": [{ "route": "/orders", "method": "GET", "requests": 30, "totalMs": 1110, "nPlusOne": true,
               "statements": [{ "target": "SELECT customers", "requests": 30, "calls": 360, "callsPerRequest": 12,
                                "mostPerRequest": 12, "totalMs": 720, "p95Ms": 3, "nPlusOne": true }],
               "statementCount": 1,
               "hosts": [{ "target": "psp.example.com", "requests": 30, "calls": 30, "callsPerRequest": 1,
                           "mostPerRequest": 1, "totalMs": 300, "p95Ms": 12, "nPlusOne": false }],
               "hostCount": 1 }]
}
```

- `requests` is how many requests were read; when it equals `maxRequests`, older ones in the window were left out.
- Routes come from the server span's `http.route` (`(none)` without one), the routes whose calls took longest first.
  Each lists its five statements and five hosts that took longest together, with how many there are in all.
- `callsPerRequest` is over all of the route's requests read; `mostPerRequest` is the most in one request, and ten or
  more marks a statement `nPlusOne`.
- A request without exactly one `service` answers `400`.

## A route's requests: `GET /api/v1/traces/requests`, `/points`, `/time`

The route page's request instruments (ADR 0058), from the service's server spans. Each takes `service` (`400`
without it), `route`, `method`, `environment`, and the window (`from`, `to`; the last hour by default, at most 31
days). They read the newest 20,000 requests in the window (`maxRead`); `read` says how many were.

- **`requests`** also takes `failed=true`, `minDurationMs`, and `maxDurationMs` (a box drawn on the dots; each from
  0 to 86400000, a day, else `400`), `order` (`slowest`, the default, or `newest`), and `limit` (1–200, 20 by
  default). Each request has `traceId`, `spanId`, `start`, `durationMs`, `failed`, `statusCode`, `instance`,
  `environment`, `spans` in its trace, and `waitingOn`, the target its calls took longest on (`kind` `service`,
  `host`, or `database`, `target`, `calls`, `ms`).
- **`points`** takes the same filters and answers at most 1,500 `points` (`traceId`, `spanId`, `start`,
  `durationMs`, `failed`): every failed request and every one at least as slow as the 95th percentile, then an even
  sample of the rest. `p95Ms`, `failed`, and `slow` count every request read.
- **`time`** says where a request's time goes, against the period of equal length just before: the newest 2,000
  requests of each (`maxRequests`), their `averageMs` and `usualAverageMs`, and up to six `parts`, the largest
  first: each target called (`kind`, `target`, `callsPerRequest`, `msPerRequest`, `usualMsPerRequest`,
  `mostPerRequest`, and `nPlusOne` when one request ran a statement ten times or more), the service's `own` time
  outside its calls, and `others` for the rest, with `targets` saying how many it adds up. A statement says
  `summarized` when every call named it by `db.query.summary` rather than its text. `parts=all` lists every part, up
  to 50, with nothing folded; any other value of `parts` is `400`.

A person whose teams hide SQL text sees statements named by their `db.query.summary` where every call carries one,
and "hidden for your teams" otherwise (ADR 0047).

## A service's N+1 findings: `GET /api/v1/findings/n-plus-one`

What the reads every 5 minutes kept for one service (ADR 0039). Takes `service` (required), `environment` (every one
when left out), the window (`from`, `to`; the last 24 hours by default, at most 90 days), and `limit` (1 to 200;
50 by default). It answers the findings a read found in the window, those still found first, then the newest.

```json
{
  "kept": true,
  "findings": [{ "environment": "production", "service": "shop-api", "method": "GET", "route": "/orders",
                 "statement": "SELECT customers", "firstSeen": "2026-11-29T14:00:00Z",
                 "lastSeen": "2026-11-30T11:55:00Z", "mostCalls": 24, "latestCalls": 12, "reads": 260,
                 "goneAt": null, "cameBackAt": null }]
}
```

- `kept` says whether findings are kept now (`Veyra:Alerting:NPlusOne:Findings`); when not, nothing new is found.
- `goneAt` is when a read of the service no longer found it; `cameBackAt` when it was found again after that.
- No `service`, a window that is not positive or longer than 90 days, or a `limit` outside 1 to 200 answers `400`.

The log records of a trace come from `GET /api/v1/logs?traceId=…`, and those of one span from
`GET /api/v1/logs?traceId=…&spanId=…`.

## Advice: `GET /api/v1/advice`

One list of advice (ADR 0067): open Advice-level alerts, N+1 findings still found, and the stored SQL Server findings
and tuning advice. Rows the person may not see are left out: alert rows need Alerts, N+1 rows Traces, and SQL Server
and tuning rows Databases, each within the person's scope (ADR 0047).

Takes, all optional: `source` (repeatable: `Alert`, `NPlusOne`, `SqlServer`, `Tuning`), `kind` (`service`,
`host`, `database`, `container`, `check`, `job`), `environment`, `thing` (a thing's ID, as pins use it),
`sort` (`impact`, the default, or `newest`), `cursor`, and `limit` (1 to 200, 50 by default). Anything else
answers `400`; an environment outside the person's scope answers `404`, and a read over its budget `503`. A person
who may view none of the sources gets an empty list.

```json
{
  "rows": [{ "id": "Tuning:3f2a…", "source": "Tuning", "thing": "database::microsoft.sql_server sql-01",
             "kind": "database", "environment": "", "name": "microsoft.sql_server sql-01", "part": "ShopDb",
             "title": "An index on Orders (CustomerId, CreatedAt)", "why": "…", "fix": "…", "script": "CREATE INDEX …",
             "severity": "Advice", "impact": 0.38, "since": "2026-12-03T06:10:00Z", "cameBackAt": null,
             "link": "/databases/microsoft.sql_server/sql-01/queries/0xABC" }],
  "things": [{ "thing": "database::microsoft.sql_server sql-01", "kind": "database", "environment": "",
               "name": "microsoft.sql_server sql-01", "count": 5 }],
  "total": 14,
  "nextCursor": null
}
```

- `severity` is `Warning` or `Advice`: a SQL Server finding or tuning advice its source calls critical or warning
  is a Warning; the rest, and every alert and N+1 row, is Advice.
- `impact` is a share from 0 to 1, or null; `impact` sorting puts Warnings first, then the largest share, then
  rows without one, newest first within each.
- `part` is the database, the alert's part, or the route; `link` is the app's path to the source, without a time
  range.
- `things` counts the rows per thing under every filter but `thing`; `total` counts the rows under all of them.
- `environment` is `""` for hosts, database servers, and containers; `name` is what a person calls the thing.
  `since` is when it was first seen, or when the alert opened.
- A thing's summary (`GET /api/v1/things/{kind}/summary`) lists `{ "area": "advice", "health": "Advice",
  "alerts": 5 }`, the count of its rows, when it has any.

## Topology maps: `/api/v1/topology/maps`

Maps people draw and keep, apart from the dependency map (ADR 0078). Reading needs the Topology maps area's View
(`topology-maps`, ADR 0079), which is apart from the dependency map's; every change needs its Edit and is written to the audit trail as `veyra.topology.map.saved` or `veyra.topology.map.deleted`.

- `GET` lists `[{ id, name, zones, blocks, linked, version, savedBy, savedAt }]` by name. The first read ever makes the
  catalog's systems, placed blocks, and declared dependencies into a map named "Topology", once.
- `POST` with `{ "name": "Production platform" }` answers 201 with the empty map; 409 when the name is taken.
- `GET /{id}` takes `from`, `to`, and `environment` as `GET /api/v1/topology` does, and answers
  `{ map, blocks, lines, suggestions, matches, from, to }`:
  - `map`: `{ id, name, zones, blocks, lines, dismissed, version, savedBy, savedAt }`. A zone is
    `{ id, name, kind (plain|environment|network|system), parent, x, y, width, height }`; a block
    `{ id, name, kind, link, zone, x, y, width, height, pinned, criticality, note }`, where `link` is a dependency map
    node ID or null, `width` and `height` are null for the standard 170 by 90 card (ADR 0080), and `pinned` keeps the
    block where it is when the map is grouped or arranged; a line
    `{ id, from, to, kind (calls|reads|sends|depends), criticality, note }`. Places are absolute map units.
  - `blocks`: per block `{ id, state, alerts, callsPerSecond, errorRatio, p95Ms, label, href, lastSeen, system, host,
    environment }`, the last three what telemetry knows of a linked block, for Group, where
    `state` is `ok`, `warning`, `critical`, `drawn` (not linked), `unseen` (linked, not seen in the range), `quiet`
    (not seen for 7 days), or `hidden` (outside the person's teams; the block's name, link, and note are withheld).
  - `lines`: per line `{ id, seen, edge, callsPerSecond, errorRatio, p95Ms, health }`.
  - `suggestions`: at most 50 dependencies seen from or to a linked block that the map does not draw and has not
    dismissed, busiest first: `{ edge, from, to, fromName, toName, fromBlock, toBlock, kind, callsPerSecond }`.
    `fromBlock` is null when the caller is not on the map, `toBlock` when the block called is not.
  - `matches`: blocks drawn only whose name, letters and digits only and without case, is the name of exactly one
    block the person sees that no block of the map is linked to: `{ block, link, name }`, each block seen once.
- `PUT /{id}` takes the whole map with the `version` read. 400 names what is wrong (at most 200 zones, 1,000 blocks,
  3,000 lines; blocks 120 to 600 wide and 60 to 400 high; unique IDs and links; lines between two different blocks on the map) or that another map has the name,
  whatever its case; 409 when the map changed since it was read. Blocks linked outside the saver's teams keep their
  name, link, and notes as kept, and the answer withholds them as the read does.
- `POST /{id}/add` takes `{ version, zone, blocks: [{ link, name, x, y }], lines: [{ from, to, kind }] }`, lines named by
  their dependency map ends, and answers `{ map, blocks, lines, already }`. Blocks already linked are skipped; a line is
  added only between two blocks on the map not yet joined. Blocks outside the person's teams are neither added nor
  counted.
- `DELETE /{id}` answers 204.

## The topology: `GET /api/v1/topology`

Who depends on whom in a window (VEY-125, ADR 0043), from the calls counted per minute when spans are stored, the
hosts the spans and metrics name, the database servers added on Settings, and the open alerts. Takes `from` and `to`
(the last hour by default, at most 7 days), `environment`, `focus`, a node's `id`, `path`, a node's `id`, and
`view`. The map and the city read this one model
(ADR 0052). The dependency map is observed only (ADR 0079): it draws nothing declared by hand, and is always
laid out from telemetry.

- `nodes`: `id` (`kind:environment:name`), `kind` (`service`, `database`, `external`, `host`, `container`, `agent`,
  `check`), `name`, `environment`, `host` (where it runs, one name per machine: ADR 0068), `column` (`entry`,
  `services`, `data`) and `row`, as the server lays the map out, `label` (Service,
  PostgreSQL, SQL Server, HTTP host, Queue, Veyra agent), `state` (`ok`, `warning`, `critical`) and
  `alerts` from the open Warning and Critical alerts (advice counts on neither),
  `callsPerSecond`, `errorRatio`, and `p95Ms` of its incoming calls, `href`, its screen, and from the catalog its
  `system`. `criticality`, `pinned`, and `size` are always `null`, and `declared` always `false`. An uptime check shown
  on the map (ADR 0049) has `check`, its state (`up`, `down`, `waiting`, `paused`); a down check's `state` is
  `critical`. `check` is `null` for every other block. `firstSeen` is when the block was first seen (ADR 0074).
  A block seen before but not in the window is answered with `quiet` `true`, `state` `quiet`, `lastSeen`, no
  figures and no edges, for 7 days after it was last seen. Never a hidden
  block, one outside the person's scope or environment, in Simple, or with `focus`. A read records its blocks as
  seen at the window's end, so looking at a past range does not make a block seen now.
- `layout`: always `open` (ADR 0074, ADR 0079); `groupPlaces` and `blockPlaces` are empty.
- `seenSince`: since when the map remembers blocks, or `null` before any. A block first seen in the day after it
  was there before Veyra remembered it, so the map does not mark it new.
- `edges`: `from` depends on `to`, with `kind` (`calls`, `reads`, `writes`, `runs-on`, `feeds`, and `watches` from an
  uptime check to the service it watches, ADR 0051),
  `callsPerSecond` (`null` without calls), `errorRatio`, `p95Ms`, `health` (`ok`, `degraded` from 1 % errors,
  `failing` from 5 %), and `source` (`traces`, `agents` for an agent reading a database, `uptime` for a check's
  line).
- `groups`: one per host (`kind` `host`), one per system (`kind` `system`), and one per
  environment (`kind` `environment`, `id` `environment:<name>`), each with the `nodeIds` in it and their health:
  `criticals`, `warnings`, and `calm`. `criticality` is always `null`. A host also
  has its own `state` (`ok`, `warning`, `critical`) and `alerts`
  from the alerts open on the host itself; a host with an alert but no block on it has a group with no `nodeIds`.
- `hidden`: the blocks someone hid (`id`, `name`, `label`), left out of `nodes` and `edges`.
- `mayEdit`: whether the person may change the dependency map's settings, such as hiding a block.
- `focus` (with `?focus=`): the `node`, its `members`, its `blastRadius` (the callers that would break if it
  fails, two hops up) and its `suspects` (what it calls, two hops down); `nodes` and `edges` are then that part of
  the map only. `members` is the block alone; a host, `?focus=host:<name>`, stands for the blocks that run on it,
  by their own host, and its blast radius and suspects are theirs (VEY-125). A system, by its
  ID, stands for the blocks put in it, and `environment:<name>` for that environment's blocks (VEY-211). A block asked
  for without its environment, `kind::name`, is the block of that kind and name when only one environment has it,
  and `node` names it in full. `focus` is `null` when nothing on the map matches.
- `path` (with `?path=`): the way of an alert on that node: the shortest chain of calls
  from an entry block (one nobody calls) to it, then on along its failing dependencies while one is failing. `null`
  without `path`, or for a node not on the map.
- `summary`: `nodes`, `healthy`, `degradedEdges`, and `worstEdge` in words.
- **The Simple view** (`view=simple`, and always for a person kept to Simple): no agents and none of their reads, an empty
  `hidden`, and `mayEdit` `false`. The catalog endpoints stay Advanced.
- A window that is not positive or longer than 7 days answers `400`.

## A line of the map: `GET /api/v1/topology/flow`

One line of the topology opened (VEY-214, ADR 0069). Takes `edge`, a line's `id` as `GET /api/v1/topology` answers
it, with `from`, `to`, `environment`, and `view` as there; the server draws the map again and reads the calls the line
stands for, including those of blocks joined into one (ADR 0055). Without `edge` it answers `400`; for a line not on
the map, `404`.

- `calls`, `errors`, `p95Ms`, and `health` over the window, and `before`, the same figures a day earlier.
- `stepSeconds` and `steps`: `start`, `calls`, `errors`, and `p95Ms` per step, at most 120 steps of whole minutes;
  minutes without calls are left out.
- `failed`: up to 20 failed calls, newest first, one a minute; `slowest`: up to 10 slowest calls, slowest first (empty
  in the Simple view). Each has `start`, `traceId`, `spanId`, `durationMs`, `failed`, `name` (a database statement's
  summary, or its text only to who may see statements), `route` of the calling request, `status`, and `message`
  (only to who may see request details), kept 7 days.

## The city: `GET /api/v1/city`

The City look's city (VEY-152, ADR 0052): the topology's one model, read by the same code with the same parameters
(`from`, `to`, `environment`, `focus`, `path`, `view`), and where each part of it stands. Places are in tiles: `x`
along a row of districts, `y` from the back to the front. `group` picks the districts: `system` (the default), `host`,
or `environment`; another value answers `400`.

- `model`: the topology, as `GET /api/v1/topology` answers it. With `focus`, the model keeps every block and only
  adds `focus`, so the city lights the blast radius instead of leaving the rest out.
- `group`: the grouping used.
- `districts`: the groups of the grouping in their order, then `none` ("No system", "No host", "No environment") when
  a block is in no group, then `outside`. Each has `id`, `kind`, `name`, its plot (`x`, `y`, `width`, `depth`):
  two plots to a row, three lots wide, a row of lots deeper for every three blocks. It also has `street`, the `y` of
  the street in front of its row (`null` for the outside), `criticals`, `warnings`, `calm`, a host's own `state`, and
  a system's `criticality`. A host with an alert of its own is a district even with no block on it.
- `buildings`: one per block, `nodeId`, `name`, `kind`, `district`, `lot` (from 0, three to a row), the lot's corner
  (`x`, `y`; a lot is two tiles square), `floors` (2 to 8, from its calls per second on a log scale), `lit` (0.15 to
  0.9, its calls against the busiest block's), `ghost`, and `pinned`. A ghost is a block seen in the last 7 days but
  not in the window. Ghosts show only in the Advanced view, and only to people who see their block.
- `streets`: the calls from one district to another added up (`kind` `street`), or the calls between two blocks of one
  district (`kind` `alley`). Each has `from` and `to` (districts), `edges` (the model's edge IDs), `callsPerSecond`
  and `errorRatio` of the sum (`null` without calls, and in the Simple view), the worst `health`, and `route`, its
  points along the streets. Agents' reads and runs-on lines are not streets.
- `users`: where the users come in, behind the first entry block; `limitX`, the city limits, with the outside beyond
  them; `width` and `depth` of the whole city; and `pathRoute`, the way of `model.path` from the users, or `null`.

Lots stay: `query.city_lot` keeps each block's lot per grouping and environment. A new block takes the first free lot
of its district, a block that moved to another group takes one there, and a block unseen for 7 days frees its lot unless
it is pinned. Lots are given under an advisory lock, and a read that moves nothing writes nothing.

`GET /api/v1/topology/catalog` answers the dependency map's settings as saved. The map reads only its systems, hidden
blocks, and `sameAs` (ADR 0079); the rest was drawn by hand before topology maps, is kept untouched, and is no longer
drawn. It holds `systems` (`id`, `name`, `criticality`),
`nodes` (`id`, `system`, `criticality`, `pinned`, `size`, `hidden`, `sameAs`, and `cityPinned`, pinned to its lot in the city, which it
then keeps for good; only blocks with something set), and `edges` (`from`,
`to`, `kind`, `criticality`, `note`), with `version` (0 before anyone saved it, one more with every save), `savedBy`,
and `savedAt`. `search` keeps only the rows that hold its words: systems by name, blocks by ID, and edges by their
ends and note, for Settings → Topology (ADR 0046). `groupPlaces` (`grouping`, `id`, `x`, `y`, `width`, `height`,
`label`) and `blockPlaces` (`grouping`, `id`, `group`, `x`, `y`) are the arrangement both the map and the city draw,
per grouping (`system`, `host`, `environment`), in map units; a block's place is measured from its group's corner
and counts only while it is in that group (ADR 0073). `layout` is `open` (the default), `fixed`, or `fixed-new`:
what telemetry may change on the map and the city (ADR 0074); any other value is `400`. `GET /api/v1/topology` and `GET /api/v1/city` answer the
places of the groups and blocks they show. `PUT` takes the same document, with the `version` it was read
at, and replaces the saved one in one transaction, Admins only (ADR 0046), and answers it back. It answers `409`
when the catalog was saved since that version, saying who saved it and when, so hiding a block on the map and Settings
→ Topology never overwrite each other. A system keeps its ID for life: a new system given the ID of one removed
before is `400`, since teams scope by `system:<id>` (ADR 0047). Every save is recorded in the audit trail as
`veyra.topology.catalog.saved`, with what it changed. It answers `400` with the reason as the problem's title
when a name is empty or over 100 characters, two systems share a name, a block or edge names a system not in the
list, an edge goes from a block to itself or repeats, a note is over 500 characters, a block's `size` is
outside 128 to 480 wide and 62 to 240 high, an ID is not `kind:environment:name`, a place names an unknown grouping, is not finite, repeats, or has a group under 160 wide or 120 high, a label is
empty or over 100 characters, or there are over 200 systems, 2,000 blocks, 2,000 edges, or 4,000 places.

## The data flow: `GET /api/v1/data-flow`

How telemetry moves through Veyra now (VEY-125, ADR 0045), as Veyra counts it in memory since it started (`since`).
Rates are over the last 10 seconds; refusals over the last minute; losses over the last hour. Takes no parameters.
It covers every environment, so a person who does not see every environment is answered `403` (see Access).

- `figures`: `receivedPerSecond`, `senders` (distinct, last 10 minutes), `storedPerSecond`, `averageBatch`
  (records per write over the last minute, or `null`), `refusedPerMinute` (requests refused for a full queue) and
  `refusedReason`, `lostLastHour` (records those requests held) and `lostSignal`, and `lagSeconds` (received to
  searchable, estimated from the queues' depth and the writers' pace, or `null` without writes).
- `senders`: one per kind, `sdk`, `collector`, `agent`, `browser`, with `label`, `count`, up to five `names`,
  `signals`, `perSecond`, `refusedPerMinute`, `state` (`caution` when refused or an agent is not connected,
  `unknown` when none sent), and `href`.
- `receiver`: `endpoints` (the OTLP ports, or `null`), `keysRefusedLastHour`, and `forbiddenLastHour`, the records
  refused because their key may not send them (audit or agent records from a browser key, or a probe's answer from a
  key that is no agent's).
- `queues`: `logs`, `metrics`, `traces`, each with `queued`, `capacity`, `ratio`, `inPerSecond`, `outPerSecond`,
  `droppedLastHour`, and `state`: `caution` from 80 % full or a drop in the last hour, `warning` from 95 % or a
  drop in the last minute; and `ruleDroppedLastHour`, the lines drop rules and keys' lowest levels removed before
  the queue, which never make it caution (ADR 0060, section 7).
- `writers`: `count` and `maxBatch`.
- `storage`: `database` and its `usedBytes` (read at most once a minute), and `stores` for logs, metrics, and
  traces with `usedBytes`, `retentionDays`, and `detail`.
- `consumers`: `liveStreams` open now, `openAlerts` and `openCriticals`, `evaluationSeconds`, and
  `pendingNotifications` and `retryingNotifications` in the outbox.
- `work`: Veyra's background work, each with `id`, `name`, `schedule`, `lastRunAt`, `detail`, and `state`
  (`caution` after a failed run or two intervals overdue, `unknown` before the first run), and
  `agent-supervision` with how many agents are connected.

## The home snapshot: `GET /api/v1/home`

Everything a home dashboard draws, in one answer (ADR 0007). The UI asks again every 15 seconds. The snapshot of an
environment is built at most once every 5 seconds and shared by everyone who asks (ADR 0015), so `at` can be up to
5 seconds old.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `environment` | all | One environment, for example `production`. Left out: all environments, including records without one |

```json
{
  "environment": "production",
  "at": "2026-11-07T07:34:12Z",
  "environments": [{ "name": "production", "condition": "Storm", "errorRatio": 0.058 }],
  "condition": { "kind": "Storm", "over": "Services", "errorRatio": 0.058 },
  "counts": { "critical": 1, "warning": 1, "ok": 6, "unknown": 0 },
  "alerts": [{ "n": 1, "id": "…", "block": "service:production/payments-gateway", "service": "payments-gateway",
               "kind": "service", "name": "payments-gateway", "part": null,
               "environment": "production", "rule": "error-rate", "severity": "Critical", "value": 0.216,
               "peak": 0.24, "threshold": 0.05, "windowSeconds": 300, "since": "2026-11-07T06:58:00Z",
               "resolvedAt": null }],
  "resolved": [],
  "blocks": [{ "id": "service:production/orders-api", "kind": "service", "name": "orders-api",
               "environment": "production", "health": "Ok", "alertIds": [], "records": 2400, "errors": 2,
               "errorRatio": 0.0008 }],
  "metrics": { "errorRatio": 0.058, "ingestPerSecond": 66.4, "records": 19920, "windowSeconds": 300,
               "latency": { "p95Seconds": 0.38, "slowestService": "checkout-web", "slowestP95Seconds": 0.48,
                            "services": 3 } },
  "disks": [{ "host": "web-01", "mountpoint": "/", "ratio": 0.81, "daysUntilFull": 23 }],
  "hourly": { "observed": [{ "start": "2026-11-07T07:00:00Z", "total": 10000, "errors": 580 }],
              "expected": [{ "start": "2026-11-07T08:00:00Z", "load": 1.1 }], "daysOfHistory": 3,
              "records": 240000, "errors": 626, "averageRecords": 10000 },
  "storage": { "usedBytes": 1288490188, "budgetBytes": 21474836480, "dailyBytes": 1181116006,
               "retentionDays": 30, "daysUntilBudget": 17, "reachesBudget": true },
  "estate": {
    "services": [{ "id": "service:production/billing-worker", "name": "billing-worker", "…": "…" }],
    "servicesWorstFirst": [{ "id": "service:production/payments-gateway", "health": "Critical", "…": "…" }],
    "serviceCounts": { "critical": 1, "warning": 1, "ok": 6, "unknown": 0 },
    "hosts": [{ "name": "web-01", "health": "Ok", "filling": true,
                "disk": { "host": "web-01", "mountpoint": "/", "ratio": 0.81, "daysUntilFull": 23 } }],
    "hostCounts": { "critical": 0, "warning": 0, "ok": 2, "unknown": 0 },
    "databases": [],
    "databaseCounts": { "critical": 0, "warning": 0, "ok": 0, "unknown": 0 },
    "diskOutlook": { "filling": [{ "host": "web-01", "mountpoint": "/", "ratio": 0.81, "daysUntilFull": 23 }],
                     "hosts": 2, "allAlerted": false },
    "alertCounts": { "criticals": 1, "warnings": 1 }
  }
}
```

- `condition.kind` is `Clear` without open alerts, `Showers` with warnings only, and `Storm` with any critical alert.
  Advice is left out of the whole snapshot: it never counts against health (ADR 0061).
  `over` is the group of alert 1; until groupings exist every service is in `Services` and every host in `Hosts`.
- `errorRatio`, `metrics`, and each block's `records` and `errors` cover the last five minutes. A ratio is `null`
  when there were no records.
- `alerts` are the open alerts, numbered from 1: critical first, then the oldest first. `resolved` holds the alerts
  resolved in the last 24 hours, newest first, with `n` set to `null`. `kind`, `name`, and `part` say what an alert
  is about (ADR 0012): a `service`, or a `host` and the mount point of one of its disks. `service` is the service
  name for service alerts and `null` for host alerts. `value`, `peak`, and `threshold` are in the rule's unit; see
  the Alerts list below.
- `incidentId` names the incident an open alert belongs to while that incident is not resolved (ADR 0026), so the
  Overview shows the alerts of one incident as one line (ADR 0058); `null` otherwise. `thing` is the ID of the thing
  the alert is about, as `GET /api/v1/things` names it, such as `service:production:orders-api`,
  `database::microsoft.sql_server sql-01`, or `container::web-01/shop-api`; `null` when it is not known, as for a
  check that was deleted.
- `blocks` lists every service that logged in the last hour or has an open alert, by name, then every host with an
  open alert. A host's `records` and `errors` are 0. `health` comes only from open alerts: a service with many errors
  is `Ok` until a rule fires. `Unknown` is not used yet.
- `hourly.observed` holds the past 23 hours and the current one. `hourly.expected` holds the next six: `load` is
  the usual record count of that hour relative to an average hour, learned from up to seven days, and `null` until
  the hour was seen on two days.
- `metrics.latency` is the p95 of all HTTP server requests over the last five minutes, from
  `http.server.request.duration`, with the slowest service. It is `null` when no service sends that metric.
- `disks` lists every disk of a host that sent host metrics in the last 15 minutes, the one that fills up first at
  the top. `daysUntilFull` comes from a straight line through the last day of usage; it is `null` for a disk that is
  not filling up, or would take more than a year. The list is empty without host metrics.
- `hourly.records` and `hourly.errors` add up the observed hours; `hourly.averageRecords` is the average of the hours
  past, without the one still filling, which scales the expected hours (VEY-68).
- `estate` is what the dashboards draw of the estate, worked out on the server so the browser only lays it out
  (VEY-68). `services` are by name and `servicesWorstFirst` the same services, critical first, then warning, for a
  home with room for only some. `hosts` are the hosts with a host block or disks, by name; each draws the disk that
  fills soonest within 30 days (`filling`) or else its fullest. `databases` are the database servers with an open
  alert. The counts are per health. `diskOutlook.filling` holds the disks that fill within 30 days and have no open
  alert, the soonest first; `allAlerted` says some fill that soon but every one has an alert, which Needs you tells.
  `alertCounts` counts the open alerts the home tells by severity.
- `storage.reachesBudget` is `null` without a budget or before the first full day. `false` means retention keeps
  storage under the budget; then `daysUntilBudget` is `null`. The whole `storage` is `null` for a person
  whose teams see only some environments or blocks, as it covers the installation (see [Access](#access)).

### `GET /api/v1/home/environments`

The environment switcher's list (VEY-67). `search` keeps the environments whose names hold it, in any case. `all` is
the choice of every environment together, with the worst `condition` of any, so a storm elsewhere is never hidden;
it is `null` when the search does not match "All environments".

```json
{ "all": { "condition": "Storm" },
  "environments": [{ "name": "production", "condition": "Storm", "errorRatio": 0.058 }] }
```

## Metrics: `/api/v1/metrics`

The Metrics screens (ADR 0010). Every endpoint, the database server's tabs that take a window included, takes the
window as `from` and `to` (ISO 8601, UTC, such as `2026-11-26T09:00:00Z`), or as `range`, a window ending now:
`15m`, `1h`, `6h` (the default), `24h`, `7d`, or `30d` (ADR 0022). With only `to`, the window is `range` before it;
with only `from`, it ends now. A window that is not positive or longer than 31 days is `400`, as for logs. Metrics are
kept 30 days (`Veyra:Storage:MetricRetentionDays`); a window reaching further back answers what is kept.

The server chooses the step, `bucketSeconds`: the shortest of 1, 5, 15, or 30 minutes for a window of up to six
hours, read from the points and the 5-minute rollups, and of 1, 3, 6, 12, or 24 hours beyond that, read from the
hourly rollups (ADR 0015), that gives a screen's lines at most 180 points: one minute for `1h`, 5 minutes for `6h`,
one hour for `24h` and `7d`, and 6 hours for `30d`. Buckets start on multiples of their width, the last one holding
the window's end. A point's `value` is `null` where nothing arrived. "Now" numbers, such as `cpuRatio`, cover the
last five minutes before the window's end. Answers that state their `range` (`custom` for a from–to window) also
state the window as `from` and `to`; the chart does too.

A chart may ask for its own number of steps with `steps`, about one per pixel it has (ADR 0058): the server takes
the shortest of the steps above that gives no more than that many, clamped to 12–1,000. The host, service, and
database server screens, the chart, the latency heat map, the routes, a route, and the waits take it; without it,
they keep the 180 points above.

### `GET /api/v1/metrics/overview`

| Parameter | Default | Meaning |
| --- | --- | --- |
| `range` | `6h` | The window of the lines, ending now: `15m`, `1h`, `6h`, `24h`, `7d`, or `30d` |
| `from`, `to` | none | The window instead, in ISO 8601 UTC, up to 31 days apart |
| `search` | none | Text a card's name must hold, in any case: a host, service, container, or database server (VEY-67) |
| `environment` | all | One environment; hosts, database servers, and containers that name none belong to every one |
| `service` | none | Exactly this service, from Explore's `service:` term (ADR 0058): its cards and nothing else's |
| `host` | none | Exactly this host, from Explore's `host:` term: the host's card and what it sent |

The server narrows its series reads to the search and the environment before their limits, so a host is found among
any number of series, and then holds each card to them exactly.

```json
{
  "at": "2026-11-10T11:00:20Z", "range": "6h", "bucketSeconds": 300,
  "from": "2026-11-10T05:00:20Z", "to": "2026-11-10T11:00:20Z",
  "usage": { "series": 1284, "maxSeries": 50000, "pointsPerSecond": 38, "usedBytes": 432013312,
             "retentionDays": 30, "names": 412 },
  "summary": { "hosts": 3, "fillingDisks": 1, "services": 3, "databases": 1, "containers": 3, "restarting": 1,
               "anySent": true },
  "hosts": [{ "name": "web-01", "environment": "production", "os": "Ubuntu 24.04", "cpus": 4,
              "memoryBytes": 17179869184, "lastSeen": "2026-11-10T11:00:08Z", "cpuRatio": 0.42,
              "memoryRatio": 0.68, "load": 1.6,
              "fullestDisk": { "mountpoint": "/", "device": "/dev/sda1", "usedBytes": 86973087744,
                               "totalBytes": 107374182400, "ratio": 0.81, "daysUntilFull": 23 },
              "fillingDisk": { "mountpoint": "/", "…": "…" },
              "cpu": { "label": "cpu", "latest": 0.42, "points": [{ "at": "2026-11-10T05:05:00Z", "value": 0.4 }] } }],
  "services": [{ "name": "payments-gateway", "environment": "production", "runtime": ".NET", "instances": 3,
                 "lastSeen": "2026-11-10T11:00:15Z", "requestsPerSecond": 118, "p95Seconds": 0.34,
                 "serverErrorRatio": 0.021, "cpuRatio": 0.38, "memoryBytes": 1288490188,
                 "latency": { "label": "p95", "latest": 0.34, "points": [] } }],
  "databases": [{ "engine": "microsoft.sql_server", "server": "sql-prod-01", "environment": "production",
                  "lastSeen": "2026-11-10T11:00:12Z", "cpus": 8, "memoryBytes": 55834574848,
                  "uptimeSeconds": 3542400, "batchRequests": 1240, "connections": 182, "blocked": 0, "deadlocks": 2,
                  "pageLifeSeconds": 3412, "longestQuerySeconds": 134, "databases": 5,
                  "oldestBackupSeconds": 111600, "failedJobs": 1,
                  "requests": { "label": "batch requests", "latest": 1240, "points": [] } }],
  "containers": [{ "name": "shop-worker", "host": "web-01", "environment": "production",
                   "image": "ghcr.io/example/shop-worker:1.4.2", "id": "9b81c0de55f2",
                   "lastSeen": "2026-11-10T11:00:10Z", "cpuPercent": 148, "memoryBytes": 499122176,
                   "memoryLimitBytes": 536870912, "memoryRatio": 0.93, "restarts": 3, "restartsTotal": 7,
                   "uptimeSeconds": 240, "cpu": { "label": "cpu", "latest": 140, "points": [] } }]
}
```

- `summary` counts the cards listed: hosts, those with a `fillingDisk`, services, database servers, containers, and
  those that restarted within the range. `anySent` is false when nothing sent metrics at all, so the screen can tell
  how to start from "nothing matches".
- `usage` is the metric storage of the whole installation: `series`, `pointsPerSecond`, and `usedBytes` are `null`
  for a person whose teams see only some environments or blocks (see [Access](#access)); `names` counts the metric
  names they see.
- `hosts` are the hosts that sent `hostmetrics` in the last 15 minutes, by `host.name`. `fillingDisk` is the disk
  that fills up soonest within 30 days, by a straight line through the last day of usage, or `null`. Every disk has
  `daysUntilFull`, `null` when it is not filling up or would take more than a year.
- `services` are the services that sent HTTP server or runtime metrics in the last 15 minutes, per environment.
  `serverErrorRatio` is the share of requests answered with a 5xx status.
- `databases` are the database servers that sent in the last 15 minutes (ADR 0018), by `db.system.name` and
  `server.address`, listed by the server's name whatever its engine (VEY-68). `deadlocks` counts the last 15
  minutes; `oldestBackupSeconds` is the longest any database has gone without a full backup; `failedJobs` counts
  SQL Agent jobs whose last run failed. A PostgreSQL server (`engine` `postgresql`, VEY-33) has no `cpus`,
  `memoryBytes`, `uptimeSeconds`, `batchRequests`, or `pageLifeSeconds`; its `connections` are those to every database, and it adds `maxConnections` (its
  `max_connections`), `commitsPerSecond` and `rollbacksPerSecond` now, and `wraparoundRatio`, the highest
  transaction ID age of any database of the limit of 2^31, from 0 to 1. Its `requests` line is transactions
  committed or rolled back per second. These four fields are `null` for SQL Server.
- `containers` are the Docker containers that sent `docker_stats` in the last 15 minutes (ADR 0018), by
  `container.name` and then `host`. `cpuPercent` is a share of one CPU, so 148 is about one and a half CPUs, and the
  `cpu` line has the same unit. `memoryRatio` is `memoryBytes` (without the page cache) of `memoryLimitBytes`;
  Docker reports the host's memory as the limit of a container without one. The three memory fields are `null` while
  the container is between restarts and reports a limit of 0. `restarts` counts the restarts within
  the range, `null` when the container sends no restart count; `restartsTotal` is Docker's own count. `id` is the
  short container ID.
- The `cpu` and `latency` lines have at most 72 points, by the same step rule: `bucketSeconds` is 60 for `1h`, 300
  for `6h`, 3600 for `24h`, 10800 for `7d`, and 43200 for `30d`. The host and service screens draw their charts with
  the finer buckets of the window.

### `GET /api/v1/metrics/hosts/{host}` and `/services/{service}`

One host or service in detail, with its card as on the overview. A service takes `environment` for that environment
only; left out, it covers the service in every environment, as the links from lists, alerts, and traces ask, which
name none (VEY-111). Both answer `404` when nothing arrived in the range.

- **Host.** `cpu` (total, user, system, iowait as shares), `memory` (used, cache as shares), `disks`, `network`
  and `diskIo` (bytes per second, by direction), `load` (1m, 5m, 15m), and `containers`: the Docker containers on
  the host that sent within the range, by name, each as on the overview, with `restarts` counted over the range.
  `fillingDisks` counts the disks that fill at their pace and `restartingContainers` the containers that restarted
  within the range, counted on the server (VEY-68). `programs` holds the programs on the host (ADR 0040), `null`
  when it sends none: `programs`, the 20 using most memory now, each with `name`, `memoryBytes`, `peakMemoryBytes`,
  `memoryChangeBytes` over the range, `cpuRatio` (share of the host's CPUs over the last five minutes), `processes`,
  and its `memory` and `cpu` lines; `othersCount` and `othersMemoryBytes` add up the rest. With `simple=true`, the
  Simple view of the host's page, `programs` holds only the five biggest and the others count the rest, so the page
  lists them without hiding any (ADR 0058).
- **Service.** `latency` (p50, p95, p99 in seconds), `requests` (ok, 4xx, 5xx per second), `routes` (the busiest
  ten in the last five minutes, with `requestsPerSecond`, `p95Seconds`, `serverErrorRatio`, and `marks`), `resources` (cpu
  share, memory bytes), `runtime` (garbage collections per minute, thread pool queue, threads), and
  `instanceNames`. `slowestRoutes` holds up to five routes, the slowest first by `p95Seconds`, picked from every
  route and not only the busiest ten, for the Simple view (VEY-68). With `simple=true`, the Simple view of the
  service's page, `routes` holds only the busiest five, so the page lists them without hiding any (ADR 0058).
  While the service has an open `error-rate` or `latency-p95` alert, `routes` lists the routes behind it first
  (VEY-201), each with `marks` saying why: `errors` when its `serverErrorRatio` is at the error alert's threshold
  or past it, `slow` when its `p95Seconds` is at the latency alert's; then the busiest. `marks` is empty
  otherwise.
- **A service that sends only logs** answers `404` here. Its screen then tells it from its logs instead, with
  `GET /api/v1/logs/summary` for that service and range: its records, errors, and their share, one chart of both,
  and in the Advanced view its records per level (VEY-112).

### `GET /api/v1/metrics/services/{service}/latency-map`, `/routes`, `/route`

The Advanced instruments of a service's routes (ADR 0058), from its `http.server.request.duration` histograms.
Each takes `environment`, the window, and `steps`, and answers `404` when the service sent no request durations
in the window. Durations are in milliseconds. "Usual" is the period of equal length just before the window.

- **`latency-map`** also takes `route` and `method` for one route. It answers `boundsMs`, the histogram's bucket
  bounds, and `columns`, one per step, each with `at`, `counts` (one per bucket and one past the last bound),
  `requests`, and `p95Ms`; with `requests` over the window and `maxCount`, the fullest cell, for the colours.
- **`routes`** lists every route, at most 500 (five with `simple=true`), with `total` saying how many there are.
  Each row has `method`, `route` (`(none)` without one), `requests`, `requestsPerMinute`, `errorRatio` (5xx),
  `p50Ms`, `p95Ms`, `p99Ms`, `totalSeconds` and `shareOfTime` (from the bucket middles), `usualRequestsPerMinute`,
  `usualP95Ms`, and `p95`, a sparkline over the whole window. `sort` is `route`, `requests`, `errors`, `p50`,
  `p95`, `p99`, or `share`, with a minus in front for descending; `-p95` by default; `400` for any other.
  `pickFrom` and `pickTo` narrow the figures to a part of the window, as a brush picks it; the sparklines keep the
  whole window. A pick that does not start before it ends is `400`. `pickLowMs` and `pickHighMs` narrow them to a
  heat map cell's band of durations: only the histogram buckets wholly inside it count. Each is from 0 to 86400000, a
  day, and `pickLowMs` must be below `pickHighMs`; anything else is `400`.
- **`route`** needs `route` (`400` without it) and takes `method`. It answers the route's `row`, as above,
  `usualErrorRatio`, `latency` (p50, p95, p99 per step), and `requests` (ok, 4xx, 5xx per minute).

```json
{ "range": "6h", "bucketSeconds": 300, "sort": "-p95", "total": 14,
  "from": "2026-11-26T06:00:00Z", "to": "2026-11-26T12:00:00Z",
  "pickFrom": "2026-11-26T06:00:00Z", "pickTo": "2026-11-26T12:00:00Z",
  "routes": [{ "method": "POST", "route": "/orders", "requests": 1840, "requestsPerMinute": 5.1, "errorRatio": 0.02,
               "p50Ms": 310, "p95Ms": 920, "p99Ms": 1800, "totalSeconds": 610, "shareOfTime": 0.61,
               "usualRequestsPerMinute": 4.6, "usualP95Ms": 460, "p95": { "label": "p95", "points": [] } }] }
```

### `GET /api/v1/metrics/databases/{engine}/{server}`

One database server in detail (ADR 0018), for example `/api/v1/metrics/databases/microsoft.sql_server/sql-prod-01`,
with its card as on the overview. `404` when nothing arrived in the range.

- **Lines.** `requests` (batch requests per second), `connections`, `blocked`, `deadlocks` (per point),
  `pageLife` (seconds), `longestQuery` (seconds, of any database), and `waits`: seconds waited per second, one
  line per wait category, the six largest, without the waits of idle sessions such as `SLEEP_*` and `WAITFOR`.
- **`databases`**, the largest first: `sizeBytes` (data and log), `logBytes`, `growthBytesPerDay` over the last
  day, `backupAgeSeconds` (`null` when never backed up), `ioLatencySeconds` (the average file read or write
  over the range), and `longestQuerySeconds`.
- **`jobs`**, the failed first: `failed`, `lastRun`, `durationSeconds`.
- **`topQueries`**: the latest report of the queries with the most total time, with `totalSeconds`, `executions`,
  `workerSeconds`, and `logicalReads`.
- **`overview`**: the figures the Overview tab tells beside its weather, from the lists as sent (VEY-68): `topWait`
  (the wait category that took the most time and its `share` of all, `null` when nothing waited), `lateBackups` (the
  databases, tempdb aside, without a full backup within 26 hours), `failedJobs`, and `oldestWraparound` (the
  PostgreSQL database closest to transaction ID wraparound, `null` for SQL Server).
- **PostgreSQL** (`/api/v1/metrics/databases/postgresql/pg-main`, VEY-33) reads the tested PostgreSQL configuration
  instead: `requests` is transactions per second, `connections` the connections to every database, and `blocked`
  the sessions waiting for a lock longer than 30 seconds; `pageLife`, `waits`, `jobs`, `running`, and `topQueries`
  are empty. It adds the lines `maxConnections`, `commits`, and `rollbacks` (per second), which are `null` for SQL
  Server. Each of `databases` adds `connections`, `transactionIdAge`, `wraparoundRatio` (that age of 2^31, from 0
  to 1), `liveRows` and `deadRows` of all its tables, `deadRowsRatio` (dead of all rows), and `vacuums` (of its
  tables over the last day); `logBytes`, `backupAgeSeconds`, and `ioLatencySeconds` are `null`. **`tables`** lists
  the ten tables with the most dead rows, the most first, each with `database`, `schema`, `name`, `liveRows`,
  `deadRows`, `deadRowsRatio`, and `vacuums` over the last day; it is empty for SQL Server.
- **`system=true`** (VEY-64, VEY-66) lists what the server does for itself; without it the server leaves those rows
  out before it cuts any list to its limit, so the rows sent are the applications': on `databases`, the engine's own
  (SQL Server's master, model, msdb, tempdb; PostgreSQL's postgres and templates); on `jobs`, those SQL Server sets
  up, such as `syspolicy_purge_history`; on `topQueries`, statements in a system database or that read only the
  catalog, DMVs, system tables, or server properties, such as SSMS's Object Explorer and change tracking's cleanup;
  on `tables`, catalog tables. What was left out is counted in `hiddenDatabases`, `hiddenJobs`, `hiddenTopQueries`,
  and `hiddenTables`, each with `count` and up to 20 `names` an alert can be about, such as `msdb`. With
  `system=true` the rows carry `system`, and the server's own statements are ranked apart, so they never push the
  applications' out of a list. The `queries`, `jobs`, `storage`, `indexes`, and `server` reads below take the same
  parameter. Alerts watch every row either way. The screen never filters what it receives.

### `GET /api/v1/metrics/databases/{engine}/{server}/overview`

A SQL Server's Overview tab in one read (ADR 0025), as the Console Overview is (ADR 0023). It takes `range` or `from`
and `to` like the other database reads, and `system`; `400` for a window that is not positive or longer than 31 days,
`404` when the server sent neither metrics nor live reads. Lines have one value per bucket of the window, in the steps
of the database screen (at most 180 buckets: minutes up to six hours, whole hours beyond), `null` where nothing was
measured.

- **`from`**, **`to`**: the window.
- **`machine`**: `version`, `updateLevel` (`null` for RTM), `edition`, `osName` and `osRelease` (from
  `sys.dm_os_host_info`, `null` on Azure SQL Database), `cpus`, `memoryBytes` (the machine's physical memory),
  `startedAt` (worked out from the uptime), `uptimeSeconds`, `databases` (those in `inventory`), and `platform`
  (`sqlserver`, `managed-instance`, `azure-sql-database`, or `null` before the agent reported it).
- **`figures`**: `cpu` (SQL Server's share, 0 to 1), `sqlMemory` (bytes), `sessions` (user connections), `blocked`,
  `size` (every database's data and log files, bytes), `lastFullBackupSeconds` (the oldest last full backup of the user
  databases the backup rule judges), `batchRequests` (per second), and `volumeFree` (the fullest volume's free share,
  with its `volume`). Each has `value` (now, at the end of the window), `line`, and `change`: the window's average
  against the equally long period before, as a share of what it was (`0.12` is 12 % more) or, for `cpu` and
  `volumeFree`, as a difference of shares; `null` without a period before. `lastFullBackupSeconds` has no line or
  change.
- **`performance`**: `bucketSeconds`, `starts`, and per bucket `cpu`, `sqlMemoryRatio` (SQL memory of the machine's; the memory SQL Server has
  committed, or the receiver's usage when the agent does not send it),
  and `waitMsPerSecond`.
- **`counters`**: `batchRequests` and `compilations` (`per second`), `pageLife` (`seconds`), and `waits`
  (`ms per second`), each the average over the window with its `change`.
- **`io`**: `readBytesPerSecond` and `writeBytesPerSecond` over the window, and `readLine` and `writeLine`.
- **`waits`**: `totalSeconds` and the five `types` that waited longest, then `Other`, each with `category`, `seconds`,
  and `share`. Idle waits, such as `SLEEP_*` and `WAITFOR`, are left out.
- **`storage`**: `totalBytes`; `growth24hBytes`, `growth7dBytes`, and `growth30dBytes`; `line`, the total per day over
  the last 30 days; the eight `largest` databases with `bytes`, `growth24hBytes`, and `growth7dBytes`; and the
  `volumes` with `name`, `sizeBytes`, `freeBytes`, `freeRatio`, and `daysUntilFull` at the pace of the last week, as
  the Storage tab.
- **`inventory`**, the largest first: each database's `dataBytes`, `logBytes`, `growthPerDayBytes` over the last day,
  `state`, and `recoveryModel`. Without `system=true` the server's own databases are left out of `inventory` and
  `largest`.
- **`blocking`**: the `chains` of the newest live read, when it is at most two minutes older than `to`, each with the
  `headSessionId`, its `database`, `login`, `host`, `waitType`, `waitSeconds`, and `statement`, the `blockedCount`
  behind it, and every `blocked` session with its `waitType` and `waitSeconds`, the nearest first; `blockedLine`; and
  the `deadlocks` of the window.
- **`coverage`**: each area of ADR 0020 (`activity`, `waits`, `queries`, `storage`, `backups`, `jobs`, `events`,
  `configuration`, `availability`), whether it is `delivering` (data in the last 15 minutes; an hour for events, which
  arrive only when they happen; 26 hours for the configuration, which Veyra keeps once a day per value), its
  `lastSeen`, and, when it does not deliver, the `missingPermission` that `/permissions` reports for it. An area with
  nothing to report, such as jobs on a server without enabled jobs, shows as not delivering.

### `GET /api/v1/metrics/databases/{engine}/{server}/live`

The server's Live tab (ADR 0020): its newest read of busy sessions, or with `at` (an ISO 8601 time) the read at or
before that moment, within two minutes of it. `404` when the server sent neither reads nor metrics.

- **`sampledAt`**, **`ageSeconds`**: when the read was made and how old it is; `null` without a read.
- **Filters** (VEY-66): `database`, `program`, `host`, `login`, and `wait` list only the sessions with every value
  given, and the chains with at least one of them. The tiles and findings stay the whole server's.
- **`tiles`**: batch requests per second with its line over 15 minutes, `blocked` with its line,
  `longestRequestSeconds` and its `longestRequestSession`, `oldestTransactionSeconds` and its session,
  `grantsWaiting`, `tempdbFreeRatio`, `tempdbSizeBytes`.
- **`findings`**, the worst first: `kind`, `severity` (`ok`, `caution`, `warning`), `title` and `detail` in words for
  anyone, `advanced` in SQL Server's terms, the `session` it is about, and `actions` (`copy` a statement such as
  `KILL 88;`, a program's `logs`, a `session`'s panel).
- **`blocking`**: the chains, each `session` with how many are `waiting` behind it and its `children`.
- **`running`**: the sessions of `sessions` with a request running now, the longest first (VEY-68).
- **`sessions`**: every busy session that meets the filters with its status, wait, blocker, transaction, tempdb, grant,
  hashes, `name` (what the statement does, in words), and `text`.
- **`chained`**: the other sessions of the chains listed, so a chain still names who blocks whom; empty without
  filters.
- **`waits`**: every wait type the sessions wait on, with its `category`, `simple` words, `meaning`, and `causes`.

### `GET /api/v1/metrics/databases/{engine}/{server}/queries`, `/queries/{queryHash}`, `/plans/{planHash}`

The Queries tab and a statement's page (ADR 0020). `queries?range=` lists up to 100 statements, ranked by `sort`:
`totalTime` (the default), `cpu`, `reads`, `runs`, or `timePerRun`; any other value is `400`. The server ranks
before it keeps the 100, so the statement that reads the most is listed even when 100 others took more time (VEY-66).
With `system=true` up to 100 of the server's own are listed apart (VEY-64); without it they are counted in
`hiddenStatements`. With `simple=true` only the statements with a finding are listed, up to 100 by `sort`: each
statement's newest plan is read before the cut, so one outside the busiest is still found (VEY-67). `busiest` is the
statement that took the most time, which the Simple view names when none shows a problem. Each has `name`, `text`,
`database`, `totalSeconds`, `executions`, `cpuSeconds`, `reads`, `perRunSeconds`, `plans`, and `findings` (`kind`,
`severity`, `title`, `detail`, `fix`, `script`); Veyra's agent is counted apart.
`queries/{queryHash}?range=` adds `points` per bucket with the plan that ran most, `plans` with their per-run
figures, `operators`, and `warnings`, and `callers` from the live view; `404` when it did not run in the range.
The tab also lists `queryStore`: each user database, whether it keeps Query Store, and the statement that turns it on,
and `queryStoreOff`, those without it (VEY-68); the page adds `callerSamples`, how many reads saw any program run it,
and `history`, its Query Store intervals, and `waits` by category.
`plans/{planHash}` returns a captured plan as a `.sqlplan` file; `404` when Veyra holds none.

A statement's page also has `advice`, the tuning advisor's (ADR 0044), the worst first: `kind`, `severity`, `title`,
`why`, `fix`, `script` (null without one), `share` of the server's statement time it can save at most, and `index`,
the index it adds or extends (`database`, `table`, `keys`, `includes`, `extends`) or null.

### `GET /api/v1/metrics/databases/{engine}/{server}/tuning`

What to do first on the server (ADR 0044): the advice of its 30 busiest statements over `range` (or `from` and `to`),
leaving out the agent's own and the server's housekeeping, merged and ranked. Index advice is merged per table and
keys and checked against the indexes the agent read in the last two days, so it extends an index rather than adding a
near copy, and is left out when an index already covers it. `items` lists each fix's `advice` (`kind` is `index` for
an index merged from several statements), the `statements` it helps (`queryHash`, `name`, `seconds`), and their
`seconds` and `share` of `serverSeconds`; warnings first, then by time. `simple=true` keeps the first 5; at most 20
otherwise. `statementsRead` says how many statements were advised on.

### `GET /api/v1/metrics/databases/{engine}/{server}/blocking`

The Blocking tab over `range` (ADR 0020): `episodes`, the newest first, each with `start`, `end`, the `head`
blocker's session, `program`, `host`, whether it was `sleeping`, its statement, `mostWaiting`, `longestWaitSeconds`,
`waitingPrograms`, and a `summary` sentence; and `deadlocks`, each with `at`, a `summary`, its `processes` (session,
program, host, login, database, `victim`, the lock it waited for, statement) and `resources` (holders and waiters).

### `GET /api/v1/metrics/databases/{engine}/{server}/waits` and `/waits/statements`

The waits heat map of a SQL Server (ADR 0058, ADR 0020 area 3).

`waits` reads the server's `sqlserver.os.wait.duration` running totals: the seconds waited per step, from a week
of hours by default (`range` defaults to `7d`). It takes the window, `steps`, `group` (`type`, the default, or
`category`), `system` (`true` lists the idle waits of the server's own tasks), and `limit` (1–100, 12 by default;
`400` outside). Rows come the most waited first, each with `key`, `category`, `simple` (what it means),
`types`, `seconds`, `averageSeconds`, `cells` (one per step in `starts`, `null` where nothing arrived), and
`system`; `total` counts the rows before the limit and `maxSeconds` is the fullest cell. No waits in the window is
`404`.

`waits/statements` answers what waited in a pick of it: `from` and `to` (or `range`; the last hour by default),
and `type`, repeated, for the wait types picked (every type without it). It reads the live view's waiting sessions,
every 30 seconds, at most `maxRead` (100,000) of the newest; each read counts as up to 30 seconds waited. Statements
come by `sort`: `waited`, `runs`, `average`, `longest`, `sessions`, or `plans`, with a minus for descending
(`-waited` by default), sorted before the cut, so the top by any column is the top of every statement that waited
in the reads read; `limit` is 1–100, 20 by default. Each has `queryHash` (it opens on the Queries tab),
`database`, `name`, `text`, `waitedSeconds`, `samples`, `sessions`, `runs` and `averageWaitMs` where the server
reported its runs, `longestWaitMs`, `waitTypes`, `plans` (plan hashes, each opening its plan), `blockedBy` (the
session that blocked it most often, with its program, host, and statement), and the plan's `findings` and the tuning
advisor's `advice` where there is data (ADR 0044). A person whose teams hide SQL text gets "hidden for your teams" in
`text` and the blocker's `text` (ADR 0047). SQL Server gives some work no query hash, such as BACKUP, RESTORE, and
DBCC; such work is a row of its own command (VEY-244): `queryHash` is empty, `command` names it (`BACKUP DATABASE`),
and it has no runs, plans, or advice. Every row has `program`, the program that ran it most often.

### `GET /api/v1/metrics/databases/{engine}/{server}/storage`

Each database in full (ADR 0020): state, recovery model, settings, log use and virtual log files, `files`, backups
with the log chain, the last full backup's duration, size, and destination, the last good CHECKDB, damaged pages, and
`findings` with the statement to fix each; the `volumes` with their free space and `daysUntilFull`; and server-wide
`findings`. Without `system=true` the server's own databases are left out with their findings, counted in
`hiddenDatabases` and `hiddenFindings`. `needsDoing` holds the server-wide findings and the listed databases' in one
list, the warnings first, each with its `database` (`null` for the server's own), for the Needs doing panel
(VEY-68). `404` before the server's first storage read.

### `GET /api/v1/metrics/databases/{engine}/{server}/indexes`

Index and statistics advice (ADR 0020): `findings` with the statement to run, and the 100 largest `indexes` with
their keys, size, reads, writes, and lock escalations since SQL Server started. Without `system=true` the system
databases are left out of both before the cut to 100, counted in `hiddenIndexes`. With `simple=true` only the five
worst `findings` are sent, and no `indexes`, as the Simple view shows (VEY-67).

### `GET /api/v1/metrics/databases/{engine}/{server}/server`

The server as a whole over `range` (ADR 0020): version, update level, edition, uptime, whether it is out of support,
CPU of SQL Server and of others now and as lines, runnable tasks, workers, memory, grants waiting, dumps of the last
day, SQL Server Agent, batch requests now and usual for this hour of the week, the 15 wait types with the most time
explained, and `findings`. Without `system=true` idle waits are left out of `waits`, counted in `hiddenWaits`; the
findings read every wait. `404` when it sent nothing in the range.

### `GET /api/v1/metrics/databases/{engine}/{server}/jobs`

The server's SQL Agent jobs (ADR 0020): `jobs`, those that need a look first, each with `failed`, `lastRun`,
`lastSeconds`, `runningSeconds`, `nextRun`, `late`, `usualSeconds`, and the `runs` of the last week with their
`steps` and messages, and `needsLook`: the last run failed, it is late, or it has run at least five minutes and twice
its usual time; and `hiddenJobs`, those SQL Server set up itself, left out without `system=true` (VEY-66). With
`simple=true` only the jobs that need a look are listed; `enabled` counts the jobs listed before that, so the Simple
view can tell a server without jobs from one whose jobs are all well (VEY-67).

### `GET /api/v1/metrics/databases/{engine}/{server}/events`

The server's `system_health` events over `range` (ADR 0020), the newest first: `at`, `name`, `severity`, `words` for
anyone, `error`, `errorSeverity`, `wait`, `message`, and `own`, `true` for a security record of one of the Veyra
agent's own sessions, which needs nothing (VEY-97). With `simple=true` the events whose `severity` is `ok` are left
out, as the Simple view shows (VEY-67). Storage leaves them out before it reads the newest 1,000 records of the
range (VEY-68), so an event that needs something is found behind any number of quiet ones.

### `GET /api/v1/metrics/databases/{engine}/{server}/availability`

The server's Availability Group `replicas` (role, healthy), `databases` (queue, lag, synchronizing), `logShipping`
(side, behind, delay), and cluster `nodes` (state, owner) (ADR 0020); empty lists for a server without them.
`trouble` says in words each replica that is not healthy, each database that is not synchronizing, and each log
shipping that is behind (VEY-68).

### `GET /api/v1/metrics/databases/{engine}/{server}/backups`

The server's backup history (ADR 0025), from the backups the agent reads from `msdb` every 5 minutes. It takes `range`
or `from` and `to`, and `system`; `400` for a window that is not positive or longer than 31 days, `404` when the
server sent neither backups nor backup ages. Days are UTC.

- **`from`**, **`to`**: the window. **`selfManaged`**: `true` for Azure SQL Database and Managed Instance, which back
  up by themselves and keep no `msdb` history the agent reads.
- **`backups`**: those that finished in the window, the newest first, at most 500: `database`, `type` (`full`,
  `differential`, `log`), `startedAt`, `finishedAt`, `seconds`, `bytes` and `compressedBytes` (`null` when `msdb`
  recorded none), `copyOnly`, and `device` (the file or URL it went to).
- **`days`**: every day the window touches, the oldest first, each whole day counted: `day` (`yyyy-MM-dd`) and for
  `full`, `differential`, and `log` the `count` and the `seconds` they took together.
- **`grid`**: the 7 `days` up to the day of `to`, and each of the `databases` with one `cells` entry per day: `full`
  and `differential` (whether one finished) and `log` (how many).
- **`freshness`**, the worst first: each database's `fullAgeSeconds`, `diffAgeSeconds`, `logAgeSeconds` (`null` in
  simple recovery), `recoveryModel`, `state`, and `policy`, a sentence such as "Full backup within 26 h, critical after
  50 h; log backup within 1 h, critical after 4 h". The `state` uses the backup rules' thresholds as saved on Settings,
  so it agrees with the alerts: `critical` or `warning` when a threshold is passed, or when a database never had a full
  backup; `ok`; or `ignored` when no rule judges it, such as a database the backup-age rule ignores on purpose.

tempdb is never listed. Without `system=true` the server's own databases are left out of every part.

### `GET /api/v1/metrics/databases/{engine}/{server}/configuration`

The server's configuration and security posture (ADR 0020, area 13): `settings` (`name`, `value`, `recommended`),
`findings` with their fix, the `sysadmins`, and the `changes` of settings and sysadmin members in the last 30 days, the
newest first (`at`, `item`, `from`, `to`).

### `GET /api/v1/metrics/databases/{engine}/{server}/permissions`

What the monitoring login may not read (VEY-58): `reported` (whether the agent reported its permissions in the last 15
minutes), `login`, `platform`, the `gaps` (each `permission`, the `tabs` it leaves empty, and what Veyra `reads` with
it), and the `script` that grants every missing permission, `null` for none.

### `GET /api/v1/metrics/names` and `/chart`

The metric browser. `names` takes `search` (part of the name, ignoring case) and `environment` (the names that
environment sent, within your teams' environments) and answers each name with its `kind`
(`Gauge`, `Sum`, `Histogram`), `unit`, `description`, number of `series`, and the services or hosts that send it.

`chart` takes:

| Parameter | Default | Meaning |
| --- | --- | --- |
| `name` | required | The metric name; `400` without it, `404` when no series has it in the range |
| `show` | by kind | `value`, `rate`, `p50`, `p95`, or `p99`. Histograms default to `p95`, growing sums to `rate` |
| `split` | none | An attribute key, such as `http.route`, `service.name`, or `host.name`: one line per value |
| `service`, `host` | all | Only the series of this service or host |
| `environment` | all | Only the series of this environment, within your teams' environments, from Explore's `env:` term |

The answer carries the `unit` (with `/s` for rates), `splitKeys` (every attribute key the series have, to split by),
and at most eight `lines`, the highest first; the others are left out, not folded into one line.

```json
{ "lines": [{ "label": "web-01", "latest": 1.6, "average": 1.21, "highest": 2.4,
              "points": [{ "at": "2026-11-26T11:00:00Z", "value": 0.9 }] }] }
```

Each line's `latest` is its last value, `average` the average of its points that have a value, and `highest` the
highest of them (ADR 0029), in the line's unit and worked out on the server from the points it carries; `null` when
no point has a value. Every chart line the API answers carries them, also on the host, service, and incident
screens.

## Resources: `/api/v1/resources`

The Console look's Resources lists (ADR 0022): every service, host and container, and database server whose metrics
are kept, a page at a time, worst first. Each list is an inventory: a block that sent metrics stays listed for as long
as its series are kept (30 days), and is **silent** when nothing arrived from it for `Veyra:Query:SilentAfterHosts`
(5 minutes, also for containers and database servers) or `Veyra:Query:SilentAfterServices` (2 hours). So a machine
that stopped is listed and counted, never missing. Silence is judged against now, whatever the window.

Every list takes:

| Parameter | Default | Meaning |
| --- | --- | --- |
| `environment` | all | One environment. Services must name it; hosts, containers, and database servers that name none belong to every one |
| `range`, `from`, `to` | `6h` | The window of the figures, as for the metrics endpoints; `400` beyond 31 days |
| `health` | all | `ok`, `warning`, `critical`, `unknown`, or `silent`; repeat it or separate with commas for several |
| `search` | none | Text the name must hold, in any case (for a database server, its server) |
| `sort` | `worst` | `worst` or `name`; any other value is `400` |
| `cursor` | none | The `next` of the previous page, with the same filters; one Veyra did not issue is `400` |
| `limit` | 50 | Items per page, 1 to `Veyra:Query:MaxPageSize` |

- **Health** is `Ok`, `Warning`, `Critical`, or `Unknown`, from the open alerts only (ADR 0007); advice leaves it
  `Ok` (ADR 0061), and `silent` is apart.
- **Worst first** is critical, warning, silent, unknown, healthy, then by name. A silent item with an open alert
  ranks by its alert.
- **The header** counts every item the filters keep, not only the page. `total` is the same count.
- **Changes** compare the window with the period of the same length just before it, in the same read: a rate or an
  amount as a share (`0.12` is 12 % more), a ratio in its own unit (`0.0012` is 0.12 percentage points). A change is
  `null` when the period before has no data.
- **The figures** cover the window, in the overview cards' buckets (at most 72, hourly rollups beyond six hours).

### `GET /api/v1/resources/services`

Takes `host` too: only services whose resources name that `host.name`.

```json
{ "header": { "total": 12, "healthy": 10, "critical": 1, "warning": 1, "silent": 1,
              "requests": 1240000, "requestsChange": 0.12, "errorRatio": 0.0038, "errorRatioChange": 0.0012,
              "p95Seconds": 0.214, "p95Change": 0.0, "instances": 28, "hosts": 9 },
  "items": [ { "name": "CustomerSync", "environment": "production", "health": "Critical", "silent": false,
               "requestsPerMinute": 680, "p95Seconds": 0.108, "errorRatio": 0.084, "instances": 3,
               "hosts": ["docker-02"], "lastSeenAt": "2026-11-26T11:59:02Z", "requests": [652.5, 680.1] } ],
  "total": 12, "next": null }
```

- `requests`, `errorRatio`, and `p95Seconds` come from the OpenTelemetry SDK's `http.server.request.duration`;
  `errorRatio` is the share answered with a 5xx status. A service that does not send it, such as a worker without
  HTTP, has `null` for all three and its changes, and a `requests` line of `null`s. The header's `p95Seconds` adds up
  the histograms whose bounds agree with the first.
- `requests` per item is 24 numbers, oldest first: requests per minute in each 24th of the window. Where the buckets
  are wider than a 24th, a slice repeats its bucket's rate.
- `instances` counts `service.instance.id`, or the host where a series has none; `hosts` lists the `host.name` of the
  service's resources.
- `lastSeenAt` is when its metrics last arrived, to within a minute.

### `GET /api/v1/resources/hosts`

Takes `kind` (`host` or `container`) and `state` (`online` or `silent`) too.

```json
{ "header": { "known": 12, "online": 11, "containers": 6, "cpuAverage": 0.31,
              "cpuBusiest": { "name": "payments-5c2", "ratio": 0.71 }, "memoryAverage": 0.58,
              "memoryFullest": { "name": "payments-5c2", "ratio": 0.82 },
              "disksFilling": 1, "disksFillingFirst": { "host": "sql-01", "mount": "D:", "hoursLeft": 38 } },
  "items": [ { "name": "sql-01", "kind": "host", "os": "Windows", "parent": null, "health": "Critical",
               "silent": false, "cpuRatio": 0.24, "memoryRatio": 0.51, "fullestDiskRatio": 0.89,
               "runs": ["SQL-PROD-01"], "runsCount": 1, "lastSeenAt": "2026-11-26T11:59:40Z" } ],
  "total": 18, "next": null }
```

- `known` and `online` count hosts; `containers` counts containers. A host is one item whatever environments its
  series name; a container is one item per host it runs on, with that host as `parent`.
- `cpuRatio` is the window's average; `memoryRatio` and `fullestDiskRatio` their newest value in it. A container's
  `cpuRatio` is of one CPU, so above 1 when it uses more, and its memory is of its limit; it has no disks.
- `runs` names up to three services, database servers, and containers whose series name the host, alphabetically;
  `runsCount` counts them all. A container runs nothing.
- `disksFilling` counts the hosts with a disk full within 30 days at the pace of the last day; `disksFillingFirst`
  is the soonest, `null` when none is filling.

### `GET /api/v1/resources/databases`

Takes `engine` (such as `microsoft.sql_server` or `postgresql`) and `system` too: with `system=true` the servers'
own databases, such as master or postgres, are counted.

```json
{ "header": { "servers": 6, "silent": 1, "databases": 35, "dataBytes": 1.2e12, "growthBytes": 4.1e9,
              "lateBackups": 1, "lateBackupFirst": { "server": "SQL-PROD-01", "database": "Reporting" },
              "blockingChains": 3, "blockingServer": "SQL-PROD-01" },
  "items": [ { "engine": "microsoft.sql_server", "server": "SQL-PROD-01", "version": "SQL Server 2022 CU14",
               "health": "Warning", "silent": false, "databases": 13, "sizeBytes": 6.4e11,
               "growthBytesPerDay": 2.1e9, "lastFullBackupAgeSeconds": 21600, "lateBackups": 1,
               "blockingChains": 3, "cpuRatio": 0.28 } ],
  "total": 6, "next": null }
```

- `sizeBytes` adds up the databases' files at the end of the window; `growthBytesPerDay` their growth at the pace of
  the last day. The header's `dataBytes` and `growthBytes` (per day) add up the servers'; `null` when none reports.
- `lastFullBackupAgeSeconds` is the longest any database, tempdb aside, has gone without a full backup;
  `lateBackups` counts those without one within 26 hours, as the backup-age rule's default warning. PostgreSQL's
  receiver sends no backups, so both are `null` for it. `lateBackupFirst` is the late database that has gone longest.
- `blockingChains` counts the head blockers in the server's newest live read (ADR 0020) of the window's last minute;
  `null` without such a read, as for PostgreSQL or a server the agent does not read live.
- `version` and `cpuRatio` (SQL Server's own CPU, the window's average) come from the agent's
  `sqlserver.server.info` and `sqlserver.cpu.sql.ratio`; `null` for PostgreSQL.

## Things: `/api/v1/things`

The menu and a thing's page (ADR 0058). A thing is a service, database server, host, container, job, or check. Its
ID is `kind:environment:name`, with an empty environment for one that names none, and the name its page addresses it
by:

| Kind | Name | Example ID |
| --- | --- | --- |
| `service` | `service.name` | `service:production:checkout` |
| `database` | Engine and server | `database:production:microsoft.sql_server SQL-01` |
| `host` | `host.name` | `host::web-01` |
| `container` | `host.name/container.name`, or `container.name` alone | `container::web-01/shop-api` |
| `job` | The job's `id` from `GET /api/v1/jobs` | `job:production:WyJ0cmFjZSIs...` |
| `check` | The check's `id` from `GET /api/v1/uptime/checks` | `check:production:0199f2d4-...` |

A container named with its host is that host's container, as its page `/containers/web-01/shop-api` shows it; named
alone, it is every container of that name, as pins made before containers had pages name it.

A thing is read under the area of its kind's list, so it is seen exactly when its list is: Metrics for services,
hosts, and containers; Databases for database servers; Jobs for jobs; Uptime for checks. Within it, a thing the
person's teams do not see is not found (ADR 0047). Health comes from open alerts only, as on the lists: a service's
of its environment, a host's, database server's, or container's of any, a job's those of its server that name the job.

### `GET /api/v1/things`

Inventory's list: every thing the person sees, of every kind together, worst first. Takes `environment`, `kind` and
`health` (each repeated or separated by commas), `search`, `cursor`, and `limit` (1 to `Veyra:Query:MaxPageSize`,
50 by default).

```json
{
  "counts": { "services": 1, "databases": 1, "hosts": 0, "containers": 0, "jobs": 0, "checks": null },
  "total": 1,
  "items": [
    {
      "id": "database::microsoft.sql_server SQL-01",
      "kind": "database",
      "name": "microsoft.sql_server SQL-01",
      "label": "SQL-01",
      "detail": "microsoft.sql_server",
      "environment": null,
      "health": "Critical",
      "silent": false,
      "criticals": 1,
      "warnings": 1,
      "rule": "db-backup-age",
      "area": "backups",
      "lastSeen": "2026-12-03T11:59:00+00:00"
    }
  ],
  "next": null
}
```

- The order is the resource lists': critical, warning, silent things, then the rest, by name within each. Health
  comes from open alerts, matched as on the thing's summary and its pin, so the three agree: `Critical`, `Warning`,
  or `Ok`, where advice never counts (ADR 0061). `criticals` and `warnings` count its open alerts at those levels.
- `kind` is one of the kinds above; `health` takes `critical`, `warning`, `ok`, and `silent`, as the resource
  lists do. `search` matches the name a person knows the thing by, in any case.
- `counts` counts each kind under the other filters, for the kind chips; `null` for a kind whose area the person may
  not view. Those kinds are never listed.
- `label` is the name people know: a database server's server, a job's or check's own name. `detail` says where
  it is: a host's operating system, a container's host, a database server's engine, a job's service or server, a
  check's target.
- `rule` and `area` are the thing's worst open alert, the oldest among equals, and the area of its page it lights.
- Jobs are those of the last 6 hours, as the counts read them. Jobs and checks are never silent.
- `400` for a kind, health, limit, or cursor the list does not know.

### `GET /api/v1/things/{kind}/summary`

Takes `name` and `environment`. A job's or check's name holds its environment, so it may be left out.

```json
{
  "kind": "database",
  "name": "microsoft.sql_server SQL-01",
  "environment": "production",
  "health": "Critical",
  "criticals": 1,
  "warnings": 1,
  "areas": [
    { "area": "now", "health": "Critical", "alerts": 2 },
    { "area": "backups", "health": "Critical", "alerts": 1 },
    { "area": "storage", "health": "Warning", "alerts": 1 },
    { "area": "live", "health": "Ok", "alerts": 0 }
  ]
}
```

- `health` is `Critical`, `Warning`, or `Ok`: the worst open alert's, where advice never counts (ADR 0061).
  `criticals` and `warnings` count the open alerts at those levels.
- `areas` holds every area of the kind. `now` comes first, with the worst of all the thing's open alerts and their
  number; the rest follow worst first, and alike ones keep the kind's order. An area's `health` is `Critical`,
  `Warning`, `Advice`, or `Ok`: advice lights its area's dot blue without counting against the thing's health:

  | Kind | Areas, in order |
  | --- | --- |
  | `service` | `now`, `routes`, `runtime`, `dependencies`, `logs`, `checks` |
  | `host` | `now`, `resources`, `programs`, `containers`, `dependencies`, `checks` |
  | `database` (SQL Server) | `now`, `live`, `queries`, `blocking`, `backups`, `storage`, `jobs`, `events`, `server` |
  | `database` (PostgreSQL), `container`, `job`, `check` | `now` |

- Each rule names its area: `error-rate`, `latency-p95`, and `n-plus-one` are `routes`; `disk-space` and
  `disk-filling` are `resources`. A database rule's area is its area of `GET /api/v1/alerts/areas`, except that
  `databases` splits: backup age, log backup age, and the log chain are `backups`; volume space, a full log, VLFs, and
  wraparound are `storage`; the rest are `server`. Any other rule is `now`'s.
- `400` without a name; `403` when the person may not view the kind's area; `404` for an unknown kind, an environment
  or a thing not seen, or a job or check that does not exist.

### `GET /api/v1/things/counts`

Takes `environment`; every environment the person sees when omitted (`404` for one they do not).

```json
{ "services": 12, "databases": 3, "hosts": 8, "containers": 21, "jobs": 5, "checks": null }
```

- Each count is its list's total without filters: `GET /api/v1/resources/services`, `/databases`, `/hosts` (hosts
  and containers apart), `GET /api/v1/jobs` (the last 6 hours), and `GET /api/v1/uptime/checks`.
- `null` for a kind whose area the person may not view.

### `GET /api/v1/things/states`

Takes `id`, repeated, 1 to 20 things' IDs; anything else, or an ID that is not a thing's, is `400`.

```json
[
  { "id": "service:production:checkout", "health": "Critical" },
  { "id": "host::web-01", "health": "Ok" }
]
```

- The answer keeps the order asked. A thing the person does not see, or whose area they may not view, is left out
  without a word, as is a job or check that no longer exists.

## Display names: `/api/v1/display-names`

Labels people give things (ADR 0072): a service, host, database server, or container keeps its name in telemetry,
which stays its identity, and is shown by its display name.

### `GET /api/v1/display-names`

Any signed-in role may read it. The answer holds only the names of things the person's scope sees in some
environment (ADR 0047).

```json
{
  "items": [
    { "kind": "database", "name": "microsoft.sql_server sql-prod-01", "displayName": "Orders database" },
    { "kind": "host", "name": "ip-10-0-4-21", "displayName": "Payments host" }
  ]
}
```

### `PUT /api/v1/display-names`

Admins only; anyone else is `403`. The body names the thing and its display name:

```json
{ "kind": "host", "name": "ip-10-0-4-21", "displayName": "Payments host" }
```

- `kind` is `service`, `host`, `database`, or `container`; an uptime check has a name of its own, and any other
  kind is `400`. `name` is the thing's name as its id holds it, such as `microsoft.sql_server sql-prod-01`.
- The display name is trimmed, at most 100 characters, without control characters, `400` otherwise. It answers
  `200` with the stored name, or `204` when it was blank or `null`, which takes the display name away.
- A change is written to the audit trail (ADR 0041) as `veyra.things.display-name.changed`, with the name before and
  after.

## The Overview: `GET /api/v1/overview`

The Console look's Overview (ADR 0023) in one read, so every figure comes from the same moment and a refresh is one
request. Any signed-in role may read it. It takes `environment` (all when omitted) and the window as the resource
lists do: `range`, or `from` and `to`, 6 hours by default, `400` beyond 31 days or when `from` is not before `to`.
`databases`, `pipelines`, `services`, `hosts`, and `things` say how many rows of each table to answer, from 1 to 50,
12, 8, 8, 8, and 8 when omitted, `400` outside that: the screen asks for as many as fit in their tiles, so a tall
screen shows more (VEY-81, VEY-173).

`tiles` names the tiles on the board, comma-separated, such as `figures,activity,pipelines` (ADR 0046): only their
parts are read and built, and every other part of the answer is `null`. `figures` builds the figures; `activity`,
`ingestion`, `hostTrends`, `pipelines`, `collectors`, `databases`, `applications`, and `infrastructure` build the
part of that name; `needs`, `uptime`, `topology`, and `dataFlow` read their own endpoints and build nothing here. A
name the catalogue does not know is `400`. `needsYou` builds the Simple board's list, What needs you (ADR 0082): it
is a part of the read, not a tile a board can hold. Without `tiles` every part is built, as before tiles.

Nothing is worked out twice: the figures for services, hosts, and databases are the headers of the three resource
lists, read whole with no filter, and the request activity and host trends are the buckets those lists read. The
applications and infrastructure tables are the first pages of those same lists, so the screen reads no list again
(VEY-173); needs attention uses the home snapshot.

```json
{ "from": "2026-11-26T11:00:00Z", "to": "2026-11-26T12:00:00Z",
  "figures": {
    "services": { "healthy": 10, "total": 12, "critical": 1, "warning": 1, "silent": 1,
                  "thing": "service:production:orders-api" },
    "hosts": { "online": 11, "known": 12, "thing": "host::branch-01" },
    "databases": { "servers": 6, "databases": 35 },
    "requests": { "count": 1240000, "change": 0.12 },
    "errorRatio": { "value": 0.0038, "change": 0.0012, "thing": "service:production:payments-gateway" },
    "openAlerts": { "critical": 1, "warning": 2, "thing": "database::microsoft.sql_server sql-01" },
    "jobs": { "succeededRatio": 0.972, "runs": 180, "failed": 5, "thing": "job::WyJzcWxhZ2VudCIs…" },
    "availability": { "ratio": 0.9995, "change": 0.0001, "days": 30 } },
  "activity": { "stepSeconds": 60, "points": [ { "at": "2026-11-26T11:01:00Z", "requests": 1234, "errors": 12 } ] },
  "ingestion": { "stepSeconds": 60,
                 "points": [ { "at": "2026-11-26T11:01:00Z", "logs": 1200, "spans": 300, "points": 9000 } ] },
  "hostTrends": { "stepSeconds": 60,
                  "points": [ { "at": "2026-11-26T11:01:00Z", "cpu": 0.31, "memory": 0.58, "disk": 0.71 } ] },
  "pipelines": [ { "name": "Nightly backup", "server": "SQL-PROD-01", "engine": "microsoft.sql_server",
                   "lastRunAt": "2026-11-26T02:00:00Z", "durationSeconds": 12.0, "status": "Failed", "runs": 7,
                   "failedRuns": 1,
                   "jobId": "WyJzcWxhZ2VudCIsbnVsbCwibWljcm9zb2Z0LnNxbF9zZXJ2ZXIgU1FMLVBST0QtMDEiLCJOaWdodGx5IGJhY2t1cCJd" } ],
  "collectors": [ { "name": "Built in", "state": "Online", "lastSeenAt": "2026-11-26T11:59:50Z",
                    "version": "0.140.1", "queue": null } ],
  "databases": { "items": [ { "name": "Reporting", "server": "SQL-PROD-01", "engine": "microsoft.sql_server",
                              "state": "Online", "sizeBytes": 5.0e9, "growthBytesPerDay": 1.2e8,
                              "lastFullBackupAgeSeconds": 111600, "late": true, "connections": null } ],
                 "total": 35 },
  "applications": { "header": { … }, "items": [ … ], "total": 12, "next": "…" },
  "infrastructure": { "header": { … }, "items": [ … ], "total": 14, "next": "…" } }
```

- **Steps.** `activity`, `ingestion`, and `hostTrends` have one point per step, oldest first, in the overview cards'
  buckets: the shortest of 1, 5, 15, or 30 minutes up to six hours, or of 1, 3, 6, 12, or 24 hours beyond, that keeps
  a line at most 72 points. `at` is the step's start.
- **Services, hosts, databases.** As the resource lists' headers count them. `databases.databases` leaves the
  servers' own databases out.
- **Requests and error ratio.** From `http.server.request.duration`, as on the Services list. `count`, `value`, and
  both changes are `null` when no service sends it; a change is also `null` when the period before had none.
  `requests.change` is a share (`0.12` is 12 % more), `errorRatio.change` is in percentage points as a ratio.
- **Open alerts.** The critical and warning alerts open now, in the environment when one is chosen; advice is left
  out, as it never counts against health (ADR 0061).
- **Jobs.** Every finished job run that started in the window, from `storage.job_run` (ADR 0027): SQL Server Agent
  runs (ADR 0020, area 10) and runs recognised in traces alike. `runs` counts the finished runs, `failed` those that
  did not succeed (failed, retried, or cancelled); `succeededRatio` is `null` without runs. With an environment
  chosen, jobs whose sender names no environment count too, as on the resource lists. The jobs SQL Server set up for
  itself are left out, as the Jobs tab leaves them out.
- **Availability.** The share of the last 30 days, ending at `to`, in which no service had an open critical alert,
  read from the alert history: overlapping critical alerts count their time once; warnings, advice, and alerts on
  hosts, containers, and database servers do not count (ADR 0061). It is not an uptime probe. `change` compares it
  with the 30 days before, in percentage points as a ratio. `ratio` and `change` are `null` when no service is known.
- **Activity.** `requests` and `errors` (5xx answers) per step across every service with HTTP metrics; both `null`
  in a step no service measured.
- **Things.** A red or amber figure opens the worst thing behind it, never a list (ADR 0058), so five figures name
  it in `thing`, as `GET /api/v1/things` names things: `services` the first service with a critical alert open,
  else with a warning; `hosts` the first silent host, never a container; `errorRatio` the service that answered the most
  requests with a server error; `openAlerts` the thing of the worst open alert, critical first and then the first to
  open; and `jobs` the latest job with a failed run, those whose last run failed first. Each is worked out from the
  whole list the figure counts, within the person's scope, whichever tiles the board has; `null` when there is
  none, or when the worst open alert's thing has no page, as a container whose host is not known.
- **Ingestion.** The log records, spans, and metric points stored per step, from `storage.ingest_count_minute`
  (see [Ingestion](../architecture/ingestion.md)), by their own time: a record's timestamp, a span's start, a point's
  time. A step with nothing is `0`. With an environment chosen, only telemetry that names it counts. The whole
  `ingestion` is `null` for a person whose teams see only some blocks (see [Access](#access)).
- **Host trends.** The average CPU and memory in use of the hosts that measured the step, and the fullest real disk of
  any of them, each from 0 to 1; `null` in a step no host measured. Containers are not in it.
- **Pipelines.** The latest run of each job, failed ones first, then the latest first, at most `pipelines` (8 by
  default). `status` is `Succeeded`, `Failed`, or `Running`; a job the agent says runs now at the window's end is
  `Running`, with `lastRunAt` when it started and `durationSeconds` how long it has run. `runs` and `failedRuns`
  count its runs in the window. A SQL Server Agent job has its server in `server` and its engine in `engine`; a traced
  job has its service in `server` and `engine` `null`. `jobId` opens the job: `GET /api/v1/jobs/{jobId}`, and
  `/jobs/{jobId}` on the screen.
- **Collectors.** Veyra's agents, the built-in one first, with the state the Agents page shows (`NotConnected`,
  `Offline`, `ConfigurationFailed`, `Unhealthy`, `Online`), when each last polled, and its Collector version. `queue`
  is always `null` until agents report their exporter queue, rather than an invented number. The whole field is `null`
  for anyone but an Admin.
- **Databases.** Every database of every server on one page of at most `databases` (12 by default), worst first: a
  late backup or a state other than online first, then the largest. `total` counts them all. The servers' own
  databases are left out. `state` is SQL Server's state from the agent's storage read, such as `Online` or
  `Recovery pending`, `null` where it is not sent (PostgreSQL). `late` is a SQL Server database without a full
  backup within 26 hours, tempdb aside; `connections` is the database's connections now where the engine reports them
  per database (PostgreSQL), else `null`.
- **Services and infrastructure** (`applications`, `infrastructure`). The first page of the Services list and of
  the Hosts and containers list, at most `services` and `hosts` rows (8 by default), exactly as
  `GET /api/v1/resources/services` and `GET /api/v1/resources/hosts` answer it with no filter: worst first, with the
  header and `next` to page on there.
- **What needs you** (`needsYou`, ADR 0082). Every thing of any kind with an open critical alert or warning, or gone
  silent, as `GET /api/v1/things?health=critical,warning,silent` answers it within your teams' access: `total`, the
  worst `items` (at most `things`, 8 by default) in that list's row shape, and `fine`, how many more of each kind are
  fine in the shape of `GET /api/v1/things/counts`, with `null` for a kind your teams do not open.

## Overview layouts: `/api/v1/overview/layout`

The board of the Advanced Overview (ADR 0046). Each signed-in person may arrange their own; an Admin sets the default
for everyone without one; without either, Veyra's own board shows. The Simple view always shows Veyra's short board
and reads no layout.

`GET` answers the board to show, whose it is, and every tile with the sizes it is made for and the heights it offers:

```json
{ "tiles": [ { "tile": "figures", "size": "full", "height": null },
             { "tile": "activity", "size": "wide", "height": "half" } ],
  "source": "own",
  "catalog": [ { "id": "figures", "sizes": ["full", "medium"], "advancedOnly": false, "heights": [] },
               { "id": "collectors", "sizes": ["small", "medium", "wide"], "advancedOnly": true,
                 "heights": ["quarter", "third", "half", "twoThirds", "threeQuarters", "page"] } ],
  "most": 16 }
```

- **`source`** is `own`, `default`, or `veyra`.
- **Sizes** are spans on the board's 12 columns: `small` 4, `medium` 6, `wide` 8, and `full` 12, each one row
  high; `tall` 4, `large` 8, and `fullTall` 12, each two rows high. A tile offers only the sizes it was designed and tested for; the
  first is the size a newly added tile gets.
- **Heights** are shares of the visible page (ADR 0050): `quarter`, `third`, `half`, `twoThirds`,
  `threeQuarters`, and `page`. `height` is null, or left out, for the height the tile's row gives it. A tile offers
  the heights in its `heights`; the figures fit their content and offer none.
- **Pinned tiles.** A kind with `"pinned": true` is not added from Customize but pinned from the screen it shows,
  with a `query`: Explore pins a count of log lines as `{ "tile": "logGroups", "size": "medium", "query":
  "service:orders | count by Tenant" }`, which reads `GET /api/v1/logs/groups` with the board's range and shows only
  to people whose teams open Logs. The query must have a stage and at most 1,000 characters; the board holds each
  query once.
- **A stored board** shows only the tiles and sizes Veyra still knows, each once; a tile a newer version retired is
  left out rather than failing the board, and a height no longer offered is dropped.

`PUT` takes `{ "tiles": [ { "tile": "activity", "size": "wide", "height": "half" } ] }` and answers the board as
`GET` does. It is `400` with no tiles, more than 16, a tile the catalogue does not know, a tile twice, a size the
tile is not made for, or a height it does not offer. `DELETE` drops the person's own board (`204`).

`PUT /api/v1/overview/layout/default` and `DELETE /api/v1/overview/layout/default` set and drop the default, Admins
only (`403` for others). Each change joins the settings history (ADR 0017) as the subject `Overview`, named
`Default Overview board`, under Look and feel, with the tiles it holds in `fields`: `Changed` for a save, `Reset`
for a drop.

## Overview headline: `/api/v1/overview/headline`

The opening of the Overview (ADR 0081), in one read for the person asking: only the blocks their teams see, the
agents only for a person who sees every block, certificates only for those whose teams open Uptime, and disks only for
those whose teams open Metrics. `GET` takes `environment` (every one the person sees when left out),
`since` (the last look; at most a day back, and a day back when left out), and `view`, `simple` or `advanced`;
any other view is refused with 400. A person kept to Simple always gets the Simple answer.

```json
{ "at": "2026-05-12T10:00:00Z", "since": "2026-05-11T18:40:00Z",
  "verdict": { "level": "critical", "sentence": "Two things need you.",
               "detail": "One is critical and nobody is on it yet." },
  "ring": { "total": 14, "healthy": 12, "warning": 1, "critical": 1, "silent": 0, "things": [ … ] },
  "trust": { "reporting": 14, "total": 14, "newestAt": "2026-05-12T09:59:52Z", "agentsUp": 6, "agents": 6 },
  "problems": [ { "alert": { … }, "incidentId": "…", "incidentKey": "INC-7", "alerts": 2, "others": ["orders-api"],
                  "acknowledgedBy": null, "acknowledgedAt": null } ],
  "rest": { "count": 3, "critical": 0, "warning": 3, "things": ["web-01", "web-02", "nightly-batch"] },
  "changes": [ { "at": "…", "kind": "opened", "level": "critical", "thingKind": "database", "thing": "VPower_2_DB",
                 "rule": "db-log-full", "alertId": "…" } ],
  "comingUp": [ { "kind": "disk", "thingKind": "host", "name": "sql-prod-01", "title": "Disk D: on sql-prod-01",
                  "detail": "full in about 6 days at this pace", "days": 6 } ] }
```

- **`verdict.level`** is `ok`, `warning`, or `critical`: the worst open problem, or `warning` when something
  stopped reporting.
- **`problems`** holds at most two, one per incident or alert in none, at Warning or worse, worst first and unowned
  first; advice never makes one. **`rest`** counts the others.
- **`ring.things`** holds at most 120 things, worst first.
- **`changes`** is null in Simple; in Advanced, at most 12 changes of state since `since`, newest first: `opened`,
  `resolved`, `quiet`. A quiet thing carries its `thingId`, `kind:environment:name`.
- **`comingUp`** holds disks full within 14 days and certificates expiring within 21 days that no open alert on the
  same disk or certificate already names, nearest first: at most two in Simple and six in Advanced.

## Jobs: `/api/v1/jobs`

Jobs and pipelines (ADR 0027): every job Veyra knows from SQL Server Agent's job history and from traces, whose root
spans carry a job name attribute (see [Jobs and pipelines](../integrations/jobs.md)). Their runs are kept in
`storage.job_run` for 30 days, longer than the traces they come from. Any signed-in role may read them. Both take
the window as the resource lists do: `range`, or `from` and `to`, 6 hours by default, `400` beyond 31 days or when
`from` is not before `to`. A run belongs to the window when it started in it.

### `GET /api/v1/jobs`

Takes `environment` (all when omitted; jobs whose sender names none are kept with every one, as on the resource
lists), `source` (`trace` or `sqlagent`), `q` (a job's name or its block's name contains it, in any case), `status`
(`failing`, `running`, or `all`, the default), and `system=true` to list the jobs SQL Server set up for itself, left
out otherwise as on a server's Jobs tab. An unknown `source` or `status` is a `400`.

```json
{ "from": "2026-11-25T12:00:00Z", "to": "2026-11-26T12:00:00Z",
  "figures": { "jobs": 3, "runs": 5, "failed": 2, "successRatio": 0.6, "running": 1 },
  "items": [ { "id": "WyJ0cmFjZSIsInByb2R1Y3Rpb24iLCJiaWxsaW5nIiwibmlnaHRseS1pbXBvcnQiXQ", "name": "nightly-import",
               "source": "trace",
               "block": { "kind": "service", "name": "billing", "part": null, "id": "service:production/billing" },
               "environment": "production",
               "lastRun": { "startedAt": "2026-11-26T02:00:00Z", "durationSeconds": 30.0, "status": "failed" },
               "runs": 3, "failed": 1, "successRatio": 0.667, "usualSeconds": 30.0,
               "recent": ["succeeded", "succeeded", "failed"], "running": false } ] }
```

- **One row per job.** A job is its source, block, environment, and name. Jobs whose latest run failed come first,
  then those running, then by name. A job is listed when a run of it started in the window, or when SQL Server's
  agent says it runs now.
- **`id`.** Opaque and safe in a URL, the same every time: the job's source, environment, block, and name.
- **`block`.** In the shape the alert list gives its blocks: a traced job's service, or a SQL Server Agent job's
  database server (`database`, its engine and server as `name`).
- **`lastRun`.** The latest run of the window; for a job running now, `status` `running`, `startedAt` when it started,
  and `durationSeconds` `null`. `null` when the job has neither.
- **`runs`, `failed`, `successRatio`.** Runs that started in the window, those that failed (failed, retried, or
  cancelled), and the share of finished runs that succeeded, `null` without any.
- **`usualSeconds`.** The median duration of the window's runs that succeeded, `null` without any, so failures that
  end early do not pull it down.
- **`recent`.** The statuses of the latest 20 runs, oldest first, for a run strip; a run going on now is last.
- **`figures`.** What every listed job adds up to before the `status` filter, so the screen's status tabs keep their
  numbers: `jobs`, `runs`, `failed`, `successRatio`, and how many jobs are `running`.

### `GET /api/v1/jobs/{id}`

One job by the `id` the list gave, with the same window. `404` for an ID that is not a job's, or a job of which no run
is kept and that does not run now.

```json
{ "from": "2026-11-25T12:00:00Z", "to": "2026-11-26T12:00:00Z",
  "job": { "id": "WyJ0cmFj...", "name": "nightly-import", "...": "as on the list" },
  "figures": { "runs": 3, "failed": 1, "successRatio": 0.667, "medianSeconds": 30.0, "p95Seconds": 30.0,
               "recordsProcessed": 600 },
  "durations": [ { "at": "2026-11-26T00:00:00Z", "seconds": 30.0, "status": "succeeded" } ],
  "runs": [ { "runId": "4bf92f3577b34da6a3ce929d0e0e4736", "startedAt": "2026-11-26T02:00:00Z",
              "durationSeconds": 30.0, "status": "failed", "message": "Deadlock victim",
              "traceId": "4bf92f3577b34da6a3ce929d0e0e4736", "traceKept": true,
              "recordsProcessed": 200, "recordsTotal": 250, "retries": 1,
              "steps": [ { "name": "extract", "durationSeconds": 10.0, "status": "succeeded", "message": null },
                         { "name": "load", "durationSeconds": 20.0, "status": "failed",
                           "message": "Deadlock victim" } ] } ] }
```

- **`job`.** The job as the list shows it. Without runs in the window, `runs` is `0` and `lastRun` is its latest run
  from before the window.
- **`figures`.** Over every run of the window: `medianSeconds` and `p95Seconds` of the finished runs, `null` without
  any; `recordsProcessed` added up, `null` when no run says.
- **`durations`.** Each run of the window, oldest first, for the duration chart; at most 5,000, the newest.
- **`runs`.** The window's runs, newest first, at most 200. `runId` is `cicd.pipeline.run.id` or the trace ID for a
  traced run, and the job history's instance ID for SQL Server Agent. `message` is the root span's status message or
  exception, or the job history's message. `traceId` is `null` for SQL Server Agent; `traceKept` says whether the
  trace is still stored, since traces are kept 7 days and runs 30. `recordsProcessed`, `recordsTotal`, and `retries`
  are what the root span says (see [Jobs and pipelines](../integrations/jobs.md)), `null` when it says nothing; for
  SQL Server Agent, `retries` counts the steps the job history marks as retried.
- **`steps`.** A traced run's steps are the root span's direct children in start order, at most 100, kept when the root
  arrived; a child that arrives after its root is not among them. A SQL Server Agent run's steps are read from its job
  history, kept 90 days, as the server's Jobs tab reads them. `status` is `succeeded`, `failed`, `running`, or
  `unknown`.

## Uptime checks: `/api/v1/uptime/checks`

The checks Veyra runs itself and the Windows services agents watch (ADR 0049). They belong to the **Uptime** area:
reading needs View, adding, changing, and deleting needs Edit. Every list and read keeps to the person's environments
and `check` blocks, and a check they do not see answers `404`. Every change is written to the audit trail
(`veyra.uptime.check.created`, `.changed`, `.deleted`).

The window is `from` and `to`, ISO 8601, 24 hours before `to` when `from` is left out and now when `to` is; `400` when
`from` is not before `to` or the window is longer than 365 days.

### `GET /api/v1/uptime/checks`

Takes `environment`, `state` (`up`, `down`, `waiting`, or `paused`; anything else is a `400`), `q` (the name or target
holds it, in any case), and the window, which only uptime is read over.

```json
{ "checks": [ { "id": "0195a000-0000-7000-8000-000000000001", "blockId": "check:production/Shop",
                "environment": "production", "name": "Shop", "kind": "http",
                "target": "https://shop.example.com/health", "service": null, "expectStatus": "200-399",
                "keyword": null, "expectAddress": null, "intervalSeconds": 60, "timeoutSeconds": 10,
                "failuresToDown": 2, "enabled": true, "onMap": true, "state": "down",
                "since": "2026-12-01T11:48:00Z", "failures": 14, "lastRunAt": "2026-12-01T11:59:30Z", "lastMs": null,
                "lastDetail": "Status 503, expected 200-399", "certificateExpiresAt": "2026-12-11T00:00:00Z",
                "uptime": 0.9917, "createdAt": "2026-11-01T08:00:00Z", "createdBy": "Ana Kovač",
                "updatedAt": "2026-11-20T08:00:00Z", "updatedBy": "Ana Kovač" } ],
  "up": 2, "down": 1, "waiting": 1, "paused": 1 }
```

- **Order.** Down first, then waiting, up, and paused, each by name.
- **The counts** cover the checks of the environments and search asked for, whatever `state` asked for, so the
  screen's figures keep their numbers.
- **`uptime`.** The share of the window without an outage, counted from when the check was added; `null` for a check
  added after the window.
- **`kind`.** `http`, `tcp`, `dns`, `ping`, or `windows-service`. A Windows service's `target` is its host, and
  `service` its name; it has no interval and is down after one stop.

### `GET /api/v1/uptime/checks/{id}`

One check with its uptime over the window and its response time in steps: `stepSeconds` is whole minutes, at least the
check's interval, at most 240 steps; each step has `at`, `ms` (the average of the runs that answered, `null` for none),
`runs`, and `failed`. `outages` counts those that overlap the window.

### `GET /api/v1/uptime/checks/{id}/outages` and `/results`

Parts of the Advanced view: a team kept to the Simple view gets `403`.

- **`/outages`** takes the window and lists at most 200 outages that overlap it, newest first: `startedAt`, `endedAt`
  (`null` while still down), `seconds`, and `detail`.
- **`/results`** takes `limit` (1 to 200, 50 by default) and `before`, the `next` of the page before, and lists runs
  newest first: `at`, `ok`, `ms`, and `detail`. A Windows service's results are its events.

### `POST /api/v1/uptime/checks`, `PUT /api/v1/uptime/checks/{id}`, `DELETE /api/v1/uptime/checks/{id}`

`POST` adds a check (`201`) and `PUT` replaces its settings (`200`); both take the fields of the list above that an
Editor sets: `environment`, `name`, `kind`, `target`, `service`, `expectStatus`, `keyword`, `expectAddress`,
`intervalSeconds` (20 to 3,600, 60 by default), `timeoutSeconds` (1 to 60 and below the interval, 10 by default),
`failuresToDown` (1 to 10, 2 by default), `enabled` (on by default), and `onMap` (off by default).

- **`400`** is a validation problem whose `errors` say, per field, what to change.
- **`409`** when another check of the environment has the name, in any case.
- **`404`** when the person's teams do not see the environment or the check's block, before or after the change.
- **Pausing.** `enabled: false` pauses the check and ends an open outage; switching it on again, or checking something
  else, makes it wait for its next run. Every change starts the failures in a row again.

`DELETE` removes the check with its results and outages (`204`); its open alerts resolve with the next rule run.

## Alerts: `GET /api/v1/alerts`

The Alerts screen's list: every alert that was open at some time in the last days, newest first by the time it
opened, a page at a time (ADR 0012).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `days` | `30` | How many days back, today counting as one; 1 to `Veyra:Alerting:HistoryDays` (90) |
| `timeZone` | UTC | The viewer's IANA zone, such as `Europe/Berlin`, whose midnight starts each day; `400` when unknown |
| `state` | `all` | `open`, `resolved`, or `all` |
| `rule` | all | Only these rules; repeat for several: the built-in `error-rate`, `latency-p95`, `n-plus-one`, `disk-space`, `disk-filling`, `container-restarts`, `container-memory`, `not-reporting`, `agent-loss`, `agent-outdated`, `uptime-down`, `certificate-expiry`, `new-issue`, `job-failed`, `db-blocking`, `db-deadlocks`, `db-long-query`, `db-backup-age`, `db-agent-job`, `db-connections`, `db-wraparound`, and the SQL Server catalog's rules, which `GET /api/v1/alerts/catalog` lists (see [the built-in rules](../architecture/alerting.md#the-built-in-rules)); an unknown one answers `400` naming them all |
| `severity` | all | Only alerts whose worst level was `Critical`, `Warning`, or `Advice` (ADR 0061) |
| `environment` | all | Only alerts of this environment |
| `kind` | all | Only alerts about a `service`, a `host`, a `database` server, or a `container` |
| `q` | none | Only alerts whose service, host, or disk holds this text, in any case |
| `block` | none | Only alerts about the block of exactly this name, as on a block's own screen (VEY-68) |
| `part` | none | Only alerts about exactly this part: a disk, a database, or a container's host (VEY-68) |
| `order` | `newest` | `newest` first by the time each opened, or `worst`: critical first, then warning, then advice, each the oldest first (VEY-68) |
| `limit` | `50` | The most alerts on the page, 1 to 200 |
| `cursor` | none | The `next` of the previous page |
| `day` | none | Only the alerts that opened on this day of `timeZone`, as `2026-11-10`: a day of the summary's `days` (ADR 0058). Alerts opened before the period count on its first day, as there; a day outside the period lists none; `400` when not a date |
| `from`, `to` | none | Only the alerts that opened in this window, both ISO instants, as a chart's range marks them (VEY-232); `days` is then left aside. `400` when one is missing, the window is not positive, starts before the history kept, or comes with `day` |

```json
{
  "items": [{ "id": "…", "rule": "disk-filling", "environment": "production",
              "block": { "kind": "host", "name": "web-01", "part": "/", "id": "host:production/web-01" },
              "severity": "Warning", "worst": "Warning", "value": 2.4, "peak": 2.4,
              "peakAt": "2026-11-10T07:30:00Z", "threshold": 3, "windowSeconds": 86400,
              "openedAt": "2026-11-10T03:20:00Z", "updatedAt": "2026-11-10T07:34:00Z", "resolvedAt": null,
              "area": null, "pageArea": "resources", "incidentId": "0193a2b4-…", "incidentKey": "INC-42" }],
  "next": "MTc2Mjc0NDgwMDAwMDAwMDA6MDE5M2EyYjQ…"
}
```

- `incidentId` and `incidentKey` name the incident the alert belongs to (ADR 0026), so screens can link it; both are
  `null` for alerts opened before Veyra kept incidents, and for advice, which joins no incident (ADR 0061).

- `value`, `peak`, and `threshold` are in the rule's unit: a ratio from 0 to 1 for `error-rate` and `disk-space`,
  seconds for `latency-p95`, days until full for `disk-filling`, where 365 means not filling, and lines that lost
  telemetry in 10 minutes for `agent-loss` (ADR 0032), the releases an agent is behind for `agent-outdated` (VEY-127). `peak` is the worst
  measurement: the highest, or for days until full the fewest.
- `severity` is the level now, or the last one of a resolved alert, and `worst` the highest it ever had: `Advice`,
  `Warning`, or `Critical` (ADR 0061).
- `area` is, for a database server's alert, the area of its screen it belongs to, such as `blocking` (VEY-68);
  `null` for other blocks.
- `pageArea` is the area of its thing's page the alert belongs to, the one whose count on the page's strip covers
  it, such as `routes` for a service's `latency-p95` or `resources` for a host's `disk-space`; `now` for an
  alert no other area covers (VEY-201). A page lists under **What needs you** the alerts of the area it opens.
- `block` and `part` are kept in the read, before the page's limit, so a block's own screen gets exactly its alerts
  however many others hold its name. The cursor of a `worst` page continues in that order.
- `next` is `null` on the last page. An unknown rule, state, or kind, a limit or a number of days out of range, and a
  cursor Veyra did not make answer `400`, as does an order other than `newest` or `worst`.

## A database server's areas: `GET /api/v1/alerts/areas`

How each area of a database server's screen is from its open alerts, for its Overview tab (VEY-62, VEY-68). `block`
is the server's block, such as `microsoft.sql_server sql-prod-01`; `area` names the areas the screen shows, in the
order of its tabs, repeated, or every one when left out: `live`, `queries`, `waits`, `blocking`, `databases`, `jobs`,
`events`, `server`.

```json
[{ "area": "blocking", "health": "Critical", "alerts": [{ "rule": "db-head-blocker", "…": "…" }] },
 { "area": "live", "health": "Ok", "alerts": [] }]
```

The worst area comes first; areas alike keep the order asked for. `health` is `Critical`, `Warning`, `Advice`, or
`Ok` from the area's worst open alert, and `alerts` are its open alerts, the critical alerts first, each as in the list
above. Every open
alert of the server is read, page by page. A missing `block` or an unknown `area` answers `400`.

## Catalog rules: `GET /api/v1/alerts/catalog`

The catalog rules (ADR 0020) with what screens need to word their alerts: `id`, `name`, `description`, `unit`
(`seconds`, `ratio`, `count`, `bytes`, `days`, `flag`), `noun`, `headline` and `recovery` with `{server}`, `{part}`,
and `{value}` to fill in, `partLabel`, `lowerIsWorse`, and the installation's `enabled`, `warning` (`null` for a
rule without a warning level), and `critical`.
`meaning` says what an alert of the rule means and why it matters, and `steps` what to do, in order: each with its
`text` and, where there is one, a `script` to run. Both have `{server}` and `{part}` to fill in; in a script, `{part}`
is filled in so that it is safe inside `N'…'`, and `[{part}]` as a bracketed name.

## Alert counts: `GET /api/v1/alerts/summary`

The Alerts screen's counts and weather log over the same period as the list.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `days` | `30` | How many days back, as for the list |
| `timeZone` | UTC | The viewer's IANA zone, as for the list |
| `environment` | all | Only alerts of this environment |

```json
{
  "from": "2026-10-12T00:00:00+00:00", "to": "2026-11-10T07:34:00+00:00",
  "open": 3, "openCriticals": 1, "openWarnings": 1, "openAdvice": 1, "total": 23, "criticals": 5, "resolved": 20,
  "medianSeconds": 1080,
  "rules": [{ "rule": "error-rate", "count": 14, "enabled": true, "adviceThreshold": null,
              "warningThreshold": 0.01, "criticalThreshold": 0.05, "windowSeconds": 300,
              "open": 2, "openCritical": 1, "openWarning": 1 }],
  "days": [{ "date": "2026-10-12", "count": 0, "worst": null }]
}
```

- `open` counts the alerts open now, and `openCriticals`, `openWarnings`, and `openAdvice` those open at each level.
- `total` counts every alert open at some time in the period, `criticals` those that were at critical at some time,
  and `medianSeconds` is the median time from opening to resolving of those that resolved.
- `open`, `openCritical`, and `openWarning` say how many of a rule's alerts are open now, and how many of those are
  critical or warnings, so the rules' cards can put them first (VEY-235).
- `rules` lists every built-in rule, with this installation's thresholds in the rule's unit: `adviceThreshold`,
  `warningThreshold`, and `criticalThreshold`, each `null` for a level the rule does not raise (ADR 0061).
- `days` has one entry per day in `timeZone`, oldest first: the alerts that opened that local day and the worst of
  their levels (`null` for a day without alerts). Alerts open before the period count on its first day. `from` is
  midnight in that zone, as an instant.

## A thing's alert levels: `GET /api/v1/alerts/limits`

The levels of the rules that watch one thing, for the Assistant to judge the page's figures against (ADR 0070).
Takes `thing`, the thing's ID as pins use it (`database::microsoft.sql_server sql-01`). Needs Alerts; a malformed
ID answers `400`, and a thing outside the person's scope `404`.

```json
[{ "rule": "db-cpu", "advice": null, "warning": 0.8, "critical": 0.95, "windowMinutes": 10,
   "lowerIsWorse": false, "enabled": true, "ignored": false }]
```

- One row per rule that watches the thing's kind, built-in and catalog, with this installation's levels in the
  rule's unit; `null` for a level the rule does not raise.
- `enabled` is the rule's switch; `ignored` is true when the rule is ignored on this whole thing (ADR 0031). A figure
  is not judged against a rule that is off or ignored.

## The Assistant's related things: `GET /api/v1/assistant/related`

What the Assistant offers beside a thing's page (ADR 0070). Takes `thing`, as above. A malformed ID answers `400`, a
thing the person may not read `403`, and one that does not exist `404`.

```json
{
  "related": [{ "label": "checkout-api", "href": "/services/checkout-api", "why": "Calls it, 12 a second, 3% failing",
                "count": null, "needs": null }],
  "fixes": [{ "alert": "4f1c…", "rule": "db-blocking", "part": null, "title": "Sessions blocked on sql-01",
              "severity": "Warning", "mayAct": false, "who": "An Editor of a team that sees sql-01, or an Admin" }]
}
```

- `related` holds at most 8 links, the most relevant first, one per `href`: open alerts on the thing, the things that
  call it and that it calls on the map, its advice with `count`, and, for Admins, the alert levels. Only things the
  person may read are listed. `needs` names the role a link needs (`Admin`), shown beside it.
- `fixes` has a row per open alert on the thing. `mayAct` says whether the person may act on it (Alerts Edit);
  when not, `who` says who may. The steps come from the rule's guidance in the app.

## Time zone: `PUT /api/v1/account/time-zone`

The zone every screen shows the signed-in person's times in (VEY-22), kept on the account so it follows them to every
device. `GET /api/v1/session` and `GET /api/v1/account` return it as `timeZone`; `null` means none was picked, and
the browser's zone is used.

```json
{ "timeZone": "Europe/Berlin" }
```

- Names are IANA names, as browsers report them; Windows names are refused. `null` clears the choice.
- `204` when kept, `400` with a problem when the name is not a known zone.
- Every time in the API stays an ISO 8601 instant in UTC; only days that the API groups, such as the alert summary's,
  follow a `timeZone` parameter.

## Look: `PUT /api/v1/account/look`

The look of the web app the signed-in person picked (VEY-69, ADR 0021), kept on the account so it follows them to
every device. The looks are `forecast`, `console`, and `city` (ADR 0053).

```json
{ "look": "console" }
```

- `null` clears the choice, so the default look is used again.
- `204` when kept; `400` with a problem when the look is not one of the looks; `403` with a problem when an Admin
  set one look for everyone.

## Empty panels: `PUT /api/v1/account/panels`

Whether the signed-in person's dashboards hide the panels that have nothing in the range, or show them all (VEY-160,
ADR 0054). It is one choice for every dashboard, kept on the account. `GET /api/v1/session` answers it as
`showEmptyPanels`; it is `false`, so empty panels are hidden, until the person shows them all.

```json
{ "showEmpty": true }
```

- `204` when kept. During View as (ADR 0047) the preview refuses it with `403`, and the app keeps the choice for the
  preview only.

## The only item: `PUT /api/v1/account/only-item`

Whether a list opened from the menu that holds only one item, such as the only database server, opens that item's
page instead (VEY-202). It is one choice for Services, Hosts, Containers, Databases, Jobs, and Checks, kept on the
account. `GET /api/v1/session` answers it as `openOnlyItem`; it is `false`, so every list is listed, until the
person switches it on. The list still counts on the server what the person may see; the app opens the item only when
that count is one.

```json
{ "open": true }
```

- `204` when kept. During View as (ADR 0047) the preview refuses it with `403`, and the app keeps the choice for the
  preview only.

## My notifications: `/api/v1/account/notifications`

Whether the signed-in person gets email of alerts at the account's address, and about what (ADR 0065):

```json
{
  "enabled": true,
  "about": "Following",
  "sendCritical": true,
  "sendWarning": true,
  "sendResolved": true,
  "quietHours": { "from": "22:00", "until": "07:00", "weekends": true }
}
```

- `GET` answers it, with `enabled` false until the person switches it on. `PUT` keeps it and answers `204`.
- `about` is `Following` (the things followed below) or `Everything` (everything the person's teams see). At least
  one of `sendCritical` and `sendWarning` must be true; a broken rule answers `400`.
- `quietHours` is `null` or a from and until time; they are in the account's time zone, UTC when it has none. A
  Warning waits until they end; a Critical goes at once.
- The messages go per incident, with the waits and reminders of a channel (ADR 0064). Nothing goes about a block
  outside the person's scope, and nothing once the account is disabled.

## Follows: `/api/v1/account/follows`

The things the signed-in person follows. `{kind}` is `service`, `host`, `database`, `container`, or `check`;
`{environment}` is the thing's environment, or `-` for none; `{name}` is its name as in its pin (a database server is
`engine server`, a container `host/name`, a check its ID), escaped as one path segment.

- `GET` answers `[{ "kind": "service", "environment": "production", "name": "checkout" }]`, with `environment` `""`
  for none.
- `PUT` follows a thing and answers `204`, also when it was followed already; a thing the person cannot see answers
  `404`.
- `DELETE` stops following it and answers `204`, also when it was not followed.

## Pins: `/api/v1/account/pins/{thing}`

The things the signed-in person pinned to the menu (ADR 0058), kept on the account. `{thing}` is a thing's ID, such as
`service:production:checkout` (see [Things](#things-apiv1things)), escaped as one path segment. `GET /api/v1/session`
answers them as `pins`, in the order pinned; it is `[]` until something is pinned.

- `PUT` pins a thing after the others and answers `204`. A thing pinned already keeps its place.
- `PUT` answers `409` with a problem when 10 things are pinned already, and `400` when `{thing}` is not a thing's ID
  of at most 400 characters. Whether the thing exists is not checked; `GET /api/v1/things/states` leaves out a job
  or check that is gone.
- `DELETE` unpins a thing and answers `204`, also when it was not pinned.
- During View as the preview refuses both with `403`.


### Single sign-on: `/api/v1/session/provider`

Signing in through an OpenID Connect provider (VEY-13, ADR 0008; set up as in `docs/guides/single-sign-on.md`).
These are browser steps, not calls for a script:

- `GET /api/v1/session/provider` answers `{ "enabled": true, "name": "Microsoft" }` for the sign-in page.
- `GET /api/v1/session/provider/start?returnUrl=/logs` redirects to the provider with the code flow and PKCE. The
  provider posts back to `/signin-oidc`, which goes on to `/api/v1/session/provider/complete`: it starts a session,
  method `Provider`, and redirects to `returnUrl` (a path inside Veyra only). A refusal redirects to `/?sso=<reason>`,
  one of `off`, `failed`, `no-role`, `switched-off`, `email-taken`, or `no-email`.
- `GET /api/v1/session/provider/test` (Admin) makes the same round trip without signing anyone in, back to
  `/settings?section=Security&ssoTest=done`. `GET /api/v1/session/provider/test-result` then answers who the
  provider said signed in (`issuer`, `subject`, `email`, `name`, `roles`) and what Veyra would do (`role`,
  `existing`, `problem`, `enabled`), for ten minutes; `204` without one.

Every answer with the signed-in user, from `GET /api/v1/session` and from each step of signing in, has `look`:

```json
{ "look": { "chosen": "forecast", "default": "console", "mayChoose": true } }
```

| Field | Meaning |
| --- | --- |
| `chosen` | The look the person picked, or `null`. It stays saved while an Admin has set one look for everyone |
| `default` | The look for everyone who has not picked one: `Veyra:Access:DefaultLook` on the Settings screen, `console` unless an Admin saved another (ADR 0029) |
| `mayChoose` | Whether people may pick their own look: `Veyra:Access:PeopleChooseLook` |

The app shows `chosen` when `mayChoose` is true and a look is chosen, and `default` otherwise. A change to either
setting applies at once, without a restart.

## Saved views: `/api/v1/views`

Named queries of a screen (ADR 0024), kept per person beside their look, for any signed-in person. The only screen
with views is `logs`. A view holds the query text, never the time range: opening one keeps the range on screen.

`GET /api/v1/views?screen=logs` answers the person's own views first, then the views others shared, each by name:

```json
{
  "items": [
    {
      "id": "0193f1c2-…",
      "screen": "logs",
      "name": "Slow payments",
      "query": "service:payments AND level>=warning \"timed out\"",
      "shared": true,
      "mine": true,
      "ownerName": "Ana",
      "createdAt": "2026-11-26T09:00:00+00:00",
      "updatedAt": "2026-11-26T09:05:00+00:00"
    }
  ]
}
```

- `mine` says the person owns the view and may change or delete it; `ownerName` is who keeps it, so a shared view
  says who shared it. Others' views that are not shared are never listed.
- `POST /api/v1/views` takes `{ "screen": "logs", "name": "…", "query": "…", "shared": false }` and answers `201`
  with the view and its `Location`.
- `PUT /api/v1/views/{id}` takes `{ "name": "…", "query": "…", "shared": true }` and answers `200` with the view; its
  screen stays.
- `DELETE /api/v1/views/{id}` answers `204`.
- **Rules.** `name` is 1 to 80 characters, without the spaces around it; `query` is at most 2,000 characters, and
  empty or missing for all records. The query is kept as written; the logs endpoints check it when it is used.
- **Errors**, each with a problem body: `400` for an unknown screen (also on `GET`), a name, or a query out of
  bounds; `409` for a person who keeps 100 views already; `403` for changing or deleting a view someone else shared;
  `404` for a view the person does not see, whether it is someone else's private view or none at all.

## One alert: `GET /api/v1/alerts/{id}`

The alert details screen and the link in every notification. Open alerts, and resolved ones for
`Veyra:Alerting:HistoryDays` (90 days); older or unknown IDs answer `404`.

`from` and `to` (ISO 8601, given together) set the window of the chart: `series`, `latency`'s points, and
`disk`'s points cover it, as every screen follows the shared range (ADR 0022). A window that ends after now ends now.
One end alone, a window that is not positive, or one longer than 31 days answers `400`. Without them, the chart runs
around the alert, as described below, which suits a link from a notification. What the alert counted, its
`topErrors`, `routes`, and `serverErrors`, stays the alert's own whatever the window (VEY-112).

```json
{
  "id": "0193a2b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
  "rule": "error-rate", "environment": "production", "service": "payments-gateway",
  "block": { "kind": "service", "name": "payments-gateway", "part": null,
             "id": "service:production/payments-gateway" },
  "severity": "Critical", "worst": "Critical", "value": 0.216, "peak": 0.241, "peakAt": "2026-11-10T07:12:00Z",
  "threshold": 0.05, "adviceThreshold": null, "warningThreshold": 0.01, "criticalThreshold": 0.05,
  "clearThreshold": 0.005,
  "lowerIsWorse": false, "windowSeconds": 300, "minimumRecords": 20, "minimumRequests": null,
  "openedAt": "2026-11-10T06:58:00Z", "updatedAt": "2026-11-10T07:34:00Z", "resolvedAt": null,
  "events": [{ "kind": "Opened", "severity": "Warning", "value": 0.018, "at": "2026-11-10T06:58:00Z",
               "deliveries": [{ "channelId": "…", "channelName": "#ops-alerts", "channelKind": "Webhook",
                                "state": "Sent", "attempts": 1, "lastAttemptAt": "2026-11-10T06:58:01Z",
                                "lastStatus": 204, "lastError": null, "nextAttemptAt": null,
                                "sentAt": "2026-11-10T06:58:01Z" }] }],
  "series": { "bucketSeconds": 60, "from": "2026-11-10T06:28:00Z", "to": "2026-11-10T07:34:00Z",
              "points": [{ "at": "2026-11-10T06:29:00Z", "total": 610, "errors": 2, "windowTotal": 3050,
                           "windowErrors": 9, "ratio": 0.003 }] },
  "topErrors": [{ "message": "Timeout calling card-processor after 30000 ms", "count": 2104,
                  "first": "2026-11-10T06:58:12Z", "last": "2026-11-10T07:34:02Z" }],
  "disk": null,
  "latency": null
}
```

- `told` lists the channels the alert told, each once, in the order they were first told, as
  `[{ "id": "…", "name": "#ops-alerts" }]` (VEY-68).
- `incidentId` and `incidentKey` name the alert's incident, as on the list; `null` when it belongs to none.
- Each rule fills its own part and leaves the others `null` (or `topErrors` empty): `series` and `topErrors` for
  `error-rate`, `latency` for `latency-p95`, `disk` for `disk-space` and `disk-filling`, `serverErrors` for
  `db-severe-error`, `db-memory-error`, `db-login-failures`, `db-read-retry`, and `db-slow-io`, `memory` for
  `db-os-memory-low`, and `silence` for `not-reporting`.
- `silence` says why a block stopped reporting, as its agent sees it (ADR 0083): `lastFiguresAt` (null when none
  ever arrived), `cause` (`no-figures`, `unreachable`, `refused`, `agent-stopped`, or `not-set-up`), `detail` (the
  agent's own error, or null), `agent` and `agentLastSeenAt` (the agent that reads it and when it last polled), and
  `servers` (for a host whose agent stopped, the database servers that went silent with it).
- `jobId` is, for a `job-failed` alert, the id the Jobs list gives the job, so a screen opens `/jobs/<jobId>/runs`
  (ADR 0059); `null` for any other rule.
- `serverErrors` lists the errors the rule counted, from 15 minutes before the alert opened to its end or now, newest
  first, each with `at` (when the server was read with it), `error`, `severity`, and `message` (VEY-61).
- `memory` is what Veyra saw over the day up to the alert's end or now (VEY-106): `machineBytes`, `freeBytes` and
  `freeLowestBytes`, SQL Server's `targetBytes`, `targetLowestBytes`, and `committedBytes` (`null` when not sent),
  `flagMinutes`, `flagTimes`, and `longestMinutes` of the low-memory signal, `maxServerMemoryMegabytes` (`null` when
  not set or not read) with `maxServerMemoryRead`, and `suggestedMaxMegabytes` with the `script` that sets it (`null`
  when the setting already leaves the machine room).
- `threshold` is the threshold of the alert's level now. `adviceThreshold`, `warningThreshold`, and
  `criticalThreshold` are the rule's thresholds as set now, each `null` for a level the rule does not raise
  (ADR 0061). `clearThreshold` is where an alert at the rule's lowest level ends: half the warning ratio for error
  rate, five points below it for disk space, 80 % of it for latency, and 1.5 times the advice days for days until
  full. `lowerIsWorse` is `true` for `disk-filling` and for the catalog rules where a lower value is worse.
- `latency` holds `points` per minute (wider for long alerts) from 30 minutes before the alert to 10 minutes after,
  each with `p50Seconds`, `p95Seconds`, and `requests`, and `routes` while the alert was open, slowest first, each
  with `method`, `route`, `requestsPerSecond`, `p95Seconds`, and `serverErrorRatio`.
- `disk` holds the disk's `mountpoint`, its `ratio`, `usedBytes`, `totalBytes`, and `daysUntilFull` now (`null` when
  the host no longer reports it), `points` of its share in use from a week before the alert opened, and every disk of
  the host now in `disks`, fullest first.

- `events` run oldest first. `kind` is `Opened`, `Escalated`, `Eased`, `Resolved`, or `Ignored` (with `by`, see
  [Ignoring an alert](#ignoring-an-alert-apiv1alertsignores)); `severity` is the level after the change. Each event
  lists the messages it caused, none for advice, which is never sent (ADR 0061); `state` is `Pending`, `Sent`, or
  `Failed`, and `nextAttemptAt` is set while a failing message waits for its next try.
- `series` runs over `from` and `to`, or else from 30 minutes before the alert opened to 10 minutes after it
  resolved, or to now. Each point's
  `ratio` is the error ratio over the rule's window ending at `at`, as the rule saw it; `null` without records.
  Points are one minute wide, wider for long alerts, so there are at most 240.
- `topErrors` are the five most frequent error messages, compared exactly, from the window that opened the alert
  until it resolved.
- `logRule` is set for an alert from a rule on a log query (ADR 0060), `null` otherwise: the rule's `id`, `name`,
  `query`, `comparison`, `meaning`, and `fix`, and `points` from `from` to `to`, `bucketSeconds` apart, each with
  `lines`, the lines its query matched in the bucket, and `windowLines`, the lines in the rule's window ending there,
  as the rule compared them.

## Ignoring an alert: `/api/v1/alerts/ignores`

Ignores a rule on one target, on one part of it or on every part (ADR 0031); see
[`docs/architecture/alerting.md`](../architecture/alerting.md#ignoring-an-alert). Turning a rule off everywhere is its
switch in `PUT /api/v1/settings`.

`POST /api/v1/alerts/ignores`, for Editors and Admins:

```json
{ "rule": "disk-space", "kind": "host", "name": "web-01", "part": "/boot", "hours": 24 }
```

- `kind` is `service`, `host`, `database`, or `container`, and `name` the block's name as its alerts give it; a
  database server's is its engine and server, such as `microsoft.sql_server sql-prod-01`.
- Leave `part` out, or send `null`, to ignore every part of the target.
- `hours` is 1 to 8,760. Leave it out, or send `null`, to ignore until someone undoes it.
- The open alerts it covers end at once, as ignored. Ignoring the same line again replaces its end and its author.
- `400` for an unknown rule or kind, an empty name, or hours out of range; `403` for a Viewer.

It answers `201` with the ignore:

```json
{ "id": "0193a2b4-…", "rule": "disk-space", "kind": "host", "name": "web-01", "part": "/boot",
  "until": "2026-11-28T12:00:00Z", "at": "2026-11-27T12:00:00Z", "by": "Ana" }
```

`GET /api/v1/alerts/ignores` lists the ignores that hold, the newest first, as an array of the same objects. `rule`
keeps one rule's; `kind` and `name` keep one target's. `DELETE /api/v1/alerts/ignores/{id}` undoes one: `204`, or
`404` when no ignore has the ID. The next rule run judges its lines again.

An alert that ended because of an ignore has `resolvedAt` set and, last in its `events`, one of `kind` `Ignored` with
`by`, the name of the person who ignored it.

## The audit trail: `/api/v1/audit`

What applications record about who did what, kept apart from the logs (VEY-100, ADR 0041; the guide is
`docs/guides/audit-trail.md`). Admins and the people an Admin lets read it (`auditor` on `PATCH /api/v1/users/{id}`,
`mayReadAudit` on `GET /api/v1/session`) may call these; anyone else gets `403`. Every list, record, export, and
check is recorded in the trail itself as `veyra.audit.read`, `veyra.audit.export`, or `veyra.audit.check`, with who
and which filter.

- `GET /api/v1/audit` takes `from` and `to` (the last 7 days by default, at most ten years), `actor`, `action`
  (exact, or ending in `*` for every action that starts so), `target` (contains, ignoring case), `service`,
  `before` (the `next` of the previous page), and `limit` (1 to 500, 100 by default). It answers `records` newest
  first, without their attributes, `next`, and `check`, the latest check of the chain.
- `GET /api/v1/audit/{sequence}` answers one record with `attributes`, `resourceAttributes`, `hash`, and
  `previousHash`; `404` when there is none.
- `GET /api/v1/audit/export` takes the same filters and answers a CSV file, newest first, at most 100,000 records; a
  value that starts like a formula gets a leading `'`.
- `GET /api/v1/audit/check` answers the latest check (`at`, `records`, `intact`, `firstBad`, `lastSequence`,
  `lastHash`), or `204` before the first. `POST` runs one now, Admins only.

```json
{
  "records": [{ "sequence": 41208, "chainedAt": "2026-11-30T07:52:01Z", "time": "2026-11-30T07:52:00Z",
                "service": "vpower", "environment": "production", "action": "audit.role.granted",
                "actor": "ana.k", "target": "user marko.p", "outcome": "success",
                "body": "Gave marko.p the Admin role", "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
                "spanId": null, "attributes": {}, "resourceAttributes": {},
                "previousHash": "9f2c…", "hash": "41ab…" }],
  "next": null,
  "check": { "at": "2026-11-30T03:00:00Z", "records": 41207, "intact": true, "firstBad": null,
             "lastSequence": 41207, "lastHash": "9f2c…" }
}
```

## Issues: `/api/v1/issues`

Errors grouped by service, exception type, and the function they were caught in, per environment (VEY-98, ADR 0036).
Every log record with `exception.type` joins its issue within about 15 seconds of being stored.

`GET /api/v1/issues` takes `from` and `to` (the last 24 hours by default, at most 30 days), `environment`,
`service`, `state` (`open` by default, `resolved`, `ignored`, or `all`), and `limit` (1 to 200, 100 by default),
and answers the issues seen in the window, those with the most errors in it first:

```json
{
  "items": [{
    "id": 42, "environment": "production", "service": "payments-gateway",
    "type": "System.TimeoutException", "function": "PspClient.Authorize",
    "message": "The PSP did not answer within <n> ms", "state": "Open",
    "count": 128, "occurrences": 1480, "users": 37, "trend": [0, 2, 5, 1, 0, 0, 8, 20, 14, 9, 30, 39],
    "firstSeen": "2026-11-02T08:12:00Z", "lastSeen": "2026-11-09T07:34:12Z",
    "firstVersion": "2.3.0", "lastVersion": "2.4.1", "newInRelease": false,
    "stateChangedAt": "2026-11-08T10:00:00Z", "stateChangedBy": "Ana Admin", "resolvedVersion": "2.4.0",
    "regressedAt": "2026-11-09T06:00:00Z", "regressedVersion": "2.4.1"
  }]
}
```

- `message` is the exception's message, or the record's first line, with ids, quoted text, and numbers replaced.
- `count` and `users` are of the window; `occurrences` of all the time the issue has been kept. `trend` splits the
  window into up to 24 equal parts. Errors per hour are kept 30 days; an issue not seen for 90 days is deleted.
- `firstVersion` and `lastVersion` are the resource's `service.version`. `newInRelease` says the issue first appeared
  in the latest release its service sent errors from.
- A resolved issue seen again after it was resolved opens again, with `regressedAt` and `regressedVersion`.

`GET /api/v1/issues/{id}` takes the same window and answers `{ "issue": …, "routes": [{ "route", "count",
"lastSeen" }], "query": "service:payments-gateway env:production exception.type:… code.function.name:…" }`: the
routes are the issue's `http.route` values, the most first, and `query` is the log query of its errors (ADR 0024).

`POST /api/v1/issues/{id}/resolve`, `/ignore`, and `/reopen` take no body, need Editor, and answer the issue with who
changed it; an unknown ID answers `404`.

## Rules on log queries: `/api/v1/alerts/log-rules`

Alert rules people write on their own log queries (ADR 0060 section 5): "warning when more than 5 lines match
`service:billing AND level>=error AND "Charge for"` in 5 minutes". Viewers read them; Editors add, change, and delete
them, and every change is in the audit trail as `veyra.alerts.log_rule.created`, `.changed`, or `.deleted`.
The list and each rule keep to the services and hosts the person's teams see (ADR 0047); a rule on another is `404`.

```json
{
  "id": "0b6a2c1e-8f1d-4c3a-9a77-2d5d7f8e9a10",
  "rule": "log:0b6a2c1e-8f1d-4c3a-9a77-2d5d7f8e9a10",
  "name": "Billing charges failing",
  "query": "service:billing AND level>=error AND \"Charge for\"",
  "environment": "production",
  "subjectKind": "service",
  "subjectName": "billing",
  "windowMinutes": 5,
  "comparison": "above",
  "threshold": 5,
  "severity": "critical",
  "meaning": "Customers cannot pay: charges are being declined or failing.",
  "fix": "Open the lines and check the card provider's status page.",
  "enabled": true,
  "channels": [],
  "version": 1,
  "versionSince": "2026-12-01T08:00:00Z",
  "broken": null,
  "open": "Critical",
  "createdAt": "2026-12-01T08:00:00Z",
  "createdBy": "Ana Admin",
  "updatedAt": "2026-12-01T08:00:00Z",
  "updatedBy": "Ana Admin"
}
```

- `GET` answers `{ "rules": [...], "limit": 200 }`, by name; `limit` is the most rules Veyra keeps,
  `Veyra:Alerting:MaxLogRules` (Settings, Advanced, Alert rules).
- `rule` is the rule's name in alerts, ignores, and the `rule` filter of `GET /api/v1/alerts`: `log:` and its ID.
- `POST` and `PUT` take every field above from `name` to `channels`. `comparison` is `above` or `below`;
  `severity` is `critical`, `warning`, or `advice` (ADR 0061); `windowMinutes` is 1 to 60; `threshold` is 0 or more,
  at least 1 for `below`. `channels` lists up to 20 channel IDs; empty tells every channel that wants the level.
  `meaning` and `fix` are required: the alert says them.
- The query is parsed when it is saved and must be one the write path can match (ADR 0060): a `400` names the field
  and why. A query that stops parsing after a change to the language is kept with `broken` saying why, and counts
  nothing until it is fixed.
- A changed query or environment raises `version`, and its lines are counted afresh from `versionSince`. A rule on
  too few lines waits a whole window after that before it judges.
- `open` is the level of the rule's open alert, or `null`.
- `400` with a problem per field when a field is wrong or the limit is reached, `409` when another rule has the name,
  `403` for a Viewer.

The rules are matched as lines are written and counted per minute; the evaluator checks them every 30 seconds from
those counts alone, so a check runs no query. An alert from one says the rule's `meaning` and `fix`, and its details
carry `logRule` (see `GET /api/v1/alerts/{id}`).

## Incidents: `GET /api/v1/incidents`

The Incidents screen's list (ADR 0026): every incident that was open at some time in the last days, the open and
acknowledged ones first, then the resolved ones, each the newest first, a page at a time. An incident groups related
alerts; see [`docs/architecture/alerting.md`](../architecture/alerting.md#incidents).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `state` | `all` | `open`, `acknowledged`, `resolved`, or `all` |
| `days` | `30` | How many UTC days back, today counting as one; 1 to `Veyra:Alerting:HistoryDays` (90) |
| `environment` | all | Only incidents of this environment |
| `limit` | `50` | The most incidents on the page, 1 to 200 |
| `cursor` | none | The `next` of the previous page |

```json
{
  "items": [{ "id": "0193a2b4-…", "number": 42, "key": "INC-42",
              "title": "Container shop-api on web-01 uses 95% of its memory limit",
              "environment": "production", "severity": "Critical", "state": "acknowledged",
              "openedAt": "2026-11-26T11:40:00Z", "acknowledgedAt": "2026-11-26T11:44:00Z",
              "acknowledgedBy": "Ana", "resolvedAt": null, "alertCount": 2,
              "blocks": [{ "kind": "host", "name": "web-01", "part": null, "id": "host:production/web-01" },
                         { "kind": "container", "name": "shop-api", "part": "web-01",
                           "id": "container:production/shop-api" }] }],
  "next": null
}
```

- `title` is the headline of the incident's first alert, as notifications word it, or of a worse alert that joined
  later. `severity` is the worst of its alerts, `Warning` or `Critical`: advice joins no incident (ADR 0061).
- A person whose teams see only some of an incident's blocks (ADR 0047) gets it as the alerts they see make it:
  `title` the headline of the worst of those alerts, the first to open among equals; `severity`, `openedAt`,
  `resolvedAt`, and `state` from those alerts alone; and only their `blocks`. So the list, the incident, and
  its summary never name a block the person does not see.
- `blocks` are the blocks its alerts are about, in the alert list's shape, each once, in the order their alerts joined.
  They are whole blocks: two disks of a host are one block, and `part` is set only for a container, to its host.
- `quietSince` and `resolvesAt` are set while the incident is quiet: its last alert ended and it resolves at
  `resolvesAt` unless a related alert opens first (ADR 0064). Both are null otherwise, and for a person whose visible
  alerts have all ended, for whom the incident is resolved.
- An unknown state, a limit or a number of days out of range, and a cursor Veyra did not make answer `400`.

## One incident: `GET /api/v1/incidents/{id}`

The incident screen and the link in every notification of its alerts. Unknown IDs, and incidents whose alerts were
all deleted after `Veyra:Alerting:HistoryDays`, answer `404`.

```json
{
  "incident": { "id": "0193a2b4-…", "key": "INC-42", "…": "as in the list" },
  "alerts": [{ "id": "…", "rule": "disk-space", "…": "as GET /api/v1/alerts lists them" }],
  "figures": { "firstDetectedAt": "2026-11-26T11:40:00Z", "durationSeconds": 1260, "affectedBlocks": 2,
               "leading": { "alertId": "…", "rule": "container-memory", "value": 0.95, "threshold": 0.9,
                            "peak": 0.95, "peakAt": "2026-11-26T11:50:00Z" } },
  "timeline": [{ "at": "2026-11-26T11:40:00Z", "kind": "opened", "alertId": "…", "rule": "disk-space",
                 "block": { "kind": "host", "name": "web-01", "part": "/", "id": "host:production/web-01" },
                 "severity": "Warning", "value": 0.92, "actor": null, "deliveries": [] },
               { "at": "2026-11-26T11:44:00Z", "kind": "acknowledged", "alertId": null, "rule": null,
                 "block": null, "severity": null, "value": null, "actor": "Ana", "deliveries": [] }],
  "runbooks": [{ "rule": "disk-space", "url": "https://wiki.example.com/runbooks/disk" }],
  "messages": [{ "channelId": "…", "channelName": "ops mail", "channelKind": "Email", "notice": "Opened",
                 "state": "Skipped", "attempts": 0, "lastAttemptAt": null, "lastStatus": null, "lastError": null,
                 "nextAttemptAt": "2026-11-26T11:45:00Z", "sentAt": null,
                 "skipReason": "resolved within the wait" }]
}
```

- `alerts` run in the order they joined; `durationSeconds` runs to the incident's end, or to now while it is open.
- `leading` is the alert with the worst level it ever had, the first to open of those: its latest `value`, the
  `threshold` of its current level, and its `peak`, in the rule's unit.
- `timeline` runs oldest first. `kind` is `opened`, `escalated`, `eased`, or `resolved` for an alert's event, with its
  notifications in `deliveries` as on the alert details; `acknowledged` or `unacknowledged` for the incident, with who
  did it in `actor`.
- `runbooks` lists only the rules of the incident that have a link set on the Settings screen
  (`Veyra:Alerting:Runbooks:{rule}`); a rule without one shows Veyra's own guidance.
- `messages` are the incident's own messages to channels set to one message per incident (ADR 0064), oldest first:
  `notice` is `Opened`, `Worsened`, `Reminder`, `Acknowledged`, or `Resolved`. `state` is `Pending`, `Sent`,
  `Failed`, or `Skipped`; `nextAttemptAt` is when a pending message is due, or when a skipped one was, and
  `skipReason` says why a skipped one was not sent: `resolved within the wait`, `resolved`, or `acknowledged`. The
  `deliveries` of an alert's moments have the same shape, with `notice` null.

## Acknowledging: `POST` and `DELETE /api/v1/incidents/{id}/acknowledge`

Editors and Admins (ADR 0008), with the antiforgery header. `POST` records that the signed-in person is on the
incident: the state becomes `acknowledged`, with `acknowledgedAt` and `acknowledgedBy` (their display name), and the
timeline gets an `acknowledged` moment. `DELETE` takes it back: the state is `open` again and the timeline gets an
`unacknowledged` moment. Both answer `200` with the incident as the list shows it; doing what is already done changes
nothing. A resolved incident answers `409`, an unknown one `404`, a Viewer `403`. Acknowledging tells the channels
that were told of the incident who took it, and stops its reminders (ADR 0064).

## Ignoring an incident for a while: `POST /api/v1/incidents/{id}/ignore`

Editors and Admins, with the antiforgery header. Takes `{ "hours": 1 }`, 1 to 168, and ignores each open alert of the
incident that the person sees on its line (its rule, target, and part) for that long (ADR 0031). The alerts end as
Ignored and the incident becomes quiet. Answers `200` with the incident as the list shows it. Missing or out-of-range
hours answer `400`, a Viewer `403`, an unknown incident or one the person does not see `404`, a resolved one `409`.
A message's **Ignore 1 hour** link opens `/incidents/{id}?act=ignore`, where the page asks before it calls this.

## What surrounds an incident: `GET /api/v1/incidents/{id}/context`

Served by the Query module from the incident the Alerting module keeps (ADR 0026). Every read stays inside the
window, from 30 minutes before the incident opened to 10 minutes after it resolved, or now, and inside the affected
blocks. Unknown IDs answer `404`.

```json
{
  "from": "2026-11-26T11:10:00Z", "to": "2026-11-26T12:01:00Z",
  "executionPath": { "source": "trace", "traceId": "0af7651916cd43dd8448eb211c80319c", "jobName": null,
                     "steps": [{ "name": "POST /pay", "service": "payments-gateway", "durationMs": 200,
                                 "status": "error", "detail": "payment failed" }] },
  "exception": { "type": "CardDeclinedException", "message": "The card was declined", "stackTrace": "at Charge()",
                 "service": "payments-gateway", "traceId": "0af7651916cd43dd8448eb211c80319c", "source": "trace" },
  "timeline": [{ "at": "2026-11-26T11:39:12Z", "kind": "first-error",
                 "block": { "kind": "service", "name": "payments-gateway", "part": null,
                            "id": "service:production/payments-gateway" },
                 "title": "First error of payments-gateway", "detail": "Payment failed" }],
  "charts": [{ "title": "Error rate", "block": { "…": "…" }, "unit": "ratio",
               "lines": [{ "label": "errors", "latest": 0.25,
                           "points": [{ "at": "2026-11-26T11:10:00Z", "value": null }] }] }],
  "logs": { "items": [{ "…": "as GET /api/v1/logs returns them" }],
            "query": "service:payments-gateway AND env:production AND level>=warning", "total": 214 },
  "components": [{ "block": { "kind": "service", "name": "payments-gateway", "part": null,
                              "id": "service:production/payments-gateway" },
                   "health": "critical", "inIncident": true, "relation": "affected" }]
}
```

- `executionPath` is, for an affected service, the critical path of a failing trace of the window, root first: the
  newest failing traces are opened, at most three, and the first whose cause has an exception wins. For a
  `db-agent-job` alert without such a trace, it is the steps of the job's latest failed run in the job runs (ADR 0027;
  a run from before them is found in the job history), with its steps from the job history (`source` `job`,
  `jobName` set, `service` null, `durationMs` from the run's history). For a `job-failed` alert without such a
  trace, it is the steps the traced job's latest failed run kept, with its service and `traceId` (ADR 0059). `null`
  when none was found. `status` is `ok`, `error`, or `unset`.
- `exception` is the trace's cause: the failed span none of whose children failed, read from its `exception` event
  (type, message, stack trace), or from the span's attributes. Without one it is the most frequent error message of
  the affected services in the window (`source` `logs`), with the type and stack trace of a record of it that carries
  `exception.type` and `exception.stacktrace`. `null` when there is neither.
- `timeline` holds, oldest first, the failed SQL Agent job runs (`job-failed`), setting changes (`config-change`,
  detail `old → new`), and deadlocks (`deadlock`) of the affected database servers, and the first error record of
  each affected service (`first-error`).
- `charts` holds at most 4, the first affected block's first: a service's error rate from its logs (`ratio`) and p95
  latency (`ms`); a host's CPU busy and memory used (`ratio`); a container's CPU (`percent`) and memory (`bytes`); a
  database server's connections and blocked sessions (`count`) and, for SQL Server, its waits (`ms` waited per
  second, per category). Each line has `label`, `latest`, `average`, `highest`, and a point per bucket of the window; a
  block without data draws none. The buckets are the screens' steps, at most 120 over the window: minutes up to six
  hours and whole hours beyond, so a long incident reads the hourly rollups.
- `logs` holds the newest 50 records at Warning or worse of the affected services, hosts, and containers, `query` the
  log query (ADR 0024) that shows all of them on the Logs screen with the same window, and `total` how many match;
  without such blocks, `items` is empty, `query` empty, and `total` `null`.
- `components` lists the affected blocks (`affected`), then the hosts they run on (`host`), then what runs on an
  affected host (`runs-on-host`), each once, as the series' `host.name` says. `health` is the worst open alert of the
  block now, `critical` or `warning` (advice does not count), or `silent` when it stopped sending for longer than the
  Query settings allow, or `ok`. `inIncident` is
  whether the block has an open alert of the incident.

## An incident's row and strip: `GET /api/v1/incidents/{id}/summary`

Served by the Query module from the incident the Alerting module keeps (ADR 0026), for the incident's page in the shape
of a thing's (ADR 0058). Unknown IDs answer `404`, as does an incident none of whose alerts the person's teams see
(ADR 0047).

```json
{
  "id": "0193a2b4-…", "key": "INC-51", "title": "orders-api answers slowly: p95 2.8 s", "state": "open",
  "health": "Critical", "environment": "production", "openedAt": "2026-11-07T07:12:00Z", "resolvedAt": null,
  "acknowledgedAt": null, "acknowledgedBy": null, "criticals": 2, "warnings": 1, "causeReason": "depended-on",
  "things": [{ "id": "database::microsoft.sql_server sql-01", "kind": "database",
               "name": "microsoft.sql_server sql-01", "label": "sql-01", "area": "blocking", "health": "Critical",
               "alerts": 1, "alertId": "0193a2b5-…", "rule": "db-blocking", "severity": "Critical", "value": 14,
               "threshold": 5, "openedAt": "2026-11-07T07:13:00Z", "cause": true, "via": null,
               "dependedOnBy": 2, "opens": true },
             { "id": "service:production:orders-api", "kind": "service", "name": "orders-api",
               "label": "orders-api", "area": "routes", "…": "…", "cause": false, "via": "calls",
               "dependedOnBy": 0, "opens": true }]
}
```

- `state` is `open`, `acknowledged`, or `resolved`; `health` the worst open alert's, `Critical` or `Warning`, or `Ok`
  once resolved. `criticals` and `warnings` count the open alerts the person sees at those levels. Each thing's
  `health` is `Critical`, `Warning`, or `Ok`, from its open alerts in the incident.
- `things` holds one entry per block the incident's alerts are about, of those the person sees, the likely cause
  first. A disk's alert belongs to its host; a container's carries its host in its `id`. `label` is how people say
  it: a database server without its engine.
- Each thing's `alertId`, `rule`, `severity`, `value`, `threshold`, and `openedAt` are those of its leading
  alert: the worst open one, the earliest first, or the worst once all resolved. `area` is the area of the thing's
  page that alert is about. `alerts` counts its open alerts.
- `causeReason` is `depended-on` when the cause is what the most other things depend on, or `first-alert` when
  nothing depends on another and the cause's alert opened first; see
  [`docs/architecture/alerting.md`](../architecture/alerting.md#incidents).
- `via` says how a thing depends on the cause: `runs-on` (it runs on the host), `calls` (it calls it, as the
  calls counted for the map show), `through` (through another thing of the incident), or `null` (it does not).
  `dependedOnBy` counts the other things that depend on it, directly or not.
- `opens` says whether the person's teams let them view the area of that kind of thing (ADR 0047). `id` is `null`
  for a check that was deleted, and for a container whose host is not known, since two hosts may run containers of
  one name; such a thing has no page, and `opens` is `false`.
- `title`, `state`, `openedAt`, and `resolvedAt` are those of the alerts the person sees, as in the list.

## What surrounds an alert: `GET /api/v1/alerts/{id}/context`

Served by the Query module from the alert the Alerting module keeps (ADR 0029), with the parts of the incident
context and their shapes. The window runs from an hour before the alert opened until it resolved, or now. Unknown IDs
answer `404`; any signed-in role may read it.

```json
{
  "from": "2026-11-26T10:40:00Z", "to": "2026-11-26T12:01:00Z",
  "logs": { "items": [{ "…": "as GET /api/v1/logs returns them" }],
            "query": "service:payments-gateway AND service:web-01 AND env:production AND level>=warning",
            "total": 214 },
  "components": [{ "block": { "kind": "service", "name": "payments-gateway", "part": null,
                              "id": "service:production/payments-gateway" },
                   "health": "critical", "inIncident": true, "relation": "affected" },
                 { "block": { "kind": "host", "name": "web-01", "part": null, "id": "host:production/web-01" },
                   "health": "ok", "inIncident": false, "relation": "host" }]
}
```

- `components` lists the alert's block (`affected`, `inIncident` true, also once the alert resolved), then the
  blocks related to it as for an incident: the hosts it runs on (`host`) and, for a host, what runs on it
  (`runs-on-host`). `health` is each block's state now, as in the incident context.
- `logs` holds the newest 50 records at Warning or worse of those blocks in the window, except database servers,
  which write no log records, with `query` and `total` as in the incident context.

## Settings: `/api/v1/settings`

Administrators only. Every module's settings, saved in the database and applied without a restart
([ADR 0017](../adr/0017-settings-in-the-admin-ui.md)). Values travel in configuration form: whole numbers and numbers
as text, a ratio from `0` to `1`, a duration as `d.hh:mm:ss`, a switch as `true` or `false`.

`GET /api/v1/settings` answers with the `version` to save from, every setting, and a `system` list of what is set where
Veyra is installed. A setting holds:

| Field | Meaning |
| --- | --- |
| `key` | The configuration key, such as `Veyra:Storage:LogRetentionDays` |
| `section`, `group`, `label`, `help` | Where the screen shows it, and what it does |
| `kind` | `WholeNumber`, `Number`, `Ratio`, `Duration`, `Switch`, `Text`, `Choice`, or `Secret` |
| `unit`, `minimum`, `maximum`, `choices` | How it is shown and its limits, in the unit shown |
| `effect` | `None`, `DeletesData`, or `MayLockOut` |
| `advanced` | Whether the screen shows it only in its Advanced view |
| `value`, `isSet` | The value in effect; a secret's value is always `null` and only `isSet` says it has one |
| `default`, `defaultSource` | The value without a saved one, and where it comes from: `code`, `file`, `environment` |
| `saved`, `savedBy`, `savedAt` | Whether a value is saved on the screen, by whom, and when |

The page also counts the alert rules, each switched by its `On` setting, as `rules`, and those switched on now, as
`rulesOn` (VEY-68), for the Rules line of the section list.

`GET /api/v1/settings/listing` says which settings and sections the screen lists (VEY-67); the page above stays the
model it edits. `search` keeps the settings whose label, card, help, or key hold every word, in any section and
view; without it, `section` (such as `Data`) lists its basics in the Simple view, or all of it in `view=advanced`, or
all of it when it has no basics. It answers `{ "keys": ["…"], "sections": ["Data", "Rules", "…"] }`: the keys in
screen order, and the sections of the list: those with settings in the view, `Databases` and `Agents`, and `System`
in the Advanced view. `rule` (such as `db-log-backup-age`) keeps every setting of that alert rule, in either view, and
no other: its switch, levels, and runbook link. A link from an alert opens Settings at it (VEY-235). A `view` other
than `simple` or `advanced` is `400`.

`POST /api/v1/settings/review` takes `{ "version": 7, "changes": [{ "key": "…", "value": "3" }] }`; a `null` value
resets the setting to its default. It answers with `problems` (with the `key` to fix), `notes` (what each change will
do, `risky` when it deletes data or may lock people out), the `changes` from and to, and `confirmationRequired`.

`PUT /api/v1/settings` takes the same body with `confirmed` and an optional `origin`, the file name of an import. It
answers with the settings after the save; `400` with the review when it has problems or needs a confirmation that
was not given; `409` when another save came first.

`GET /api/v1/settings/history` takes `section`, `changedBy`, `from`, `before` (the `next` of the previous page), and
`limit` (at most 200). A secret's values are never in it. `POST /api/v1/settings/history/{id}/revert` takes
`{ "version": 8, "confirmed": false }` and answers like a save.

The history also lists who added, changed, or removed a SQL Server, a PostgreSQL server, or an agent (ADR 0019),
under the sections `Databases` and `Agents`. Such a change has `subject` (`SqlServer`, `PostgresServer`, or `Agent`),
`label` set to its name, `kind` `Added`, `Changed`, or `Removed`, and `fields`: the fields a change touched, such as
`["port", "password"]`, never their values. It cannot be reverted, and it does not move the settings `version`, so a
save started before it still goes through. A clear of all telemetry is listed the same way under `Data`, with
`subject` `Telemetry`, `label` "All telemetry", and `kind` `Cleared`. A change to the default Overview board (ADR
0046) is listed under `Appearance`, with `subject` `Overview`, `label` "Default Overview board", `kind` `Changed` or
`Reset`, and the tiles it holds in `fields`.

`POST /api/v1/settings/clear-telemetry` takes `{ "confirm": "veyra.example.com" }`, the host name the request was sent
to, ignoring case, and answers `204` once every log, metric, trace, SQL Server activity record, job run, alert, and
incident is deleted (VEY-59). Users, settings, agents, monitored servers, ingestion keys, notification channels, code
sources, and saved views stay, and ingestion carries on. A confirmation that does not match answers `400` and deletes
nothing.

`GET /api/v1/settings/export` answers with `{ "format": "veyra-settings", "formatVersion": 2, "exportedAt": …,
"values": { … } }`, without secrets. `POST /api/v1/settings/import` takes that file and answers with a review of
what it would change; the screen then saves it with `PUT` and the file name as `origin`. It also takes a file of
version 1, exported before alert levels (ADR 0061), and maps its alert rules' settings to today's names: an old
warning level to the critical one, then an old caution to the warning one; `DiskFilling:CautionDays` and
`DatabaseLongQuery:CautionMinutes` become the advice levels, the deadlock rule's caution becomes its warning, and its
old warning, a level that is gone, is left out. Any other format or version is reported as not a Veyra settings file.

## Notification channels: `/api/v1/notification-channels`

Administrators only. See [`docs/architecture/alerting.md`](../architecture/alerting.md#notifications) for who is
told about what, retries, and the JSON a webhook receives.

A channel, as `POST` and `PUT` take it and as the test endpoint takes it:

```json
{
  "name": "#ops-alerts",
  "kind": "Webhook",
  "enabled": true,
  "sendCritical": true,
  "sendWarning": true,
  "sendResolved": true,
  "webhookUrl": "https://hooks.slack.com/services/…",
  "emailRecipients": null,
  "sendDigest": false,
  "send": "Incident",
  "waitCriticalMinutes": 2,
  "waitWarningMinutes": 5,
  "remindHours": 4,
  "audience": { "team": null },
  "areas": [],
  "quietHours": { "from": "22:00", "until": "07:00", "timeZone": "Europe/Berlin", "weekends": true }
}
```

- `kind` is `Webhook` or `Email`. A webhook needs `webhookUrl`, HTTPS except to localhost; an email needs 1 to 20
  bare addresses in `emailRecipients`. At least one of `sendCritical` and `sendWarning` must be true. There is no
  flag for advice: it is never sent (ADR 0061).
- Names are unique ignoring case; a taken name answers `409`. A broken rule answers `400` with the reason as the
  problem's title.
- Answers never contain the webhook URL, only `webhookUrlHint`, its start. To change a webhook without retyping its
  URL, send `"webhookUrl": null`.
- `GET` answers `{ "emailServer": { "configured", "host", "port", "security", "from" }, "channels": [...] }`. Each
  channel has `activity`: per UTC day of the last 14, messages sent and messages whose last try failed, and its
  most recent try with `lastError` and `nextAttemptAt`.
- The test endpoints send a message with `"event": "test"` right away and answer
  `{ "succeeded": false, "status": 404, "error": "HTTP 404 Not Found" }`: a failed send is a `200` with the reason.
  `POST …/test?id={id}` tests changes to a stored channel; a webhook without `webhookUrl` uses the stored URL.
- `sendDigest` makes an email channel receive the weekly digest (ADR 0037); `true` on a webhook answers `400`. It may
  be left out, which means `false`.
- `send` is `Incident` (one message per incident) or `Alert` (every alert, as before ADR 0064).
  `waitCriticalMinutes` and `waitWarningMinutes` are 0, 2, 5, or 15: how long a message waits before it is sent.
  `remindHours` is 0 (never), 1, 4, 12, or 24, and must be 0 for `Alert`. Left out, they are `Incident`, 2, 5, and
  4; any other value answers `400`. Each day of `activity` also counts `skipped` messages, and `activity.skipped`
  adds them up.
- `audience` is `{ "team": null }` (everyone) or `{ "team": "<team id>" }`: a team's channel hears only incidents
  on blocks in the team's scope, and its messages name only those (ADR 0065). An unknown team answers `400`. Answers
  add `teamName`, null for everyone and for a team that was deleted, which hears nothing until another is picked.
- `areas` is empty (every area) or names from `Services`, `Databases`, `Hosts`, `Containers`, `Uptime`, `Jobs`, and
  `Veyra`; any other answers `400`.
- `quietHours` is `null` or a from and until time (`HH:mm`, different), an IANA time zone, and whether weekends are
  quiet: a Warning message due then waits until they end; a Critical goes at once. Left out, the three are everyone,
  every area, and none.
- `GET` also answers `personalChannels`: how many people get their own email (see
  [My notifications](#my-notifications-apiv1accountnotifications)). Their channels are not listed.

### The weekly digest's preview: `GET /api/v1/digest/preview`

Administrators only. Builds the digest of the last seven days with the saved settings, sends nothing, and answers
`{ "from", "to", "subject", "body", "channels" }`: the week, the email's subject and plain-text body, and the names of
the email channels that are on and receive it.

## Agents and database servers: `/api/v1/agents`, `/api/v1/sql-servers`, `/api/v1/postgres-servers`

Administrators only. Veyra's agents read the database servers added here (ADR 0019); see
[`docs/integrations/sqlserver.md`](../integrations/sqlserver.md#from-the-settings-screen) and
[`docs/integrations/postgres.md`](../integrations/postgres.md#from-the-settings-screen).

A SQL Server, as `POST` and `PUT` take it:

```json
{
  "name": "sql-prod-01",
  "address": "sql-prod-01.corp.local",
  "port": 1433,
  "environment": "production",
  "agentId": null,
  "login": "veyra_monitor",
  "password": "…",
  "encryption": "Required",
  "instance": null,
  "authentication": "sql",
  "modules": [{ "id": "activity", "enabled": false, "intervalSeconds": 10 }]
}
```

- `name` is the server's database block: letters, digits, dots, dashes, and underscores, at most 63, unique. A
  taken name answers `409`; a broken rule answers `400` with the reason as the problem's title.
- `agentId` null means the built-in agent. `encryption` is `Required`, `TrustServerCertificate`, or `Off`.
- The password is stored encrypted and never answered. `PUT` with `"password": null` keeps the stored one.
- `port` may be left out for 1433. `instance` names a named instance (ADR 0028), reached through the SQL Server
  Browser instead of the port; `address` may also be `HOST\INSTANCE`, which is split into the two. Only a SQL Server
  its owner runs has one.
- `authentication` is `sql` (the default), `ntlm` (a Windows login as `DOMAIN\name` with its password), or
  `integrated` (the account the agent's service runs as: no `login` or `password`, and only for an agent that reports
  Windows). Windows authentication is for `platform` `SqlServer` only. A SQL login with a backslash answers `400`.
- `modules` switches and times the template's modules (see `GET /api/v1/integrations/modules/sqlserver`). Those left
  out keep what the server has, their defaults for a new one; `null` changes none. `core` cannot be switched off, and
  an interval must be one of the module's `choices`.
- `keepPlanValues` makes the server's agent send its plans with their parameter values (VEY-163); left out, it keeps
  what the server has, off for a new one.
- Each server in an answer also has `instance`, `authentication`, `modules` (every module, in order), `version`, the
  template version it is read with, and `keepPlanValues`. A new server takes the current version.
- Each server in an answer has `state` and `detail`: `Receiving`, `WaitingForData`, `LoginFailed`, `Unreachable`,
  `CertificateRejected`, `GrantMissing`, `Failing`, `ConfigurationFailed`, `AgentOffline`, or `AgentNotConnected`,
  with the agent's or SQL Server's own words for an error, and `since`, when that error or the last data was seen.
- A PostgreSQL server (VEY-33) takes and answers the same fields, without `platform` and `database`. Its `login` is
  the role the agent signs in as: letters, digits, underscores, dots, and dashes, at most 63. Its password may not
  hold spaces, quotes, or backslashes, which the Collector's `postgresql` receiver cannot pass on. `encryption` is
  `Required` (TLS, checking the certificate and the server's name), `TrustServerCertificate` (TLS, any certificate),
  or `Off` (no TLS). Names are unique among PostgreSQL servers; its states are the same as a SQL Server's, with
  PostgreSQL's own words in `detail`.
- Each agent has `placement` (`BuiltIn` or `Remote`), `state` (`Online`, `NotConnected`, `Offline`,
  `ConfigurationFailed`, or `Unhealthy`), the Collector's `version`, `hostName`, `operatingSystem`, `lastSeenAt`,
  `error`, and how many database `servers` it reads, SQL Server and PostgreSQL together.
- Each agent also has `expectedVersion`, the version of the Collector and the supervisor this Veyra installs and
  tests, and `versionState`: `Current`, `Outdated` (older, installed with an earlier Veyra), `Newer` (such as after
  Veyra was rolled back), or `null` until the agent says its version or when it says something not a version. Versions
  are compared by release, their first two numbers, without a leading `v` or what follows `-` or `+`, so 0.140.1 is the
  same release as 0.140.0 (VEY-127, ADR 0076).
- `cpuCores` is the CPU the agent's Collector used over its last minute, in cores (0.1 is a tenth of one core), and
  `memoryBytes` its resident memory. Both are `null` until the agent has sent them, or when it sent none in the last
  five minutes; `cpuCores` needs two of its one-minute measurements (VEY-135, ADR 0077).
- `GET /api/v1/agents/summary` counts them for the Settings list (VEY-68): `{ "sqlServers": 2, "postgresServers": 1,
  "needLook": 1, "agents": 2, "agentsOnline": 1 }`. `needLook` counts the servers whose state is `AgentOffline`,
  `ConfigurationFailed`, `LoginFailed`, `Unreachable`, `CertificateRejected`, `GrantMissing`, or `Failing`.

- `POST /api/v1/agents` takes `{ "name": "Company network" }` and answers `{ "agent", "code", "expiresAt" }`. The
  code works once, for an hour; only its hash is kept. An agent in another network has `installed` false until its
  installer used a code, and `codeExpiresAt` while a code is open. Removing an agent that still reads database servers
  answers `409`; removing the built-in one answers `400`.
- `PUT /api/v1/agents/{id}/host` takes `{ "host", "eventLog", "iis", "docker", "environment" }` and answers the
  agent, which shows the same fields, the environment as `hostEnvironment`. `eventLog` and `iis` are for Windows
  agents, `docker` for Linux ones ([`docker.md`](../integrations/docker.md)); asking for them elsewhere, for the
  built-in agent, or for one not installed answers `400`. Turning `host` off turns the others off.

Agents themselves talk to Veyra over OpAMP, at `POST /v1/opamp`, signed with their own ingestion key. It is not part
of the REST API; it follows the [OpAMP specification](https://opentelemetry.io/docs/specs/opamp/) over plain HTTP.
Installers in other networks use `GET /v1/agents/install.ps1` and `/v1/agents/install.sh`, and exchange a code at
`POST /v1/agents/enroll` with `{ "code", "platform": "Windows" | "Linux" }`, which answers the agent's start-up file as
`text/yaml`, or `403` for a wrong, used, or expired code. The same scripts update an installed agent in place without a
code, `Update-VeyraAgent` or `--update` (ADR 0076). See [`agents.md`](../integrations/agents.md).

### Watching a SQL Server now: `/api/v1/sql-servers/watch/{server}`

A watch (ADR 0085) has a SQL Server's agent read its live view every 5 seconds for 10 minutes, then go back to its
interval. `{server}` is the server's name as its pages name it. Unlike the rest of this section it is not for Admins
only: `GET` needs View on Databases, `POST` and `DELETE` Edit on Databases. A server outside the person's scope, or
one no Veyra agent reads, answers `404`.

| Method | What it does |
| --- | --- |
| `GET` | Whether the server is watched now |
| `POST` | Starts a watch, or extends the running one to 10 minutes from now; `400` when Activity and blocking is off |
| `DELETE` | Stops the watch at once |

Each answers the watch:

```json
{
  "server": "sql-prod-01",
  "available": true,
  "reason": null,
  "watching": true,
  "startedAt": "2026-12-15T09:00:00Z",
  "startedBy": "Lena Adler",
  "until": "2026-12-15T09:10:00Z",
  "intervalSeconds": 5,
  "lengthMinutes": 10
}
```

`available` is false, with `reason`, for a server whose Activity and blocking is switched off. The agent reads faster
from its next poll, within 30 seconds; each start and stop is in the settings history.

## Integrations: `/api/v1/integrations`

Administrators only, because every answer names a login or a connection and probes carry passwords (ADR 0008,
ADR 0028). A monitored SQL Server is an integration: the servers of `/api/v1/sql-servers`, with their template version,
modules, and package page. Passwords go in and never come back.

`GET /api/v1/integrations` answers `{ "items": [ … ] }`, each item:

```json
{
  "id": "0195…", "kind": "sqlserver", "name": "sql-prod-01", "environment": "production",
  "agent": { "id": "0195…", "name": "Built in" },
  "version": "0.2.1", "latestVersion": "0.2.1", "state": "Receiving",
  "modules": [{ "id": "core", "enabled": true, "intervalSeconds": 15 }],
  "createdAt": "2026-11-26T09:00:00Z", "changedAt": "2026-11-26T09:00:00Z"
}
```

`state` has the words of the SQL Servers list. `GET /api/v1/integrations/modules/sqlserver` answers the modules in
order: `[{ "id": "core", "name": "Core", "description": "…", "defaultIntervalSeconds": 15, "choices": [10, 15, 30, 60],
"required": true }]`. The ids are `core`, `activity`, `queries`, `storage`, `backups`, `jobs`, `events`,
`configuration`, and `indexes`; see [the SQL Server guide](../integrations/sqlserver.md#modules-and-intervals).

**The package page.** `GET /api/v1/integrations/sqlserver/{id}` takes `range`, `from`, and `to` like every screen
(ADR 0022; `400` past 31 days, `404` for no such server) and answers:

```json
{
  "integration": { "…": "the item above" },
  "package": {
    "name": "veyra-sqlserver-integration", "version": "0.2.1", "latestVersion": "0.2.1", "previousVersion": "0.2.0",
    "setAt": "2026-11-26T09:00:00Z", "setBy": "Dana Kim", "collectorVersion": "0.140.1",
    "collectorCompatibility": "otelcol-contrib 0.140", "minimumSqlServer": "SQL Server 2019",
    "login": "veyra_monitor", "authentication": "sql", "loginLacks": ["VIEW SERVER STATE"],
    "platform": "SqlServer", "database": null, "keepPlanValues": false
  },
  "collector": {
    "agentId": "0195…", "agentName": "Built in", "healthy": true, "startedAt": "2026-11-26T06:00:00Z",
    "uptimeSeconds": 10800, "lastSeenAt": "2026-11-26T09:00:00Z", "configState": "applied", "configError": null
  },
  "validation": { "lastProbe": null },
  "modules": [{ "id": "core", "name": "Core", "enabled": true, "intervalSeconds": 15, "series": 214,
                "points": 51360, "line": [856, 856, null] }],
  "checks": [{ "name": "sessions", "module": "activity", "secondsPerRun": 0.012, "runs": 2160, "ok": true }],
  "nextSteps": [{ "id": "channel", "text": "Add a notification channel, so alerts reach someone.", "done": false,
                  "link": "/notifications" }],
  "history": [{ "at": "2026-11-26T09:00:00Z", "by": "Dana Kim", "kind": "version", "from": "0.2.0", "to": "0.2.1" }]
}
```

- `previousVersion` is the version Roll back moves to, `null` when the server is on it. `setBy` is `null` for Veyra
  itself. `login` is `null` for integrated authentication. `loginLacks` is what the permissions read reported missing
  in the last 15 minutes. `platform` is the kind of SQL Server, and `database` the database an Azure SQL Database is
  read in (`null` for the others), so the grants script fits the server.
- `collector` comes from the agent's OpAMP reports; `startedAt` is its health's start time. `configState` is
  `applied`, `applying`, `failed`, or `unknown`.
- `validation.lastProbe` is the server's latest probe of the last day, shaped like `GET …/probes/{id}`.
- `modules` counts each module's metric series and points over the window, and its points per bucket in `line`
  (`null` for none). The buckets are the charts' steps, at most 60 over the window: minutes up to six hours and whole
  hours beyond, each starting on a multiple of its width, so the first may start a little before `from` and the
  figures are read from the rollups. A metric belongs to the module whose receiver's queries name it; the `sqlserver`
  receiver's own metrics are Core's. Modules whose reads send records rather than metrics, such as Activity or
  Queries, show no series.
- `checks` lists the reads the agent runs for the server, by their `/* veyra-agent: name */`, with SQL Server's time
  per run and runs over the window from the statement statistics marked `agent`; both are `null` for a read the
  statistics did not list. `ok` is false while the read's receiver logs errors.
- `nextSteps` are `thresholds` (an Admin saved a database rule setting), `channel` (a notification channel is on), and
  `retention` (an Admin saved a retention setting), with the screen that does each.
- `history` lists the latest 20 changes of the server in the settings history; `kind` is `added`, `changed`,
  `removed`, or `version`, with `from` and `to` for a version.

**Update and roll back.** `POST /api/v1/integrations/sqlserver/{id}/version` takes `{ "version": "0.1.0" }`, one of the
two versions Veyra ships, and answers the item; another version answers `400`. The agent reads with it from its next
poll, and the settings history records the change with both versions.

**Probes.** `POST /api/v1/integrations/probes` tests a connection through an agent before it is saved (Test
connection) or a saved server's (Validate now):

```json
{ "agentId": null, "serverId": null, "platform": "SqlServer", "address": "sql01.corp.local", "port": 1433,
  "instance": null, "authentication": "sql", "login": "veyra_monitor", "password": "…", "encryption": "Required",
  "database": null }
```

- It answers `202` with `{ "id": "0195…" }`. The connection follows the rules of `/api/v1/sql-servers` (`400`
  otherwise). `agentId` null means the saved server's agent, or else the built-in one.
- With `serverId` and no `address`, the server's stored connection and password are tested; with an `address`, the
  connection given, with the stored password when `password` is left out. An unknown `serverId` answers `404`.
- `GET /api/v1/integrations/probes/{id}` answers `{ "id", "state", "startedAt", "finishedAt", "error", "result" }`.
  `state` is `pending`, `succeeded`, or `failed`. `error` is `{ "reason", "message" }` with `reason` one of `no-agent`,
  `agent-offline`, `unreachable`, `login-failed`, `certificate`, `timed-out`, or `other`. `result` is
  `{ "version", "updateLevel", "edition", "platform", "databases", "databaseNames", "missingPermissions" }`, with at
  most 20 database names. A probe is kept a day; after that it answers `404`.
- A probe takes 30 to 60 seconds: the agent picks it up with its next poll, reads once, and Veyra removes it when the
  answer arrives or after 2 minutes (`timed-out`). The agent's Collector applies its configuration twice, which pauses
  its other reads for a few seconds each time. The probe's password is encrypted while it runs and deleted when it
  finishes. `no-agent` and `agent-offline` fail at once.

## Users and your account: `/api/v1/users`, `/api/v1/account`

People, roles, second factors, sessions, and sign-in history (ADR 0008, ADR 0011).

```json
{
  "user": { "id": "…", "email": "tom.okafor@example.com", "displayName": "Tom Okafor", "role": "Editor",
            "disabled": false, "createdAt": "2026-06-23T09:00:00Z", "lastSignInAt": "2026-11-10T07:12:00Z",
            "lockedUntil": "2026-11-10T07:52:00Z", "secondFactorSince": "2026-10-03T10:00:00Z",
            "activeSessions": 2, "lastActiveAt": "2026-11-10T07:14:00Z" },
  "addedBy": "Dana Kim",
  "secondFactor": { "since": "2026-10-03T10:00:00Z", "recoveryCodesLeft": 8 },
  "secondFactorRequired": false,
  "sessions": [{ "id": "…", "browser": "Firefox on Ubuntu", "address": "198.51.100.7",
                 "startedAt": "2026-11-10T07:12:00Z", "lastActiveAt": "2026-11-10T07:14:00Z",
                 "method": "Code", "current": false }],
  "signIns": [{ "at": "2026-11-10T07:37:00Z", "outcome": "WrongPassword", "address": "203.0.113.48",
                "browser": "Chrome on Windows", "newAddress": true }],
  "signedInLast30Days": 19,
  "failedLast30Days": 5,
  "events": [{ "at": "2026-07-02T10:00:00Z", "kind": "RoleChanged", "by": "Dana Kim", "detail": "Viewer Editor" }],
  "signInDays": { "days": [{ "day": "2026-10-28", "signedIn": 0, "failed": 0 }], "signedIn": 2, "failed": 64 }
}
```

- **`GET /api/v1/users/{id}`** above. It takes `timeZone`, the viewer's IANA zone (UTC when left out; `400` when
  unknown). `signIns` lists the latest 50 attempts; `signInDays` counts every attempt of the last 14 days per day on
  the viewer's calendar, the oldest first and today last, with their totals (VEY-68), so the chart counts them all.
- **`GET /api/v1/users`** takes `search` (a name, email, or team, in any case) and `show` (`everyone`, the default,
  `nofactor`, `locked`, or `off`; any other value is `400`), and answers `{ "people": [...], "counts": {...},
  "posture": {...}, "roles": {...} }` (VEY-67). `people` has the `user` part of each person the two keep, by email.
  `counts` (`everyone`, `noFactor`, `locked`, `off`) says how many of the search's matches each chip lists.
  `posture` counts everyone, whatever the search: `people`, `withSecondFactor`, `recentSignIns` (within 30 days),
  active `admins` and `adminsWithSecondFactor`, and `missing` and `missingAdmins`, who can sign in without a second
  factor. `roles` counts the `admins`, `editors`, and `viewers`.
- **`outcome`** is `SignedIn`, `SignedInWithCode`, `SignedInWithRecoveryCode`, `WrongPassword`, `WrongCode`,
  `Locked`, or `SwitchedOff`. Attempts for emails that have no account are not stored.
- **`newAddress`** is true when the account had not signed in from that address within the kept history.
- **`kind`** is `Added`, `RoleChanged`, `SwitchedOff`, `SwitchedOn`, `PasswordChanged`, `PasswordReset`,
  `SecondFactorOn`, `SecondFactorOff`, `SecondFactorRemoved`, `RecoveryCodesReplaced`, `SessionsEnded`, or
  `TeamChanged`; `by` is `null` when Veyra itself made the change.
- **`method`** of a session is `Password`, `Code`, `RecoveryCode`, or `Provider`.
- **`GET /api/v1/account`** answers the same for yourself, with `hasPassword` and your latest 20 sign-ins;
  `current` marks the session making the request.
- **Kept.** Sign-in attempts and ended sessions for `Veyra:Access:SignInHistoryDays` (90 days); account changes as
  long as the account exists. Only Admins and the person see them.
- **Last Admin.** `PATCH` answers `409` when it would leave no active Admin. Switching your own second factor off
  answers `409` when an Admin requires it.

## Code sources: `/api/v1/code-sources`

A code source names the repository behind a service's stack traces (ADR 0034). Everyone signed in reads them; Admins
add, change, and remove them.

```json
{
  "id": "0193f6c2-…",
  "service": "shop-api",
  "provider": "GitHub",
  "serverUrl": null,
  "repository": "shop/api",
  "branch": "main",
  "tracePrefix": "D:\\Build\\",
  "repositoryFolder": "",
  "hasToken": true,
  "createdAt": "2026-11-30T09:00:00Z",
  "updatedAt": "2026-11-30T09:00:00Z"
}
```

`GET` answers `{ "items": [ … ] }`, by service. `POST` and `PUT` take the same fields without `id`, `hasToken`,
and the times, plus `token`.

- `provider` is `GitHub`, `GitLab`, `AzureDevOps`, or `Bitbucket`. `serverUrl` is the provider's own server, such
  as `https://git.example.com`, or `null` for its cloud.
- `repository` is `owner/repository` on GitHub and Bitbucket Cloud, `group/project` with any subgroups on GitLab,
  `organization/project/repository` on Azure DevOps, and `PROJECT/repository` on Bitbucket Data Center.
- `tracePrefix` is the build machine's folder that traces put in front of the repository's paths. It is stripped,
  ignoring case. `repositoryFolder` is put in front of what is left; Java traces name only the file, so their folders
  come from the method's package and this folder, such as `src/main/java`.
- `token` is a read-only access token, encrypted before it is stored and never returned. `null` on `PUT` keeps the
  stored one; `""` removes it.

**Errors.** `400` when a field breaks a rule, with the rule as the title; `409` when another code source explains
the service, ignoring case; `404` on `PUT` and `DELETE` for an unknown ID.

## Browser apps: `/api/v1/browser-apps`

A browser app is a web app that sends from the visitor's browser to `/browser/v1` (ADR 0038), with a send key, its
sites, and its limits. Admins only.

```json
{
  "id": "0193f6c2-…",
  "name": "Shop web app",
  "service": "shop-web",
  "environment": "production",
  "origins": ["https://shop.example.com"],
  "visitorRecordsPerMinute": 600,
  "appRecordsPerMinute": 20000,
  "displayPrefix": "vbk_AbCdEfGh",
  "createdAt": "2026-11-30T09:00:00+00:00",
  "keyReplacedAt": null,
  "lastUsedAt": "2026-11-30T09:05:00+00:00",
  "lastHour": { "taken": 4812, "refusedByOrigin": 3, "refusedByLimit": 0 },
  "traceRatePercent": null,
  "allowLocalDevelopment": false,
  "seen": {
    "takenAt": "2026-11-30T09:05:00+00:00",
    "takenOrigin": "https://shop.example.com",
    "refusedAt": null,
    "refusedOrigin": null
  }
}
```

- `POST` and `PUT` take `name`, `service`, `environment`, `origins`, `allowLocalDevelopment`, and optionally `visitorRecordsPerMinute` (1 to
  100,000, default 600) and `appRecordsPerMinute` (1 to 1,000,000, default 20,000; never below the visitor's).
- `origins` are up to twenty sites, at least one unless `allowLocalDevelopment` takes any port of localhost,
  127.0.0.1, and [::1] (ADR 0087): scheme, host, and an optional port, such as `https://shop.example.com`. Veyra
  stores them in lower case without the scheme's default port.
- `POST /api/v1/browser-apps` and `POST /api/v1/browser-apps/{id}/key` answer `{ "app": {…}, "secret": "vbk_…" }`.
  The secret is shown this once; only its hash is stored.
- `lastHour` counts the records, spans, and points taken and refused since Veyra started, over the last hour.
- `seen` says when records were last taken and last refused by site, and from which site, since Veyra started.
- `GET /api/v1/front-ends` is the same list for everyone who sees metrics, kept to the services their teams see,
  with `id`, `name`, `service`, `environment`, `origins`, `allowLocalDevelopment`, `lastHour`, and `seen` only. The
  Front ends page reads it.

**Errors.** `400` when a field breaks a rule, with the rule as the title; `409` when another app has the same service
and environment; `404` on `PUT`, `POST …/key`, and `DELETE` for an unknown ID.

## The code around a stack frame: `GET /api/v1/code`

Reads seven lines either side of a frame's line from the service's repository (ADR 0034). Viewer.

| Parameter | Meaning |
| --- | --- |
| `service` | The service that wrote the record, whose code source is read. |
| `file` | The frame's file as the trace names it, such as `D:\Build\src\Settings.cs`. |
| `line` | The frame's line, from 1. |
| `method` | The frame's method; it gives a Java file its folders. Optional. |
| `revision` | The commit the record names in `vcs.ref.head.revision`. Optional: the branch is read without it. |

```json
{
  "service": "shop-api",
  "provider": "GitHub",
  "repository": "shop/api",
  "path": "src/Settings.cs",
  "revision": "main",
  "isCommit": false,
  "line": 161,
  "firstLine": 154,
  "lines": ["…", "…"]
}
```

`isCommit` is `false` when the branch was read, so the lines may differ from the build that wrote the record. The
server reads the file through the provider's API with the code source's token, waits at most five seconds, reads
files of up to 1 MB, and keeps what it read for ten minutes. The path only ever names a file of the configured
repository: a path outside the prefix, absolute, or with `..` is refused.

**Errors.** A problem with `outcome`, so the opened line can say what to do:

| Status | `outcome` | When |
| --- | --- | --- |
| `400` | | The file, line, or revision is not one Veyra reads, such as a file outside the prefix. |
| `404` | `NoSource` | No code source explains the service. |
| `404` | `NotFound` | The repository has no such file at the revision. |
| `404` | `OutOfRange` | The file is shorter than the line. |
| `422` | `TooLarge` | The file is larger than 1 MB. |
| `502` | `Refused` | The provider refused the token, or there is none for a private repository. |
| `502` | `Failed` | The provider failed or did not answer within five seconds. |

## AI agent keys: `/api/v1/agent-keys`

An agent key lets one AI agent read Veyra over MCP (ADR 0084) as one team. Admins only. The key works only at
`/mcp`; sent straight to this API, it is refused.

```json
{
  "id": "0194a1c2-…",
  "name": "Claude Code · Ana",
  "teamId": "0193f6c2-…",
  "showSqlText": true,
  "showLogBodies": false,
  "showRequestDetails": false,
  "showSourceCode": false,
  "allowedNetworks": ["10.0.0.0/8"],
  "expiresAt": "2027-01-14T09:00:00+00:00",
  "displayPrefix": "vya_Qm3kT9xW",
  "createdAt": "2026-12-15T09:00:00+00:00",
  "lastUsedAt": "2026-12-15T09:30:05+00:00",
  "revokedAt": null,
  "state": "active"
}
```

- `GET` lists the keys, newest first. `state` is `active`, `expired`, or `revoked`.
- `POST` takes `name`, `teamId`, the four `show…` switches, `expiresInDays` (1 to 90, default 30), and
  `allowedNetworks` (at most 20 addresses or networks in CIDR form; empty for any). It answers
  `{ "key": {…}, "secret": "vya_…" }`; the secret is shown this once, and only its hash is stored.
- `DELETE /api/v1/agent-keys/{id}` revokes a key at once.

**Errors.** `400` when a field breaks a rule, with the rule as the title; `404` on `DELETE` for an unknown or already
revoked key.

## What AI agents did: `/api/v1/agent-activity`

Every call an agent made over MCP, kept 90 days, with the answer it got kept 7 days (ADR 0084). Admins only.

| Route | Answers |
| --- | --- |
| `GET totals?days&key` | `calls`, `refused`, `failed`, `rows`, `bytes`, `masked`, and `agents`, `tools`, and `hours`: the calls by key, by tool, and by hour, the most first. |
| `GET calls?days&key&tool&outcome&cursor&limit` | `{ "items": [call…], "nextCursor": "…" }`, newest first; `limit` up to 200, 50 by default. |
| `GET calls/{id}` | One call with its `answer`, or `404`. |
| `GET live` | Server-Sent Events: each new call as an event named `call`, without its answer; a comment every 15 seconds. |

`days` is 1 to 90, 7 by default. `outcome` is `answered`, `refused`, or `failed`; another value is `400`.

```json
{
  "id": "0194a1d0-…",
  "at": "2026-12-15T09:30:05+00:00",
  "keyId": "0194a1c2-…",
  "keyName": "Claude Code · Ana",
  "tool": "search_logs",
  "arguments": "{\"query\":\"service:checkout level>=error\",\"range\":\"1h\"}",
  "outcome": "answered",
  "status": 200,
  "rows": 200,
  "bytes": 65536,
  "masked": 7,
  "truncated": true,
  "durationMs": 132,
  "answer": null
}
```

## The MCP server: `/mcp`

The Model Context Protocol endpoint for AI agents, over Streamable HTTP without sessions (ADR 0084). It answers only
when AI access is on in Settings, and only to `Authorization: Bearer vya_…` with an active agent key, from an allowed
address; anything else is `401`. A key may make 120 calls a minute; past that, `429`.

Every tool is read-only and reads one route of this API as the key's own identity. Every answer is masked, wrapped
in an envelope that marks it as data, cut at 64 KB, and recorded under `/api/v1/agent-activity` and in the audit trail
as `veyra.mcp.call`. The tools are listed in [the guide to AI agents](../guides/ai-agents.md).
