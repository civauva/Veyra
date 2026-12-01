# 0049. Uptime checks: Veyra checks targets itself, and watches Windows services through the agent

Date: 2026-12-01
Status: Accepted; what a check watches, and the Windows kind's name, added by [0051](0051-what-a-check-watches.md)

## Context

The owner asked for checks like Uptime Kuma's, built into Veyra: say loudly when a service is down, and say again
when it is back (VEY-144). Veyra is meant to replace the monitoring tools a team runs today, Kuma among them.

The owner decided:

- Veyra runs the checks itself, not the OpenTelemetry Collector.
- The first version checks HTTP(S), TCP ports, DNS names, and ping.
- A **Windows service** on a host can be chosen for monitoring too.
- Down and back again go through the notification channels that exist (ADR 0009). There are no new channel kinds, no
  reminders while a check stays down, and no public status page.

Until now Veyra received telemetry and collected nothing itself: platform and database collection is the Collector's
job (AGENTS.md, ADR 0018). The scope page planned uptime checks with the Collector's `httpcheck` receiver. That
receiver runs on an agent, so a check would depend on an agent being up and its results would only be metrics,
leaving the down and up moments to be inferred.

The Collector also has a `windowsservice` receiver, but the upstream `otelcol-contrib` build Veyra ships (ADR 0019,
0.140.1) does not include it. What the agent does read is the Windows event log. The Service Control Manager writes an
event each time a service changes state:

- **7036** when a service enters a state;
- **7031** and **7034** when a service ends unexpectedly.

The binary part of 7036 holds the service's key name and the state's number, such as `Spooler/4`. That is the same in
every language Windows runs in; the message text is not.

## Decision

### A module of its own: Uptime

A new module, `Veyra.Uptime`, owns the checks, their results, and the schema `uptime`. Like every module, it
references only `Veyra.Core`.

### Checks

- **What a check is.** It has a name, unique within its environment, a kind, a target, and what to expect. It is a
  block of kind `check`, identified as `check:{environment}/{name}`, so alerts, teams' scopes, and search treat it like
  a host or a service.
- **The network kinds.** Veyra runs these itself, from its own server:

  | Kind | Target | Up when |
  | --- | --- | --- |
  | HTTP(S) | a URL | the status is in the expected range (200–399 unless set); optional text appears in the first 64 KiB of the body |
  | TCP | host and port | a connection opens |
  | DNS | a name | the name resolves, through the server's resolver, to the expected address if one is set |
  | Ping | a host | an ICMP echo comes back |

  - An HTTPS check also records when the server's certificate expires.
  - Redirects are not followed, and the body is never stored.
  - Each check has an interval (20 seconds to 1 hour, 60 seconds by default), a timeout (1 to 60 seconds, 10 by
    default), and how many failures in a row make it down (1 to 10, 2 by default).
- **The Windows service kind.** It names a host and a service, by its key name (`Spooler`) or its display name
  (`Print Spooler`).
  - The agent on that host reads the Service Control Manager's 7036, 7031, and 7034 events, and sends them in a
    pipeline of their own.
  - The ingestion hands these records to the Uptime module, as it hands probe answers to the Agents module (ADR 0028).
    They are not stored as logs.
  - 7036 to the running state is up. 7036 to the stopped state, 7031, and 7034 are down, at once.
  - The receiver reads the event log from its beginning each time the Collector starts, so the newest event tells the
    service's state even when it last changed before the check existed. Veyra keeps an event only once.
  - A service with no event yet is **waiting**: neither up nor down.
- **Where the agent learns what to read.** A Core interface tells the Agents module which hosts have a Windows
  service checked. Only those agents get the services receiver, so their configuration changes when the first service
  on a host is checked and when the last is removed.

### The runner

- A background service starts each due check, at most 16 at a time by default, and stores the result.
- A check that fails as many times in a row as it allows becomes **down**, and an outage starts. Its first success
  ends the outage and makes it **up**.
- Results are kept 30 days and outages 90 days, both settings. **Uptime** over a range is the share of the range
  without an outage, so it holds for 90 days without the results.
- Its runs are reported to the data flow (ADR 0045).
- Changing a check resets its count of failures in a row. A check switched off keeps its history and is neither up
  nor down.
- The network kinds can reach any address Veyra's server can, as Kuma's can. Editors decide what is checked, and
  every change to a check is audited (ADR 0041). Link-local addresses, where cloud providers serve instance secrets,
  are refused.

### Alerts

- **`uptime-down`.** It opens a **warning** on a check that is down and resolves it when the check is up again. Its
  value is how long the check has been down. The notification of the resolution says how long it was down: "Shop API
  is up again after 12 minutes down." A check switched off or deleted resolves its alert.
- **`certificate-expiry`.** It opens a **caution** at 14 days before an HTTPS check's certificate expires and a
  **warning** at 3 days, both settings.
- Both rules run in the 30-second evaluation, read the checks through a Core interface the Uptime module implements,
  and can be switched off on Settings. Their alerts go to the channels that take their severity, as every alert does.

### Access

- A new area, **Uptime**, None, View, or Edit. Viewing it shows the checks; editing adds, changes, pauses, and
  deletes them.
- The built-in team gets Edit, so everyone keeps what their role allows. Other teams start at None, and an Admin
  opens it for them.
- Reads keep to the person's scope: environments and `check` blocks.

### On the topology map

- **Chosen per check.** A check has a switch, **Show on the topology map**, off by default. A check that has it
  is a block of the map (ADR 0043), `check:{environment}:{name}`, in the data column.
- **Its health** is its state: down is a warning even before the alert opens, and its open alerts count as any
  block's do. A Windows service sits in its host's frame when the map is grouped by host.
- **Connections.** Admins connect a check to what it serves on Settings → Topology, as any block; the catalog takes
  `check` as a kind. Its blast radius and suspects then follow those connections.
- **Scope.** A team sees a check on the map when it sees its environment and block, as on the Uptime screen.

### The Overview tile

- **Uptime checks** is a tile of the board (ADR 0046), in small, half, wide, and tall: the counts per state, then
  the checks, down first, as many as fit, each opening its check.
- It reads the checks from their own endpoint, so it is offered only to people whose teams open the Uptime area,
  and the Simple view shows it too. It is not on Veyra's own board; people add it with Customize, and an Admin may
  put it on the default board.

### Screens

- **Uptime.** It lists the checks, down first, each with its state, since when, uptime over the range, and its latest
  response time. Editors add and change checks in a side panel there.
- **A check's page.** It shows its state and uptime, the response time over the range, its outages, and its recent
  results.
- **Simple and Advanced.** Simple shows a check's state, uptime, response time, and its certificate's days left.
  Advanced adds the outages, the recent results, and the check's settings.

## Alternatives considered

- **The Collector's `httpcheck` and `tcpcheck` receivers on an agent.** These keep collection in the Collector, but a
  check would depend on an agent being up, and there is no DNS or ping receiver in the shipped build. The owner
  chose Veyra.
- **Running Uptime Kuma alongside Veyra.** No work, but two places to look and to set up notifications, and Kuma's
  down alerts would not join Veyra's incidents.
- **A custom Collector build with the `windowsservice` receiver.** It reports every service's state on each read, but
  ADR 0019 ships the upstream build so agents can be updated with it. The receiver is also still in development.
- **Watching a service's process.** Programs (ADR 0040) add processes up per program, but many services share
  `svchost.exe`, so a stopped service often leaves its process running.
- **Storing results as metrics.** It would reuse the metric charts, but the down and up moments would have to be
  inferred from points again, and a check is not a metric series.
- **The `alerts` area for checks.** It saves an area, but people who handle alerts are not always the people who
  decide what is checked.

## Consequences

- Veyra now sends requests itself. It needs to reach what it checks, and a check that fails because Veyra's own
  network is down looks like the target being down.
- Ping needs ICMP from the container. Docker's default `ping_group_range` lets the unprivileged user Veyra runs as
  send it; a host that narrows it makes ping checks fail with a clear message.
- A Windows service's state is only as current as its agent. While the agent cannot send, the service stays as it
  last was, and the agent-loss rule (ADR 0032) and the agent's state say so.
- Each Collector start re-reads the services' events from the beginning of the event log. That is a few hundred
  events on a typical server, read once and kept only once.
- The scope page's plan for `httpcheck` gives way to this ADR.
