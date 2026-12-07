# 0064. Fewer alert messages: one per incident, a wait, reminders, and acknowledge

Date: 2026-12-07
Status: Accepted

## Context

Since ADR 0009 every channel gets one message per alert event: opened, escalated, and resolved. Since ADR 0026 related
alerts form an incident, but notifications ignore it. Running Veyra showed what that costs:

- **One bad minute is many messages.** A database server that stalls opens alerts on the server, its host, and the
  services that call it. Every channel hears of each, and again when each resolves.
- **Blips are messages too.** An alert that opens and resolves within a minute sends two messages about nothing that
  needed a person.
- **A flapping disk is ten incidents.** An incident resolves in the transaction that resolves its last alert, so an
  alert that comes back a minute later opens a new incident and a new round of messages.
- **Nobody is reminded, and acknowledging stops nothing.** A critical incident sent at 03:00 and missed is never sent
  again, and acknowledging it does not tell the others that someone took it.

ADR 0061 gave alerts three levels by what someone must do: Critical acts now, Warning can wait a day, Advice is never
sent. This ADR decides how channels hear of incidents with those levels. Who hears what (teams, areas, following a
thing, quiet hours) is VEY-206 and extends this ADR.

Other tools do it the same way: Alertmanager groups alerts and waits (`group_wait`, `group_interval`,
`repeat_interval`) before sending; PagerDuty sends incidents, not alerts, and repeats until acknowledged; Grafana's
notification policies have a pending period and a repeat interval.

## Decision

### Each channel chooses how it is told

A channel gets four settings beside its levels (Critical, Warning) and its switch for resolutions:

| Setting | Choices | Default for a new channel |
| --- | --- | --- |
| **Send** | One message per incident, or every alert | Per incident |
| **Wait before sending a Critical** | Now, 2, 5, 15 minutes | 2 minutes |
| **Wait before sending a Warning** | Now, 2, 5, 15 minutes | 5 minutes |
| **Remind while nobody acknowledged it** | Never, 1, 4, 12, 24 hours; Critical incidents only, per incident | 4 hours |

They are stored in `alerting.channel` as `send_mode` (1 = per incident, 2 = every alert), `wait_critical_seconds`,
`wait_warning_seconds`, and `remind_seconds` (0 = never), checked against the choices above. The API names them
`send` (`Incident` or `Alert`, as other enums are written), `waitCriticalMinutes`, `waitWarningMinutes`, and
`remindHours` (0 for never). A channel set to every alert has no reminders: it is told about alerts, and reminders
are about incidents.

### What a channel set to per incident hears

| When | It is told |
| --- | --- |
| An incident opens at a level the channel takes | **Opened**, after the wait of that level |
| An alert joins at the incident's level or lower | Nothing; the next message lists it |
| The incident becomes Critical, and the opened message is still waiting | Nothing more: the waiting message is due by the Critical wait at the latest, and says Critical when it goes |
| The incident becomes Critical after the opened message went | **Worsened**, after the Critical wait |
| The incident becomes Critical, and the channel takes only Critical | **Opened**, after the Critical wait: it is the first it hears |
| A Critical incident is open, not acknowledged, and not quiet, and the channel's last message about it is the reminder interval old | **Reminder** |
| Someone acknowledges it, after a message about it went | **Acknowledged**, naming who, at once; waiting reminders are skipped |
| It resolves, after a message about it went, and the channel takes resolutions | **Resolved**, at once |
| It resolves while the opened message is still waiting | Nothing: the waiting message is skipped as **resolved within the wait** |

A message is built when it is sent, not when it is queued, so it always says what the incident is now: its title,
level, the things in it with their alerts, who acknowledged it, and the links below.

### What a channel set to every alert hears

What it heard before this ADR (ADR 0009 as changed by ADR 0061), with one change: an opened or escalated message
waits the wait of its level, and is skipped as **resolved within the wait** if the alert resolves first. A resolved
message is sent only to channels that were told of the alert: a message went, or is retrying. Channels moved over
from before this ADR wait 0 minutes, so they hear exactly what they heard.

### An incident resolves once it has been quiet

When the last open alert of an incident resolves or is ignored, the incident becomes **quiet** (`quiet_since`). It
resolves after `Veyra:Alerting:Incidents:QuietMinutes` (default 5, from 0 to 60; 0 resolves at once, as before). A
related alert that opens while the incident is quiet joins it whatever the grouping window, and the incident is open
again: a flapping disk is one incident. This changes ADR 0026's "a related alert after that opens a new incident"
for the quiet period. A quiet incident is shown as open, with "Quiet since 10:42, resolves at 10:47"; it gets no
reminders. The API adds `quietSince` and `resolvesAt` to an incident.

A background run, every dispatch interval, resolves the incidents whose quiet period ended and queues the reminders
that are due, in one transaction each, before it sends the due messages. It reports with the outbox's run on the Data
flow screen (ADR 0045).

### The outbox holds incident messages too

`alerting.delivery` keeps one row per message to one channel. A message is about an alert event (`event_id`, as
before) or about an incident (`incident_id` and `notice`: 1 = opened, 2 = worsened, 3 = reminder, 4 = acknowledged,
5 = resolved), never both. `next_attempt_at` of a queued message is its due time, after the wait. A new state, 3 =
**skipped**, with `skip_reason`, marks a message that was not sent because nothing needed it: "resolved within the
wait", "acknowledged", or "resolved". A channel has at most one opened and one resolved message per incident.

The alert's timeline and the incident's timeline list their messages with their state, due time, and skip reason, so
a person can see why nothing came. The Notifications screen counts skipped messages apart from sent and failed ones.

### Acknowledge, Open, and Ignore from the message

Every incident message carries three links: **Open** (`/incidents/{id}`), **Acknowledge**
(`/incidents/{id}?act=acknowledge`), and **Ignore 1 hour** (`/incidents/{id}?act=ignore`). The links never change
anything: mail scanners and link previews open links, so a GET must not. The incident's page shows a signed-in Editor
or Admin one question, "Acknowledge INC-42?" or "Ignore INC-42's alerts for 1 hour?", with a button that does it
through the API; a Viewer sees why they cannot. The page clears `act` from the address once answered.

Ignore 1 hour ignores each open alert of the incident on its line (its rule, target, and part) for one hour
(ADR 0031), through `POST /api/v1/incidents/{id}/ignore` with `{ "hours": 1 }`, for Editors. The alerts end as
Ignored and the incident becomes quiet.

### Email threads

All messages of one incident to one email channel are one thread. The opened message's `Message-ID` is
`<incident-{incident id}-{channel id}@{host}>`, where the host is the public address's host or `veyra`; every later
message carries it in `In-Reply-To` and `References`, and has its own `Message-ID`. The subject is the same for the
whole thread: `[Veyra] INC-42: {the incident's first title}`, kept in `alerting.incident.first_title`. The body starts
with what is new: "Opened as Critical", "Now Critical", "Reminder: still Critical, nobody acknowledged it for 4 hours",
"Acknowledged by Ana", or "Resolved after 38 minutes".

### What a webhook receives

A channel set to per incident receives incident documents, still `"version": 2`:

```json
{
  "version": 2,
  "event": "incident.opened",
  "text": "Critical: INC-42 orders logs 6.2% errors, and 2 more (production)",
  "incident": {
    "id": "0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa",
    "key": "INC-42",
    "title": "orders logs 6.2% errors",
    "severity": "critical",
    "state": "open",
    "environment": "production",
    "openedAt": "2026-12-07T03:20:00+00:00",
    "acknowledgedBy": null,
    "resolvedAt": null,
    "url": "https://veyra.example.com/incidents/0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa",
    "acknowledgeUrl": "https://veyra.example.com/incidents/0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa?act=acknowledge",
    "ignoreUrl": "https://veyra.example.com/incidents/0193a2b4-5c6d-7e8f-9a0b-aaaaaaaaaaaa?act=ignore"
  },
  "alerts": [ { "...": "each open alert, shaped as the alert object of an alert document" } ]
}
```

`event` is `incident.opened`, `incident.worsened`, `incident.reminder`, `incident.acknowledged`, or
`incident.resolved`. A channel set to every alert receives the alert documents of ADR 0009 and ADR 0061 unchanged,
so receivers that parse them keep working.

### Moving over

The Alerting migration adds the columns with these values for existing channels:

- **Email channels** become per incident, wait 2 minutes for Critical and 5 for Warning, and remind every 4 hours:
  people read them, and fewer messages are the point.
- **Webhook channels** stay every alert and wait 0 minutes, with no reminders: their receivers parse alert documents.
  An Admin switches them to per incident when the receiver is ready.

Incidents get `quiet_since` and `first_title` (filled from `title`); messages queued before the upgrade keep being
sent as they were.

## Alternatives considered

- **Group in time windows, as Alertmanager does**, instead of by incident. Veyra already groups related alerts into
  incidents (ADR 0026); grouping messages a second, different way would make the message and the incident disagree.
- **One wait for every level.** A Critical that waits 5 minutes is 5 minutes lost; a Warning sent at once is a
  blip's message. The two waits are the smallest choice that gets both right.
- **Acknowledge with a signed link in the message.** It would act without signing in, but mail scanners follow links,
  and a token in a link that is forwarded acts for whoever holds it. Confirming on the page costs one click.
- **Reminders as separate escalation policies** (who is told after how long). That is routing, decided with teams in
  VEY-206; a reminder to the same channel covers the missed message.

## Consequences

- One stalled database is one message per channel, and a blip of under the wait is none.
- A flapping alert is one incident and one thread.
- A missed Critical comes back every few hours until someone takes it, and everyone sees who did.
- Messages are built when sent, so a channel's messages say what is true then, not what was true when queued.
- Incidents stay open up to five minutes longer than their last alert; screens say so.
- Supersedes the parts of ADR 0009 that send one message per alert event to every channel, and ADR 0026's
  "acknowledging does not stop notifications" and "a related alert after that opens a new incident".
