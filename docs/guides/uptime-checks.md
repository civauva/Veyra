# Uptime checks

Uptime checks are tests Veyra runs from outside: it calls your sites, opens ports, resolves names, and pings hosts
itself, and the Veyra agent on a host watches its Windows services. They are not another list of your services; each
check can name the service or host it watches, whose page then shows it. A check that goes down raises an alert, and
the alert's notification goes to your channels. When the check is back up, the alert resolves and the channels hear
how long it was down. See ADR 0049 for the design, and ADR 0051 for what a check watches.

## What Veyra can check

| Kind | What you give | Up when |
| --- | --- | --- |
| HTTP(S) | A web address, such as `https://shop.example.com/health` | It answers with a status in the range you allow, 200–399 unless you set another, and holds the text you ask for, if any |
| TCP port | A host and port, such as `db-01:5432` or `[2001:db8::1]:443` | A connection opens |
| DNS | A name, such as `shop.example.com` | It resolves, to the address you give if you give one |
| Ping | A host or an address | An ICMP echo comes back |
| Windows service on a host | A host with a Veyra agent, and the Windows service's name or display name | The Windows service is running |

- **HTTP(S).** Veyra asks with `GET`, opens a new connection for every run, and does not follow redirects. It reads up
  to 64 KiB of the page to find your text, and never stores the page. An HTTPS check also records when the server's
  certificate expires; a certificate that is not trusted fails the check and says why.
- **Where checks run from.** Network checks run from Veyra's own server, so they reach what that server reaches.
  Veyra does not connect to link-local addresses, such as `169.254.169.254`, where cloud providers serve an instance's
  secrets.
- **Ping in Docker.** Veyra runs as an unprivileged user. Docker lets such a user ping by default
  (`net.ipv4.ping_group_range`); a host that narrows it makes ping checks fail with a message that says so. A TCP check
  of a port the host serves works everywhere.

## Watching a Windows service

1. The host needs a Veyra agent (see [Agents](../integrations/agents.md)). The host's name in the check is the name
   the agent reports, which Settings → Agents shows.
2. Add a check of the kind **Windows service on a host**, with the host and the **Windows service name**: its name,
   such as
   `Spooler`, or its display name, such as `Print Spooler`, as the Windows Services console lists them. The check
   watches that host, and shows on its page.
3. With the agent's next contact, Veyra adds a reader of the Service Control Manager's events to its configuration:
   7036 when a service enters a state, 7031 and 7034 when it ends unexpectedly.

- **It is down at once** when the service stops or ends unexpectedly, and up when it runs again. There is no interval:
  the agent sends each change as it happens.
- **Its first state.** The agent reads the event log from its beginning, so the service's newest change tells its
  state even when it changed long before you added the check. A service with no change in the event log stays
  **waiting** until it starts or stops.
- **Any language.** Veyra reads the service and its state from the part of the event that is the same in every
  language Windows runs in.
- **While the agent cannot send**, the service stays as it was last seen. The Agent losing telemetry rule and the
  agent's state on Settings say so.

The same reader is in [`integrations/windows/services.yaml`](../../integrations/windows/services.yaml), for a Collector
you run yourself: `--config collector.yaml --config services.yaml`.

## Up, down, waiting, paused

- **Up.** The last run answered as expected.
- **Down.** The check failed as many times in a row as it allows, 2 unless you set another, or its service stopped. An
  outage starts, and the `uptime-down` rule opens a critical alert.
- **Waiting.** It has not run yet, or its service has sent no change yet.
- **Paused.** It is switched off. It keeps its history and raises no alert; an open outage ends.

Changing a check starts its failures in a row again. Checking something else, or switching it on again, makes it wait
for its next run.

## Alerts and notifications

| Rule | Raises | Clears |
| --- | --- | --- |
| `uptime-down` | A critical alert when a check is down | At the check's first success; the notification says how long it was down |
| `certificate-expiry` | Advice 30 days before an HTTPS check's certificate expires, a warning 14 days before, a critical alert 3 days before or once expired | Once the check reads a certificate valid beyond the advice days |

Both rules can be switched off, and the certificate's days changed, on Settings → Alert rules. Their alerts go to every
notification channel that takes their severity, as all alerts do (ADR 0009). A deleted or paused check resolves its
alerts.

## What a check watches

A check can name the **service** or the **host** it watches, in the **Watches** field of its side panel (ADR 0051).

- **A service** is one that sends telemetry, by its service name (`service.name`), such as `shop-web`, in the check's
  environment. Add an HTTP(S) check of the shop's health page and say it watches `shop-web`.
- **A host** is a host by its name, such as `web-01`, for a ping or a port on it.
- **A Windows service on a host** always watches that host.
- Names are suggested from the services and hosts Veyra has seen, but any name can be typed, so a check can come before
  its service sends anything.

What it watches shows in four places:

- **The service's or host's page** lists its checks, with their state and uptime, in the Simple and the Advanced view.
  When none watches it, an Editor gets **Add a check**, which opens the side panel already watching it.
- **The check's page** says what it watches, as a link to it.
- **The Uptime checks list** says what each check watches.
- **The topology map** joins a check shown on it to the service it watches (see below).

## The screens

- **Uptime checks** lists the checks, down first. The figures count each state; a click narrows the list to it. Each
  row says what the check checks and watches, since when it is as it is, its uptime over the time range, and its last
  response time. The search and the state switch sit in the list's card, under its title; the screen's `?` explains
  what Veyra checks.
- **A check's page** shows its state, uptime, response time, and certificate, and a chart of its response time over
  the range, and links to what it watches. A check that is down says what its last run found and how to fix it. The
  Advanced view adds its outages, its recent runs, and its settings.
- **Uptime** is the share of the time range the check was not down, counted from when it was added. It reads the
  outages, kept 90 days; each run's result, with its response time, is kept 30 days. Both are settings on Settings →
  Data.

## On the topology map and the Overview

- **On the map.** Switch on **Show on the topology map** in a check's side panel, and the check becomes a block of
  the [topology](topology.md), coloured by its state: red while it is down. A dashed `watches` line joins it to the
  service it watches, when that service is on the map, so the service's blast radius takes in the check. A check that
  watches a host, as a Windows service does, sits in that host's frame when the map is grouped by host. An Admin can
  still connect a check to anything else on Settings → Topology.
- **On the Overview.** Add the **Uptime checks** tile with Customize: how many checks are down, waiting, up, and
  paused, then the checks, down first. It comes in small, half, wide, and tall, and the Simple view shows it too.

## Who may do what

Checks belong to the **Uptime** area (ADR 0047). People whose teams open it to view see the checks of their
environments and blocks; to edit, they add, change, pause, and delete them. The built-in team has it at edit, so
Editors keep what they had; other teams start without it. Every change to a check goes into the audit trail.
