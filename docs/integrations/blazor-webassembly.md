# Blazor WebAssembly

A Blazor WebAssembly app sends its errors, its failed and slow API calls, and its Web Vitals from the visitor's
browser. .NET in the browser has no mature OpenTelemetry exporter, so the app loads the OpenTelemetry JavaScript web
SDK next to Blazor and hands its errors to it. No Veyra package is needed. The sample in
[`samples/Veyra.Sample.BlazorWasm`](../../samples/Veyra.Sample.BlazorWasm/Program.cs) does exactly this.

Start with [`browser-apps.md`](browser-apps.md): add the app on Settings → Browser apps for its key, and set up the SDK
as it shows. This page adds what is Blazor's own.

## 1. Bundle the SDK

The app loads the SDK as one prebuilt file. The sample builds it with esbuild from
[`browser-sdk/otel.ts`](../../samples/Veyra.Sample.BlazorWasm/browser-sdk/otel.ts):

```bash
cd browser-sdk
npm ci
npm run build        # type-checks otel.ts, then writes wwwroot/js/otel.js
```

and loads it before Blazor in `wwwroot/index.html`:

```html
<script src="js/otel.js"></script>
<script src="_framework/blazor.webassembly.js"></script>
```

The file sends nothing until the app starts it with an endpoint and a key, so an app without them configured costs
nothing but the download. The sample reads both from `wwwroot/appsettings.json`:

```json
{ "Telemetry": { "Endpoint": "https://veyra.example.com/browser/v1", "Key": "vbk_..." } }
```

## 2. Start it, and hand Blazor's errors to it

Blazor's `HttpClient` runs on the browser's `fetch`, so the fetch instrumentation sees every API call. Blazor logs
unhandled exceptions as critical errors through `ILogger`, so one logger provider forwards them and every other warning
and error, with `exception.type`, `exception.message`, and `exception.stacktrace`. .NET stack traces from Blazor are
readable as they are.

```csharp
// Program.cs
var errors = new BrowserTelemetryLoggerProvider();
builder.Logging.AddProvider(errors);

var host = builder.Build();
var js = host.Services.GetRequiredService<IJSRuntime>();
await js.InvokeVoidAsync("veyraTelemetry.start", new { endpoint, key, version, slowMilliseconds = 2000 });
errors.Attach((IJSInProcessRuntime)js);

await host.RunAsync();
```

The provider and its logger are in the sample's
[`Telemetry/`](../../samples/Veyra.Sample.BlazorWasm/Telemetry/BrowserTelemetryLogger.cs) folder. Start the SDK before
`RunAsync`, so the first API call already carries `traceparent`.

## 3. Name the page

So Web Vitals group by page without the IDs in its path, the sample's
[`PageRoute`](../../samples/Veyra.Sample.BlazorWasm/Telemetry/PageRoute.cs) component tells the SDK the route template
of every page Blazor shows, such as `/vehicles/{id}`, which the SDK sends as `url.template`:

```razor
<Found Context="routeData">
    <RouteView RouteData="routeData" />
    <PageRoute PageType="routeData.PageType" />
</Found>
```

## Check it

The sample has buttons for an error log, an exception, and an API call that fails. Run it with Veyra's endpoint and a
browser app's key in `wwwroot/appsettings.json`, press each, and follow **Check it** in
[`browser-apps.md`](browser-apps.md#check-it).
