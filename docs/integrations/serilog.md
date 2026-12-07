# Serilog and .NET logging

This page shows a .NET application sending its logs to Veyra with message templates, so Veyra lists them by event
type as Seq does ([ADR 0060](../adr/0060-log-queries-to-replace-seq.md), section 6). It covers Serilog and plain
`Microsoft.Extensions.Logging` (MEL), and what a Seq user finds where in Veyra.

Both send over OTLP with an ingestion key. There is no Veyra-specific package.

## 1. An ingestion key

Create an ingestion key on Veyra's **Keys** page (or `POST /api/v1/ingestion-keys`, Admin), limited to the
application's environment if you like. The secret, `vyk_…`, is shown once. Keep it in the application's secret store
or an environment variable, never in `appsettings.json`.

## 2. Serilog

Add the OpenTelemetry sink:

```bash
dotnet add package Serilog.Sinks.OpenTelemetry
```

Write to Veyra over OTLP/HTTP:

```csharp
using Serilog;
using Serilog.Sinks.OpenTelemetry;

Log.Logger = new LoggerConfiguration()
    .Enrich.FromLogContext()
    .WriteTo.OpenTelemetry(options =>
    {
        options.Endpoint = "https://veyra.example.com/v1/logs";
        options.Protocol = OtlpProtocol.HttpProtobuf;
        options.Headers = new Dictionary<string, string>
        {
            ["Authorization"] = $"Bearer {Environment.GetEnvironmentVariable("VEYRA_INGESTION_KEY")}",
        };
        options.ResourceAttributes = new Dictionary<string, object>
        {
            ["service.name"] = "orders-api",
            ["deployment.environment.name"] = "production",
        };
    })
    .CreateLogger();
```

- **The template.** The sink sends each event's template as `message_template.text` unless `IncludedData` leaves
  `MessageTemplateTextAttribute` out. Keep it: it is what Veyra hashes into the event type.
- **Properties.** Each property becomes an attribute of the line, so `Tenant:acme` and `Elapsed>2000` find it.
- **Traces.** Inside a request the sink sends the trace and span IDs, so a line opens its request.
- **gRPC.** `options.Endpoint = "https://veyra.example.com"` with `OtlpProtocol.Grpc` also works, through Caddy.

## 3. Microsoft.Extensions.Logging

Without Serilog, the OpenTelemetry .NET SDK sends MEL's lines. Set it up as [`dotnet.md`](dotnet.md) shows, and
keep the template and the formatted message:

```csharp
builder.Logging.AddOpenTelemetry(logging =>
{
    logging.IncludeFormattedMessage = true;
    logging.IncludeScopes = true;
    logging.ParseStateValues = true;
});
```

- **The template.** MEL passes its template as the `{OriginalFormat}` attribute. Veyra takes it off the line's
  attributes and keeps it as the event type.
- **The message.** `IncludeFormattedMessage` sends the message with its values filled in as the body. Without it the
  body is the template, and words search the template instead of what happened.
- **Scopes.** `IncludeScopes` sends the values of `BeginScope`, such as a tenant, as attributes.

## 4. Batching

Both clients send in batches from memory. A batch is one request; Veyra takes up to 16 MB per request.

| Client | Setting | Suggested | Why |
| --- | --- | --- | --- |
| Serilog sink | `options.BatchingOptions.BatchSizeLimit` | 1,000 | Fewer, larger requests |
| Serilog sink | `options.BatchingOptions.BufferingTimeLimit` | 2 seconds | Lines show in Live within seconds |
| Serilog sink | `options.BatchingOptions.QueueLimit` | 100,000 | Bounds memory while Veyra is unreachable |
| OpenTelemetry SDK | `OTEL_BLRP_MAX_EXPORT_BATCH_SIZE` | 512 (default) | The SDK's default is fine |
| OpenTelemetry SDK | `OTEL_BLRP_SCHEDULE_DELAY` | 1000 (ms) | Lines show sooner than the 5-second default |
| OpenTelemetry SDK | `OTEL_BLRP_MAX_QUEUE_SIZE` | 8,192 | Bounds memory while Veyra is unreachable |

When the queue is full, the clients drop the newest lines; Veyra never sees them. When Veyra's own queue is full it
answers that it is busy, and the clients retry ([ingestion](../architecture/ingestion.md)).

## 5. From Seq to Veyra

| In Seq | In Veyra |
| --- | --- |
| A Seq API key | An ingestion key, `vyk_…`, on the **Keys** page |
| `Serilog.Sinks.Seq` | `Serilog.Sinks.OpenTelemetry`, as above |
| The events stream | Explore's **Logs** tab |
| `@Level = 'Error'` | `level:error`, or `level>=error` |
| `Application = 'orders'` | `service:orders` (the resource's `service.name`) |
| `Tenant = 'acme'` | `Tenant:acme` |
| `Elapsed > 2000` | `Elapsed>2000` |
| `Has(Tenant)` | `has:Tenant` |
| `@Exception like '%Timeout%'` | `stack:Timeout` |
| `@MessageTemplate`, event types | **Event types** in Advanced, and `type:` with its 16 digits |
| `@EventType = 0x5F1C2A9B` | `type:5f1c2a9be03d4471` (Veyra's types are 64-bit; they differ from Seq's) |
| `select count(*) group by Tenant` | `| count by Tenant` |
| Signals and saved searches | **Views** |
| Alerts on a query | **Alert on this** in Explore; the rules under **Your rules** on the Alerts screen |
| Retention policies | Keep and drop rules on **Settings → Logs** |

Event types start when Veyra first stores a line with a template: lines stored before do not have one, and the list
says since when it keeps types.

## What arrives

Each line is a record with its message, level, service, properties as attributes, and its template's event type.
Explore's Logs tab, in Advanced, lists the event types over the range, newest first or most lines first, with each
one's trend and the ones first seen in the range marked **New**. A line opened in Advanced shows its template with its
values marked, and **Lines of this type** finds the others ([Explore](../guides/explore.md)).
