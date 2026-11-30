# 0035. Trace insights: N+1 queries and where a route's time goes

Date: 2026-11-30
Status: Accepted

## Context

Applications built on an ORM, such as EF Core, lose most of their time in database calls. Two patterns hurt most,
and both are in the traces Veyra already keeps (ADR 0014):

- **N+1.** The same statement runs many times in one request: a lazy load inside a loop.
- **A few slow calls per endpoint.** A handful of statements, or one slow host the service calls, decide how long a
  route takes.

Neither shows in metrics. ADR 0014 keeps request rates, errors, and latency on metrics, because traces are sampled,
and it rejected deriving service metrics from spans. Statements and outgoing hosts per route have no metric at all:
the OpenTelemetry database metrics name the system and the operation, not the route that ran them.

The attributes are standard. A database client span carries `db.query.summary` (a short form such as
`SELECT customers`), `db.query.text`, or the older `db.statement`, and `db.system.name` or `db.system`. An HTTP client
span carries `server.address`. A server span carries `http.route` and `http.request.method`. Senders often leave the
query text off, as VPower does, so the summary or the span's name has to do.

## Decision

Veyra reads both from the traces it stores, when they are read. These are **insights from the traces Veyra received,
not request figures**: every answer says how many requests it read, and the screens say so.

### N+1 in one trace

- When a trace is opened, the client spans that carry a database attribute are grouped by their parent and their
  statement: `db.query.summary`, else `db.query.text`, else `db.statement`, else the span's name. **Ten or more** under
  one parent are an N+1.
- The trace's summary lists them, the longest together first, with the parent, the statement, the count, the time
  together, and the spans. It is worked out from the spans already read, so it costs the trace's 50 ms budget nothing.
- The trace screen names each N+1 and how to fix it, and marks its spans in the waterfall.

### Where a route's time goes

- `GET /api/v1/traces/routes` takes one service, its environment, and the window. It reads the service's **newest
  2,000 requests**: its server spans, whether a trace starts with them or another service called it. Then it reads the
  service's own client spans of the same traces while each request ran, so the work of the services it called stays
  theirs.
- Calls are grouped by the request's route and by statement, as above, or by `server.address` for HTTP. Each has the
  requests that made it, the calls in all, the calls per request, the most in one request (ten or more is an N+1), the
  95th percentile of one call, and the time together.
- The service's screen shows, in the Advanced view, the routes whose calls took longest, each with its five longest
  statements and hosts; a route opens its traces. The Simple view says only when there is an N+1, and how to fix it.
- The read is bounded by the requests read, not by how busy the window was. The requests come from the service index
  of the window's days, and the calls from the service or trace index; plan tests hold that, and the benchmark measures
  it against the 300 ms budget of a filtered trace search (ADR 0014).

## Alternatives considered

- **Count statements at ingestion into a table of their own.** Exact for the traces received, and cheap to read, but
  a second ingestion path for one screen, with its own retention and its own rollups. Reading 2,000 requests answers
  within budget, and the traces are a sample either way.
- **Read only the root spans of the window.** Simpler, but a service that others call has no root spans, and the
  calls of the services below would count as its own.
- **A per-route page.** A route has little to show beyond its calls and its traces today; the service screen shows
  the calls and opens the traces, so a page can come when there is more to put on it.

## Consequences

- A service shows its calls once its SDK sends database and HTTP client spans; without the attributes above, a
  database span is named by its span name and an HTTP call without `server.address` is left out.
- With few traces, the figures rest on few requests; the answer and the screen say how many.
- The built-in rule `n-plus-one`, off at first, reads the same answer every 5 minutes for the 20 services that
  logged most in the last 15 minutes, 500 requests each, and raises a caution on the service for each route and
  statement that one request ran 10 times or more. It closes when a read finds the repeats gone. The services and
  their environments come from the log rates, because the trace reads name no environment; a service that sends
  traces and no logs is not watched.
