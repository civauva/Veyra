# 0065. Who hears an alert: team channels, areas, following a thing, and quiet hours

Date: 2026-12-07
Status: Accepted

## Context

ADR 0064 decided how a channel is told: one message per incident, a wait per level, and reminders. It left who is told
as it was: every channel hears every incident of its levels, whoever owns the things in it.

- **Teams do not route.** Teams have a scope (environments and blocks) and a level per area since ADR 0047, so a
  person sees only their team's things on the screens. A channel, though, names every block of every incident: the
  database team's channel hears of the web team's containers, and a person outside a scope reads its blocks' names in
  a message.
- **Areas do not filter.** A channel for the DBAs cannot say "databases only".
- **People cannot ask for their own messages.** Every account has an email address and a time zone (Access
  V0003), but a person cannot ask to hear of the things they care about.
- **Night is like day.** A warning that can wait a day arrives at 03:00, and so is easier to ignore when the critical
  one comes.

Other tools route the same way: Alertmanager routes by labels to receivers with mute and active time intervals;
Grafana's notification policies match labels and have mute timings; PagerDuty notifies people by their own rules,
after urgency, with support hours where low urgency waits.

## Decision

### A channel is for everyone, or for one team

A channel gets an **audience**: everyone (as before) or one team. A team's channel hears only incidents with an alert
on a block in that team's scope (its environments and blocks, ADR 0047), and only if the team may view Alerts. Its
messages are built as the incident is for that team, as ADR 0047 already words an incident for a person: the title of
the worst alert the team sees, its level, and only the blocks and alerts the team sees. Admins manage every channel,
team channels included; a team's Editors do not.

### A channel may take only some areas

A channel may name **areas**; empty means all. An alert belongs to one area:

| Area | Alerts |
| --- | --- |
| Services | alerts on services, except jobs' |
| Databases | alerts on database servers, except SQL Agent jobs' |
| Hosts | alerts on hosts and their disks |
| Containers | alerts on containers |
| Uptime | uptime checks and certificates (`uptime-down`, `certificate-expiry`) |
| Jobs | `job-failed`, and SQL Agent jobs': `db-agent-job`, `db-job-overrun`, `db-job-late` |
| Veyra | Veyra's own: `agent-loss` |

An incident is for a channel when it has an alert the channel's audience sees, in one of its areas, at one of its
levels. Only those alerts count for the channel: the incident's level for the channel is the worst of them, and the
others are not named. So ADR 0064's table is read per channel: the incident **opens** for a channel when the first
alert that counts for it joins (which may be after the incident opened for others), and **becomes Critical** for it
when an alert that counts for it is or becomes Critical.

### Quiet hours

A channel may set **quiet hours**: from a time, until a time, in a time zone, and whether weekends are quiet too.
During quiet hours a Warning message waits until they end, then goes if it is still needed; a Critical always goes at
once, and its reminders keep coming. Quiet hours change only when a message is due, so everything in ADR 0064 about
skipping still holds: a Warning that resolves overnight sends nothing in the morning.

### People hear of what they follow

- **Following.** Anyone signed in may follow a thing (a service, host, database server, container, or uptime check)
  with **Follow** in its row. Follows are per person and kept in `alerting.follow`.
- **My notifications** on the account: email me at my account's address; about **what I follow** (default) or
  **everything my teams see**; Critical, Warning, or both; resolutions; quiet hours, in the account's time zone, which
  default to 22:00 until 07:00 and weekends.
- A person's messages are a **personal channel**: an email channel owned by the person, kept in `alerting.channel`
  with `owner_user_id`, per incident, with the waits and reminders of ADR 0064. It is not listed on the Notifications
  screen, which counts how many people have one. The address is read from the account when a message goes, so a
  changed email takes effect at once, and a person whose account is disabled or deleted is sent nothing.
- A person's channel has the person's own scope (ADR 0047): a person never hears of a block they cannot see, even if
  they follow it. Nobody else sees it: an alert's or incident's list of channels told leaves it out, except for its
  owner.

### How it is stored and decided

- `alerting.channel` gains `team_id` (null = everyone), `owner_user_id` (null = a shared channel), `areas`
  (`text[]`, null = all), `quiet_from` and `quiet_until` (`time`, both null = none), `quiet_time_zone`,
  `quiet_weekends`, and `only_followed` (a person's choice of what they follow). A channel is for a team or owned by a
  person, never both, and a person owns at most one. `alerting.follow` keeps
  `(user_id, block_kind, environment, block_name)`.
- The Alerting module asks Access through two new interfaces in Core: `ITeamAudiences`, the scope of a team (its
  `ReadScope` and whether it may view Alerts), and `IPeopleAudiences`, a person's email, display name, time zone,
  whether the account is on, and scope. Access answers from its access cache, so queueing a message reads no table of
  Access.
- Which channels an incident is for is decided in C# before the transaction that queues its messages, from the
  channels and audiences kept in memory for a minute, and passed to the queueing SQL as the list of channel IDs. A
  change to a channel, a team, or a follow clears the memory.
- A message is built for its channel's audience when it is sent, from the incident as it is then.

### API

- A channel takes and answers `audience` (`{ "team": null }` or `{ "team": "<team id>" }`), `areas` (names from the
  table above, or empty), and `quietHours` (`null`, or `{ "from": "22:00", "until": "07:00", "timeZone":
  "Europe/Berlin", "weekends": true }`).
- `GET` and `PUT /api/v1/account/notifications`: `{ "enabled", "about": "Following" | "Everything",
  "sendCritical", "sendWarning", "sendResolved", "quietHours" }`, for the signed-in person; its quiet hours' time
  zone is the account's.
- `GET /api/v1/account/follows`, and `PUT` and `DELETE /api/v1/account/follows/{kind}/{environment}/{name}`, for the
  signed-in person; a thing the person cannot see answers `404`.

## Alternatives considered

- **Routing rules by label, as Alertmanager has.** More powerful, but every installation would have to write a tree
  of rules. Teams already say who owns what; routing by them needs no new language.
- **A team's Editors manage its channels.** Useful in large installations, but a webhook URL is a secret and the
  Notifications screen is an Admin's. It can be added later without changing the model.
- **Push notifications to a phone app.** Veyra has none; email and webhooks to chat tools reach phones already.
- **Personal channels as their own table.** It would duplicate the outbox, waits, reminders, and threads of
  ADR 0064. A channel row owned by a person reuses all of it.

## Consequences

- A team hears only of its own things, and its messages name only them.
- A DBA channel can take databases only, and a person can follow the three services they own.
- Warnings wait for the morning; criticals do not.
- A person's scope bounds what they hear, as it bounds what they see.
- Queueing a message costs one check of each channel against the incident's alerts, in memory.
- Extends ADR 0064; supersedes ADR 0009's "every channel hears every alert of its levels".
