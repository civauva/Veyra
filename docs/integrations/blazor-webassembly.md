# Blazor WebAssembly

A Blazor WebAssembly app sends its errors, its failed and slow API calls, and its Web Vitals to Veyra from the
visitor's browser. It uses the standard OpenTelemetry JavaScript web SDK, loaded next to Blazor, because .NET in the
browser has no mature OpenTelemetry exporter. No Veyra package is needed. The sample in
[`samples/Veyra.Sample.BlazorWasm`](../../samples/Veyra.Sample.BlazorWasm/Program.cs) does exactly this.

Browsers send to an endpoint of their own, `/browser/v1`, with a key that can only send (ADR 0038). Everything in a
page is public, so Veyra accepts that key only from the app's own sites, within its limits, writes what arrives as the
app's own service and environment, and removes personal data before storing it.

## 1. Add the app on Veyra

On **Settings → Browser apps**, an Admin adds the app:

- **Name**, such as `Shop web app`.
- **Service** and **environment**, such as `shop-web` and `production`. Veyra writes everything the app sends as this
  service and environment, whatever the page says, so a copied key cannot write into another service. Give the app a
  service of its own next to its API, such as `shop-web` next to `shop-api`.
- **Sites**: the origins the app runs on, such as `https://shop.example.com`, one per line. A page on any other site
  cannot send with the key from a browser.
- **Limits**: records a minute per visitor (600 by default) and for the whole app (20,000 by default).

Veyra shows the **send key**, `vbk_…`, once. It belongs in the app's configuration, such as `wwwroot/appsettings.json`;
it can only send, only from the app's sites. **New key** replaces it, and the old key stops at once.

## 2. Bundle the OpenTelemetry web SDK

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
nothing but the download.

The SDK is set up in `otel.ts` with the packages of the OpenTelemetry JavaScript SDK 3.x:

```ts
const headers = { Authorization: `Bearer ${options.key}` };

context.setGlobalContextManager(new StackContextManager());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());

trace.setGlobalTracerProvider(
  new TracerProvider({
    resource,
    spanProcessors: [
      new ProblemSpanProcessor(
        new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: `${options.endpoint}/traces`, headers }) }),
        options.slowMilliseconds,
      ),
    ],
  }),
);

logs.setGlobalLoggerProvider(
  new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({ exporter: new OTLPLogExporter({ url: `${options.endpoint}/logs`, headers }) }),
    ],
  }),
);

metrics.setGlobalMeterProvider(
  new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: `${options.endpoint}/metrics`, headers }),
        exportIntervalMillis: 60_000,
      }),
    ],
  }),
);
```

`options.endpoint` is `https://<your Veyra>/browser/v1`.

## 3. Send what helps, and little else

- **API calls.** Blazor's `HttpClient` runs on the browser's `fetch`, so the fetch instrumentation sees every call. A
  call to the app's own origin carries `traceparent`, and the API's trace becomes a child of the browser's span: one
  trace across `shop-web` and `shop-api`. For an API on another host, list only that host in
  `propagateTraceHeaderCorsUrls`; `traceparent` never goes anywhere else.
- **Only problems.** The sample's `ProblemSpanProcessor` passes on only failed calls (no answer, or 500 and above) and
  slow ones (two seconds by default). Successful calls never leave the browser. The instrumentation does not mark a
  call that got no answer as failed, so the sample marks it in `applyCustomAttributesOnSpan`.
- **Errors.** A small logger provider hands Blazor's warnings and errors to the SDK as log records with
  `exception.type`, `exception.message`, and `exception.stacktrace`. Blazor logs unhandled exceptions as critical
  errors, so they arrive the same way. JavaScript's own errors come from `window` `error` and `unhandledrejection`.
  .NET stack traces from Blazor are readable as they are.
- **Web Vitals.** The `web-vitals` package records LCP, INP, and TTFB in milliseconds and CLS as a score, as
  histograms `web_vitals.*` with the page. Send the page's route template as `url.template` when the app knows it,
  such as `/vehicles/{id}`, so pages group without their IDs.

The logger provider, from the sample's
[`Telemetry/`](../../samples/Veyra.Sample.BlazorWasm/Telemetry/BrowserTelemetryLogger.cs) folder:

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

Start the SDK before `RunAsync`, so the first API call already carries `traceparent`.

## What Veyra does with it

- **Personal data is removed before storing**, whatever the app sent: query strings and fragments of URLs; e-mail
  addresses, JSON Web Tokens, `Bearer` tokens, and the values of `password`, `token`, `secret`, and `key`; `enduser.*`,
  `user.*`, and client addresses; the user agent is shortened to the browser and its major version. The resource keeps
  only the app's service, environment, version, and browser.
- **Over a limit**, a request is refused with `429` and `Retry-After` for the rest of the minute, and nothing of it is
  stored. Settings → Browser apps shows, per app, what was taken and refused by site or by limit over the last hour.
- **The app is a service.** Its errors are on Logs and Issues, its failed calls on Traces, linked to the API's trace,
  and its Web Vitals on Metrics, all under the app's service and environment.

## Check it

1. Open the app and make an error; the sample has buttons for an error log, an exception, and a failed call.
2. In the browser's network panel, `POST …/browser/v1/logs` answers `200`, after one `OPTIONS` that answers `204`.
3. On Veyra, Logs shows the error under the app's service, and Settings → Browser apps counts it under the last hour.

| Answer | Meaning |
| --- | --- |
| `401` | The key is wrong, replaced, or a server's `vyk_` key. Copy the app's `vbk_` key again. |
| `403` | The page's site is not one of the app's sites. Add it, as scheme and host, on Settings → Browser apps. |
| `413` | A request was larger than 256 KB. Export more often, or send less in each record. |
| `429` | The visitor or the app sent more in a minute than its limits. Raise them, or look for a page that loops. |
