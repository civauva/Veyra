# 0076. Agents are updated by a line on their machine

Date: 2026-12-10
Status: Accepted; amends [0019](0019-veyra-agent.md)

## Context

An agent in another network is the upstream OpenTelemetry Collector run by its OpAMP supervisor (ADR 0019). Veyra
configures it from Settings, but its programs stay at the version they were installed with, while a Veyra release can
raise the version it installs and tests. Since 0.6.0 the agent's card says **Outdated** with both versions. Updating
one meant **New code** and the install line again, which also changed its key (VEY-127).

OpAMP can offer an agent a package, and the supervisor could then fetch, check, and apply a new Collector. The
supervisor refuses that capability as "not yet fully implemented", both at the version Veyra pins (0.140.0) and at the
latest release (0.167.0). An update started from Veyra's screen would therefore need a program of Veyra's own on the
machine, running as an administrator and acting on Veyra's word.

## Decision

- **An update line, run on the machine.** The installers gain an update mode: `Update-VeyraAgent` on Windows and
  `--update` on Linux. It needs no code and keeps the start-up file, so the agent's key, settings, and database
  servers stay.
- **Checked before anything changes.** The programs are downloaded from OpenTelemetry's releases and checked against
  the SHA-256 values in Veyra's code, as the installer does; a failed download leaves the running agent as it was.
- **Back to the previous version when the new one does not run.** The new Collector is unpacked and run with
  `--version` before the service stops. The programs that ran are kept as `*.previous`. If placing the new ones fails,
  or the service or its Collector does not keep running for 20 seconds, they come back, the service starts again, and
  the line says so. The Collector is looked for itself, since the supervisor stays up while it restarts one that fails.
- **Veyra says which agents to update.** The card of an outdated agent gives the line for its machine's system, and
  how to run it on an Azure VM through Run command. A built-in rule, `agent-outdated`, gives advice on the host of an
  agent a release or more behind; advice is never sent (ADR 0061), and it closes once the agent is updated.
- **A release is its first two numbers.** OpenTelemetry's 0.140.0 release ships a Collector that reports 0.140.1, so
  versions compare by release, not by patch.

## Alternatives considered

- **An update helper on the machine**, a scheduled task or timer that asks Veyra whether to update and does so.
  Rejected for now: it is a new program of Veyra's own, running as an administrator on Veyra's word, which the install
  line trusts only while a person runs it.
- **Wait for the supervisor to accept packages over OpAMP.** Kept as the later step: once it does, an update can be
  started from the card without anything of Veyra's own on the machine. Until then the marks and the line serve.

## Consequences

- A person with administrator rights still runs the line on each machine, but only when a Veyra release raises the
  pinned version, and an Azure VM needs no remote session for it.
- The advice is kept per host, without an environment: an agent reads servers of any environment, and two agents
  that report one machine give one advice, for the one furthest behind.
- The start-up file written at install stays as it was. A release that needs a different start-up file says so in its
  notes, and its agents are installed again with a new code.
