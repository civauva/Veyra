# Integrations

Veyra receives telemetry over OTLP only. Collection from hosts, containers, cloud platforms, and databases is done by the
OpenTelemetry Collector using its existing receivers. Each page here documents one target and pairs with a tested collector
configuration in `/integrations/<target>/`.

| Target | Collector receiver(s) | Page |
| --- | --- | --- |
| Azure | `azuremonitor`, `azureeventhub` | `azure.md` |
| Linux hosts | `hostmetrics`; later `filelog`, `journald` | [`linux.md`](linux.md) |
| Windows hosts and IIS | `hostmetrics`, `windowseventlog`, `iis`, `filelog` | [`windows.md`](windows.md) |
| Docker containers | `docker_stats`, `filelog` | [`docker.md`](docker.md) |
| PostgreSQL | `postgresql`, `sqlquery` | [`postgres.md`](postgres.md) |
| SQL Server | `sqlserver`, `sqlquery` | [`sqlserver.md`](sqlserver.md) |
| Veyra agents | the Collector and its OpAMP supervisor, configured by Veyra | [`agents.md`](agents.md) |
| .NET applications | OpenTelemetry .NET SDK, OTLP exporter | [`dotnet.md`](dotnet.md) |
| Serilog and .NET logging | `Serilog.Sinks.OpenTelemetry`, or MEL with templates; from Seq | [`serilog.md`](serilog.md) |
| Browser apps | OpenTelemetry JavaScript web SDK, Veyra's browser endpoint (ADR 0038, ADR 0042) | [`browser-apps.md`](browser-apps.md) |
| Blazor WebAssembly | The browser SDK next to Blazor, with a sample | [`blazor-webassembly.md`](blazor-webassembly.md) |
| React | The browser SDK, React 19's root error hooks, React Router | [`react.md`](react.md) |
| Angular | The browser SDK, `ErrorHandler`, `HttpClient` with `fetch` | [`angular.md`](angular.md) |
| Blazor Server | OpenTelemetry .NET SDK and Blazor's circuit metrics; Web Vitals from the browser | [`blazor-server.md`](blazor-server.md) |
| Traces and sampling | OTLP exporter, `tail_sampling` processor | [`traces.md`](traces.md) |
| Jobs and pipelines | Root spans with a job name, from the OpenTelemetry SDKs | [`jobs.md`](jobs.md) |
