# 0077. Agents report what they cost on their machine

Date: 2026-12-10
Status: Accepted; amends [0032](0032-veyra-watches-its-agents.md)

## Context

A Veyra agent is the upstream OpenTelemetry Collector run by its OpAMP supervisor (ADR 0019). It sends its own
warnings and errors to Veyra (ADR 0032), but not what it costs: an agent was seen at about 10% CPU on a 2-vCPU server,
and nobody could say whether that was the agent or the machine, because per-process CPU is not collected (VEY-135).

The Collector measures itself. Among its own metrics are `otelcol_process_cpu_seconds`, its CPU time since it
started, and `otelcol_process_memory_rss`, its resident memory. By default it serves them, with dozens of pipeline
metrics, on a local Prometheus port that nothing reads.

Stored as ordinary metrics, they would be series of the service `otelcol-contrib`: the agent would appear as a
service on every list, the map, and search, which is Veyra's plumbing shown as if it were the user's system.

## Decision

- **The agent sends its CPU and memory, and nothing else of its own metrics.** The configuration Veyra sends every
  agent sets the Collector's own `metrics` telemetry: a reader that exports over OTLP to Veyra's `/v1/metrics` once a
  minute with the agent's own key, under the path Veyra is served at, and views that keep the two process metrics and
  drop every other. Views need the `detailed` level. The local Prometheus port is no longer opened. Its own telemetry
  carries the resource attribute `veyra.agent: "true"`, quoted, since the Collector refuses a boolean there.
- **Ingestion hands them to the Agents module instead of storing them.** A point of either name under the service
  `otelcol-contrib`, marked `veyra.agent`, goes with the key that sent it to Core's `IAgentUsage`, which the Agents
  module implements. Another Collector sending its own figures is not marked, and they are stored as usual. Nothing
  new is written to the database, and Data flow does not count these points as a sender's stored points.
- **Kept in memory, by key.** The CPU used is the growth of CPU time between two points, in cores; a fall means the
  Collector restarted. So does a new start time on the point: the supervisor restarts the Collector on every new
  configuration, and a young Collector's CPU time may not fall. Figures older than five minutes are not shown. After Veyra
  restarts, they are back within two minutes.
- **On the agent's card.** `GET /api/v1/agents` gives `cpuCores` and `memoryBytes`; the card says, for example, "Uses
  10% of one CPU core and 120 MB of memory". CPU is a share of one core, as a process's own counter on the machine
  counts it.

## Consequences

- An agent's cost is visible without signing in to its machine, for the built-in agent and every other.
- There is no history: the card shows the last minute. A chart over days would need the points stored, as a block of
  Veyra's own; that is left until someone needs it.
- The `detailed` level asks the Collector to measure a little more internally; the views drop it before export, and
  the measurement is what the card now shows, so the cost of measuring is in the figure.
- An agent configured before this release sends its figures once it next polls Veyra, which sends the new
  configuration; nothing on the machine needs to change.

## Alternatives considered

- **Store the points as metrics of the agent's service.** Rejected: the agent would show as a service everywhere,
  and every list would have to leave it out.
- **Read the process from the host metrics receiver.** Rejected: only agents that watch their host read it, and the
  agent would have to read every process to find its own (ADR 0040).
