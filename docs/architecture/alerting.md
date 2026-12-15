# Alerting

Status: v0.1 has four built-in rules: the error rate of a service's logs, the latency of its HTTP requests, and the
space and growth of a host's disks (ADR 0012). Notifications go to webhook and email channels, and the Alerts screen
lists 90 days of history. Related alerts are grouped into incidents (ADR 0026). User-defined rules follow.

Alerts are the only source of health on the home dashboards (ADR 0007). A lit service or host always has an alert
behind it, and the alert says why.

```mermaid
flowchart LR
  ST[(storage.log_record)] -- ILogRates --> EV[Rule run<br/>every 30 s]
  MS[(storage.metric_*)] --> Q[Veyra.Query<br/>Metrics views]
  Q -- IMetricHealth --> EV
  CFG[Veyra:Alerting] --> EV
  EV -- one transaction --> AL[(alerting.alert<br/>alert_event<br/>delivery<br/>incident)]
  Q -- IBlockRelations --> EV
  AL -- IIncidentReader --> CTX[Veyra.Query<br/>GET /api/v1/incidents/id/context]
  AL -- IAlertReader --> ACTX[Veyra.Query<br/>GET /api/v1/alerts/id/context]
  CH[(alerting.channel)] --> AL
  AL --> DI[Dispatcher<br/>every 5 s]
  DI --> WH[Webhooks]
  DI --> SMTP[SMTP server]
  AL -- IAlertStates --> HOME[Veyra.Query<br/>GET /api/v1/home]
  AL --> LIST[GET /api/v1/alerts<br/>and /summary]
  AL --> DET[GET /api/v1/alerts/id]
  ST -- ILogSearch --> DET
  Q -- IMetricHealth --> DET
```

`Veyra.Alerting` reads record counts through `ILogRates`, log summaries through `ILogSearch`, and disk and latency
figures through `IMetricHealth`, and offers its alerts through `IAlertStates` and their history, each stretch of an
alert at one severity, through `IAlertHistory` (the Overview's availability, ADR 0023), and its incidents through
`IIncidentReader`, and one alert through `IAlertReader` (ADR 0029), while it groups alerts with the relations of
`IBlockRelations` (ADR 0026), all defined in
`Veyra.Core`. It never references the Storage or Query modules. The Query module implements `IMetricHealth` with the views that draw the
Metrics screens and the home, so an alert and the screen it links to show the same numbers. `Veyra.Api` wires the
interfaces to their implementations.

## What an alert is about

An alert belongs to a **block** (ADR 0007, ADR 0018): a **service**, named by `service.name`, a **host**, named by
`host.name`, a **database server**, named by its engine and server, such as `microsoft.sql_server sql-prod-01`, or a
**container**, named by `container.name`. It can also name a **part** of its block: the mount point of a disk, a
database, a SQL Agent job, a traced job of a service (ADR 0059), or the host a container runs on. Every environment counts
separately, so `orders` in production and `orders` in staging are two services with two alerts, and every disk of a
host has alerts of its own. At most one alert per rule and subject is open at a time; a unique index enforces it.

## Levels

An alert has one of three levels, each defined by what someone must do (ADR 0061):

| Level | Colour | Means | What Veyra does |
| --- | --- | --- | --- |
| **Critical** | red | Users are hurt or data is at risk now. Act now. | Counts against health and availability; notified |
| **Warning** | amber | Needs care; nobody is harmed if it waits a day. | Counts against health; notified |
| **Advice** | blue | A recommendation. | Never notified; never counts against health; a blue dot on the area it is about |

Higher is worse: an alert climbs from Advice to Warning to Critical and eases back as its figure moves. An alert at
Advice joins no incident until it climbs to Warning.

## The built-in rules

Every 30 seconds Veyra runs every rule that is switched on. Each rule has up to three thresholds, one per level, and
an alert that is open clears only clearly past its threshold (**hysteresis**), so a figure that hovers around a
threshold does not open and close an alert every 30 seconds.

| Rule | Measures | Advice | Warning | Critical | A held level ends |
| --- | --- | --- | --- | --- | --- |
| `error-rate` | Share of a service's log records that are `Error` or worse, last 5 minutes | | 1 % | 5 % | Below half its threshold |
| `latency-p95` | 95th percentile of a service's HTTP request durations, last 5 minutes | | 1 s | 3 s | Below 80 % of its threshold |
| `n-plus-one` | The most calls of one database statement in one request of a route, newest traces of 15 minutes (ADR 0035); off at first | 10 | | | A read without the repeats |
| `disk-space` | Share of a disk in use, now | | 90 % | 95 % | 5 points below its threshold |
| `disk-filling` | Days until a disk is full at the pace of the last day | 14 days | 3 days | 1 day | Past 1.5 times its threshold, or not filling |
| `container-restarts` | Restarts of a Docker container in the last 15 minutes | | 2 | 5 | No restart for 15 minutes |
| `container-memory` | Memory a Docker container uses of its limit, now | | 90 % | 95 % | 5 points below its threshold |
| `not-reporting` | Minutes a database server or host has sent nothing (ADR 0083) | | refused or not set up | 5 min | Figures at most 2 minutes old |
| `db-blocking` | Sessions of a database server blocked throughout the last 5 minutes | | 1 | 5 | No session blocked for 5 minutes |
| `db-deadlocks` | Deadlocks on a database server in the last 15 minutes | | 1 | | No deadlock for 30 minutes |
| `db-long-query` | The longest running query of a database, now | 5 min | 30 min | | No query past the advice level for 5 minutes |
| `db-backup-age` | Time since a database's last full backup | | 26 h | 50 h | A new full backup |
| `db-agent-job` | The last run of a SQL Agent job failed | | failed | | The next run succeeds |
| `db-connections` | Connections in use of a database server's maximum, now (PostgreSQL) | | 80 % | 90 % | 5 points below its threshold |
| `db-wraparound` | Transaction ID age of a database, of the wraparound limit, now (PostgreSQL) | | 50 % | 75 % | Warning below 45 %; critical 5 points below |
| `agent-loss` | Lines a host's Veyra agent wrote, last 10 minutes, that refused or dropped telemetry (ADR 0032) | | 1 | | 10 minutes without one |
| `agent-outdated` | Releases a host's Veyra agent is behind the one this Veyra installs (VEY-127, ADR 0076) | 1 | | | Once it is updated or removed |
| `uptime-down` | An uptime check failed as many times in a row as it allows, or its Windows service stopped (ADR 0049) | | | down | The check's first success |
| `certificate-expiry` | Days before an HTTPS uptime check's certificate expires (ADR 0049) | 30 days | 14 days | 3 days | Valid beyond the advice days |
| `new-issue` | An issue of a service first seen in the last day, or come back after it was resolved (ADR 0036) | | new or came back | | resolved, ignored, or a day old |
| `job-failed` | The latest finished run of a traced job failed, from the job runs of the last day, or the latest few in a row as set (ADR 0059) | | failed | | A later run succeeds, or 30 days without a run |

- **N+1 queries (ADR 0035).** `n-plus-one` is off until an Admin turns it on. Every 5 minutes it reads the newest
  500 requests of the 20 services that logged most in the last 15 minutes, as the service's screen reads its routes, and
  raises advice on the service for each route and statement that one request ran 10 times or more; the part names
  them, such as `GET /orders · SELECT customers`. HTTP calls do not count. The services and their environments come
  from the log rates, so a service that sends traces and no logs is not watched. The same reads keep each N+1 they
  find, whether or not the rule is on (ADR 0039): since when it runs, the most calls in one request, and when a read
  of the service no longer found it. A service's screen lists them; `NPlusOne:Findings` turns them off.
- **Uptime checks (ADR 0049).** `uptime-down` and `certificate-expiry` read the checks through `IUptimeHealth`,
  which the Uptime module implements. Their block is the check, `check:{environment}/{name}`. A resolved
  `uptime-down` keeps the last time down it measured, so its notification says how long the check was down. A check
  deleted or paused resolves both. See [Uptime checks](../guides/uptime-checks.md).
- **Failed jobs (ADR 0059).** `job-failed` has a read of its own, `IJobOutcomes`.
  - **What it reads.** It finds the traced jobs (ADR 0027) with a failed run in the last day, through a partial index
    of failed runs, and adds the jobs of its open alerts. For each one it reads the newest finished runs through the
    job's key.
  - **The order of runs.** Runs are ordered by when they ended, so a long run that failed after a shorter one
    succeeded counts as the newest. A job is its service, environment, and name: the replicas of a service are one
    job.
  - **When it opens and clears.** A failed newest run raises a warning. When **failures in a row** is set above 1, the
    newest runs must all have failed, as many as it asks for. A later run that succeeds clears the alert. A run going
    on changes nothing.
  - **Where it shows.** The alert is the service's, with the job's name as its part. The job's page and the Inventory
    show it on the job, and its Runs area lights. The Inventory lists the job of every open job alert, even when its
    failed run is older than the list's 6 hours.
  - **Ignoring and access.** It is ignored and seen like the service's other alerts. An ignore covers every
    environment of the job.
  - **A job that stops running.** A job without a finished run in the day keeps its alert. A job without any run in
    30 days has gone: its alert closes, and its words say so. A run that started more than a day before it ended is
    not read. The alert's details carry the job's id, so it opens the job's Runs, and an
  incident with it shows the failed run's steps when no failing trace says more. SQL Agent jobs keep their own rule,
  `db-agent-job`, which also lights the job's Runs.
- **The agent's own trouble (ADR 0032).** `agent-loss` reads the agents' own warnings, not their routine lines: the
  memory limiter's "Refusing data." and "above hard limit", and an exporter's "Dropping data." and "Rejecting
  data.". A retry or a cleanup loses nothing and does not count. Its details list what the agent wrote on that host.
  The agent is left out of `error-rate`: it ships only warnings and errors, so its ratio would say nothing.
- **Too little to judge by.** With fewer than 20 records (error rate) or 20 requests (latency) in the window, nothing
  changes: no alert opens, and an open one keeps its last measurement. One error in a quiet service is not a 100 %
  error rate worth an alert.
- **Silence is no sign of recovery.** A service that stops sending, a host that goes away, or a disk that is no
  longer reported keeps its open alert as it is. It resolves once its figures show it clear again. While a database
  server or host is silent, its other alerts are held open on purpose (ADR 0083).
- **Not reporting (ADR 0083).** `not-reporting` judges every database server and host Veyra knows, from when it last
  sent figures. After 5 minutes without any it opens a Critical alert; once figures are again at most 2 minutes old it
  resolves. A server set up on Settings takes its cause from its agent: it cannot reach the server, the server refuses
  the agent (a Warning: the login or certificate needs a person), the agent never connected (a Warning), or the agent
  stopped. When an agent stops, one alert goes on its host, naming the servers that went silent with it. No alert opens
  in the first 10 minutes after a block is first seen or a server added, nor for a block silent for more than a day.
  The alert's value is the minutes silent; its details carry `silence`. `Veyra:Alerting:NotReporting:Enabled`
  switches it.
- **Which disks.** The disk rules read the Collector's `system.filesystem.usage`. Pseudo file systems such as
  `tmpfs` and `overlay`, and read-only ones, are left out, and a device mounted at several places counts once, under
  its shortest mount point, exactly as on the Metrics screens.
- **Days until full** come from a straight line through the last day's hourly share in use. A disk that grows by
  less than 0.05 points a day, or would be full only in more than a year, is not filling; Veyra records 365 days for
  it. An open `disk-filling` alert clears when its disk stops filling. A full disk that stopped growing still has
  its `disk-space` alert, which is why there are two disk rules.
- **Containers (ADR 0018).** The two `container-` rules read the Collector's `docker_stats` receiver: Docker's
  restart count (`container.restarts`), and memory in use without the page cache (`container.memory.usage.total`)
  of the limit (`container.memory.usage.limit`), or `container.memory.percent` when either is missing. Docker
  reports the host's memory as the limit of a container without one, so such a container alerts only when the host
  is nearly out of memory. A container caught between restarts reports 0 for both usage and limit; it has no share
  then and the rule leaves it alone. A container is its name on its host: the alert's part is the host, and two hosts with a
  container of the same name have alerts of their own. A count that falls, because the container was created again,
  counts from zero. Their alerts read like "Container shop-api on web-01 restarted 3 times in 15 minutes" and
  "Container shop-api on web-01 uses 93% of its memory limit", and lead to the container's row on its host's screen.
- **Database servers (ADR 0018).** The `db-` rules above read the metrics of the tested SQL Server configuration
  ([docs/integrations/sqlserver.md](../integrations/sqlserver.md)). Blocking counts only when sessions were blocked
  in every minute of the five, so a server that just started sending is not judged yet. The backup rule leaves
  `tempdb` alone, every database never backed up, and the databases listed in `DatabaseBackupAge:IgnoredDatabases`.
  Their alerts read like "SQL Server sql-prod-01: shop has no full backup for 1 d 7 h".
- **PostgreSQL (ADR 0018, VEY-33).** A PostgreSQL server is judged by the same `db-blocking`, `db-deadlocks`, and
  `db-long-query` rules, from the metrics of the tested PostgreSQL configuration: sessions waiting for a lock longer
  than 30 seconds (`postgresql.sessions.blocked`), each database's running total of deadlocks
  (`postgresql.deadlocks`), and each database's longest running query (`postgresql.query.duration.max`). Two rules
  are its own. `db-connections` judges the connections to every database (`postgresql.backends`) of the server's
  `max_connections` (`postgresql.connection.max`); at the maximum, new connections are refused. `db-wraparound`
  judges each database's oldest unfrozen transaction ID (`postgresql.database.xid.age`) of the limit of 2^31, about
  2.1 billion; near it, PostgreSQL stops accepting writes until the database is vacuumed. Only a vacuum that freezes
  old rows lowers the age, so a warning holds until it falls below `DatabaseWraparound:ClearRatio`, 45 %. A server
  that does not report its maximum, as SQL Server does not, has no `db-connections` alert. Their alerts read like
  "PostgreSQL pg-main: connections at 86% of the maximum" and "PostgreSQL pg-main: shop is at 52% of transaction ID
  wraparound". The metric names live in one place, `MetricNames` in the Query module.
- **Catalog rules (ADR 0020).** Most of what a DBA watches is a figure with two levels, so these rules are entries
  of one catalog in the Alerting module rather than classes of their own: an ID, the measure the Query module
  reports for each database server (`IMetricHealth.ListDatabaseMeasuresAsync`), its unit, its default levels, and
  its words. They all judge alike: at or above the critical level a critical alert, at or above the warning level a
  warning, below it they clear. A rule with a hold, such as the machine low on memory, opens only when its level is
  reached in every minute of the hold, and an open alert lasts while the newest reading still reaches it (VEY-106).
  Their settings live under `Veyra:Alerting:Catalog:{Setting}` (`Enabled`, `Warning`, `Critical`, and `HoldMinutes`
  for a rule with a hold), and screens word their alerts from `GET /api/v1/alerts/catalog`. The first are
  `db-head-blocker`, `db-open-transaction`, and `db-tempdb-session`, from the live view. `db-read-retry` (error 825,
  Critical at 1 in a day) and `db-slow-io` (error 833, Warning at 1 and Critical at 10 in an hour) count the errors
  the error watch keeps (ADR 0083); `db-severe-error` counts 823 and 824.
- **Rules on your own log queries (ADR 0060 section 5).** Editors write rules such as "warning when more than 5
  lines match `service:billing AND level>=error` in 5 minutes", or "when fewer than 1 line matches `"Import
  finished"` in 60 minutes", from Explore's **Alert on this** or **New rule** under **Your rules** on the Alerts
  screen (Advanced). Each says what its alert means and how to fix it in its author's words, raises one level, and is
  on one service or host. They are matched as lines are written, in memory on the write path, and counted per minute
  in `storage.log_rule_count_minute`; the evaluator checks them every 30 seconds from those counts alone, so a check
  runs no query however many lines arrive. A rule's alert is named `log:<id>`; its page, `/alerts/log-rules/<id>`,
  previews the last day of its query in windows of its length and where it would have fired, through the same
  planner and budget as Explore. At most `MaxLogRules` (200) are kept. Every change is audited. See
  `/api/v1/alerts/log-rules` in `docs/api/rest.md`.
- **One alert per episode.** An alert keeps its identity and its opening time while its level rises and falls.
  It records the latest and the worst measurement, and when the worst was measured: the highest, or for days until
  full the fewest.

## Lifecycle and history

An alert opens when its rule first fires and resolves when the rule clears. Every change is an event in
`alerting.alert_event`: opened, escalated (to a higher level), eased (to a lower level), resolved, and ignored
(see [Ignoring an alert](#ignoring-an-alert)). The events
are the alert's timeline on its details screen. The alert also keeps the worst level it ever had, so the history
can say "was critical" for an alert that eased before it resolved.

Resolved alerts are kept for `Veyra:Alerting:HistoryDays`, 90 days by default, for the Alerts screen, the home's
"Resolved since yesterday" list, and the details screen. Older ones are deleted at the start of every rule run,
with their events and notifications. Open alerts are never deleted.

Every alert that opens, changes level, or resolves is also written to Veyra's own log, at Warning for openings
and changes and at Information for resolutions.

## Ignoring an alert

Editors and Admins can quiet one line without losing the rule for everything else (ADR 0031). The bell-off button on
an alert's line (Needs attention on the Overview, the Alerts list, and the alert's page) offers three choices:

- **Ignore this line.** The rule on this target and this part, such as the disk `/boot` on `web-01`. It is offered
  when the alert is about a part.
- **Ignore the rule on the target.** Every part of it, such as every disk of `web-01`.
- **Turn the rule off everywhere.** For Admins: it opens the rule's switch on the Settings screen. A rule on a log
  query is switched off on its own page instead, by Editors (ADR 0060).

An ignore lasts 1 hour, 1 day, 1 week, or until someone undoes it, which is the default. Ignores are kept in
`alerting.alert_ignore`, one per line, and cover the target in every environment.

While an ignore holds:

- the rule opens no alert for what it covers, so nothing is sent and nothing counts toward health or Needs attention;
- an alert that is open when the ignore is made ends at once as **Ignored**, with an `ignored` event naming who did
  it. No resolved message is sent, because nothing was fixed. Its incident resolves if it was the last open alert.

When the ignore ends or is undone, the next rule run judges the line again, and a problem that is still there opens a
new alert. The rule run reads the ignores into memory at its start and after every change, and deletes the ones that
ended. A rule's page lists its ignores with Stop ignoring, and in the Advanced view a host's, service's, or database
server's screen lists the rules ignored on it.

## The Alerts screen

The Alerts screen (`/alerts`) shows the alerts of the last 30 or 90 days, newest first: every alert that was open at
some time in the period. A weather log draws one cell per day with the worst alert that opened that day and how
many opened; alerts opened before the period count on its first day. The list can be narrowed to open or resolved
alerts, to some rules, and to a service, host, or disk by name, and the filters stay in the address. In Forecast the
built-in rules stand beside it with their thresholds as this installation sets them, each leading to its rule page. In
Console the list takes the whole width, each row starting with the level mark of every list of open alerts, and in the
Advanced view the built-in rules follow it as cards, the busiest first (VEY-219): a card says how many alerts its rule
raised in the period and draws its levels as a bar from fine to critical, each part as wide as the values it spans, with
the value where each starts, and opens the rule's page. In the
Advanced view, **Your rules** lists the rules on log queries, each with its condition, level, and whether its alert is
open, and Editors start a new one there. Days are
the viewer's days: they start at midnight in the zone the person sees times in (VEY-22).

A day of the weather log, and a bar of Console's alerts per day, opens that day's slice (ADR 0058): the address
carries `day=YYYY-MM-DD`, the server lists only the alerts that opened that day (`GET /api/v1/alerts?day=`), counted
the same way as the cells, and a chip above the list names the day and how many alerts opened on it, and clears it.
Choosing a figure clears the day, so the list is what the figure counts. A day without alerts leads nowhere, and a
day of the home wall's month keeps the range in the address. The Simple view asks the server for the newest five
alerts and offers the Advanced view for the rest; the Advanced view pages through all of them. A row opens the alert,
keeping the time range. In Console a row also names the thing the alert is about and, in Advanced, its rule, and each
opens its own page; in Forecast the whole row is the link, and the alert's page leads on to the thing. A rule page's
count of alerts opens the Alerts screen over the same 30 days.

## Incidents

An incident groups related alerts into one thing to work on (ADR 0026). The Alerting module keeps them in
`alerting.incident` (number, environment, title, severity, state, and who acknowledged it), which alerts belong to
which in `alerting.incident_alert`, and acknowledgements in `alerting.incident_event`.

```mermaid
flowchart LR
    open["An alert opens"] --> look["Open incidents of its environment<br/>with an alert opened in the last 15 min"]
    look --> related{"On a related block?"}
    related -- yes --> join["Joins the incident with the newest such alert"]
    related -- no --> new["Opens INC-n"]
```

- **Grouping.** In the transaction that opens an alert, it joins an open or acknowledged incident of the same
  environment that has an alert on a related block opened within `Veyra:Alerting:Incidents:GroupingMinutes` (15).
  When several have one, the incident with the newest such alert wins. Otherwise the alert opens a new incident.
- **Related blocks.** The same block (a disk does not make a block of its own, a container's host does); a container
  and its host; a service or database server and a host its series name in `host.name`. Two services on one host are
  not related. Alerting reads which blocks run on which hosts through `IBlockRelations`, which the Query module
  answers from the inventory of blocks that sent metrics and keeps for a minute, so an alert costs no extra read of
  the series. When the relations cannot be read, the alert still opens, grouped by its own block only, and a warning
  is logged.
- **Title and severity.** The title is the first alert's headline as notifications word it, such as "orders logs 6.2%
  errors". A worse alert that joins gives the incident its headline and severity; an alert that escalates raises the
  incident's severity. An alert at Advice joins no incident; it is grouped when it climbs to Warning or Critical
  (ADR 0061), and an incident's severity is the worst of its Warning and Critical alerts.
- **State.** `open`, `acknowledged`, or `resolved`. When its last open alert resolves or is ignored, the incident
  becomes **quiet** (`quietSince`) and resolves once it has been quiet for `Veyra:Alerting:Incidents:QuietMinutes`
  (5; 0 resolves at once). A related alert that opens while it is quiet joins it whatever the grouping window, and it
  is open again, so a flapping alert is one incident (ADR 0064). Screens show a quiet incident as open, with "Quiet
  since 10:42 · resolves at 10:47". Its waiting messages are held: they go if it opens again and are skipped when it
  resolves, and it resolves as of the end of its quiet period. A related alert after that opens a new incident.
- **Acknowledging.** Editors and Admins acknowledge an incident, and take it back, on its screen
  (`POST`/`DELETE /api/v1/incidents/{id}/acknowledge`). Who did it and when shows on the incident and its timeline.
  Channels that were told of the incident hear who took it, and its reminders stop (ADR 0064). A resolved incident
  cannot be acknowledged. A message's **Acknowledge** and **Ignore 1 hour** links open the incident's page with
  `?act=acknowledge` or `?act=ignore`, which asks a signed-in Editor to confirm; opening a link changes nothing.
  Ignoring an incident for an hour (`POST /api/v1/incidents/{id}/ignore`) ignores each of its open alerts on its line
  for that long (ADR 0031).
- **Runbooks.** Each rule may have a link to the installation's own runbook,
  `Veyra:Alerting:Runbooks:{rule}`, set on the Settings screen under Alert rules, Runbooks (Advanced view). The
  incident's **Runbook** opens the one of its likely cause's rule, or of another of its rules; without one, **How to
  fix it** opens the likely cause's alert with Veyra's built-in guidance.
- **History.** Incidents share the alerts' retention: when retention has deleted every alert of a resolved incident,
  the incident goes too. Clearing telemetry on the Settings screen clears incidents with the alerts. Alerts opened
  before Veyra kept incidents belong to none.
- **Its page** (ADR 0058) has the shape of a thing's page. The row holds its title, how long it is open, one line of
  its effect, and who acknowledged it, with **Acknowledge** for Editors and the runbook. The strip holds **Now**, the
  things in it with the likely cause first, and **Timeline**, each with a dot for its state. Now says in one sentence
  what spreads where and what ends it, draws the things together in one chart, each as a share of its own peak, and
  lists how it spreads. A thing of the strip opens under it the area its alert is about, drawn by the thing's own page,
  with **<thing>'s page** one click further. Timeline is short in Simple; Advanced adds every moment and alert. The open
  part is in the address: `/incidents/{id}`, `/incidents/{id}/timeline`, or `/incidents/{id}/{kind}/{name}`, such as
  `/incidents/…/database/microsoft.sql_server%20sql-01`.
- **The likely cause.** `GET /api/v1/incidents/{id}/summary` lists the things and picks the likely cause from what
  Veyra already knows, so it can be said in one sentence:
  1. The thing the most other things of the incident depend on, directly or through each other: a host they run on
     (the links above), or a service or database server they call (the calls counted for the map, ADR 0043). Ties go
     to the thing whose alert opened first.
  2. When no thing depends on another, the thing whose alert opened first.

  The rest follow: those the most others depend on, then the worst, then the first to open. The calls are read only
  when the incident holds a service and more than one thing, over its window and at most its last seven days.
- **On the Overview** (ADR 0058), the open alerts of one incident are one line of Needs attention: its title, how
  many things it holds and the likely cause, and the things, each opening under the incident's strip. The home
  snapshot names each open alert's incident while it is not resolved (`incidentId`) and its thing (`thing`); an
  incident of one alert stays that alert's line. Every other line opens the thing its alert is about.
- **What a person sees of it** (ADR 0047). A person whose teams see only some of an incident's blocks sees it as the
  alerts on those blocks make it: its title is the headline of the worst of them, its severity, opening, and end are
  theirs, and it is resolved for them once they all resolved. The list, the incident, and its summary never name a
  block they do not see, nor take its alert's headline as the title.
- **What surrounds it.** `GET /api/v1/incidents/{id}/context` is the Query module's: it reads the incident through
  `IIncidentReader` and gathers the failing trace's critical path or the failed job run, the exception, failed job
  runs, setting changes, deadlocks and first errors, charts, warnings from the logs, and the related components, all
  within the incident's window and affected blocks (ADR 0015).
  `GET /api/v1/alerts/{id}/context` does the same for one alert (ADR 0029): it reads the alert through
  `IAlertReader` and gathers its block and the related blocks with their health, and their warnings from an hour
  before it opened until it resolved, or now.

## Issues

Errors grouped by kind and place (VEY-98, ADR 0036). Every log record with `exception.type` joins an issue within
about 15 seconds: a background job reads the records with an exception stored since its bookmark, in batches of 5,000,
and adds each to the issue of its service, environment, exception type, and `code.function.name` (or the older
`code.function`). Without a function, the message stands in, with its values taken out. A sender names an issue
itself with `error.fingerprint`.

What a sender should set on a caught exception, as OpenTelemetry's conventions name them:

| Attribute | Used for |
| --- | --- |
| `exception.type`, `exception.message`, `exception.stacktrace` | The issue, its title, and its page's stack trace |
| `code.function.name` | The place: the first frame in the application's own code |
| `http.route` | The issue's routes |
| `enduser.id` | The users it reached |
| `service.version` (resource) | The first and latest release, new in a release, and regressions |
| `error.fingerprint` | Groups errors as the sender chooses, over everything else |

Editors resolve, ignore, and reopen issues. A resolved issue seen again opens as a regression with the release it came
back in; an ignored one stays ignored. Errors per hour are kept 30 days, and an issue not seen for 90 days is deleted.
"Clear all telemetry" deletes the issues.

## Advice

Advice is never sent (ADR 0061), so it has one place to be read (ADR 0067): the **Advice** screen, beside Incidents,
Alerts, and Issues, and an **Advice** area on each thing's page that has any, counted in its area strip. It gathers:

| Source | Where it comes from | Impact |
| --- | --- | --- |
| Alert | open alerts at the Advice level | none |
| N+1 | the N+1 findings of ADR 0039, while found | none |
| SQL Server | a server's findings: server, configuration, security, storage, indexes | none |
| Tuning | a server's tuning advice of ADR 0044 over the last 24 hours | its share of the server's statement time |

SQL Server findings and tuning advice are worked out when a server's page is read; to list them, an **advice sweep**
works them out every 15 minutes, at most 20 servers a run, never-read and longest unread first, and keeps them in
`alerting.finding` with when each was first and last seen, when it went, and when it came back. A finding is kept
90 days after it went. A finding's key leaves out the figures in its title, so a figure that moves keeps the same
finding. Live findings are momentary and stay on the Live area. So a finding shows on the list up to 15 minutes after
its page shows it.

The list is one read on the server, filtered by the person's areas and scope (ADR 0047): Alerts for alert rows,
Traces for N+1, Databases for SQL Server and tuning. It sorts by severity (a finding's warning before advice), then
impact, then newest. Simple shows how many there are, on which things, and the top three; Advanced shows every row
with its fix and script.

## Notifications

Administrators add channels on the Notifications screen. A channel is a **webhook** (an HTTP POST of JSON) or an
**email** to up to 20 addresses. Each channel chooses which levels it hears of (Critical, Warning, or both; advice is
never sent, ADR 0061), whether it hears of resolutions, and how it is told (ADR 0064):

| Setting | Choices | New channel |
| --- | --- | --- |
| **Send** | One message per incident, or every alert | Per incident |
| **Wait before sending a Critical** | Now, 2, 5, 15 minutes | 2 minutes |
| **Wait before sending a Warning** | Now, 2, 5, 15 minutes | 5 minutes |
| **Remind while nobody acknowledged it** | Never, 1, 4, 12, 24 hours; Critical incidents, per incident only | 4 hours |

A channel set to **one message per incident** hears:

| When | It is told |
| --- | --- |
| An incident opens at a level the channel takes | **Opened**, after the wait of that level |
| An alert joins at the incident's level or lower | Nothing; the next message lists it |
| It becomes Critical before the opened message went | Nothing more: that message goes by the Critical wait and says Critical |
| It becomes Critical after the opened message went | **Worsened**, after the Critical wait |
| A Critical incident stays open, unacknowledged, and not quiet for the reminder interval | **Reminder** |
| Someone acknowledges it | **Acknowledged**, naming who, if a message about it went |
| It resolves | **Resolved**, if a message about it went and the channel takes resolutions |
| It resolves before the opened message went | Nothing: the message is skipped as resolved within the wait |

A channel set to **every alert** hears what channels heard before ADR 0064, after the wait of the level:

| Event | Who is told |
| --- | --- |
| Opened at Warning or Critical | Channels that take its level |
| Climbed from Advice to Warning or Critical | As opened: the channels were never told of it |
| Escalated to Critical | Channels that take critical alerts |
| Eased to a lower level | Nobody; it shows on the timeline only |
| Resolved before its message went | Nobody: the waiting message is skipped as resolved within the wait |
| Resolved | Channels whose message about the alert went or is retrying, and that take resolutions |

### Who hears it

A channel is for **everyone** or for **one team** (ADR 0065). A team's channel hears only incidents with an alert on a
block in the team's scope, if the team may view Alerts, and its messages name only those alerts and blocks, worded
as the incident is for that team (ADR 0047). A channel may also take only some **areas**; none means all:

| Area | Alerts |
| --- | --- |
| Services | alerts on services, except jobs' |
| Databases | alerts on database servers, except SQL Agent jobs' |
| Hosts | alerts on hosts and their disks |
| Containers | alerts on containers |
| Uptime | `uptime-down` and `certificate-expiry` |
| Jobs | `job-failed`, and SQL Agent jobs': `db-agent-job`, `db-job-overrun`, `db-job-late` |
| Veyra | Veyra's own: `agent-loss`, `agent-outdated` |

Only the alerts that count for a channel decide what it hears: an incident opens for the channel when its first such
alert joins, and becomes Critical for it when one of them is Critical. Admins manage every channel, team channels
included; a channel whose team was deleted hears nothing until an Admin picks another.

**Quiet hours.** A channel may set quiet hours, from a time until a time in a time zone, and weekends too. A Warning
message due during them waits until they end, and is skipped if the incident resolved meanwhile; a Critical and its
reminders always go at once.

**People.** Anyone signed in may **Follow** a thing (a service, host, database server, container, or uptime check)
from its row, and choose under Account → **My notifications**: email me at my account's address, about what I follow
or everything my teams see, Critical, Warning, resolutions, and quiet hours in my time zone (22:00 until 07:00 and
weekends by default). A person's messages go through a channel the person owns, per incident with the waits and
reminders above, which the Notifications screen counts but does not list. A person never hears of a block outside
their scope, and nothing goes once their account is off.

Email channels that existed before ADR 0064 became per incident, waiting 2 and 5 minutes and reminding every 4
hours. Webhooks stayed every alert with no wait, because their receivers parse alert documents; an Admin switches
them when the receiver reads incident documents.

A channel that is switched off receives nothing, and messages queued for it before it was switched off are marked
failed rather than sent later. Deleting a channel deletes its delivery history.

Messages say what is wrong in the words of the rule: "payments-gateway logs 6.2% errors", "checkout-web answers
slowly, p95 3.4 s", "disk /var/log on web-01 is 91% full", "disk / on web-01 is full in 9 days". An incident message
is built when it is sent, so it says what the incident is then: its title, level, the things in it with their alerts,
who acknowledged it, and the links **Open**, **Acknowledge**, and **Ignore 1 hour**.

### Delivery

The rules never wait for a network call. When an alert changes, the change, its event, and one delivery per channel
that wants it are written in the same transaction, so a change is never stored without its messages. A separate
dispatcher sends them:

- Every 5 seconds it claims up to 10 due deliveries with `FOR UPDATE SKIP LOCKED` and leases them, so a crash
  while sending only delays them.
- Each try has 10 seconds. A webhook counts as delivered on any 2xx answer; redirects are not followed.
- A failed try is retried after 30 s, 1, 2, 5, and 15 minutes: six tries over about 25 minutes. After that the
  delivery has failed for good.
- A delivery claimed 10 times without ever being settled, because Veyra stopped while sending it or the message
  could not be built, has failed for good too, with the error saying so. The weekly digest's deliveries follow the
  same limit.
- A queued message is due after its channel's wait. A message that is no longer needed when it is due, such as an
  opened message of an incident that resolved within the wait, is **skipped** with the reason and never sent.
- Before each batch the same run resolves the incidents whose quiet period ended and queues the reminders that are
  due, each incident in its own transaction.
- Failures and skipped messages show on the channel's card and on the alert's and the incident's timelines, with the
  reason; failures are logged.

Delivery is not on the ingestion path, so a failing channel can never cost telemetry. The number of deliveries is
bounded by the number of alert changes times the number of channels.

A message is sent at least once. If Veyra stops after a receiver accepted a message but before it recorded that, the
message is sent again when its lease runs out. The decision and its alternatives are in
[ADR 0009](../adr/0009-alert-notifications.md).

### The weekly digest

Once a week Veyra emails a digest to the email channels whose **Weekly digest** switch is on
([ADR 0037](../adr/0037-weekly-digest.md)). It covers the seven days before it is due and has six parts, each with
its switch on Settings, under Notifications and email:

- **Alerts**: per environment, raised (and how many reached warning) and resolved, and the three open longest.
- **Issues** (VEY-123): how many issues began in the week and how many came back after being resolved (ADR 0036),
  and the five busiest of them, each with its errors of the week and a link to its page.
- **Speed** (VEY-123): the five slowest services by p95 over the week, from the traced calls, each with its p95 the
  week before and a link to its page; a service needs 100 traced requests to count. Then the N+1s that began or came
  back in the week (ADR 0039), the most calls in one request first. Under each slow service, its slowest route with 100
  requests or more in the week, chosen among all its routes, not only the busiest, with a link to the route's page; it
  comes from the request durations the service's SDK sends, so a service that sends none has no route line.
- **Job runs**: the jobs that failed, with their share of successful runs and a link to each job's page on the week,
  and a count of the rest. Then the SQL Agent jobs that ran late in the week: SQL Server says a job is late while it is
  15 minutes or more past its schedule and not running. Ten are named, each linking to its server's Jobs, which shows
  the jobs as they stand now, and the rest are counted. A traced job has no schedule, so it is never late.
- **Hosts and databases** (VEY-123), as they stand at the week's end: the disks at least 80% full or full within 30
  days at the last day's pace, and the databases whose last full backup is over a day old, leaving out those the
  backup-age rule ignores. At most five of each. Then what each SQL Server waited on most over the week, idle
  background waits left out: the five servers that waited longest, each with its time waited in all, its three top
  wait types in words, and a link to its Waits on the week. The read takes every server's wait series for the week in
  one go, up to 50,000 series, about a hundred servers; past that, the servers beyond the cut are left out.
- **Veyra itself**: the disk the logs use against their budget, and the telemetry received.

Lines link to the alert, the issue, the job, or the Alerts, Issues, and Jobs screens with the week as the time range,
when Veyra's address is set. It goes out on the day and hour set on Settings, in its time zone: Monday at 08:00 UTC by default. A digest more
than a day late is skipped. It is stored once per week, so two Veyra instances send it once, and its deliveries are
retried as alert messages are. Settings, under Notifications and email, previews it for the last seven days.

### What a webhook receives

```json
{
  "version": 2,
  "event": "opened",
  "text": "Warning: disk / on web-01 is full in 2 days (production)",
  "alert": {
    "id": "0193a2b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
    "rule": "disk-filling",
    "severity": "warning",
    "service": null,
    "block": { "kind": "host", "name": "web-01", "part": "/" },
    "environment": "production",
    "unit": "days",
    "value": 2.1,
    "threshold": 3,
    "peak": 2.1,
    "windowSeconds": 86400,
    "openedAt": "2026-11-10T03:20:00+00:00",
    "resolvedAt": null,
    "url": "https://veyra.example.com/alerts/0193a2b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b"
  },
  "incident": {
    "id": "0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa",
    "key": "INC-42",
    "url": "https://veyra.example.com/incidents/0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa"
  }
}
```

`version` is 2 since alerts have three levels (ADR 0061); documents without it were written before. `event` is
`opened`, `escalated`, `resolved`, or `test`; a test has `"alert": null`. `alert.severity` is `warning` or `critical`:
advice is never sent. The `text` field makes the
message readable as it is in Slack and Mattermost incoming webhooks. `url` is null when `Veyra:Alerting:PublicUrl`
is not set.

- `incident` is the incident the alert belongs to (ADR 0026), with a link to its screen; it is `null` for a test and
  for an alert in none. `alert.url` still links the alert, so receivers written before incidents keep working.

- `block` says what the alert is about. `service` is the service name for service alerts and null for host
  alerts; it stays so that receivers written for the first version keep working.
- Words name things as people do (ADR 0072, VEY-256): in `text`, an incident's `title`, an email's subject and
  lines, a service, host, database server, or container with a display name is called by it. `block` and `service`
  keep the names in telemetry, which say exactly what is meant; so do the details of an email's body. The Incidents
  screens title incidents the same way.
- `unit` is the unit of `value`, `threshold`, and `peak`: `ratio` from 0 to 1 for `error-rate` and `disk-space`,
  `seconds` for `latency-p95`, and `days` for `disk-filling`, where 365 means not filling. For days, `peak` is the
  fewest.

A channel set to one message per incident receives incident documents instead (ADR 0064):

```json
{
  "version": 2,
  "event": "incident.opened",
  "text": "Critical: INC-42 orders logs 6.2% errors, and 2 more (production)",
  "incident": {
    "id": "0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa",
    "key": "INC-42",
    "title": "orders logs 6.2% errors",
    "severity": "critical",
    "state": "open",
    "environment": "production",
    "openedAt": "2026-12-07T03:20:00+00:00",
    "acknowledgedBy": null,
    "resolvedAt": null,
    "url": "https://veyra.example.com/incidents/0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa",
    "acknowledgeUrl": "https://veyra.example.com/incidents/0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa?act=acknowledge",
    "ignoreUrl": "https://veyra.example.com/incidents/0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa?act=ignore"
  },
  "alerts": []
}
```

`event` is `incident.opened`, `incident.worsened`, `incident.reminder`, `incident.acknowledged`, or
`incident.resolved`. `alerts` holds the incident's open alerts, each shaped as the `alert` of an alert document.
The links are null when `Veyra:Alerting:PublicUrl` is not set.

An email about an alert has the same line as its subject, after `[Veyra]`, and a plain-text body with the service or host, the
disk, the environment, the measurement in the rule's words, the peak, the times, the incident's key and link
(`Incident:`), and the alert's link (`Details:`).

The messages of one incident to one email channel are one thread: the opened message's `Message-ID` is
`<incident-{incident id}-{channel id}@{host}>`, which every later message names in `In-Reply-To` and
`References`, and the subject stays `[Veyra] INC-42: {the incident's first title}`. The body starts with what is
new: "Opened as Critical", "Now Critical", "Reminder: still Critical, nobody acknowledged it for 4 hours",
"Acknowledged by Ana", or "Resolved after 38 minutes".

### Security

- **Webhook URLs are secrets.** They usually carry a token, so they are stored encrypted with ASP.NET Data
  Protection, using the key ring that also protects session cookies (the `veyra-keys` volume). The API returns
  only their start, for example `https://hooks.slack.com/services/T0…`. Losing the key ring makes stored URLs
  unreadable: their deliveries fail with a message that says to enter the URL again.
- **HTTPS only**, except to `localhost` and loopback addresses. Credentials before the host are refused.
- Only administrators can see, add, change, test, or delete channels. Anyone signed in can see alerts and which
  channels they went to, but not where they point.
- **The SMTP password never enters the database.** The server comes from the environment only.
- Webhook targets are chosen by administrators, who can point them at internal addresses; that is intended, for
  example for an incident bot on the same network.

## Alert details

`GET /api/v1/alerts/{id}` serves the details screen, reached from the Alerts screen, from Needs you on the home, and
from every message. It holds the alert, its events with their deliveries, and the measure of its rule.

The screen asks with the shared range's `from` and `to` (ADR 0022), so its chart covers what the top bar chose, moves
with Live, and is read again on the shell's refresh. When the alert lies outside that range, the screen says so and
offers the alert's own time as the range. Without a window, as for a link read outside the app, the chart covers the
spans below (VEY-112):

- **Error rate:** the ratio from 30 minutes before the alert opened to 10 minutes after it resolved (or to now), as
  the rule measured it, and the five most frequent error messages from the window that opened it until it resolved.
  Messages are compared exactly, so senders that put changing values into the message, such as an order number, show
  one entry per value. An alert on a service without an environment counts the service's records of every
  environment, because records without one cannot be told apart in a query.
- **Latency:** the median and the 95th percentile of the service's request durations and its requests, per minute
  over the same span, and its routes while the alert was open, slowest first.
- **Disk space and disk filling:** the disk's share in use from a week before the alert opened to a day after it
  resolved (or to now), its figures now with the days until full, and every disk of the host. The screen draws the
  forecast to full from now at the pace of the last day.

A service's alert links to its traces (ADR 0014) from ten minutes before the alert opened to five minutes after its
last check or its end: an error-rate alert to the failed traces, a latency alert to the slow ones.

The charts are drawn by the shared instruments (ADR 0058). The rule's levels (advice, warning, critical) are dashed
lines, the time the alert was open is shaded, and the alert's own changes (opened, climbed or eased to another level,
resolved, ignored) and its peak are marked on the time axis; changes so close that their labels would cover each other
share one mark. The chart's summary for screen readers says the shaded time. Every moment and mark leads to what stands
behind it: a point of the error rate to the service's errors in Explore (`/explore/logs?q=…&from&to`) over the rule's
window that ends there, a bar of the records chart to the records of its step, and a mark to the errors of its minute;
on a latency chart the service's traces of that minute in Explore (`/explore/traces`), slowest first; on a disk chart
the host's resources at that time. A frequent error opens its records in Explore, its first line as the phrase; a route
opens its page, a disk its host's resources, and a line of the logs around the alert its neighbours in Explore. The
thing the alert is about opens its page wherever it is named: the title, the list, the affected blocks, and the rule
page.

Every alert says what it means and how to fix it (VEY-60), in the Simple and the Advanced view: why it matters, then
the steps in order, each script ready to copy with the server and database filled in. The steps of a database rule
follow the server's engine. Catalog rules bring theirs from `GET /api/v1/alerts/catalog`; the other rules' are in the
screen's own words. Veyra never runs a script; a person who understands it does. Each tile of the facts has a
question mark that explains it on hover, a click or tap, or keyboard focus. Times on another day than the alert's
last check carry their date, in the sentence under the title, the peak, and the timeline.

## Failures

When the database cannot be reached, or storage is not configured, the rule run and dispatching fail. The first
failure in a row is logged as a warning and later ones at Debug, so an outage does not fill the log. Both continue on
the next tick; open alerts and queued messages stay as they were. Each rule runs on its own: one whose read fails, or
whose data breaks it, is logged as `Alert rule {Rule} failed` and the rules after it still run, so one broken rule
never silences the others. A run in which any rule failed is reported as failed on the Data flow screen (ADR 0045).

## Configuration

Settings live in the `Veyra:Alerting` section. Admins change them on the Settings screen, under Alert rules and
Notifications and email, and a change applies at the next rule run (ADR 0017). `appsettings.json` and environment
variables give the first values; in environment variables the colon becomes a double underscore, for example
`Veyra__Alerting__DiskFilling__AdviceDays=21`. The Compose file passes through the public address and the
SMTP server (`VEYRA_PUBLIC_URL`, `VEYRA_SMTP_*` in `deploy/.env`) as first values.

| Setting | Default | Meaning |
| --- | --- | --- |
| `Veyra:Alerting:EvaluationInterval` | `00:00:30` | How often the rules run |
| `Veyra:Alerting:PublicUrl` | empty | Veyra's public address, for links in messages |
| `Veyra:Alerting:HistoryDays` | `90` | How many days resolved alerts are kept |
| `Veyra:Alerting:ErrorRate:Enabled` | `true` | Whether the error-rate rule runs |
| `Veyra:Alerting:ErrorRate:Window` | `00:05:00` | The window the ratio is measured over |
| `Veyra:Alerting:ErrorRate:MinimumRecords` | `20` | The fewest records in the window before the rule judges a service |
| `Veyra:Alerting:ErrorRate:WarningRatio` | `0.01` | The ratio, from 0 to 1, that opens a warning |
| `Veyra:Alerting:ErrorRate:CriticalRatio` | `0.05` | The ratio that opens a critical alert |
| `Veyra:Alerting:Latency:Enabled` | `true` | Whether the latency rule runs |
| `Veyra:Alerting:Latency:WarningSeconds` | `1` | The 95th percentile, in seconds, that opens a warning |
| `Veyra:Alerting:Latency:CriticalSeconds` | `3` | The 95th percentile that opens a critical alert |
| `Veyra:Alerting:Latency:ClearFactor` | `0.8` | A held level ends below its threshold times this |
| `Veyra:Alerting:Latency:MinimumRequests` | `20` | The fewest requests in five minutes before the rule judges a service |
| `Veyra:Alerting:DiskSpace:Enabled` | `true` | Whether the disk-space rule runs |
| `Veyra:Alerting:DiskSpace:WarningRatio` | `0.9` | The share in use, from 0 to 1, that opens a warning |
| `Veyra:Alerting:DiskSpace:CriticalRatio` | `0.95` | The share in use that opens a critical alert |
| `Veyra:Alerting:DiskSpace:ClearMargin` | `0.05` | A held level ends this far below its threshold |
| `Veyra:Alerting:DiskFilling:Enabled` | `true` | Whether the disk-filling rule runs |
| `Veyra:Alerting:DiskFilling:AdviceDays` | `14` | A disk full within this many days gives advice |
| `Veyra:Alerting:DiskFilling:WarningDays` | `3` | A disk full within this many days opens a warning |
| `Veyra:Alerting:DiskFilling:CriticalDays` | `1` | A disk full within this many days opens a critical alert |
| `Veyra:Alerting:DiskFilling:ClearFactor` | `1.5` | A held level ends past its threshold times this |
| `Veyra:Alerting:ContainerRestarts:Enabled` | `true` | Whether the restart rule for containers runs |
| `Veyra:Alerting:ContainerRestarts:WarningRestarts` | `2` | Restarts in 15 minutes that open a warning |
| `Veyra:Alerting:ContainerRestarts:CriticalRestarts` | `5` | Restarts in 15 minutes that open a critical alert |
| `Veyra:Alerting:ContainerMemory:Enabled` | `true` | Whether the memory rule for containers runs |
| `Veyra:Alerting:ContainerMemory:WarningRatio` | `0.9` | The share of its limit in use, from 0 to 1, that opens a warning |
| `Veyra:Alerting:ContainerMemory:CriticalRatio` | `0.95` | The share of its limit in use that opens a critical alert |
| `Veyra:Alerting:ContainerMemory:ClearMargin` | `0.05` | A held level ends this far below its threshold |
| `Veyra:Alerting:DatabaseBlocking:Enabled` | `true` | Whether the blocking rule for database servers runs |
| `Veyra:Alerting:DatabaseBlocking:WarningSessions` | `1` | Sessions blocked throughout 5 minutes that open a warning |
| `Veyra:Alerting:DatabaseBlocking:CriticalSessions` | `5` | Sessions blocked throughout 5 minutes that open a critical alert |
| `Veyra:Alerting:DatabaseDeadlocks:Enabled` | `true` | Whether the deadlock rule runs |
| `Veyra:Alerting:DatabaseDeadlocks:WarningDeadlocks` | `1` | Deadlocks in 15 minutes that open a warning. A deadlock is never critical: the database chose a victim and went on |
| `Veyra:Alerting:DatabaseLongQuery:Enabled` | `true` | Whether the long-query rule runs |
| `Veyra:Alerting:DatabaseLongQuery:AdviceMinutes` | `5` | Minutes a query has run that give advice |
| `Veyra:Alerting:DatabaseLongQuery:WarningMinutes` | `30` | Minutes a query has run that open a warning |
| `Veyra:Alerting:DatabaseBackupAge:Enabled` | `true` | Whether the backup-age rule runs |
| `Veyra:Alerting:DatabaseBackupAge:WarningHours` | `26` | Hours without a full backup that open a warning |
| `Veyra:Alerting:DatabaseBackupAge:CriticalHours` | `50` | Hours without a full backup that open a critical alert |
| `Veyra:Alerting:DatabaseBackupAge:IgnoredDatabases` | empty | Databases not backed up on purpose, separated by commas |
| `Veyra:Alerting:DatabaseAgentJob:Enabled` | `true` | Whether the SQL Agent job rule runs |
| `Veyra:Alerting:AgentLoss:Enabled` | `true` | Whether the rule for a Veyra agent losing telemetry runs; it opens a warning (ADR 0032) |
| `Veyra:Alerting:UptimeDown:Enabled` | `true` | Whether the rule for an uptime check that is down runs; it opens a critical alert (ADR 0049) |
| `Veyra:Alerting:CertificateExpiry:Enabled` | `true` | Whether the rule for an HTTPS check's certificate that expires soon runs (ADR 0049) |
| `Veyra:Alerting:CertificateExpiry:AdviceDays` | `30` | Days before the certificate expires that give advice, up to 90 |
| `Veyra:Alerting:CertificateExpiry:WarningDays` | `14` | Days before it expires that open a warning |
| `Veyra:Alerting:CertificateExpiry:CriticalDays` | `3` | Days before it expires that open a critical alert; an expired certificate is critical too |
| `Veyra:Alerting:NewIssue:Enabled` | `true` | Whether the rule for new and regressed issues runs; it opens a warning (ADR 0036) |
| `Veyra:Alerting:JobFailed:Enabled` | `true` | Whether the rule for a traced job whose latest run failed runs; it opens a warning (ADR 0059) |
| `Veyra:Alerting:JobFailed:FailuresInARow` | `1` | How many of a job's newest runs, 1 to 10, must fail in a row before it alerts (ADR 0059) |
| `Veyra:Alerting:NPlusOne:Enabled` | `false` | Whether the rule for N+1 queries on a route runs; it gives advice (ADR 0035) |
| `Veyra:Alerting:NPlusOne:Calls` | `10` | The calls of one statement in one request that count as an N+1 |
| `Veyra:Alerting:NPlusOne:Findings` | `true` | Whether the same reads keep N+1 findings, with the rule on or off (ADR 0039) |
| `Veyra:Alerting:DatabaseConnections:Enabled` | `true` | Whether the connections rule for database servers runs |
| `Veyra:Alerting:DatabaseConnections:WarningRatio` | `0.8` | The share of the maximum connections in use, from 0 to 1, that opens a warning |
| `Veyra:Alerting:DatabaseConnections:CriticalRatio` | `0.9` | The share of the maximum connections in use that opens a critical alert |
| `Veyra:Alerting:DatabaseConnections:ClearMargin` | `0.05` | A held level ends this far below its threshold |
| `Veyra:Alerting:DatabaseWraparound:Enabled` | `true` | Whether the transaction ID wraparound rule runs |
| `Veyra:Alerting:DatabaseWraparound:WarningRatio` | `0.5` | The transaction ID age of the limit, from 0 to 1, that opens a warning |
| `Veyra:Alerting:DatabaseWraparound:CriticalRatio` | `0.75` | The transaction ID age of the limit that opens a critical alert |
| `Veyra:Alerting:DatabaseWraparound:ClearRatio` | `0.45` | A warning ends below this share; a critical alert as far below its own level |
| `Veyra:Alerting:Catalog:{Setting}` | the catalog's | A catalog rule's `Enabled`, `Warning`, `Critical`, and `HoldMinutes`; `Warning` opens a warning, `Critical` a critical alert (ADR 0020) |
| `Veyra:Alerting:Incidents:GroupingMinutes` | `15` | How close together related alerts must open to share an incident |
| `Veyra:Alerting:Incidents:QuietMinutes` | `5` | How long an incident stays quiet after its last alert before it resolves; 0 to 60 |
| `Veyra:Alerting:MaxLogRules` | `200` | The most rules on log queries Veyra keeps, from 1 to 1000; a new rule past it is refused |
| `Veyra:Alerting:Runbooks:{rule}` | empty | The installation's runbook for a rule, such as `Runbooks:disk-space`; an http or https address |
| `Veyra:Alerting:Notifications:DispatchInterval` | `00:00:05` | How often the dispatcher looks for messages |
| `Veyra:Alerting:Notifications:BatchSize` | `10` | The most messages one dispatcher run sends |
| `Veyra:Alerting:Digest:Day` | `Monday` | The day the weekly digest goes out |
| `Veyra:Alerting:Digest:Hour` | `8` | The hour it goes out, from 0 to 23 |
| `Veyra:Alerting:Digest:TimeZone` | `UTC` | The IANA time zone of the day and the hour, such as `Europe/Berlin` |
| `Veyra:Alerting:Digest:Alerts` | `true` | Whether it counts the week's alerts |
| `Veyra:Alerting:Digest:Issues` | `true` | Whether it counts the issues that began or came back |
| `Veyra:Alerting:Digest:Speed` | `true` | Whether it names the slowest services, their slowest routes, and the N+1s that began or came back |
| `Veyra:Alerting:Digest:Infrastructure` | `true` | Whether it names the disks filling, the old backups, and the top waits |
| `Veyra:Alerting:Digest:Jobs` | `true` | Whether it counts each job's runs and names the late SQL Agent jobs |
| `Veyra:Alerting:Digest:Usage` | `true` | Whether it says what Veyra keeps and received |
| `Veyra:Alerting:Notifications:SendTimeout` | `00:00:10` | How long one try may take |
| `Veyra:Alerting:Notifications:Smtp:Host` | empty | The SMTP server; empty means email channels cannot send |
| `Veyra:Alerting:Notifications:Smtp:Port` | `587` | Its port |
| `Veyra:Alerting:Notifications:Smtp:Security` | `Auto` | `Auto`, `StartTls`, `SslOnConnect`, or `None` |
| `Veyra:Alerting:Notifications:Smtp:Username` | empty | The user to sign in as; empty for no sign-in |
| `Veyra:Alerting:Notifications:Smtp:Password` | empty | Its password. A secret: set it in `deploy/.env` only |
| `Veyra:Alerting:Notifications:Smtp:From` | empty | The sender, for example `Veyra <veyra@example.com>`. Required with a host |

Veyra refuses to start, and the Settings screen refuses to save, when a setting is out of range: a window, interval,
or send timeout that is not positive, a minimum below 1, a history shorter than one day, or a public address that is
not a full http or https address. Each rule's levels must climb in order. Ratios of the error-rate, disk-space,
container-memory, connections, and wraparound rules must satisfy `0 < WarningRatio <= CriticalRatio <= 1`; latency
seconds `0 < WarningSeconds <= CriticalSeconds`, with a clear factor in `(0, 1]`; container restarts and blocked
sessions `1 <= Warning <= Critical`; backup hours `0 < WarningHours <= CriticalHours`. Disk-filling days must satisfy
`0 < CriticalDays <= WarningDays <= AdviceDays`, with a clear factor of 1 or more, and certificate days
`0 <= CriticalDays <= WarningDays <= AdviceDays <= 90`. Long-query minutes must satisfy
`0 < AdviceMinutes <= WarningMinutes`, and the deadlock warning must be at least 1. A clear margin must be at least 0
and below the warning ratio, and the wraparound clear ratio at least 0 and not above it. A catalog rule's levels must
not be below 0, and its critical level must not be below its warning level, or above it for a rule where lower is
worse. Veyra also refuses a grouping window below 1 minute, a runbook that names no rule or is not a full http or https
address, a dispatcher batch size below 1, a digest day that is not a day of the week, a digest hour outside 0 to 23,
a digest time zone it does not know, a port outside 1 to 65535, or an SMTP host without a valid sender address.

The home snapshot measures its own error numbers over a fixed five-minute window. With a different error-rate
window, the numbers beside a service and the ratio that fired its alert can differ. The latency and disk rules always
use the same figures as the Metrics screens.
