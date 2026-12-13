# Exploring logs, traces, and metrics

In Console and City, **Explore** is one screen for logs, traces, and metrics
([ADR 0058](../adr/0058-navigation-by-things-and-areas.md)): one query bar, a tab per signal, and the time range of the
top bar. Its addresses are `/explore/logs`, `/explore/traces`, and `/explore/metrics`.

## The query

Type a query and press **Enter** or **Run**. The server reads it for every tab, so a link or a reload shows the same
search. Terms are joined with `AND`, or a space, which means the same (ADR 0024):

```text
service:payments-gateway AND level>=error "card declined"
```

Not every signal can use every term. A log line has a level; a request and a metric do not. Each tab reads the terms
it can, and a tab that cannot use one is greyed, with the reason on it. Open it to see which term, why, and
**Remove it** to read the rest. A tab never leaves a term out quietly, since its figures would then answer another
question.

| Term | Logs | Traces | Metrics |
| --- | --- | --- | --- |
| `service:`, `env:`, `host:` | yes | yes | yes, one of each |
| `level:`, `level>=` | yes | no: a failed request shows as Failed | no |
| `trace:` | yes | yes | no |
| `span:`, `stack:`, `type:` | yes | no | no |
| `key:value`, an attribute | yes | yes, on any span of the request | no: an attribute is not a metric label |
| words, "quoted phrases" | in the message | in the request's name | no |

On Traces an attribute finds a request when any of its spans carries it, so `db.query.summary:"SELECT orders"` or
`server.address:db-01`, which are on the spans of the calls a request made, find the requests that made them. Each
attribute may be on another span. `http.route:` keeps to the request's own route, and `service:`, `env:`, `host:`,
and words to the request itself, as Failed and the duration do. Such an attribute is looked for among the newest
20,000 requests of the range, so a common one is as quick as a rare one; the count then shows a plus and says so, and
a shorter range reaches older requests. Only the spans of the services and hosts you may see count.

On Logs the query also takes `OR`, `NOT` (or `-`), brackets, `!=`, comparisons such as `Elapsed>2000` and
`level<error`, wildcards such as `service:pay*`, lists such as `env in [production, staging]`, and `has:Tenant`
([ADR 0060](../adr/0060-log-queries-to-replace-seq.md)):

```text
service:orders (timeout OR deadlock) -host:web-3 Elapsed>2000
```

Traces and Metrics take terms joined by `AND` only, so their tabs are greyed for such a query, with that reason. A log
query that would test too many lines one by one is not run slowly: the tab says so, with what to change, such as a
shorter range or a service, and where each property it compares stands: Veyra indexes a property on its own once
queries ask for it on 2 days of a week, or 3 are refused in one day, and an Admin can pin one on **Settings → Logs**.
**Narrow to the last …** runs it over the longest range that fits; Back widens it again. See
[the query language](../api/rest.md#the-query-language) for every operator. With `OR`, `NOT`, or a comparison in the
query, Advanced shows no chips under the bar: such a query is edited in the bar, where its shape shows.

The bar colours the query as the server reads it: names, operators, values, words, and joints each in their own colour,
and a term under `NOT` struck through. While you type a property's name, the names your logs carry are offered, most
lines first; after its `:` or `!=`, its recent values. Arrow keys walk them, **Enter** or **Tab** writes one in, and
**Escape** closes them. They come from what was written in the newest 24 hours of the range, kept to what your teams
see.

Levels are `trace`, `debug`, `info`, `warning`, `error`, and `fatal`. A query that does not parse says where, under
the bar, and the place is underlined while you type, before it runs. When your teams hide log messages or request
details, words or attributes are refused with that reason.

A `|` after the terms counts the lines they find instead of listing them, as Seq's `select count(*) group by`:
`service:orders | count by Tenant` counts by a property, `| count by env, level` by two fields, and
`| p95 of Elapsed` or `| count by Tenant, avg of Elapsed` works out a number property's `count`, `avg`, `min`,
`max`, `p50`, `p90`, `p95`, or `p99`. The Logs tab then says which group has the most lines and charts the groups
over the range, stacked, or the measure of each as a line. Simple names the four largest; Advanced lists the 20
largest with their share and figures, and the rest. Every bar, legend entry, and row opens that group's lines, keeping
the range, and a bar opens its slice of the range. Service, environment, level, host, and the properties Veyra
indexes are counted as lines arrive, so a count by them is quick over any range; any other property is read from the
lines, over a day at most, and a longer count says so with what to change. **Pin to Overview**, in Advanced, puts the
count on your Overview as a tile that reads it with the board's range.

`type:` and an event type's 16 digits, such as `type:5f1c2a9be03d4471`, finds the lines written from one message
template, as Seq's event types ([Serilog and .NET logging](../integrations/serilog.md)).

**Views** opens a saved query, and **Save view** keeps the one in the bar, for you or for everyone. A view runs on
any tab.

## The tabs

Each tab shows how many match in the range. The open tab reads first and the others are counted after it. Switching
tabs keeps the query and the range; each tab's own choices, such as a trace order, stay with it.

- **Logs** says in one sentence how many lines match and how many are errors, and shows the volume by level, with each
  level's total in the legend. A bar is a link to its slice of time with the query kept; Back widens it again. Simple
  lists the five newest lines. Click one to open it where it stands, as a card under a band in its level's tint: its
  head says the level, the full time, and where it ran (its service with the service's state, its host, its
  environment), beside **Its request** and **Lines around it**. When Veyra knows the error, such as a SQL Server
  deadlock victim, a band on top says what happened, with pills for how many lines like it came in 24 hours and since
  which version, and the card says why and the first steps that fix it. A deadlock adds **What a deadlock is**, the
  Deadlocks rule's page, which says what one means and how to stop them. Its message follows once, its parts told apart
  (the lead in bold, IDs short, the failed step and the exception in colour), and Simple adds the attributes that matter
  (those in the query first). Advanced lists every line a page at a time in the same place, and a line opened there adds
  **Copy JSON**, the deadlock it lost drawn as its sessions and locks with **Open the deadlock**, every step of the fix,
  **Seen before** (a bar per hour and a dot per day, each opening those lines, the day they began marked with its
  version), **In its request** (the request and its failed spans as bars where they ran, its records as dots under them,
  this line ringed), its exception and stack trace, and every attribute grouped, the ones in the query marked, IDs as
  short chips to copy and paths and names in code by their parts; its Trace card beside them holds the trace, span, and
  parent span, and the trace's records as a timeline from the first, this line marked; one the list does not hold opens
  under it. An attribute that only repeats the message, the trace, or the span is not listed again: the message names
  it, or the Trace card. A line written from a message template shows it in Advanced with
  its values marked, and **Lines of this type** finds the others. In Advanced the chips sit under the query, in its
  card: each shows a term the server found, to change or remove. Under the volume each level says its total of the
  range, faint when it has none; choosing one shows only its lines. The list's card switches between **Lines** and
  **Event types** (the choice is in the address as `list=types`): the templates the lines were written from, in the
  normal font with their properties marked and a long one folded to two lines with **Show all**, newest first or most
  lines first (the order is in the address), each with its count, a bar per hour of the range that opens the type's
  lines in that hour, when it was first seen, the first 8 of its 16 digits, the ones first seen in the range marked
  **New**, and since when Veyra keeps them; a row opens its lines, keeping the range. They are counted as lines arrive,
  by service, environment, and level, so a query with words or properties says so instead.
  **Export** downloads every matching line. **Alert on this**, for Editors, opens a new alert rule on the query
  (ADR 0060): it previews the last day in windows and where the rule would have fired, and alerts when a window holds
  more or fewer lines. Veyra counts the rule's lines as they are written, so checking it costs no query.
- **Traces** says how many requests match and how many failed, then lists them worst first. Its filters (what to
  show, the service, the order, and in Advanced the duration and attributes) sit under the query in its card, as the
  log filters do; on **Metrics** the box that finds a host or service sits there too. On the duration chart a
  dot is a link to its request, keeping the range, and a box dragged across it keeps the list to that time and band
  of durations (`?box=`), read on the server; the chart and the range stay as they are, and **Use as range** makes
  the box's time the range. Simple lists the five worst, with plain headings; **Every trace** opens Advanced, with the
  headings' sorts and filters and every page. Counting with a span count filter reads the newest 20,000 requests: the
  tab then shows how many of those matched with a plus, such as "3,200+", and says it counted among the newest 20,000.
  A trace opened from the list (VEY-217) is named by the request as it was asked, such as `GET /api/global-search`,
  even when the framework's error page answered it. A failed trace opens with **What happened**: the error's meaning
  from the same catalogue as an opened line, such as a request its caller cancelled (SQL Server error 3980); the places
  it passed, caller, service, and database, with the steps numbered in order and the service's own code where the
  error went unhandled; **When it was cancelled**, the request in its lane as its own work, its wait on the query,
  and its answer after it, the failed query in its lane under it with its time and error, and the moment of the
  cancel as a line with its words under the axis; and the steps of the fix. The waterfall below draws each span's own
  work light and its wait on the spans under it solid, writes its time in its bar, marks round times, ends a failed
  span in a red dot, and draws the cancel across every row. The failed query beside it names its database, the machine
  it runs on (a loopback address such as `127.0.0.1` is the service's own host), and how many traces ran the same
  statement. A span's attribute opens the traces that carry it.
- **Metrics** keeps the metrics to the query's service, host, and environment exactly: the overview's cards, the
  metric names, and the chart. A moment of the chart zooms it to that step. Split by `service.name` or `host.name`, a
  line's name in the legend keeps the chart to that service or host; other splits leave the legend as plain names.

While the range ends now, the other tabs are counted again on each refresh, and their last counts stay until the new
ones arrive. In Live the open tab reads again every 5 seconds with the same query, and the sentence keeps the last
count while the next is read. On Logs, the lines already loaded with **Load older** stay below the newest page, and
paging goes on from the oldest of them. A range of your own, such as a bar's slice, or the minute around a line, does
not move, so nothing is read again, even with Live on.

## Keeping lines longer, and dropping noise

Every line is kept for the days set on Settings → Data → Logs (14 by default). On Settings → Logs, Admins add rules
written in the same query language (ADR 0060, section 7):

- **Keep rules**, up to 20, keep the lines they match from 15 to 400 days, such as `level>=error` for 90 days. A line
  takes the days of the first rule it matches, so put the longest first. A search whose range starts before the normal
  retention reads the kept lines for those days; nothing else of those days is left.
- **Drop rules**, up to 50, remove the lines they match as they arrive, before they are stored, such as
  `service:health-check`. A dropped line cannot be searched, counted, or alerted on, so add a rule switched off
  first and read what it would match. Each ingestion key can also drop lines below a lowest level, on Ingestion keys.

Each rule says what its query matched in the last 24 hours and the space that is a day, or for a keep rule over its
extra days; Preview counts a new rule before it is added. Data flow shows how many lines rules dropped in the last
hour.

## Older addresses

`/logs`, `/traces`, and `/metrics` lead to their tabs; see [Finding your way around](navigation.md). The Log explorer's
older filters, such as `service` and `severity`, become terms of the query. A trace keeps its page at `/traces/<id>`.
Forecast keeps its own Logs, Traces, and Metrics screens at the new addresses.

No screen links to the older addresses: every link into Explore is built by the helpers of
`src/explore/exploreAddress.ts` (`explorePath`, `exploreQuery`, `exploreWith`, `switchTab`), with `carryTime` around
it when it keeps the range of the screen it is on, so a link opens the tab at once and the trail and Back stay right. A
test, `src/explore/noOldAddresses.test.ts`, fails when a file outside the redirects and those helpers writes `/logs`,
`/traces`, or `/metrics` as an address.
