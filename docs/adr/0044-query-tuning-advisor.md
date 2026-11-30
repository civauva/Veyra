# 0044. Query tuning advisor: rules over plans and figures, per statement and per server

Date: 2026-11-30
Status: Accepted

## Context

The Queries tab ranks a SQL Server's statements and names five problems in a statement's newest plan: an implicit
conversion, a spill to tempdb, a join without a predicate, a missing index, and a plan regression (ADR 0020). The
Storage tab advises on indexes as a whole: missing, unused, and duplicate ones, heaps, and stale statistics. A DBA who
wants to make a slow statement faster still has to read its plan: which operator costs the time, which index to add
or extend, which predicate keeps SQL Server from seeking, and what to change first across the server.

Commercial tools answer this with an advisor. Veyra replaces them, runs on the customer's own server, and sends no
query text or plan anywhere.

## Decision

An **advisor built from rules** reads each statement's newest captured plan and its figures, and answers ranked
advice: what is wrong, why it costs time, what to do, and a script where one applies. It runs on the Veyra server
when a page is read; nothing is stored and no AI or outside service is used.

### Per statement

The statement's page lists its advice, the worst first. Beside the five findings already named, the rules are:

| Rule | Seen in | Advice |
| --- | --- | --- |
| Key or RID lookup | A `Key Lookup` or `RID Lookup` operator | Add the looked-up columns to the index it seeks as `INCLUDE`, with the script that rebuilds that index when Veyra knows its columns |
| Large scan for few rows | A scan with a residual predicate on a table of 10,000 rows or more that keeps at most a tenth of them | An index on the predicate's columns |
| Predicate that cannot seek | A function around a column, or `LIKE` with a leading wildcard, in a scan's predicate | Rewrite the condition so the column stands alone |
| Scalar function | A `UserDefinedFunction` in the plan | It runs once a row; inline it or rewrite it as a join |
| Costly sort | A `Sort` that costs at least a quarter of the plan | An index whose keys give that order |
| Columns without statistics | `ColumnsWithNoStatistics` | `CREATE STATISTICS` for each |
| Optimizer timeout | `StatementOptmEarlyAbortReason="TimeOut"` | Split the statement; SQL Server stopped looking for a better plan |
| Memory grant | `MemoryGrantWarning` | The row estimates are off; update the statistics |
| Waiting more than working | Elapsed time at least three times its CPU time | See its waits and the Blocking tab before indexes |
| Heavy reads | 10,000 pages (80 MB) or more read per run | Name the reading as the cost the other advice reduces |

Each advice carries the statement's **share of the server's statement time** in the range: what fixing it can save at
most. Advice is ranked by severity, then by that share.

### Per server

The Queries tab opens with **What to do first**: the advice of the server's busiest statements in the range, at most
30, merged and ranked by the time of the statements each helps.

- **Index advice is merged per table**: a missing index, a covering index for lookups, and an index for a scan or a
  sort on the same table and key columns become one suggestion with the union of their included columns, helping every
  statement it came from.
- **Existing indexes are checked** against the Storage tab's hourly read: when an index on the table already starts
  with the suggested keys, the advice is to extend it with `DROP_EXISTING`, not to add another.
- Other advice stays per statement. Simple shows the first five; Advanced shows all, at most 20.

## Alternatives considered

- **An AI model that reads the plan and proposes a rewrite.** Asked, the user chose rules only: query text and plans
  would leave the server, a provider and a key would be needed, and advice could not be tested or explained the same
  way. A provider can be added later beside the rules.
- **Store advice when plans arrive.** Plans are captured every 15 minutes and read rarely; computing on read keeps the
  rules changeable without migrations and costs milliseconds for 30 plans.
- **The Database Engine Tuning Advisor.** It needs a workload trace and runs on the SQL Server; Veyra reads only.

## Consequences

- A DBA sees, for a slow statement, the operator that costs the time and the index or rewrite that removes it, and
  for the server, which few changes help most.
- The rules see the cached plan, without actual row counts; advice says "estimated" where it rests on estimates.
- Index scripts are suggestions for a DBA to review: they name the columns, never run by themselves, and take space
  and slow writes, which the advice says.
