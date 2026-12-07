# 0068. Where blocks run, when two database blocks are one, and watching a block from the map

Date: 2026-12-07
Status: Accepted

## Context

The dependency map (ADR 0043) and the city (ADR 0052) frame the blocks that run on one host. Three gaps made that
frame rare, and the map less helpful than it could be:

- **A service's host came only from its metrics.** `metric_series.host_name` was the only source. A service that sends
  traces and logs but no metrics, such as an API with logging and tracing, had no host, so it was never framed. Every
  span already carries `host.name` when its sender sets it; it was stored per span and never used by the map.
- **A database's host was rarely known.** A database block got a host only from its metrics' `host.name`. The SQL
  Server template sets no `host.name`, and a database only named by calls got none at all, even when the application
  reached it as `localhost`.
- **Host names did not meet.** Frames joined names that were equal ignoring case, so `sql-01` and `sql-01.corp.local`
  were two frames, and the city compared them case-sensitively.

And a SQL Server added on Settings stood beside the one the application's calls named:

- A call's database target is matched to a database block by the block's name only. A server added on Settings is
  named in Veyra (`sql-prod-01`), while the application reaches it by the address in its connection string
  (`10.0.0.5`, `sqlhost.corp`, `.`, `tcp:sqlhost,1433`). The registered address was never compared.
- The match ignored the engine, so a PostgreSQL `db01` could join a SQL Server `db01`; an IP address matched another
  by its first octet; `tcp:` and `,1433` were not removed; several candidates gave an arbitrary one.
- ADR 0055 lets an Admin say by hand that two blocks are one. That stays, for what Veyra cannot know.

Finally, a block on the map offered only to open it. A person who sees a block that matters, newly discovered by
tracing, had to go elsewhere to watch it.

## Decision

### A service runs where its spans say

When spans are stored, the writer that counts calls (ADR 0043) also keeps, per environment, service, and host, when
the service was last seen on that host: one row in `storage.service_host`, updated at most once a minute per row
(`last_seen` only moves forward). The table is small, one row per service and host, and is kept 7 days like the
counts. Its rows are read in one query, with the counts.

A service's host on the map is the host its spans named most recently within the day before the window's end, then
the first of its metrics' hosts, as before. A service sending neither names no host; the guides say how to set
`host.name`.

### A database runs where its address says

- A **server added on Settings** runs on the machine its address names: a host name's first label as given, such as
  `sqlhost` for `sqlhost.corp`. An address of the local machine (`localhost`, `127.0.0.1`, `::1`, `.`, `(local)`)
  names the machine of the agent that reads it. An IP address names no machine.
- A **database known only from calls** runs on a known host its address names, a host a block already runs on or a
  host that sends metrics, or on the caller's host when the address is the local machine.
- A database whose metrics name a host keeps it.

### One machine, one name

Two host names are one machine when they are equal ignoring case, or one is a short name (no dot) equal to the other's
first label. IP addresses are compared whole. Each machine is framed once, under the name a host sending metrics uses,
else the shortest of its names, then the first in order. Every block on it carries that name, so frames, focus, and
the city's districts all agree.

A block with no host of its own that someone declared "runs on" a host (ADR 0043) is framed on it.

### A database call joins the server it reached

A call's database target is the same server as a known database block when:

1. their engines are one (`microsoft.sql_server`, `mssql`, and `sqlserver` are one; `postgresql` and `postgres` are
   one); and
2. the target's machine is the block's name, or, for a server added on Settings, its address, after removing `tcp:`,
   a port (`,1433` or `:1433`), and the brackets of an IPv6 address; machines compare as above; and
3. when both name an instance (`host\SHOP`), it is the same instance.

A target of the local machine is first read as the caller's host. Of several candidates, the one whose name matches
wins over one whose address matches, then the first by name, so the answer is always the same. A target that matches
nothing is still its own block, as before, and ADR 0055 can still join it by hand.

### Watching a block from where it is seen

A block selected on the map or the city offers, to whoever may do it:

- **Follow** (ADR 0065), for a service, host, or database, to anyone signed in who sees it;
- **Add an uptime check** that watches it, opening the check form filled in (ADR 0049, 0051), to those who may edit
  uptime checks; for a service or host;
- **Alert on its logs**, opening Explore with a query of its lines, from which "Alert on this" makes a log rule
  (VEY-196), to those who may edit alerts; for a service.

The server still checks every one of them. Actions a person may not take are not shown.

## Consequences

- Services that only trace are framed on their hosts, and SQL Servers added on Settings join the blocks their
  applications call, with no ADR 0055 setting by hand.
- One more upsert per span batch, of one row per service and host in the batch; the map reads one more small table.
- A machine named by an IP address alone is not framed, and two applications reaching one server by an IP and a host
  name still need ADR 0055, because Veyra does not resolve names.
- The SQL Server's own machine name (`SERVERPROPERTY('ComputerNamePhysicalNetBIOS')`) is not read; a server reached
  through an alias or a listener is framed on the name its address gives.
