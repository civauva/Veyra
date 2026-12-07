# 0061. Alert levels: Critical, Warning, and Advice

Date: 2026-12-06
Status: Accepted

## Context

Alerts have had two levels since ADR 0012: **Caution** (amber, "something needs attention, but users are not
affected yet") and **Warning** (red, "users are affected now"). Using them showed three problems:

- **Warning is the worst level.** In most tools a warning is the milder of two levels and critical the worse, so
  people read Veyra's red "Warning" as less than it is.
- **The levels mix how urgent with how bad.** Red holds both "an uptime check is down" and "the last full backup is
  50 hours old"; amber holds both "a disk is 90 % full" and "a route repeats one statement ten times". Nothing says
  what a level obliges anyone to do, so notifications cannot be routed by it (VEY-204).
- **Advice is scattered.** The N+1 rule raises a caution that is really a recommendation, while the tuning advisor
  (ADR 0044), the SQL Server findings (ADR 0020), and the N+1 findings (ADR 0039) are not alerts at all.

Other tools agree on a model. Google's SRE practice sorts what monitoring finds into pages (a person acts now),
tickets (acted on within days), and what nobody is told about. Prometheus rules label `critical`, `warning`, and
`info` by convention; Datadog, New Relic, Nagios, and Icinga have a warning and a critical threshold per check;
PagerDuty decides how to tell people by urgency; Redgate Monitor's PagerDuty link tells people about High and Medium
alerts and ignores Low ones. Scales with more levels, such as Zabbix's six, end up used as "page" and "don't page".

ADR 0058 already names the colours of an area's dot: red for critical, amber for warning, blue for advice.

## Decision

An alert has one of three **levels**, each defined by what someone must do:

| Level | Colour | Means | What Veyra does |
| --- | --- | --- | --- |
| **Critical** | red | Users are hurt or data is at risk now. Act now. | Counts against health and availability; notified (VEY-205 adds reminders and passing quiet hours) |
| **Warning** | amber | Needs care; nobody is harmed if it waits a day. | Counts against health; notified (VEY-206 holds it to working hours) |
| **Advice** | blue | A recommendation. | Never notified; does not count against health; shows on the thing's area and in the alert lists |

### The levels in code and storage

- `Veyra.Core.Alerts.AlertSeverity` is `Advice = 1`, `Warning = 2`, `Critical = 3`. Higher is worse, as before, so
  every comparison (`Max`, `greatest`, `severity DESC`) keeps its meaning.
- The API writes the names, `"Advice"`, `"Warning"`, and `"Critical"`, and accepts them in `severity=` filters.
- In every identifier and JSON field where the old levels appear, the old **Warning** becomes **Critical** and the
  old **Caution** becomes **Warning** (`cautions` → `warnings`, `warnings` → `criticals`, `sendCaution` →
  `sendWarning`, `sendWarning` → `sendCritical`). Things mirroring the levels follow: a block's health is `Ok`,
  `Warning`, `Critical`, or `Unknown`; topology, city, incident-context, and backup states are `ok`, `warning`,
  `critical`.

### Moving stored data over

- **Alerts, events, incidents.** An Alerting migration maps 2 → 3 and 1 → 2 in `alert.severity`,
  `alert.worst_severity`, `alert_event.severity`, and `incident.severity`, then applies the rules' new levels below to
  their alerts and events (the N+1 rule's become Advice). Incidents left with only Advice alerts are removed; the
  others take the worst level of their alerts. The checks allow 1 to 3.
- **Channels.** `send_warning` becomes `send_critical` and `send_caution` becomes `send_warning`. There is no flag for
  Advice: it is never sent.
- **Settings.** An Access migration renames the saved settings of the rules in `access.setting` the same way (old
  Warning names to Critical first, then old Caution names to Warning), and the rules whose levels move otherwise as
  below. Importing a settings file written before this version maps the old names. The history in
  `access.setting_change` keeps the names it was written with.
- **Left as written.** Weekly digests already stored keep their text. Alert-list cursors and banner dismissals saved
  in a browser before the change are ignored.

### Each rule's levels

A rule has up to three thresholds, one per level, and an alert climbs and eases through them as before (hysteresis
per threshold, ADR 0012). Admins change each threshold on the Settings screen. The defaults:

| Rule | Advice | Warning | Critical |
| --- | --- | --- | --- |
| `uptime-down` | | | down |
| `error-rate` | | 1 % | 5 % |
| `latency-p95` | | 1 s | 3 s |
| `disk-space`, `container-memory` | | 90 % | 95 % |
| `disk-filling` (days until full) | 14 | 3 | 1 |
| `certificate-expiry` (days left) | 30 | 14 | 3 |
| `container-restarts` | | 2 | 5 |
| `db-blocking` | | 1 | 5 |
| `db-connections` | | 80 % | 90 % |
| `db-wraparound` | | 50 % | 75 % |
| `db-backup-age` | | 26 h | 50 h |
| `db-long-query` | 5 min | 30 min | |
| `db-deadlocks` | | 1 | |
| `db-agent-job`, `job-failed`, `agent-loss`, `new-issue` | | yes | |
| `n-plus-one` | 10 calls | | |
| catalog rules (ADR 0028) | | their caution | their warning |

### Advice and incidents

An alert at Advice joins no incident. When it climbs to Warning or Critical it is grouped then, as an alert that
opens is (ADR 0026). An incident's level is the worst of its Warning and Critical alerts.

### Health and availability

A thing's health, the Overview's counts, the map, and the city count Warning and Critical alerts; Advice shows as a
blue dot on the area it is about and nowhere counts as unhealthy. Availability (ADR 0023) counts the time a service
had an open **Critical** alert, which is what "an open warning" meant before.

### The webhook document

The `alert.severity` field of the webhook document (ADR 0009) is `"warning"` or `"critical"`, and the document gains
`"version": 2`. Receivers that compared with `"warning"` to find the worst alerts must now compare with
`"critical"`.

## Alternatives considered

- **Rename only: Warning and Critical, two levels.** Fixes the names, but leaves advice as alerts that page people,
  or outside the alert lists entirely, and leaves no level for "better when done".
- **Add Critical above Caution and Warning.** Keeps every name, but every rule would need a third threshold to mean
  anything, and "Caution" still reads like "Warning" in everyday English.
- **More levels, as Zabbix's six or Azure's five.** Finer, but used inconsistently in practice, and routing still
  ends at "tell now", "tell later", "don't tell".
- **Keep severity and add a separate urgency, as PagerDuty does.** Flexible, but two settings per rule to explain
  where one level, defined by what it obliges, says enough for Veyra's users.
- **Advice as findings only, not alerts.** Keeps alerts for problems, but the rules that climb from advice to a
  problem (a disk filling, a certificate expiring, a query running long) would need two mechanisms.

## Consequences

- The levels can drive notifications: VEY-205 and VEY-206 route Critical and Warning differently and never send
  Advice.
- The API's level values, count fields, channel fields, setting names, and the webhook document change. Veyra is
  pre-alpha and the webhook document carries a version from now on, so receivers can tell the two apart.
- ADR 0012's two levels, ADR 0009's "warning, caution, or both", and ADR 0023's "an open warning" are superseded by
  this decision. Their other parts stand.
- Bringing the tuning advisor's advice, the SQL Server findings, and the N+1 findings into one Advice list on a
  thing's page is left to a later item; this decision gives them the level to share.
