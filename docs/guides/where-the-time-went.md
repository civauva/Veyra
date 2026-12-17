# Where the time went: trace a click to the screen

A person clicks **Save** and waits. Was it the database? The API? The network? The page itself? Veyra answers this
for every traced click: one bar from the click to the first paint, split into the **browser**, the **network**, the
**backend**, the **database**, and **other calls**, and from the backend you can go inside the endpoint, down to each
method, service, and statement ([ADR 0086](../adr/0086-where-the-time-went.md)).

This guide says what to set up so that it works, in four steps, and how to check it.

```mermaid
flowchart LR
  click["Click in the browser<br/>trackAction span"] -->|"fetch + traceparent"| api["Your API<br/>server span"]
  api --> code["Your methods<br/>ActivitySource spans"]
  api --> db[("Database<br/>client spans")]
  api --> svc["Other services<br/>their own spans"]
  click -.->|"/v1/traces"| veyra["Veyra"]
  api -.->|"OTLP, vyk_ key"| veyra
```

The whole trick is **one trace**: the browser's click span is the parent of the call it makes, and the call carries
the trace on to the API in the `traceparent` header. Everything below makes that chain unbroken.

## 1. The browser app

1. On the **Front ends** page in Inventory, an Admin adds the app with **Add a front end**: its service (such as `shop-web`), its environment, and its
   sites (such as `https://shop.example.com`). Copy the send key, `vbk_…`; it is shown once.
2. **Share of clicks traced** is empty by default: Veyra then picks the share itself, about 30 clicks an hour per
   action and at most 60 a minute for the app. A failed or slow click is always kept. Set a share only if you want a
   fixed one, 0% to stop.

## 2. The page: the OpenTelemetry web SDK and `trackAction`

Set up the SDK as [browser apps](../integrations/browser-apps.md) shows, with the send key and the endpoint
`https://<veyra>`, the address the servers use (ADR 0087). The sample's
[`otel.ts`](../../samples/Veyra.Sample.BlazorWasm/browser-sdk/otel.ts) is complete and can be copied as it is.
Three things matter for a click:

- **The fetch instrumentation** must be registered. It makes each call a child span of the click and adds
  `traceparent` to calls to the page's own origin. When the API is on **another origin**, list it:

  ```ts
  new FetchInstrumentation({ propagateTraceHeaderCorsUrls: [/^https:\/\/api\.shop\.example\.com/] });
  ```

- **Wrap what a click does** in `trackAction`, named after the action as people would say it:

  ```ts
  saveButton.onclick = () =>
    trackAction("Save order", async () => {
      await fetch("/api/orders", { method: "POST", body: JSON.stringify(order) });
      renderOrders();
    });
  ```

  The span ends at the first paint after the work, so the time spent drawing the answer counts too. From Blazor,
  call `window.veyraTelemetry.trackAction(...)` through JS interop.

- **The configuration read.** The helper reads `GET /v1/config` once a minute: the share per action and the
  catch rules. Nothing else to do, but the request must not be blocked by a content security policy: allow the
  Veyra host in `connect-src`.

## 3. The API: carry the trace on, and say what it does

The API sends its traces with the OpenTelemetry .NET SDK as [.NET applications](../integrations/dotnet.md) and
[traces](../integrations/traces.md) show, with an ingestion key `vyk_…`.

```csharp
builder.Services
    .AddOpenTelemetry()
    .ConfigureResource(resource => resource.AddService("shop-api"))
    .WithTracing(tracing => tracing
        .AddAspNetCoreInstrumentation()        // the endpoint: a server span joined to the click
        .AddHttpClientInstrumentation()        // calls to other services, with traceparent
        .AddSqlClientInstrumentation()         // or AddEntityFrameworkCoreInstrumentation, Npgsql's AddNpgsql
        .AddSource("Shop.Orders")              // your own methods, below
        .AddOtlpExporter());
```

- **CORS.** When the page and the API are on different origins, the browser asks first. Allow the trace headers, or
  the browser drops them and the API starts a trace of its own:

  ```csharp
  policy.WithOrigins("https://shop.example.com").WithHeaders("content-type", "traceparent", "tracestate");
  ```

- **Keep the browser's decision.** The default sampler follows the parent, so a traced click is traced on the API
  too. If you set a sampler, use `ParentBasedSampler`.
- **Name the database.** Database instrumentations set `db.namespace` (or `db.name`) and `server.address`; Veyra
  names the database and its server from them. Keep statement text on if you want to read the statement.

### Going deeper: your methods

Inside the endpoint, Veyra shows every span the API made. Instrumentation alone gives the endpoint, its statements,
and its outgoing calls; the time between them shows as the endpoint's **own code**. To split that time by method, make
a span for each method worth seeing:

```csharp
public sealed class OrdersService(OrdersStore store, InventoryClient inventory)
{
    private static readonly ActivitySource Source = new("Shop.Orders");

    public async Task SaveAsync(Order order, CancellationToken cancellationToken)
    {
        using var activity = Source.StartActivity("OrdersService.Save");

        await store.InsertAsync(order, cancellationToken);
        await inventory.ReserveAsync(order.Lines, cancellationToken);
    }
}
```

Add the source's name with `AddSource`, as above. A span costs a few microseconds; make one per meaningful step, not
per line.

## 4. The services it calls

A service the API calls shows as its own block when it sends traces too, set up the same way: its server span joins
the trace through `traceparent`, and Veyra goes inside it like the endpoint. A service that sends nothing shows as one
**outside call**, named by `peer.service` or its host, with its whole time.

## Read it

1. Open a trace the browser started, from the app's service screen (**Clicks**) or from Traces.
2. **Where the time went** opens the trace: the sentence names the largest layer; the bar shows each layer's time.
3. Under the bar, drill in one step at a time. Each step is one list, the largest first; a row says what is inside
   it, and ends in **›** when it goes deeper or **↗** when it opens its details:
   - **the click**: its layers;
   - **a layer**: the backend's requests, each database, each outside call, or the pieces the browser measured
     (the network's lookup, connection, TLS, and trip; the page's time before the call and drawing after it);
   - **a request**: its time per target: its own code, each service it called, each database, each outside call;
   - **a target**: its spans; a service's request goes inside it, a step deeper;
   - **a span**: how long it took, its share of its step, where it sat on the click, its statement or code, who called
     it, and **Show on the waterfall**. Advanced adds its status and attributes.
4. Go back with **‹**, which names the step it goes to, with Esc, or with the browser's Back.

On a wide screen the steps stand side by side, an arrow running from each picked row into the step it opened; the
steps without room fold into thin rails that keep the row picked and its time, and a click opens one again. On a phone
one step shows at a time, the steps passed as chips above it, and a span's details open as a sheet.

The address keeps the path (`drill`), so a link opens the same step.

### Catch a click you want to see

- **Catch more like this**, on the trace (Advanced), traces the next 20 clicks of that action for an hour.
- On the app's service screen, **Catch the next…** sets how many, for how long, and only slow or failed ones.
- **Trace me** gives a link: open it in your browser, and every click of that tab is traced for 30 minutes.

## When it does not show

| What you see | Why, and the fix |
| --- | --- |
| No **Where the time went** card | The trace has no click span. Wrap the click in `trackAction`, or the page sends no traces: check `POST …/v1/traces` answers `200`. |
| The browser's trace and the API's are separate | `traceparent` did not reach the API: list the API in `propagateTraceHeaderCorsUrls` and allow the header in CORS. |
| The network takes almost all of it | The API sent no server span for the call: its trace was not sampled, or it does not send traces. Use a parent-based sampler. |
| The endpoint is all **own code** | Only instrumentation's spans arrived. Add the database instrumentation, and `ActivitySource` spans for your methods. |
| A service shows as an **outside call** | It sends no traces. Instrument it, and it splits further. |
| Too few clicks to compare at p50 and p95 | The action needs 20 traced clicks in the day. Wait, or use a catch rule. |
