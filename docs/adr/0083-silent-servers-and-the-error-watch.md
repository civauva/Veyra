# 0083. Silent servers and the error watch

Date: 2026-12-15
Status: Accepted

Supersedes, in part: ADR 0020 ("no Extended Events session of Veyra's own").

## Context

A comparison with other SQL Server monitoring tools (VEY-249) found two gaps that matter more than any missing
feature:

- **Nothing alerts when a server goes silent.** When a database server, its agent, or the host under them stops, the
  figures stop. Rules judge figures, so no rule fires, and the open alerts of that block close as their figures age
  out. The screen turns quiet exactly when something is most wrong.
- **Error 825 is never caught.** SQL Server writes error 825 (a read that succeeded only after retries) and error 833
  (an I/O request that took longer than 15 seconds) only to its error log. They are the early warning of a failing
  disk, days or weeks before error 823 or 824. The `system_health` session that the agent reads does not keep them,
  and ADR 0020 ruled out an Extended Events session of Veyra's own.

## Decision

### Not reporting

1. **One built-in rule, `not-reporting`**, judges every database server and host Veyra knows. It opens a
   **Critical** alert after **5 minutes** without figures, and resolves once figures are again at most **2 minutes**
   old. A block silent for more than a day is not raised anew: it was removed, not stopped.
2. **The alert says why, as the agent sees it.** For a server set up on Settings, its agent's state names the cause:
   it cannot reach the server, the server refuses it, the agent stopped, or it never connected. The agent's own error
   is shown as it reported it. A server read by its own Collector says only that no figures arrive.
3. **One alert for one cause.** When an agent stops, the alert goes on the agent's host, naming the servers that went
   silent with it, instead of one alert per server.
4. **A refused login or certificate is a Warning**, as is an agent that never connected: the server runs; a person
   must fix the login. Everything else is Critical.
5. **No alert in the first 10 minutes** after a block is first seen or a server is added: the agent's first read is
   still on its way.
6. **While a block is silent, its other alerts are held open** instead of closing because their figures aged out.
   They resolve on their own figures once the block reports again.
7. **Silent shows where the block is drawn**: dashed in red with how long on the dependency and topology maps, dark in
   the City, a band under the head of its page, and `silent` in Inventory, which already had it (ADR 0058).
8. The rule has its switch on Settings, under Alerting, like every built-in rule (ADR 0017).

### The error watch

1. **The login script adds a small Extended Events session, `veyra_errors`**, which keeps only `error_reported`
   events for errors 825 and 833 in a 1 MB ring buffer and starts with the server (`STARTUP_STATE = ON`). It is the
   only object Veyra asks a person to create; the script creates it once and starts it if it is stopped.
2. **The agent reads it** with one more `SELECT` in its template (0.3.3), as every other read: marked
   `/* veyra-agent */`, read-only, giving way to the server's own work. The events join the server's activity store
   as `sqlserver.event` records, as the `system_health` read does.
3. **Two rules**: **Disk read retried** (825), Critical at 1 in a day; **Slow disk I/O** (833), Warning at 1 an hour
   and Critical at 10 an hour. The severe-error rule keeps 823 and 824.
4. **Coverage says whether it runs**: a row **Error watch** on the server's Overview, **Not set up** with the way to
   the login script when the session is missing. Azure SQL Database has no server sessions, so it shows as not set
   up there.

## Consequences

- A stopped server, agent, or host is now an incident with its reason, not a quiet screen.
- The rule closes an alert as soon as figures are fresh again, not after a steady stretch of them; a server that
  flaps is held open by its other alerts, not by this rule.
- People who ran the login script before 0.6.12 run it again to get the error watch. Until then the coverage row says
  so, and nothing else changes.
- The rest of ADR 0020's "read-only, nothing installed" principle stands: no stored procedures, no server settings, no
  other sessions.
