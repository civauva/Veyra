# Samples

- [`Veyra.Sample.Api/`](Veyra.Sample.Api/Program.cs) — minimal .NET application instrumented only with the
  OpenTelemetry SDK, exporting its logs and its HTTP and runtime metrics to Veyra over OTLP. See `docs/integrations/dotnet.md`.
- [`Veyra.Sample.BlazorWasm/`](Veyra.Sample.BlazorWasm/Program.cs) — Blazor WebAssembly app that sends its errors,
  failed and slow API calls, and Web Vitals to Veyra's browser endpoint with the OpenTelemetry JavaScript web SDK.
  Build the SDK bundle with `npm ci && npm run build` in its `browser-sdk/` folder, and put the endpoint and a browser
  app's key in `wwwroot/appsettings.json`. See `docs/integrations/blazor-webassembly.md`.
- [`sqlserver-workload/`](sqlserver-workload/README.md) — keeps a SQL Server busy for a few minutes, with a blocking
  chain, a long query, and deadlocks, so Veyra's SQL Server screen has something to show.
- `telemetry-generator/` — planned: generates synthetic logs, metrics, and traces for local development and demos.
