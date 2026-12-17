# Browser apps

A web app that runs in the visitor's browser sends its errors, its failed and slow API calls, and its Core Web Vitals
to Veyra with the standard OpenTelemetry JavaScript web SDK. No Veyra package is needed. This page is what every
browser app shares; each framework has a page of its own on top of it:

| App | Page |
| --- | --- |
| Blazor WebAssembly | [`blazor-webassembly.md`](blazor-webassembly.md), with a sample |
| React | [`react.md`](react.md) |
| Angular | [`angular.md`](angular.md) |
| Blazor Server | [`blazor-server.md`](blazor-server.md): it runs on the server, so mostly the .NET SDK |

Browsers send to the same address as servers, `https://<your Veyra>`, with a key that can only send (ADR 0038,
ADR 0087). Veyra tells a browser by its `vbk_` key. Everything in a page is public, so Veyra accepts that key only
from the app's own sites, within its limits, writes what arrives as the app's own service and environment, marks it as
a browser's, and removes personal data before storing it. An app needs **the address and the key**, nothing else.

## 1. Add the app on Veyra

On the **Front ends** page in Inventory, an Admin presses **Add a front end** and answers two questions: its name and
where it runs, a website or **On my machine**. The rest has defaults under **More options**, and can be changed later
in Advanced on the same page:

- **Name**, such as `Shop web app`.
- **Service** and **environment**, such as `shop-web` and `production`. Veyra writes everything the app sends as this
  service and environment, whatever the page says, so a copied key cannot write into another service. Give the app a
  service of its own next to its API, such as `shop-web` next to `shop-api`.
- **Sites**: the origins the app runs on, such as `https://shop.example.com`, one per line. A page on any other site
  cannot send with the key from a browser.
- **Local development**: one switch that also takes the app's telemetry from this machine on any port, `localhost`,
  `127.0.0.1`, and `[::1]`, over `http` or `https`. A developer's port that changes then needs no new site, and an
  app only for local runs may list no site at all.
- **Limits**: records a minute per visitor (600 by default) and for the whole app (20,000 by default). A visitor is
  one IPv4 address or one IPv6 /64 network; at most 50,000 visitors of one app are counted in a minute.

The sheet then shows the two values the app needs, the address and the **send key**, `vbk_…`, with a snippet for
Blazor, React, Angular, or any OpenTelemetry web SDK, and waits: it turns green when the first page arrives, or names
the site of a refused page with a button that allows it. The key is shown only there. It belongs in the app's configuration, built into the page; it can only
send, only from the app's sites. **New key** replaces it, and the old key stops at once.

## 2. Set up the OpenTelemetry web SDK

[`samples/Veyra.Sample.BlazorWasm/browser-sdk/otel.ts`](../../samples/Veyra.Sample.BlazorWasm/browser-sdk/otel.ts) is
a complete setup with the packages of the OpenTelemetry JavaScript SDK 3.x, type-checked in the build. An app with a
bundler of its own, such as Vite or the Angular CLI, imports the same code as a module; the Blazor sample bundles it
into one file with esbuild. The parts that matter:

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
        // Every visitor sends what its page recorded since the last export; Veyra adds them up (ADR 0042).
        exporter: new OTLPMetricExporter({
          url: `${options.endpoint}/metrics`,
          headers,
          temporalityPreference: AggregationTemporalityPreference.DELTA,
        }),
        exportIntervalMillis: 60_000,
      }),
    ],
  }),
);
```

`options.endpoint` is `https://<your Veyra>`, the address the servers use: the sample sends to `/v1/logs`,
`/v1/traces`, and `/v1/metrics` there, and reads `/v1/config`. An older `…/browser/v1` still works. Start the SDK before the app's first API call, so that call
already carries `traceparent`.

## 3. Send what helps, and little else

- **API calls.** The fetch instrumentation sees every call made with `fetch`. A call to the app's own origin carries
  `traceparent`, and the API's trace becomes a child of the browser's span: one trace across `shop-web` and
  `shop-api`. For an API on another host, list only that host in `propagateTraceHeaderCorsUrls`; `traceparent` never
  goes anywhere else.
- **Only problems.** The sample's `ProblemSpanProcessor` passes on only failed calls (no answer, or 500 and above) and
  slow ones (two seconds by default). Successful calls never leave the browser. The instrumentation does not mark a
  call that got no answer as failed, so the sample marks it in `applyCustomAttributesOnSpan`.
- **Errors.** Log records with `exception.type`, `exception.message`, and `exception.stacktrace`. JavaScript's own
  errors come from `window`'s `error` and `unhandledrejection`; each framework page says where its errors go.
- **Web Vitals.** The `web-vitals` package records LCP, INP, and TTFB in milliseconds and CLS as a score, as the
  histograms `web_vitals.lcp`, `web_vitals.inp`, `web_vitals.ttfb`, and `web_vitals.cls`. Give each value the page's
  route template as `url.template`, such as `/vehicles/{id}`, so pages group without their IDs; without it, Veyra
  groups by `url.path`.
- **Delta metrics are best.** The sample sends deltas, as above. A page that keeps the SDK's default, cumulative,
  works too: Veyra turns each page load's running totals into deltas in memory (ADR 0087), then adds every visitor's
  deltas up into one series per page (ADR 0042).
- **Veyra marks it.** Whatever resource the page builds, Veyra writes `telemetry.sdk.language` as `webjs` on all a
  browser key sends, so its clicks and the split by layer are found without the page saying so.

## 4. Trace a click to the screen

Wrap what a click does in `trackAction`, and Veyra splits its time from the click to the first paint into the
**browser**, the **network**, the **backend**, the **database**, and **other calls** (ADR 0086):

```ts
import { trackAction } from "./otel";

saveButton.onclick = () =>
  trackAction("Save order", async () => {
    await fetch("/api/orders", { method: "POST", body: JSON.stringify(order) });
    renderOrders();
  });
```

- **A click is a span** named after its action, with `veyra.action` and the page's `url.template`. The calls it
  makes are its children, so the API's trace joins it, and it ends at the frame after the next: the first paint of
  the answer.
- **Which clicks are traced.** A failed or slow click always is (`veyra.sample.reason` `problem`). Otherwise a share
  of each action's clicks, which Veyra serves from `GET /v1/config` and the helper reads once a minute: about
  30 an hour per action, at most 60 a minute per app, so a rare action is traced every time and a busy one rarely.
  A kept click says its share as `veyra.sample.rate`, and Veyra counts it as that many clicks. An Admin can fix the
  share per front end in Advanced on the Front ends page, 0% included.
- **Catch rules.** On the app's service screen, **Catch the next…** traces the next clicks of an action, slow or
  failed ones only if asked, until the rule caught enough or its time is up: at most 10 rules an app, a day at most.
  **Trace me** gives a link: open it in your browser, and every click of that tab is traced for 30 minutes. The code
  stays in the tab; Veyra stores and serves only its hash.
- **Where it shows.** A trace a browser started opens with **Where the time went**: one bar from the click to the
  first paint, the largest layer named, the browser's drawing after the answer outlined; under it the time is drilled
  into one step at a time, from a layer down to a span. The service's **Clicks**
  area splits each action at p50 and p95. The [guide](../guides/where-the-time-went.md) sets it up end to end.

## What Veyra does with it

- **Personal data is removed before storing**, whatever the app sent: query strings and fragments of URLs; e-mail
  addresses, JSON Web Tokens, `Bearer` tokens, and the values of `password`, `token`, `secret`, and `key`; `enduser.*`,
  `user.*`, and client addresses; the user agent is shortened to the browser and its major version. The resource keeps
  only the app's service, environment, version, and browser.
- **Over a limit**, a request is refused with `429` and `Retry-After` for the rest of the minute, and nothing of it is
  stored. The Front ends page shows, per front end, what was taken and refused by site or by limit over the last hour.
- **The app is a service.** Its errors are on Logs and Issues, and its failed calls on Traces, linked to the API's
  trace. Its service screen shows its **Web Vitals** at the 75th percentile, rated as Google rates a site: the four
  figures in Simple, and each page in Advanced.

## Check it

1. Open the app and make an error.
2. In the browser's network panel, `POST …/v1/logs` answers `200`, after one `OPTIONS` that answers `204`.
3. On Veyra, Logs shows the error under the app's service, and the Front ends page counts it under the last hour.
   Web Vitals appear on the service screen after the next metric export, a minute at most.

| Answer | Meaning |
| --- | --- |
| `401` | The key is wrong, replaced, or a server's `vyk_` key. Copy the app's `vbk_` key again. |
| `403` | The page's site is not one of the app's sites. Add it, as scheme and host, in Advanced on the Front ends page, or with the Allow button the Add sheet offers; for `localhost` on a changing port, allow **this machine**. |
| `413` | A request was larger than 256 KB. Export more often, or send less in each record. |
| `429` | The visitor or the app sent more in a minute than its limits. Raise them, or look for a page that loops. |
| `200` with `rejectedDataPoints` | Too many browser metric series at once; points of new ones are refused until older ones end. |
