# 0039. Stored N+1 findings

Date: 2026-11-30
Status: Accepted

## Context

ADR 0035 names an N+1 when someone opens a trace or a service's screen, from the traces of that moment, and its
`n-plus-one` rule, off at first, raises a caution while one runs. Neither says when an N+1 started, whether the fix
deployed yesterday removed it, or whether it came back. Every read starts again from the newest traces, and the alert's
history only exists while the rule is on.

## Decision

The reads every 5 minutes that the rule makes (the newest 500 requests of the 20 services that logged most in the last
15 minutes) also keep what they find, in `alerting.n_plus_one_finding`, one row per service, environment, route, and
statement.

- **A finding** is a database statement that one request of a route ran at least `NPlusOne:Calls` times (10). The row
  keeps when a read first and last found it, the most calls in one request any read found and the latest, and how many
  reads found it. A statement is cut to 500 characters so the key stays small enough to index.
- **Gone and back.** A read of a service marks each of its findings it did not find again as gone, at the time of
  the read. A service that was not read leaves its findings as they are. A gone finding found again is back, with the
  time it came back.
- **Its own switch.** `NPlusOne:Findings`, on by default, keeps findings whether or not the rule is on. With both off,
  the traces are not read. The read is the one ADR 0035 already bounds: at most 20 services, 500 requests each, every
  5 minutes.
- **Kept 90 days** after a read last found it, as resolved alerts are, deleted by the same run.
- **Read by the service's screen.** `GET /api/v1/findings/n-plus-one` takes one service, its environment or every one,
  and a window of at most 90 days, and answers the findings found in it: those still found first, then the newest. The
  Advanced view lists them with their state and opens the route's traces from when one was last found; the Simple
  view's N+1 note says since when it is found.

## Alternatives considered

- **Keep the history in the alerts only.** The rule is off at first, and an alert's part is one text; the screen would
  have no findings until an Admin turns the rule on.
- **Count statements at ingestion.** Rejected in ADR 0035 for the same reasons: a second ingestion path for a sample.
- **One row per read.** It would say how the count moved, at 288 rows a finding a day; the first and latest sighting
  and the most calls answer what people ask.

## Consequences

- A service's screen says since when an N+1 runs and when a deploy removed it, without anyone looking at the time.
- The reads run with the rule off, at the cost ADR 0035 measured; an Admin can turn them off on Settings.
- As in ADR 0035, a service that sends traces and no logs is not read, so it has no findings.
