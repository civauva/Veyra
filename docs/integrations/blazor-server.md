# Blazor Server

A Blazor Server app runs its components on the server: its errors, its API calls, and its requests happen in .NET, and
the browser only shows the result over a SignalR connection, the circuit. So it is monitored like any .NET app, with
the OpenTelemetry .NET SDK and a server's ingestion key, plus Blazor's own circuit metrics. Only Web Vitals come from
the browser, and those are optional. No Veyra package is needed.

## 1. The server, as any .NET app

Set up the OpenTelemetry .NET SDK as [`dotnet.md`](dotnet.md) shows, with an ingestion key (`vyk_…`) and the endpoint
`/v1`. Its errors, unhandled component exceptions included, arrive as log records, and its outgoing calls as traces;
see [`traces.md`](traces.md).

In .NET 10 and later, Blazor publishes its own meters, whose names start with `Microsoft.AspNetCore.Components`:
circuits opened and active, and how long components take to render and to handle events. Add them next to the
others:

```csharp
builder.Services
    .AddOpenTelemetry()
    .ConfigureResource(resource => resource.AddService("shop-web"))
    .WithMetrics(metrics =>
    {
        metrics.AddMeter("Microsoft.AspNetCore.Hosting", "System.Runtime", "Microsoft.AspNetCore.Components*");
        metrics.AddOtlpExporter();
    });
```

They appear on Metrics under the service; search for `aspnetcore.components`.

## 2. Web Vitals from the browser, optional

How the page feels to the visitor, LCP, INP, CLS, and TTFB, can only be measured in the browser:

1. Add a front end on the **Front ends** page in Inventory with the **same service and environment** as the server,
   set under More options, such as `shop-web` in `production`, and the app's site. Its Web Vitals then appear on the same service screen as the
   server's requests and circuits.
2. Bundle [`otel.ts`](../../samples/Veyra.Sample.BlazorWasm/browser-sdk/otel.ts) as the Blazor WebAssembly sample
   does ([`blazor-webassembly.md`](blazor-webassembly.md#1-bundle-the-sdk)), load it in `App.razor` before
   `blazor.web.js`, and start it from the page with the endpoint and the browser app's key.
3. API calls and errors happen on the server, so the browser part only needs its Web Vitals: errors and traces from
   the browser are rare in Blazor Server, and the server already reports them.

Everything [`browser-apps.md`](browser-apps.md) says about keys, sites, limits, delta metrics, and personal data
applies to that browser part.

## Check it

- The server: Logs, Traces, and Metrics show `shop-web` as for any .NET app; see [`dotnet.md`](dotnet.md).
- The browser part: follow **Check it** in [`browser-apps.md`](browser-apps.md#check-it).
