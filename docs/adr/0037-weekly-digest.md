# 0037. The weekly digest

Date: 2026-11-30
Status: Accepted

## Context

Not every problem raises an alert, and nobody opens a dashboard on a quiet week. Error trackers and application
monitors send a short weekly email so people notice slow trends: an alert that has been open for days, a job that
fails one run in five, logs that are filling their budget. VEY-101 asks Veyra for the same, for each environment, to
the email channels that opt in, with every line linking into Veyra and the week as the time range.

Veyra already sends alert notifications through an outbox (ADR 0009): a delivery row per message and channel, claimed
with `FOR UPDATE SKIP LOCKED`, retried after 30 s, 1, 2, 5, and 15 minutes. Those rows belong to an alert event: the
alert's timeline and each channel's 14 days of activity are read from them.

Veyra may run as more than one instance against one database, and may be down at the hour the digest is due.

## Decision

### What it holds

The first digest has three parts, each switched on or off on Settings:

- **Alerts**: per environment, the alerts raised in the week, how many of them reached warning, and the alerts
  resolved in it; the three alerts open longest, each with a link to it; a link to the Alerts screen on the week.
- **Job runs** (ADR 0027): each job that failed in the week, with its share of successful runs, most failures first,
  at most ten; the jobs whose every run succeeded are counted in one line; a link to the Jobs screen on the week.
- **Veyra itself**: the disk the logs use against their budget, and the log records, spans, and metric points received
  in the week (ADR 0023).

The subject says how the week went: "Weekly digest, 23 Nov to 30 Nov 2026: 3 alerts raised, 1 job failing", or "a
quiet week". The body is plain text, as alert emails are. Without Veyra's address (`PublicUrl`) it has no links and
says where to set it.

The Alerting module reads alerts from its own tables and the rest through `Veyra.Core` (`IJobRuns`,
`ILogStorageUsage`, `IIngestCounts`). A part whose source is not registered is left out.

### When it goes out

- **Day, hour, and time zone** are settings: Monday, 08:00, UTC by default. The week is the seven days before that
  time.
- A background round runs every minute. When the latest scheduled time has passed, no digest of that week is stored,
  and at least one email channel that is on receives it, the round builds the digest and queues it.
- A digest more than a day late is skipped. Veyra down over the hour sends it when it is back the same day; a new
  installation, or one back after days, does not send an old week.

### How it is sent

- An email channel has a **Weekly digest** switch, off by default. A webhook cannot receive it: chat tools take one
  short line, and a digest is a page.
- The digest is stored once per week in `alerting.digest`, with its subject and body, keyed by the week's end.
  Storing it and queueing one row per channel in `alerting.digest_delivery` is one statement. A second instance that
  builds the same week finds the key taken and queues nothing, so the digest goes out once.
- Digest deliveries are claimed, leased, retried, and given up on exactly as alert deliveries are, by the same round.
  They are rows of their own because alert deliveries belong to an alert event, and the alert timeline and channel
  activity read them as such.
- Digests are kept as long as alert history (`HistoryDays`, 90 days by default), then deleted with their deliveries.

### Preview

Settings, under Notifications and email, shows a preview: the digest of the last seven days as it would go out now, with the saved settings,
and the channels that receive it. `GET /api/v1/digest/preview`, Admins only. Nothing is sent or stored.

## Consequences

- People hear about slow trends without opening Veyra, and the digest costs one read of each part per week.
- A digest built while Veyra was down is skipped rather than late by days. An Admin who wants it sooner can read the
  preview.
- Because the words are stored, a retry sends what was built at the hour, not a newer count.
- Not yet in the digest, as VEY-101 lists them: new and regressed issues (ADR 0036) once issues are merged; the
  slowest routes with their change from the week before, which needs a per-route percentile read; disk growth,
  backup age, and top waits of hosts and database servers; late job runs; and links on each job's line. Each is a
  new part with its own switch.
- Channel activity on the Notifications screen counts alert messages only; digest deliveries show in the digest's
  rows and the log.
