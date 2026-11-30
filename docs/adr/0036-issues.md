# 0036. Issues: errors grouped by kind and place, and regressions after a release

Date: 2026-11-30
Status: Accepted

## Context

Every exception a service catches arrives as a log record with `exception.type`, `exception.message`, and
`exception.stacktrace`. With dozens of the same error an hour, a list of records does not say what is wrong. Error
trackers answer with **issues**: one row per kind of error, with how often, since when, how many users, and since
which release, which people resolve or ignore, and which come back after a release that should have fixed them.

The first real sender, VPower, sends on every caught exception the fields an issue needs: the exception, the first
frame in its own code as `code.function.name` with `code.file.path` and `code.line.number`, `http.route`,
`enduser.id`, and the release as the resource's `service.version`.

An issue keeps state of its own, resolved or ignored, by whom, and in which release, that a query over the records
cannot hold, and the list must answer at once however many errors arrived (ADR 0015).

## Decision

The Alerting module keeps issues, worked out from the log records as they arrive.

### What makes an issue

- The **fingerprint** is the service, the exception's type, and the function it was caught in (`code.function.name`,
  or the older `code.function`). Without a function, the message stands in, with its values taken out: the first
  line, ids, quoted text, and numbers replaced, so "Order 12 not found" and "Order 345 not found" are one issue.
- A sender names the issue itself with an `error.fingerprint` attribute, which wins over everything else.
- Issues are kept **per environment**: the same error in development and production is two issues, as alerts are.
- A record without `exception.type` is not an issue; a log record at Error without an exception stays a log record.

### How issues are kept

- A background job reads the log records that carry `exception.type`, by their storage ID after a bookmark, in batches
  of 5,000, every 15 seconds, through a Core interface Storage implements. It works out each record's fingerprint and
  adds it to its issue: the count per hour, the first and last time, the first and last release, the users
  (`enduser.id`), and the routes (`http.route`).
- The tables are in the alerting schema: the issues, their counts per hour, their users and routes, and the bookmark.
  The list reads them, never the records, so it costs the same however many errors arrived.
- Counts per hour are kept 30 days; an issue not seen for 90 days goes with them. "Clear all telemetry" clears them.

### What people do with an issue

- **Resolve**, **ignore**, and **reopen**: Editors, as they acknowledge incidents. Who and when is kept on the issue.
- A resolved issue that is seen again **reopens as a regression**, with the release it came back in. An ignored issue
  stays ignored; its counts go on.
- An issue first seen in a service's newest release says so: **new in** that release.

### What people see

- **Issues** in the navigation lists the issues of the time range, by status: the title (type and message), the
  service and function, the count and users in the range, a trend, first and last seen, and new in or regressed in.
- An issue's page has its figures, its routes, the stack trace of its latest occurrence (as frames, ADR 0034), and
  its latest occurrences. Those come from the log query language (ADR 0024): `service:`, `env:`, `exception.type:`,
  and `code.function.name:` when the issue has a function, so "Show all" opens the Logs screen with the same query.
  An issue grouped by its message or by `error.fingerprint` lists every error of its type there.
- The records are read by their storage ID, which one writer gives in the order records are stored; a partial index on
  the ID of the records with an exception keeps the read to them. Should records ever be stored by more than one
  writer at once, the bookmark must change to a commit-ordered one.

## Alternatives considered

- **Group when the list is read.** No table, but a scan of every error record in the range on each read, and nowhere
  to keep resolved or ignored. It also could not say when an issue first appeared outside the range.
- **Fingerprint on the stack trace.** Precise, but every release moves line numbers and every async state machine
  renames frames; senders do not all send traces. The function in the application's own code is what senders such as
  VPower already name, and `error.fingerprint` covers the rest.
- **Group across environments.** One issue for development and production mixes a developer's experiments with what
  users see; alerts are per environment for the same reason.
- **Issues from span exception events.** Many senders record exceptions on spans as well as in logs; reading both would
  count one error twice. Logs come first; spans can follow for senders that only trace.

## Consequences

- An issue appears within about 15 seconds of its first error.
- The job reads each exception record once; a burst of errors costs one batch per 5,000.
- Without `code.function.name`, errors are grouped by their message, which is coarser for messages that carry no
  values and finer for ones whose values the rules miss. The documentation tells senders which attributes to set.
- The built-in rule `new-issue` raises one alert per issue on its service: a caution for an issue first seen in the
  last day, a warning for one that came back after it was resolved. The alert closes when the issue is resolved or
  ignored, or after the day. Its switch is on Settings, on by default.
