# 0056. Large traces: repeated spans fold on the server, N+1s say how to fix them

Date: 2026-12-02
Status: Accepted

## Context

A trace can hold thousands of spans. OpenTelemetry sets no limit on spans per trace, only on attributes and events
per span. The SqlClient and EF Core instrumentations write one span for every command. So an endpoint that loops over
items and runs a query for each one sends one span per item. The owner found traces of over 9,000 spans, such as an
export that ran for 50 seconds (VEY-166).

Veyra handled such traces badly:

- The trace answer held every span with all its attributes, and the waterfall drew every one as a row.
- The N+1 notice listed every run's span ID.
- "Show the first run" picked the span but did not switch to the Spans tab, open its folded parents, or scroll to it.
- The span panel put long values, such as routes, paths, query strings, and user agents, in a two-column list where
  they wrapped badly.

ADR 0014 keeps every span. ADR 0035 finds an N+1 as ten or more runs of one database statement under one parent.

## Decision

- **Repeated spans fold on the server.** When ten or more children of one span have no children of their own and did
  the same thing, the trace answer sends only the first of them. "The same thing" means the same service, kind, and
  statement, or the same name when they ran no statement.
  - The row's `fold` says what it stands for: how many runs, the time together, the median and slowest runs, how many
    failed, and when the last one ended.
  - The waterfall draws the row's bar from the first run's start to the last run's end, striped, and the time
    together.
  - A loop of 9,000 queries is then one row. The figures in `summary` still count every span.
- **The runs page in when a row is opened.** `GET /api/v1/traces/{traceId}/spans/{spanId}/runs` answers one page of
  the runs a folded row stands for, by start or slowest first, up to 200 at a time. The screen reads 50 at a time,
  with "Show 50 more".
- **An N+1 carries what its fix needs.** Each `summary.repeats` entry has:
  - the median and slowest runs;
  - the first and slowest run's span IDs;
  - the service's `telemetry.sdk.language`;
  - the database system.

  It no longer lists every run's span ID.
- **The N+1 card says how to fix it.** The longest N+1 opens as a card; the next two are one line each. The card shows:
  - the statement, how many times it ran, the time in all and its share of the trace, and the median and slowest run;
  - where it ran: the parent span, or its `code.function.name`, and the route;
  - how to fix it, in the service's language: the usual fix first, with code that names the statement's table and
    column when it reads rows by one key, then the other ways, and how much time one query could save.

  The advice is written by rules in the browser from what the server sent. It is presentation, like the help texts.
- **"Show the first run" and "Show the slowest run" go there.** They switch to the Spans tab, unfold the spans above
  the run, open its folded row when the run is inside one, scroll the row into view, focus it, and pulse it.
- **The waterfall draws only the rows on screen.** Each row has `content-visibility: auto`, so the browser lays out
  and paints only what is visible. Rows stay in the page, so find in page, scrolling to a row, and the keyboard still
  work.
- **A span's attributes come in groups.** The groups are request, database, messaging, client, exception, server and
  network, code, and other. Each attribute is named without its namespace.
  - A value longer than 40 characters gets a line of its own and wraps.
  - A query string is listed parameter by parameter.
  - A user agent reads as a browser and a system, such as "Chrome 131 on Windows", with the raw text a click away.
  - A path equal to the route says so instead of repeating it.
  - Every value has a copy button.
  - The plumbing (server and network, code, other) is folded.

## Alternatives considered

- **Send spans without attributes, and read a span's attributes when it is picked.** This shrinks the answer by
  about ten times, but every click becomes a read of the whole trace, since spans are stored by trace. Once repeats
  fold, a trace of thousands of spans is a short answer anyway. It can come later if traces of thousands of different
  spans turn up.
- **Cap the spans sent, and say the rest were left out.** This is simple, but it hides spans with no way to reach
  them, which ADR 0014 avoids.
- **A virtual list that renders only visible rows.** This is faster for tens of thousands of rows, but row heights,
  scrolling to a row, and find in page all get harder. Folding makes such lists rare, and the browser's own
  `content-visibility` covers the rest.
- **Advice from the server.** The server knows no more than the browser does here. Writing it in the browser keeps it
  with the other help texts, and it changes without a new server.

## Consequences

- The trace answer stays small however long a loop ran. Opening a folded row costs one more read of the trace.
- `summary.repeats[].spanIds` is gone. Its replacements are `firstSpanId` and `slowestSpanId`.
- The Forecast look shows a folded row with its run count but does not open its runs. Console and City do.
- The advice covers .NET, Java, Python, Node.js, Go, Ruby, and PHP, and gives a general fix otherwise. New languages
  and libraries are added in `traces/nPlusOneAdvice.ts`.
