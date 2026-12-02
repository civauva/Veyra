# 0057. The trace list sorts and filters by every column

Date: 2026-12-02
Status: Accepted

## Context

The trace list of the Console (ADR 0029) has the columns Start, Operation, Service, Spans, Duration, and Status. The
server orders it two ways: `newest` and `worst` (failed first, then the slowest). Its filters sit in a row of selects
above the list. The owner wants to sort by any column, both ways, and filter by it from its heading, the way a
spreadsheet does. The headings must keep their size: no second row of inputs under them (VEY-165).

Every order has to be read the way ADR 0014 reads `newest`:

- by keyset, so the 20th page costs what the first does;
- from a root-span index in that order, so a page never sorts the whole window.

The span count is the hard column. It is not on the root span. Today it is counted for the 50 traces of a page, by
reading every one of their spans. Ordering a window of a million traces by it would count every span of the window.

## Decision

- **Every column orders the list, both ways.** `order` takes a column, `start`, `duration`, `status`, `name`,
  `service`, or `spans`, with a minus in front for descending.
  - `newest` stays the default and is `-start`.
  - `worst` stays and is `-status`: failed first, then the slowest, then by trace ID.
  - Both names keep working, so ADR 0029's addresses and saved links still work.
- **Each order has its own keyset cursor.** The token holds the order and the last row's keys. A token of one order,
  or of the other direction, answers `400` in another.
  - Start, duration, and status compare all their keys one way, so one row comparison continues them.
  - Name and service list the newest first within one name or service, as their indexes hold them. The descending
    order is the exact reverse, so one index reads both ways. The page after a cursor is the rest of the cursor's
    name, then the names after it, each read in order from the index.
- **Each order reads from a root-span index.**
  - Start reads the newest-first index.
  - Status reads the worst-first index.
  - Service reads the service index.
  - Two new partial indexes on root spans cover duration and name. Each holds every column the list shows.
  - Plan tests prove every order, both ways, reads only its index over a week of days.
- **Span counts are kept per trace.** A new table, `storage.trace_spans`, holds a count per trace and per day of the
  spans' start.
  - The span writer adds to it in the same transaction that stores the spans, as it does for the call counts of
    ADR 0043.
  - It has daily partitions like the spans, and retention drops them together.
  - The migration counts the spans already stored.
- **Ordering or filtering by span count reads the newest 20,000 traces of the range.** This is the bound the chart,
  the services, and the figures already share (ADR 0029).
  - Their counts are looked up by trace ID, and the order or the filter applies to them.
  - The answer says `newestRead` when it read that many, and the screen says "Among the newest 20,000 traces of the
    range". A narrower range reaches older traces.
  - A trace's counts are looked up only on the days its spans can have started: from 30 minutes before its root,
    the margin the trace read already allows for senders with slower clocks, to 30 minutes after its end.
  - These reads run with JIT off, in a transaction of their own. PostgreSQL prices 20,000 lookups high enough to
    compile the statement with JIT, and compiling took about 290 ms, longer than the read itself.
- **New filters.**
  - `minSpans` and `maxSpans` filter by span count, on every trace endpoint.
  - `ok=true` lists only traces that neither failed nor were slow. It cannot be combined with `failed` or `slow`.
- **The headings sort and filter.** A heading's text is a button that sorts by it: descending first for start,
  duration, status, and spans, ascending first for operation and service. Pressing it again sorts the other way. An
  arrow shows the order, and the heading carries `aria-sort`.
  - A funnel sits in the heading's own padding. It shows on hover, on focus, while its filter is on, and always on a
    touch screen.
  - The funnel opens a small panel with the column's filter:
    - Start: from and to;
    - Operation: contains;
    - Service: one of the services;
    - Spans and Duration: at least and at most;
    - Status: all, failed, slow, both failed and slow, or OK.
  - The panel is placed on the page under its funnel, so the list's sideways scroll cannot cut it off. It follows the
    funnel while the page scrolls.
  - The chips above the list show the same filters, and remove them.

## Alternatives considered

- **Count spans on the root span when it arrives.** Spans of one trace arrive in many batches and often after their
  root, so the root's count would be wrong, or would need an update for every batch.
- **Count spans when the page is read, and order the whole window by it.** This reads every span of every trace in
  the window, which is far over the budgets of ADR 0014 on a busy installation.
- **One more index per order, and a sort of a page only for name and service.** A row comparison cannot mix ASC and
  DESC keys. Name and service would then need two indexes each. Reading the rest of a name and then the names after
  it, both from one index, keeps one.
- **A second row of inputs under the headings.** This is the common pattern, but it doubles the headings' height,
  which the owner ruled out.
- **JIT off for every connection.** Veyra's reads are short, so JIT rarely pays for itself. But no other read
  measured crosses PostgreSQL's cost threshold, so this ADR turns it off only where it was measured to hurt.

## Consequences

- Every column sorts and filters on the server, and paging stays as fast in every order.
- Two more indexes on root spans, and one more upsert per trace in each span batch, cost some write time and disk.
- The span count order and filter see only the newest 20,000 traces of a range. The screen says so.
- Measured at the reference scale of ADR 0014 (a week of 500,000 traces of ten spans a day), on PostgreSQL 18, at the
  95th percentile of 20 reads. The first and the fifth page cost the same:

  | Read | 24 hours | 7 days |
  | --- | --- | --- |
  | By start, operation, or service, either way | 5 to 6 ms | 5 to 13 ms |
  | By duration or status, either way | 12 to 15 ms | 43 to 58 ms |
  | By span count, either way | 96 to 104 ms | the same: the newest 20,000 |
  | At least 10 spans, first page | 14 ms | the same: the newest 20,000 |
  | Figures with a span count filter | 274 ms | the same: the newest 20,000 |

- The migration counts the spans already stored once, when it runs. That took 31 seconds for 32.5 million spans, and
  Veyra starts after it.
