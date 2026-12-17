# 0038. Browser ingestion: send-only keys per app, allowed sites, limits, and personal data removed

Date: 2026-11-30
Status: Accepted; its separate endpoint superseded by 0087

## Context

Web apps that run in the browser, first Blazor WebAssembly, should send their errors, slow or failed API calls, and
Core Web Vitals to Veyra. The monitoring scope says this needs an ADR before any code, because a browser is not a
server:

- **Everything in the page is public.** A key the app sends with is readable by every visitor, so it can be copied.
- **The sender is any visitor's browser**, on any network, so there is no address to trust and no Collector in between.
- **Cross-origin requests** need CORS. A browser asks with a preflight first, and that preflight carries no key.
- **Visitors are people.** URLs carry query strings with IDs and tokens, messages carry e-mail addresses, and the user
  agent and the address identify a device.
- .NET in the browser has no mature OpenTelemetry exporter, so a Blazor WebAssembly app loads the OpenTelemetry
  JavaScript web SDK next to Blazor (monitoring scope). Instrumentation stays standard: there is no Veyra SDK.

The first app, the VPower 2 Blazor client, sends little by design: masked error logs, traces only for failed or slow
API calls, and anonymous Web Vitals, as OTLP/HTTP JSON with `Authorization: Bearer`.

## Decision

Browsers send OTLP/HTTP to an endpoint of their own, **`/browser/v1/logs`, `/browser/v1/traces`, and
`/browser/v1/metrics`**, with a send-only key of a **browser app**. Veyra checks the page's origin, applies limits, and
removes personal data before anything is queued.

### Browser apps

- An Admin adds a **browser app** on Settings → Browser apps: its name, the **service** and the **environment** it
  stands for, its **allowed sites** (origins), and its **limits**. The Access module owns them, next to the ingestion
  keys (ADR 0008), in `access.browser_app`.
- Each app has one **send key**, `vbk_` and 32 random bytes in base64url, stored as a SHA-256 hash and shown once.
  Replacing it ends the old key at once. Removing the app ends it too.
- A browser key works only on `/browser/v1/*`, and a server's ingestion key (`vyk_`) does not: the two never share an
  endpoint, a limit, or a filter. A browser key can only send; nothing reads with it.
- **Veyra sets the service and the environment from the app**: `service.name` and `deployment.environment.name` of
  every resource are replaced, so a copied key writes only into its own app. One app per service and environment.
- The key travels in `Authorization: Bearer` only. The SDK's exporter sends with `fetch` and headers; a key in a query
  string would land in proxy and access logs, so `?key=` is not accepted, and `navigator.sendBeacon`, which cannot set
  headers, is not supported.

### Allowed sites (CORS)

- An app lists its sites as origins, such as `https://app.example.com`: one to twenty, scheme and host and an optional
  port, no path.
- **The preflight** (`OPTIONS`) carries no key, so Veyra answers it for an origin that **any** app allows: `204`, the
  origin echoed, `POST`, the headers `authorization` and `content-type`, and `Access-Control-Max-Age: 86400`, so a
  browser asks once a day. Another origin gets `403` without CORS headers.
- **The request itself** must carry an `Origin` that **its own app** allows. Browsers send `Origin` on every `POST`,
  same-origin ones included. Without it, or with another, the answer is `403`, counted as refused by origin.
- The allowed sites stop other web pages from sending with a copied key from a visitor's browser. They do not stop a
  script outside a browser, which can send any `Origin`; the limits and the fixed service and environment bound what
  such a script can do.

### Limits

- **Per visitor**: records a minute from one client address for one app, 600 by default.
- **Per app**: records a minute for the whole app, 20,000 by default.
- **Per request**: 256 KB, after decompression. A larger body is answered `413`.
- Over a limit, the request is refused whole with `429` and `Retry-After` until the minute ends. Nothing is queued for
  later: a browser's telemetry is lost when it is over the limit, which the SDK accepts and Veyra counts.
- Twenty wrong keys a minute from one address block it for the rest of the minute, as on the server endpoint.
- When Veyra's own queue is full, the answer is `503` with `Retry-After`, as on the server endpoint.
- Veyra counts, per app, the records it took and refused by origin and by limit over the last hour, in memory. Settings
  → Browser apps shows them.

### Personal data, removed before storage

The filter runs on the server for every browser request, before the pipeline, whatever the app already masked:

- **Resources keep only what describes the app**: `service.name` and `deployment.environment.name` (set by Veyra),
  `service.version`, `service.namespace`, `telemetry.sdk.*`, `browser.*`, and `user_agent.original` (shortened). Every
  other resource attribute is dropped, such as `host.name`, so a browser cannot write into a host's, a container's, or
  a database's block.
- **URLs lose their query and fragment**: `url.full`, `url.original`, `http.url`, and `http.target`; `url.query` and
  `url.fragment` are dropped. `url.template`, the page's route, stays.
- **Secrets and e-mail addresses are masked** in every string Veyra keeps from a browser: log bodies, span and event
  names, and attribute values, `exception.message` and `exception.stacktrace` included. Masked are e-mail addresses,
  JSON Web Tokens, `Bearer …`, and the values of `token`, `access_token`, `id_token`, `password`, `secret`, `api_key`,
  and `key` in `name=value` form.
- **User agents are shortened** to the browser and its major version, such as `Chrome 131`, in `user_agent.original`
  and `http.user_agent`.
- **No end user and no address**: `enduser.*`, `client.address`, `http.client_ip`, `network.peer.address`, and
  `user.*` are dropped. Veyra uses the client address only for the per-visitor limit, in memory, and never stores it.
- `session.id`, a random value per tab, is kept: it identifies no one and ties one visit's errors together.
- Attributes that start with `veyra` are dropped, so browser data cannot pose as an agent's rows (ADR 0020).

### Instrumentation

- The app loads the **OpenTelemetry JavaScript web SDK** with the OTLP/HTTP exporters, pointed at
  `https://<veyra>/browser/v1/…` with the key as a header. The fetch instrumentation sets
  `propagateTraceHeaderCorsUrls` to the app's own API only, so `traceparent` never goes to another host, and the API's
  trace becomes a child of the browser span: one trace across two services.
- A Blazor app forwards its errors to the SDK through a small documented pattern, an `ILoggerProvider` and a JavaScript
  function, not a Veyra package. `docs/integrations/blazor-webassembly.md` has it, and `samples/` has a sample app.

## Alternatives considered

- **The server endpoint, `/v1/*`, with a key per app.** One endpoint is simpler, but a key in a page is public: it
  could write any service, host, or database, it would get the server's large limits, and nothing would remove personal
  data. Keeping browsers apart gives them their own key, limits, and filter.
- **CORS middleware with one list for everyone.** ASP.NET's CORS policy cannot tell apps apart. The preflight is
  answered from all apps' sites because it carries no key; the request is checked against its own app.
- **Trust the browser's resource.** It would let a copied key write into any service; Veyra sets the service and the
  environment from the key instead.
- **A key in the query string, for `sendBeacon`.** It would be written into access logs everywhere on the way; the
  OpenTelemetry exporter sends with `fetch` and headers, so the last flush on `pagehide` uses `fetch` with `keepalive`.
- **Keep `enduser.id` when the app allows it.** Errors are found and fixed without knowing who had them, and the
  first app does not want visitors to feel observed. Dropping it keeps the rule simple and the data free of people.
- **A switch per app for each kind of personal data.** The defaults are what every app needs; switches would let one
  app store what Veyra promises not to store.
- **Limits in the database.** Counting every browser request in PostgreSQL costs a write per request; one minute's
  counts in memory are enough to refuse floods, and a restart only forgets the current minute.

## Consequences

- A browser app is set up on one screen: its key, its sites, and its limits. The app appears as a service of its own,
  filtered by its environment, and its failed API calls lead to the backend trace.
- Browser telemetry over a limit is lost, on purpose; Settings shows how much was refused, by origin or by limit.
- The filter is code Veyra keeps current: new OpenTelemetry attribute names for URLs, users, or addresses must be added
  to it.
- Session replays, click paths, and source maps for minified JavaScript are not part of this; Blazor's .NET stack
  traces are readable without them.
- React, Angular, and Blazor Server come later on the same endpoint and keys; only their guides differ.
