# 0069. Details of a flow on the map: sample calls per minute, and one read for a line

Date: 2026-12-08
Status: Accepted

## Context

The dependency map (ADR 0043) and a block's Dependencies panel draw calls between blocks as lines with their rate,
errors, and p95. A line could not be opened: it was clickable only in edit mode, to change a declared dependency. A
block on a Dependencies panel opened its page at once, or did nothing when it has no page, such as an HTTP host.

A person who sees a red line wants to know what failed, when, and from which route, and to open one of those calls.
The counts per minute (`storage.call_minute`) say how many calls failed, not which ones. Spans are stored, but a span's
target is worked out from its attributes when it is stored (`peer.service`, `db.system` and `server.address`,
`messaging.destination.name`, the HTTP host); no column holds it, so finding a line's spans would scan every span of
the window, which the query budgets forbid.

## Decision

### Sample calls, written with the counts

When spans are stored, the writer that counts calls (ADR 0043) also keeps, per minute, environment, caller, target
kind, and target, at most two sample calls in `storage.call_sample`:

- **The slowest call** of the minute, replaced only by a slower one.
- **The newest failed call** of the minute, replaced only by a newer one.

Each sample keeps its trace and span IDs, start, duration, the span's name, whether `db.query.summary` named it, the
route of the request it ran in (the `http.route` or name of the server span of the same trace and service in the same
batch, when there is one), its status (`http.response.status_code`, else `error.type`), and the span's status message
cut to 300 characters. The table has the same key as the counts, so it grows with them, never with traffic: at most
two rows per line and minute. It is partitioned by day and kept 7 days, as the counts and the spans are.

### One read for a line

`GET /api/v1/topology/flow` takes the line's `edge` ID as the map answers it, the window, `environment`, and `view`.
The server draws the map of the window as the map read does, with the same access, finds the line, and reads its
calls by the keys the line was made of: a line can stand for several (a server added on Settings joins the calls that
reach it, ADR 0068; a block the same as another takes its calls, ADR 0055). It answers:

- its two ends, kind, and what someone declared on it;
- its calls, failed calls, and p95 in the window, and the same for the window of equal length a day earlier;
- its calls, failures, and p95 per step, at most 120 steps across the window;
- the failed calls, newest first, at most 20;
- in the Advanced view only, the slowest calls, at most 10.

A line nobody's calls were seen on, such as a declared one, answers what was declared and no figures. A line not on
the map of the window answers `404`.

### Sensitive data

A database call's name is hidden for a person whose teams hide SQL text, unless `db.query.summary` named it (ADR
0047). The status message is shown only to a person who may see request details.

### On the screens

One click selects a block or a line, on the full map and on a block's Dependencies panel; the selection is in the
address. A selected block's details say what it is and its figures seen from the block whose panel it is; a selected
line's details are the read above. "Open … →" opens the block, a double-click on a block opens it at once, and each
sample opens its trace.

## Consequences

- A line can be opened and read the same way on every map, and its failures lead to their traces.
- Storing spans writes one more upsert per batch, of at most as many rows as the counts' upsert.
- The samples are examples, one slow and one failed call per minute and line, not every call: a minute with many
  failures shows one of them. The line's figures stay exact, from the counts.
- "Failed traces of the caller" in Traces lists the caller's failed traces, not only those that made this call, since
  trace filters match the root span. Each sample opens its exact trace.
