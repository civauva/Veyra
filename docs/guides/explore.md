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
| `span:`, `stack:` | yes | no | no |
| `key:value`, an attribute | yes | yes, on any span of the request | no: an attribute is not a metric label |
| words, "quoted phrases" | in the message | in the request's name | no |

On Traces an attribute finds a request when any of its spans carries it, so `db.query.summary:"SELECT orders"` or
`server.address:db-01`, which are on the spans of the calls a request made, find the requests that made them. Each
attribute may be on another span. `http.route:` keeps to the request's own route, and `service:`, `env:`, `host:`,
and words to the request itself, as Failed and the duration do. Such an attribute is looked for among the newest
20,000 requests of the range, so a common one is as quick as a rare one; the count then shows a plus and says so, and
a shorter range reaches older requests. Only the spans of the services and hosts you may see count. The query has no
`NOT`: a term only ever narrows.

Levels are `trace`, `debug`, `info`, `warning`, `error`, and `fatal`. A query that does not parse says where, under
the bar. When your teams hide log messages or request details, words or attributes are refused with that reason.

**Views** opens a saved query, and **Save view** keeps the one in the bar, for you or for everyone. A view runs on
any tab.

## The tabs

Each tab shows how many match in the range. The open tab reads first and the others are counted after it. Switching
tabs keeps the query and the range; each tab's own choices, such as a trace order, stay with it.

- **Logs** says in one sentence how many lines match and how many are errors, and shows the volume by level, with each
  level's total in the legend. A bar is a link to its slice of time with the query kept; Back widens it again. Simple lists the five newest lines. Click one to open it where it stands: its message,
  the attributes that matter (those in the query first), **Its request**, its service with the service's state, and
  **Lines around it**. Advanced lists every line a page at a time in the same place, and a line opened there adds its
  exception, its stack trace, every attribute, what ties it to a trace, **Copy JSON**, and the other records of its
  trace; one the list does not hold opens under it. Below the lines Advanced adds the chips and the totals by level.
  **Export** downloads every matching line.
- **Traces** says how many requests match and how many failed, then lists them worst first. On the duration chart a
  dot is a link to its request, keeping the range, and a box dragged across it keeps the list to that time and band
  of durations (`?box=`), read on the server; the chart and the range stay as they are, and **Use as range** makes
  the box's time the range. Simple lists the five worst, with plain headings; **Every trace** opens Advanced, with the
  headings' sorts and filters and every page. Counting with a span count filter reads the newest 20,000 requests: the
  tab then shows how many of those matched with a plus, such as "3,200+", and says it counted among the newest 20,000.
- **Metrics** keeps the metrics to the query's service, host, and environment exactly: the overview's cards, the
  metric names, and the chart. A moment of the chart zooms it to that step. Split by `service.name` or `host.name`, a
  line's name in the legend keeps the chart to that service or host; other splits leave the legend as plain names.

While the range ends now, the other tabs are counted again on each refresh, and their last counts stay until the new
ones arrive. In Live the open tab reads again every 5 seconds with the same query, and the sentence keeps the last
count while the next is read. On Logs, the lines already loaded with **Load older** stay below the newest page, and
paging goes on from the oldest of them. A range of your own, such as a bar's slice, or the minute around a line, does
not move, so nothing is read again, even with Live on.

## Older addresses

`/logs`, `/traces`, and `/metrics` lead to their tabs; see [Finding your way around](navigation.md). The Log explorer's
older filters, such as `service` and `severity`, become terms of the query. A trace keeps its page at `/traces/<id>`.
Forecast keeps its own Logs, Traces, and Metrics screens at the new addresses.

No screen links to the older addresses: every link into Explore is built by the helpers of
`src/explore/exploreAddress.ts` (`explorePath`, `exploreQuery`, `exploreWith`, `switchTab`), with `carryTime` around
it when it keeps the range of the screen it is on, so a link opens the tab at once and the trail and Back stay right. A
test, `src/explore/noOldAddresses.test.ts`, fails when a file outside the redirects and those helpers writes `/logs`,
`/traces`, or `/metrics` as an address.
