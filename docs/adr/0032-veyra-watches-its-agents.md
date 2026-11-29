# 0032. Veyra watches its agents, so people do not have to

Date: 2026-11-27
Status: Accepted

## Context

The Veyra agent is the upstream OpenTelemetry Collector, managed over OpAMP (ADR 0019). It sends its own log to Veyra,
which reads it for the reasons a server cannot be read, such as a refused login.

The agent logged at Info, so Logs filled with its routine lines. One example is "Memory usage after GC.", with an
attribute `cur_mem_mib` = 58. A person who opened such a line asked what to do with it, and then the real question:
what is a monitoring tool for, if its people have to monitor the monitor? The line needed nothing from them, and its
raw keys, such as `code.function.name`, meant nothing either.

The maintainer asked for four things (VEY-94):

- the agent ships less;
- its lines leave the everyday view;
- Veyra alerts when the agent is in real trouble;
- attributes read in plain words.

## Decision

### 1. The agent ships only its warnings and errors

Every configuration Veyra writes for an agent sets `service.telemetry.logs.level: warn`, the idle one included. The
Collector then writes no Info lines at all.

- **Nothing is lost.** What Veyra reads in the agent's log is Error lines, the reader errors of ADR 0019, and the
  warnings of section 3.
- **Every agent changes.** A new configuration has a new hash, so each agent gets it on its next contact.

### 2. The agent's lines are Veyra's plumbing

- **The name.** `Veyra.Core.Telemetry.AgentTelemetry.Service` holds the service name the Collector gives its own
  log, `otelcol-contrib`.
- **The filter.** The logs endpoints take `simple=true`: the search, the counts, the export, and the live stream.
  With it, the server leaves out the agent's lines. The filter is `LogQuery.ExcludedServices`, a condition
  `service_name <> ALL(...)`. The counts drop those rows before they are summed.
- **The screens.** Logs sends `simple=true` in the Simple view, and Advanced shows everything. A search that names
  the agent's service still finds its lines in Simple.
- **Error rates.** The agent is left out of the error-rate rule. With only warnings and errors shipped, its ratio
  would always look alarming, so section 3 watches it instead.

### 3. A built-in rule: an agent losing telemetry

The rule is `agent-loss`, on hosts, set by `Veyra:Alerting:AgentLoss:Enabled`, which is on by default.

- **What it reads.** Every run, it reads the last 10 minutes of the agents' own warnings, one search for each phrase
  that means telemetry was lost:
  - "Refusing data." and "above hard limit": the memory limiter turned data away.
  - "Dropping data." and "Rejecting data.": an exporter gave up sending.
- **What it does.** A host whose agent wrote any of them gets a warning. Its value is the number of such lines, and
  the alert closes once 10 minutes pass without one.
- **What it leaves alone.** A retry ("Will retry the request after interval") or a cleanup ("Memory usage after
  GC.") loses nothing, so neither counts.
- **The alert.** Its details list the warnings the agent wrote on that host, titled "What the agent wrote". Its
  guidance says what each cause means and how to fix it.
- **Why phrases.** The phrases are the Collector's own messages at the pinned version, 0.140. A test fixes each one,
  so a Collector update that changes them fails the build.

### 4. Attributes in plain words

The event panels of both looks name each attribute in plain words:

- a well-known OpenTelemetry or Collector key gets a name of its own, such as `code.function.name` → Function or
  `cur_mem_mib` → Memory in use (MiB);
- any other key is spelled out word by word, such as `queue_wait_ms` → Queue wait (ms).

The key stays on hover, under the name in the Advanced view, and in the JSON. It is what queries use.

## Alternatives considered

- **Stop the agent sending its own logs.** Veyra would lose the reader errors that say why a server cannot be read
  (ADR 0019).
- **Hide the agent's lines in the browser.** That breaks the rule that the server filters rows, and counts and
  exports would disagree with the list.
- **Watch the agent's own metrics,** such as refused spans and the queue size. It needs `reports_own_metrics` and a
  second pipeline into Veyra. The log lines already say when data is lost, so this can come later.
- **Raise the agent's memory limit for everyone.** It hides the cause instead of telling it. The alert's guidance
  says what to do on the host that needs it.

## Consequences

- People do not read the agent's log. Veyra tells them when the agent loses telemetry, on the host it runs on, with
  what to do.
- Logs in the Simple view shows only what the monitored systems wrote.
- The rule depends on the Collector's wording. The tests fix the phrases, and a Collector update has to check them.
- The agent's Info lines are no longer anywhere, not even in Advanced. Someone debugging an agent reads its log on
  the host, or lowers the level there.
