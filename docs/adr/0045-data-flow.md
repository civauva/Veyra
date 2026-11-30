# 0045. Data flow

Date: 2026-11-30
Status: Accepted; its Data flow tab superseded by [0046](0046-overview-tiles.md)

## Context

The topology (ADR 0043) shows how the monitored system hangs together. The owner also asked to see how data flows
(VEY-125, part 3; mockup approved on the work item): from the senders into Veyra, through its queues into
PostgreSQL, and on to the screens, alerts, and notifications, so a person sees where telemetry is lost or delayed
and what Veyra itself is doing.

Veyra measured little of this. The ingest counts per minute (ADR 0023) count what was stored, by environment, not
who sent it; the queues knew their depth but told no one; a full queue answered `503` and counted nothing; the
background services only logged their failures.

## Decision

### Measured in memory, by the ingestion

- The Ingestion module keeps an **ingestion flow** in memory: per signal, records accepted and refused for a full
  queue, records stored, batches, and the time each write took; per sender, records accepted and requests refused;
  and requests refused for a wrong ingestion key. Counts are kept in slots of a second or a minute, so the last 10
  seconds, minute, and hour are summed without keeping events. Each call is a few additions under one short lock.
- Nothing is stored: the figures start at zero when Veyra starts, and the screen says since when. Storing them would
  add writes for every request to tell what the stored telemetry already tells over time.
- A **sender** is named by the resource that produced the records: the service when the resource names an
  OpenTelemetry SDK (`telemetry.sdk.name`), otherwise the Collector's host; the browser endpoint's records belong to
  a browser app. A Collector that sends with a Veyra agent's ingestion key is that agent. A service sending through a
  Collector therefore counts as the service. At most 1,000 senders are tracked, and one not seen for 10 minutes is
  forgotten.
- **Ingest lag** is estimated, not measured per record: what waits in the slowest queue at its writer's pace, plus
  the average time to write a batch. Stamping each record would cost memory on the hot path for a figure that only
  needs to say seconds or minutes.

### Veyra's own work

- The background services (alert evaluation, notification delivery, storage maintenance, issue tracking, the weekly
  digest, sign-in cleanup) report each run to an `IBackgroundWork` board in Core, which the Query module keeps in
  memory: when it ran, whether it did its work, and a few words. A run that failed, or one overdue by two intervals,
  is a caution. Notification delivery also reports the outbox's pending and retrying deliveries.
- Agent supervision is shown from the agents' states (ADR 0019): how many of the installed agents are connected.

### The read

- `GET /api/v1/data-flow` (Viewer) answers the figures, the senders by kind, the receiver, each queue with its state
  (a caution from 80 % full or a drop in the last hour, a warning from 95 % or a drop in the last minute), PostgreSQL
  and its stores with their sizes and retention, what reads the stored telemetry, and the background work.
- The database's and the traces' sizes come from PostgreSQL's catalog through `IStorageSizes`, kept for a minute,
  since summing a large database's files takes a moment and the screen asks every few seconds.
- A **Data flow** tab beside Topology on the Console Overview, in the Advanced view: Veyra's own plumbing is
  Advanced (AGENTS.md).

## Alternatives considered

- **OpenTelemetry metrics of Veyra itself, sent to itself.** Standard, but the figures would arrive through the very
  queues they describe, and a full queue would hide its own fullness.
- **Counting received records in the database.** Exact across restarts, but a write per request on the hot path.
- **A table of background runs.** Survives restarts, but the screen shows what is happening now, and the services
  already log their failures.

## Consequences

- After a restart the Data flow screen starts empty and fills within seconds; losses before the restart are not
  shown.
- With several Veyra instances each would show its own flow; Veyra runs as one container (ADR 0006).
- The ingestion pays a few additions per request; the senders' table is bounded.
