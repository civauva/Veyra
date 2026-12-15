# 0085. Watch a SQL Server now

Date: 2026-12-15
Status: Accepted

## Context

A SQL Server's Live tab (ADR 0020, area 3) shows what its agent's live read found: each session that runs a request,
blocks or waits, holds a transaction open, or holds tempdb. The agent reads every 30 seconds by default, as often as
every 10 when an Admin sets it (VEY-96). That suits a page left open, alerts, and the blocking history, but not someone
watching an incident as it happens: a request shows up to 30 seconds late, and one shorter than the interval may never
show.

Reading faster all the time would cost every server, all day, for the few minutes someone watches. The owner's rule
is that watching must not cost the production server.

## Decision

1. **Watch now.** A SQL Server's Live tab has a **Watch now** switch. While a server is watched, its agent reads the
   live view every **5 seconds** instead of the module's interval, and the tab asks for the newest read every 2.5
   seconds. Nothing else the agent reads changes.
2. **Bounded in time.** A watch lasts **10 minutes** from when it was started or last extended, then ends by itself.
   It is never extended without a click: a page left open does not keep a server watched. **Keep watching** extends
   it by 10 minutes from then; **Stop** ends it at once.
3. **One per server.** A watch belongs to the server, not to a person: everyone on its Live tab sees it, with who
   started it and when it ends, and a second person's Watch now extends the same watch.
4. **Who.** Starting, extending, and stopping need Edit on Databases (ADR 0047) and the server in the person's scope;
   View shows the watch. Each start, extension, and stop is recorded in the settings history.
5. **How it reaches the agent.** A watch is a row in `agents.sql_server_watch` with its end. Each agent poll (ADR 0019,
   every 30 seconds) builds the configuration with the live read at 5 seconds for the watched servers, so a watch
   starts within 30 seconds. Only SQL Servers a Veyra agent reads can be watched; for others the switch is not shown.
6. **Restarts are cheap.** A changed configuration restarts the agent's Collector: once when a watch starts and once
   when it ends, as already when a server, a probe, or a setting changes. A restart must not make the server do again
   what it did lately. The heavy reads (plans, Query Store, indexes, configuration, backups) already first run one
   interval after the Collector starts. The statement text would start over, reading the text of all the busiest
   100 statements again, so every configuration Veyra builds for a SQL Server keeps its bookmark in a file on the
   agent's machine (the Collector's `file_storage` extension), below the supervisor's own state folder, which
   Veyra's installers and the agent image make for the agent's user: `C:\ProgramData\Veyra Agent\state\collector`
   on Windows, `/var/lib/veyra-agent/collector` elsewhere. Until an agent has said which system it runs on, the
   bookmark stays in memory, as before. The `system_health` events keep theirs in memory: after a long stop a kept
   bookmark would read every event file written since in one statement and send old deadlocks, while their first read
   after a start, of the last five minutes, measured cheap.

## Consequences

- **The cost.** Measured by `integrations/sqlserver/test/measure.sh` on SQL Server 2022 with 16,800 statements in its
  plan cache under load, one live read costs about 64 ms of CPU and 40 logical reads, and takes about 64 ms. At 5
  seconds that is about 13 ms of CPU a second, some 1.3% of one core, for at most 10 minutes per click; at the usual
  30 seconds it is a sixth of that. The read takes no locks that hold others up (read uncommitted, a lock timeout of
  5 seconds, the lowest deadlock priority), and the server's other reads, the plan cache, and Query Store are not
  touched. Veyra stores up to 120 more reads per watch, kept as long as other reads (the live sessions retention).
- **Restarts.** Measured by `integrations/sqlserver/test/restart.sh` on SQL Server 2022 with a 44 MB
  `system_health` file and a full plan cache, over three starts of the Collector: the heavy reads ran no more often
  than without restarts, and a restart cost the events read under 80 ms of CPU and the statement text under 95 ms.
  With its bookmark kept, the statement text was not read again after a restart (143 logical reads in all, against
  888 without). A heavy read whose interval runs out while the Collector restarts again and again (an Admin changing
  settings every few minutes) is put off each time, as before.
- **Still sampling.** 5 seconds is finer, not continuous: a request shorter than that can still be missed. A trace of
  every statement (Extended Events) stays out of scope.
- **Not for Collectors Veyra does not manage.** A SQL Server read by a hand-written Collector configuration has no
  switch.
