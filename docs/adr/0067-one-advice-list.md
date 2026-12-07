# 0067. One Advice list: alerts, N+1 findings, SQL Server findings, and tuning advice

Date: 2026-12-07
Status: Accepted

## Context

ADR 0061 made Advice an alert level that is never sent: "a recommendation", read when someone has time. It promised
one Advice list per thing and overall. Today advice is spread over four places, and none of them answers "what could
I improve, and where?":

- **Advice-level alerts** (`disk-filling`, `db-long-query`, `certificate-expiry`, `n-plus-one`, and any rule with an
  Advice threshold) are stored in `alerting.alert` and shown among the other alerts.
- **N+1 findings** (ADR 0039) are stored in `alerting.n_plus_one_finding` with first and last sighting, but read only
  per service, on its Routes area.
- **SQL Server findings** (ADR 0020: configuration, security, storage, indexes, waits, live) are worked out when a
  page of one server is read, and are not stored. ADR 0020 planned a Findings table with first and last seen; it was
  never built.
- **Tuning advice** (ADR 0044) is worked out per server when its Queries area is read, from the newest plans of its
  top 30 statements, and is not stored.

Reading the last two for every server at once, on every request, would cost one tuning read and several snapshot,
storage, and index reads per server: too slow for a list. And a list without first-seen dates cannot say "since when".

Other tools keep recommendations apart from alerts: Datadog's Watchdog insights, Azure Advisor, AWS Trusted Advisor,
and Redgate Monitor's "Estate → Recommendations", each a list of what to improve per resource with its impact.

## Decision

### Findings are stored

- The Alerting module gets `alerting.finding`, ADR 0020's Findings table: per `(source, environment, block_kind,
  block_name, key)` the title, why, fix, script, severity (`warning` or `advice`), impact (a share from 0 to 1, when
  the source has one), a link, `first_seen`, `last_seen`, and `gone_at`. A finding that is gone and comes back keeps
  its `first_seen` and sets `came_back_at`, as N+1 findings do. It is kept 90 days after it is gone.
- A background **advice sweep** in the Query module works out each SQL Server's findings and tuning advice every
  15 minutes, with the reads that serve its pages today (the tuning read over the last 24 hours), and hands each
  server's set to Alerting through `IFindingWriter` in `Veyra.Core`. Alerting marks the ones not in the set as gone.
  One run reads at most 20 servers, the ones read longest ago first, and reports its runs as background work
  (ADR 0045).
- The pages keep working out their findings as they do today, so a page is never older than its data. The sweep only
  makes them listable.

### One read for the list

- `GET /api/v1/advice` reads the four sources in one query over `alerting.alert` (open, Advice),
  `alerting.n_plus_one_finding` (not gone), and `alerting.finding` (not gone), in Alerting, which stores all three.
- A row: `source` (`Alert`, `NPlusOne`, `SqlServer`, `Tuning`), the thing (`kind`, `environment`, `name`, and a part or
  database), `title`, `why`, `fix`, `impact` (a share, or null), `since`, and `link`, where the row opens (the alert,
  the route, the server's setting or area, the statement), carrying the time range.
- The rows the person cannot see are left out on the server (ADR 0047), and a statement's text is masked as on its
  page.
- Filters are request parameters: `source`, `kind`, `environment`, `thing`, and `sort` (`impact`, the default, or
  `newest`), with a cursor. **Impact** orders by severity (a finding's `warning` before `advice`), then impact, then
  newest. Rows without an impact sort after those with one, at the same severity.
- The answer also counts the rows per thing (`things`), for Simple and for the filter. A thing's summary
  (`/api/v1/things/{kind}/summary`) counts its rows for the area strip, through `IAdviceCounts` in `Veyra.Core`.

### Screens

- An **Advice** screen beside Incidents, Alerts, and Issues, at `/advice`. Simple shows how many rows there are on how
  many things, a count per thing, and the top three; Advanced shows every row with its full text.
- An **Advice** area on each thing's page that has any (services, hosts, database servers, containers, checks, jobs),
  counted in its area strip with a blue dot. It lists the thing's rows the same way and leads to the screen filtered
  to the thing.
- Every row opens its source, keeping the time range, and its `?` explains the source.

## Alternatives considered

- **Work out the SQL Server sources when the list is read.** No new table, but a list over 30 servers would take
  seconds, and no row could say since when.
- **Turn findings into Advice alerts.** Alerts are one per rule, subject, and part, and carry a value and a threshold;
  a finding has a sentence, a fix, and a script, and a server can have dozens. Alerts would get noisy and lose the
  fix.
- **A list in the browser that calls each source.** Against filtering on the server, and as slow as the first.

## Consequences

- Advice has one place, overall and per thing, and each row says what, why, how to fix it, and since when.
- SQL Server findings and tuning advice gain a history: first seen, gone, and back.
- A sweep reads each SQL Server's tuning and findings every 15 minutes, bounded to 20 servers a run.
- A finding shows on the list up to 15 minutes after it shows on its page, and stays up to 15 minutes after it is
  fixed.
- PostgreSQL servers have no findings yet; their rows come only from alerts.
- Builds ADR 0020's Findings table; extends ADR 0039, 0044, and 0061.
