# 0040. Programs on a host

Date: 2026-11-30
Status: Accepted

## Context

A host's page shows CPU, memory, disks, and network, but not which program uses them: when a machine runs short of
memory, someone opens Resource Monitor on it. ADR 0018 planned "the top processes" for the host screen and the
monitoring scope says per-process data must be limited to keep the volume down, but nothing decided how.

The Collector's `hostmetrics` receiver has a `process` scraper. Each process is a resource with its ID, parent ID,
command line, owner, and executable. Veyra keys a series on all resource attributes (ADR 0010), so the process ID or
command line would make a new series for every process start, and a browser alone runs thirty processes. The series
limit (50,000 for the installation) would then be spent on short-lived processes, and the `process.*` metric names
are the ones a service's own SDK sends for itself, which the overview reads, at most 2,000 series a read.

## Decision

Veyra's Collector templates for Windows and Linux (and so every agent that watches its host, ADR 0019) read the
processes once a minute and **add them up per program** before they leave the machine:

- **A program is its executable name** (`process.executable.name`). The process ID, parent ID, path, command, command
  line, and owner are switched off in the scraper, so the processes of one program share one resource.
- **Added up in the Collector.** `groupbyattrs` puts the processes of one program together; `transform` gives the
  points of one read one time and no start, then adds them up with `aggregate_on_attributes`: memory in bytes, CPU
  time in seconds over every state, and a count of the processes.
- **Their own names.** The sums are sent as `program.memory.usage`, `program.cpu.time`, and `program.count`, under the
  host's `host.name` and no `service.name`. A program is not a process, and its series never mix with a service's
  `process.*` series or count against their reads.
- **Bounded at the source.** A program using less than 30 MiB is dropped in the Collector, which keeps a host to a few
  dozen programs: about 80 on a busy desktop, three series each. The Collector cannot rank programs across a read, so
  the busiest are picked when read.
- **Picked when read.** `GET /api/v1/metrics/hosts/{host}` answers `programs`: the 20 using most memory now, each with
  its memory, peak, growth over the range, share of the host's CPUs over the last five minutes, process count, and
  its memory and CPU lines; the rest are counted and their memory added up. Programs are read with their own series
  query, bounded to 3,000 series a host.
- **Shown on the host's page.** The Simple view lists the five biggest; the Advanced view lists all twenty, charts the
  biggest five, and opens a program's own memory and CPU over the range. `#host-programs` links to it.
- **Watching a SQL Server's machine.** A SQL Server's page offers Admins to watch its machine in one click when an
  installed agent reads it from that machine and does not watch it yet: the server's address is local or names the
  agent's host. The click turns on the agent's host reads, as Watch this host does on Settings. The built-in agent
  runs in a container and cannot watch a host.

## Alternatives considered

- **Keep each process.** Exact, but a series per process start; a desktop would use thousands of series a day.
- **Rank in Veyra at ingestion.** Ingestion would need per-host state across batches; the Collector's threshold and
  a ranking when read keep ingestion stateless.
- **Keep the `process.*` names.** Standard, but the overview and the service screen read those names for services,
  and the host's programs would crowd them out of the 2,000-series reads.
- **The `processes` scraper only.** It counts processes by state, which says nothing about which program uses memory.

## Consequences

- A host's page says which program uses the memory and which grew, without anyone on the machine.
- A program whose processes end shows a fall in its CPU time, which the rate reads as a restart; a program that
  starts often costs no new series, as its name stays the same.
- A program under 30 MiB never shows, even when it uses CPU; a tight loop in a small program shows only in the host's
  CPU line.
- A Collector configured by hand, without Veyra's templates, sends no programs, and the panel is left out.
