# 0033. A database server's running totals restart only when they fall

Date: 2026-11-29
Status: Accepted

## Context

ADR 0010 stores cumulative sums as they arrive and computes rates and increases when read. It counts a lower value or
a new start time as a restart, and then takes the new value as all that was added. For an application's counter this
is right: the OpenTelemetry SDK stamps each point with the process's start, so a new start time means a new process
that counts from zero.

A database server's figures are not such counters. The Collector reads SQL Server's and PostgreSQL's own running
totals, such as deadlocks, the time waited per wait type, and each database file's reads and writes, which count from
when the server started. The receiver stamps them with the agent's start time, not the server's.

On PC-DRAZAN-2023 the agent restarted at 09:28:51 UTC on 2026-11-29 to apply template 0.3.0 (VEY-105). Every running
total of the server got a new start time while its value ran on. Veyra counted each whole total as new in that minute:
the one deadlock of the morning opened a deadlock alert, and the wait times, database I/O, operations, and latency
spiked by everything since SQL Server last started. Every agent restart does the same: a template update, an agent
update, or the agent's service restarting.

## Decision

A database server's running total restarts only when it falls. For a series of a database block, the start time is
ignored. A server that restarts starts its totals again from zero, so its first value after the restart is lower and is
still counted as a restart, as before.

Every other series keeps ADR 0010's rule: a lower value or a new start time is a restart. This supersedes that rule
for database blocks only.

## Alternatives considered

- **Ignore start times for every series, as Prometheus does.** An application that restarts and counts past its old
  total within one bucket would then lose that bucket's increase. The SDKs' start times are right, so there is no
  reason to throw them away.
- **Have the agent send the server's start time.** The template would have to read when the server started and set it
  on every point, and the Collector receivers do not support that. Every server on an older template would still be
  wrong.
- **Leave it and explain the spike.** A false deadlock alert after each update teaches people to ignore deadlock
  alerts.

## Consequences

- An agent restart no longer counts anything for a database server: no false deadlocks, and no spike in its waits,
  I/O, or operations.
- If a server restarts and climbs past its old total before the agent reads again, that increase is counted as the
  difference only. A server takes longer to restart than the agent's 15 to 60 seconds between reads, so this does not
  happen in practice.
- The rule depends on the block: a series is a database server's once it carries the server's block (ADR 0018).
