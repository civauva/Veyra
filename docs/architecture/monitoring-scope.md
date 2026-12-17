# Monitoring scope

Status: agreed scope, not implemented. Milestones follow the roadmap in [`README.md`](../../README.md).

This page lists what Veyra monitors, how the data reaches it, and what a user sees. Everything arrives over OTLP,
either from the standard OpenTelemetry SDK inside an application or from the OpenTelemetry Collector running next
to a host, database, or cloud account. Veyra has no SDK and no agent of its own.

```mermaid
flowchart LR
  subgraph Apps[Applications]
    API[Web APIs<br/>.NET first, any OTel language]
    JOB[Jobs inside the APIs<br/>Hangfire, Quartz.NET, BackgroundService]
    WEB[Web apps<br/>Blazor WASM, React, Angular, Blazor Server]
  end
  subgraph Infra[Infrastructure]
    OS[Hosts<br/>Windows, Linux, macOS, Azure VMs]
    DB[(SQL Server, Azure SQL,<br/>PostgreSQL)]
    CT[Docker, later Kubernetes]
    PX[IIS, nginx, Caddy]
    EXT[Your URLs and<br/>external dependencies]
  end
  API -- OTel SDK --> V
  JOB -- OTel SDK --> V
  WEB -- OTel JS web SDK --> BI[Browser ingestion endpoint] --> V
  OS --> COL[OpenTelemetry Collector]
  DB --> COL
  CT --> COL
  PX --> COL
  V -- uptime checks --> EXT
  COL -- OTLP --> V[Veyra]
```

## Targets

### Web APIs

- **How.** The OpenTelemetry .NET SDK with the OTLP exporter. Logs come from `ILogger`, metrics and traces from the
  ASP.NET Core, HttpClient, SqlClient, Entity Framework Core, and runtime instrumentation.
- **What you see.** Logs first, then request rate, error rate, and latency, then traces across services.
- **Other languages.** OTLP is language neutral, so services in Node.js, Java, Python, Go, or any other language with
  an OpenTelemetry SDK work without changes in Veyra. .NET is tested and documented first. Guides for other
  languages are added when someone needs them.

### Jobs inside the APIs

- **How.** The same SDK. Supported first: Hangfire, Quartz.NET, and `BackgroundService`. Hangfire and Quartz.NET have
  OpenTelemetry instrumentation packages. `BackgroundService` needs a small documented pattern that starts one span
  per run. More libraries can follow.
- **The job name (ADR 0027).** A root span that carries `cicd.pipeline.name` or `job.name` is a run of that job; the
  list is the setting `Veyra:Storage:Jobs:NameAttributes`. Records and retries are read from `records.processed`,
  `records.total`, and `retry.count` (or the same with a `job.` prefix) when the root span carries them. How to
  instrument each library: [Jobs and pipelines](../integrations/jobs.md).
- **What you see.** Every run with its duration, outcome, steps, records, and retries, the success share, the usual
  duration, and failures, next to SQL Server Agent jobs on the same screens.
- **Open.** Missed runs of traced jobs need the expected schedule, which is not in the telemetry; that stays for a
  later decision. A late SQL Agent job is already known.

### SQL Server and PostgreSQL

- **How.** Veyra's agent runs the Collector's `sqlserver` and `postgresql` receivers, plus `sqlquery` for what the
  receivers do not cover. Azure SQL Database is read the same way, through its own views, with `sqlquery` only.
- **Supported versions.** Versions released in the last six years that the vendor still supports:
  - SQL Server 2019, 2022, and 2025, on premises and on VMs. SQL Server 2019 is slightly older than six years and
    is included because Microsoft supports it until 2030.
  - Azure SQL Database and Azure SQL Managed Instance.
  - PostgreSQL 14 and newer.
- **What you see on SQL Server.** All fourteen areas of ADR 0020, each in a Simple and an Advanced view: the server
  and instance, waits, live activity (every 30 seconds by default), queries and plans with Query Store, blocking and
  deadlocks, databases and storage, backups, integrity, indexes and statistics, SQL Server Agent, errors and events,
  availability, configuration and security, and capacity. The details are in
  [`docs/integrations/sqlserver.md`](../integrations/sqlserver.md).
- **What you see on PostgreSQL.** Connections against the maximum, database size and growth, transaction ID
  wraparound, dead rows and manual vacuums, blocked sessions, deadlocks, and the longest running query.
- **Not yet on SQL Server.** Errors below severity 20, such as failed logins (18456) and 825, are only in SQL
  Server's error log, which needs an agent on the server's own machine. Azure SQL Managed Instance and Azure SQL
  Database are tested against the configuration, not yet against live Azure instances.

### Operating systems

- **How.** The Collector on each host with `hostmetrics`. Windows adds `windowsperfcounters` and `windowseventlog`.
  Linux adds `journald` and `filelog`. macOS uses `hostmetrics` only. Azure VMs use the same Collector setup as any
  other Windows or Linux host.
- **What you see.**
  - CPU, memory, swap, disk space, disk throughput and latency, network throughput and errors, uptime, and reboots.
  - Processes: the top consumers of CPU and memory, runaway processes, crash and restart loops, and expected
    services or processes that are missing. Processes are added up per program in the Collector and programs under
    30 MiB are left out, to keep the volume down (ADR 0040).
  - Issues: errors and critical events from the Windows Event Log, failed systemd units, out-of-memory kills, disk
    errors, unexpected shutdowns, and clock skew, which Veyra detects by comparing record timestamps with arrival
    time.
- **Later.** A process that has never run on a host before can be flagged against that host's history. This is a
  hint for a person to look at, not malware detection.

### Web apps

- **Supported.** Blazor WebAssembly, React, Angular, and Blazor Server, each with a guide on top of
  [`browser-apps.md`](../integrations/browser-apps.md); Blazor WebAssembly also with a sample.
- **How.**
  - React, Angular, and Blazor WebAssembly load the OpenTelemetry JavaScript web SDK. .NET in the browser has no
    mature OpenTelemetry exporter, so a Blazor WebAssembly app loads the JavaScript SDK next to Blazor.
  - Blazor Server runs on the server, so it uses the .NET SDK, plus circuit metrics; its Web Vitals come from the
    browser.
- **What you see.** Core Web Vitals at the 75th percentile for the app and per page, JavaScript and Blazor errors, and
  failed and slow API calls, linked to the backend trace through the `traceparent` header.
- **Browser endpoint.** Browsers send to the address servers use, told apart by a send-only key per app and
  environment ([ADR 0087](../adr/0087-front-ends-one-address.md)), only from the app's own sites or, when allowed, local
  development, within limits per visitor and per app; Veyra removes personal data before storage
  ([ADR 0038](../adr/0038-browser-ingestion.md)). Browsers send metrics as deltas, or cumulative turned into deltas, which Veyra adds up into one series
  per page ([ADR 0042](../adr/0042-browser-metrics.md)).

### Further targets

- **Containers.** Docker through `docker_stats` and container logs. Kubernetes later.
- **Web servers and reverse proxies.** IIS, nginx, and Caddy, through their access logs and metrics.
- **Uptime and certificate checks.** Veyra itself checks your own URLs and external dependencies, such as a payment
  provider, ports, names, and hosts, and reads when each TLS certificate expires; the agent watches chosen Windows
  services (ADR 0049). See [Uptime checks](../guides/uptime-checks.md).
- **Release markers.** A change of `service.version` is recorded as a release, so a view can say "since release
  2.14.1".
- **Message queues.** RabbitMQ and Azure Service Bus, later.
- **Azure platform services.** App Service, Azure SQL, and storage accounts through `azuremonitor`, later.
- **Veyra itself.** Veyra reports its own ingestion queue, dropped records, storage size, and free disk, and the
  reference installation monitors the host it runs on.

## Out of scope

- Continuous profiling.
- Session replay.
- Security analytics and SIEM features.

## Where data is kept

All retention applies to Veyra's own storage. Monitored hosts keep nothing for Veyra. The Collector holds data on a
host only while Veyra is unreachable, in a bounded queue that each integration configuration documents.

- **Per signal.** Retention is configured per signal. Logs keep 14 days by default (`Veyra:Storage:LogRetentionDays`),
  metrics 30 days (`Veyra:Storage:MetricRetentionDays`, ADR 0010). The proposed default for traces is 7 days.
- **Job runs.** Runs of jobs, traced or from SQL Server Agent, keep 30 days (`Veyra:Storage:JobRunRetentionDays`,
  ADR 0027), so a month's success share outlives the traces they were read from.
- **Sign-in history.** Sign-in attempts and ended sessions, with addresses, keep 90 days
  (`Veyra:Access:SignInHistoryDays`, ADR 0011).
- **Series limit.** Metrics are also bounded by `Veyra:Storage:MaxMetricSeries` (50,000), so one attribute with
  too many values cannot fill the disk.
- **Partitions.** Old data is removed by dropping whole daily partitions, which is instant and frees disk at once.
- **Disk guard.** Veyra cannot see free space on the database host, so the guard is a size budget instead
  (`Veyra:Storage:MaxLogStorageGigabytes`). When log storage exceeds it, the oldest days are dropped first and a
  warning is logged; today is always kept. Raising an alert for it follows with the Alerting module.
- **Sizing.** Expected volume is not known yet. The defaults are validated against real numbers from the reference
  installation, and a sizing guide follows.
