# 0087. Front ends: one address for every sender, browser data marked by Veyra, and a set-up check

Date: 2026-12-17
Status: Accepted; supersedes ADR 0038's separate endpoint and the browser part of its CORS rules

## Context

The first web app set up against Veyra, the VPower 2 Blazor client, took an afternoon and still showed nothing:

- The developer had **two addresses** to set, `https://<veyra>` for the API and `https://<veyra>/browser` for the
  page, and two keys, and could not tell why there were two of each.
- **Clicks did not show.** Veyra finds a browser's spans by `telemetry.sdk.language = webjs` (ADR 0086). The app built
  its own resource and left the attribute out, so its clicks were stored and never counted as clicks.
- **Web Vitals were dropped.** The SDK's metric exporter sends cumulative histograms unless told otherwise. ADR 0042
  refuses them, and the refusal was only in the export's answer, which nothing showed.
- **Local development failed silently.** The allowed sites match exactly, port included, and a developer's port
  changes. A page from another port was refused with a CORS error in the browser's console only.
- **The app's settings named Veyra's internal attributes** (`veyra.action`, `veyra.sample.reason`, …), because the
  module had no one place that said they are fixed.
- A browser app is listed among the **services**, next to the APIs it calls. People look for it as the user interface
  it is.

The two keys are needed: a server's key is a secret that can write any service, and a browser's key is read by every
visitor, so it may only write its own app, from its sites, within limits, with personal data removed (ADR 0038). The
two addresses, the silent refusals, and the missing marker are not needed.

## Decision

### One address

- Browser send keys (`vbk_`) are accepted on the OTLP/HTTP endpoints every sender uses, **`/v1/logs`, `/v1/traces`,
  and `/v1/metrics`**. Veyra tells them apart by the key: a `vbk_` key takes the browser path of ADR 0038 in full
  (its sites, its limits, the filter, the fixed service and environment). A server key there is unchanged.
- The same endpoints answer the **CORS preflight** as `/browser/v1/*` does: for an origin any app allows, `204`;
  otherwise `403`. Servers never send a preflight, so nothing changes for them.
- The click configuration of ADR 0086 is read at **`/v1/config`** too, with the same key, sites, and preflight, so
  every path is the one address and `/v1/<name>`, as the OpenTelemetry SDKs build them.
- `/browser/v1/*` stays, for apps already set up.
- A browser key is still refused on gRPC, which browsers cannot speak, and a server key is still refused on
  `/browser/v1/*`.

A developer sets **the Veyra address and the browser key**, nothing else. What a page sends is chosen by the app's
environment (everything in Development, problems and a share of clicks elsewhere); the attribute names are Veyra's
convention and are not settings.

### Veyra marks browser data

- The filter sets **`telemetry.sdk.language` to `webjs`** on every resource a browser key sends, whatever the page
  said. Veyra knows the data came from a browser because the key says so; the clicks, the split by layer (ADR 0086),
  and the Front ends list rely on it, not on how the page built its resource.

### Web Vitals in either form

- Cumulative histograms and sums from a browser are **turned into deltas in memory**, per series: the app, the metric,
  its attributes, and its start time, which is the page load. The first point of a series counts whole; a later one
  counts what it added. At most 50,000 series are held, each for 30 minutes after its last point; over that, points of
  new series are refused with a reason. Deltas are added up as before (ADR 0042).

### Local development by one switch

- A front end can **allow local development**: any port of `localhost`, `127.0.0.1`, and `[::1]`, over `http` or
  `https`. It is off by default and set by an Admin, next to the sites.
- It adds no risk ADR 0038 does not already accept: a script outside a browser can send any `Origin`, and the limits,
  the filter, and the fixed service and environment bound what it can do.

### Front ends, added where they are seen

- **Front ends** is a page of its own in Inventory, for what people use: a browser app is the first kind. Everyone who
  sees metrics reads the front ends their teams see (`GET /api/v1/front-ends`), without keys or limits. A row opens the
  front end's service page, so its traces, logs, issues, and alerts work as before; it is still listed under Services
  too.
- Admins **add a front end on that page, in three steps**, in one side sheet:
  1. **Add**: a name, from which Veyra suggests the service, and where it runs: a website's address, or **On my
     machine** (local development, environment Development). Environment, service, limits, and the click share have
     defaults under More options.
  2. **Connect**: the two values the app needs, Veyra's address and the key, with a snippet for Blazor, React, Angular,
     or any OpenTelemetry web SDK.
  3. **Open your app**: the sheet waits live and turns green when the first page arrives. When a page was refused by
     its site, it names the site and offers the fix in one click: allow that site, or this machine.
- The wait reads what Veyra already counts in memory: per front end, when records were last taken and last refused by
  site, and from which site, at most 200 characters of it. A restart forgets it, so a front end waits again until its
  next page.
- Changing a front end, a new key, and Remove are in Advanced on the same page, for Admins. Settings keeps only a
  pointer to the page.
- This is the first thing added where it is looked at rather than on Settings, which ADR 0019 asks for monitored
  systems. The same three steps on the other Inventory pages, and one place for every connection with a switch that
  stops all incoming data, are left to a decision of their own.

## Alternatives considered

- **One key for everything.** A server key in a page is public and can write any service (ADR 0038). Two kinds of key
  stay; only the address is shared.
- **Tell browsers apart by the `Origin` header.** A script can send any header; the key is what Veyra trusts.
- **Require `telemetry.sdk.language` from the page.** That is what failed: an app that builds its own resource leaves
  it out, and the clicks vanish without a word.
- **Keep refusing cumulative metrics and show the refusal.** The SDK's default is cumulative, so most first setups
  would hit it. Turning them into deltas costs a bounded map in memory.
- **Accept any origin in Development.** The environment is the app's own word, and a production key reused in
  development would then accept every site. A switch an Admin sets is explicit.

## Consequences

- A web app needs one address and one key. Existing apps on `/browser/v1/*` keep working.
- Every browser span is a click candidate, whatever SDK setup the page uses.
- Web Vitals arrive from a default SDK setup. A restart of Veyra loses the last value of each cumulative series, so
  the next point of a series counts whole once.
- Adding a front end is one sheet on the page that lists it; Settings → Browser apps is gone. A front end is still
  listed under Services as well.
