# Tech stack

Status: agreed. A choice that is hard to reverse has an ADR in
[`docs/adr/`](../adr/README.md), and changing it needs a new ADR that supersedes the old one.

## Decided by ADR

| Area | Choice | ADR |
| --- | --- | --- |
| Backend | .NET 10 (LTS) Web API, modular monolith | [0002](../adr/0002-backend-aspnet-core-net10.md) |
| Storage | PostgreSQL, time-partitioned tables | [0003](../adr/0003-storage-postgresql.md) |
| Frontend | React, TypeScript, and Vite, served by the API | [0004](../adr/0004-frontend-react-typescript.md) |
| License | Apache License 2.0 | [0005](../adr/0005-license-apache-2.md) |
| Deployment | Docker Compose: a Veyra and a PostgreSQL container | [0006](../adr/0006-deployment-docker-compose.md) |

## Backend

- **API style.** Controllers for the REST API, one controller per resource, with an XML comment on every action.
  Each module keeps its controllers in its own assembly and routes them under `/api/v1`. `Veyra.Api` adds them as
  application parts, so it stays the only composition root. The OTLP endpoints are not part of the REST API and
  follow the OTLP specification instead.
- **OTLP ingestion.** gRPC on port 4317 and HTTP on port 4318, with protobuf and JSON payloads, as the OTLP
  specification defines.
- **Database access.** Npgsql with plain, parameterised SQL. Writes use binary `COPY` for bulk inserts. There is no
  ORM, because telemetry volume and partitioned tables need full control over the SQL.
- **Migrations.** Plain SQL scripts that only move forward. Each module owns the scripts for its own schema, and
  `Veyra.Storage` runs them. **Migrations run automatically at startup**, inside a transaction and under a lock,
  so two instances never migrate at the same time.
- **Ingestion buffering.** Bounded `System.Threading.Channels` queues. When a queue is full, Veyra answers with the
  OTLP retry status, so senders back off instead of Veyra running out of memory.
- **Configuration.** Options classes per module, validated at startup. Secrets come only from environment
  variables, documented in `deploy/.env.example`.
- **Time.** `TimeProvider` everywhere, so tests control the clock (`FakeTimeProvider` in the storage tests). Timestamps are `DateTimeOffset` in UTC.
- **Logging.** `ILogger<T>` with structured templates, and source-generated `LoggerMessage` methods on hot paths.
- **Errors.** Problem details (RFC 9457) for every error response.
- **Email.** MailKit sends alert emails over SMTP. `System.Net.Mail.SmtpClient` is not recommended for new code
  and lacks modern authentication.
- **Outgoing HTTP.** `IHttpClientFactory` with a named client for webhooks that follows no redirects.
- **Secrets at rest.** Webhook URLs and the passwords of monitored SQL Servers are encrypted with ASP.NET Data
  Protection, the same key ring as session cookies.
- **Agents (ADR 0019).** Veyra speaks OpAMP over plain HTTP to its agents, with the official `.proto` files compiled by
  `Google.Protobuf` and `Grpc.Tools`, the versions Ingestion already uses. Each agent's Collector configuration is
  built from the tested templates in `integrations/`, read and written with `YamlDotNet` (MIT): .NET has no YAML
  reader of its own. The agent itself is the official Collector and OpAMP supervisor images, unchanged.
- **MCP server (ADR 0084).** `ModelContextProtocol.AspNetCore`, the MCP C# SDK the protocol's maintainers publish,
  serves `/mcp` over Streamable HTTP without sessions. Each tool reads the public API through a named loopback
  `HttpClient`, so the API's own checks decide what an agent sees.

## Security

- **Users.** Both local accounts and OpenID Connect sign-in, with Microsoft Entra ID as the first tested provider.
  Single sign-on uses `Microsoft.AspNetCore.Authentication.OpenIdConnect`, Microsoft's handler (code flow, PKCE, nonce
  and state, the provider's keys), the one package outside the shared framework the Access module needs (VEY-13).
- **Ingestion.** API keys per sender. Browser apps get separate write-only keys bound to their allowed origins.
- **AI agents.** Agent keys per agent, read-only, with a team of their own, accepted only at `/mcp` (ADR 0084).
- **TLS.** Terminated by a reverse proxy. Caddy is the documented default because it obtains certificates
  automatically. nginx and Traefik examples follow.
- **ADRs.** Authentication, roles, and ingestion keys are decided in
  [ADR 0008](../adr/0008-authentication-roles-and-ingestion-keys.md). Browser ingestion still needs its own ADR.

## Frontend

- **Framework.** React with strict TypeScript, function components, and hooks, as ADR 0004 decides.
- **Visuals.** Home dashboards are hand-drawn SVG, so they do not depend on a chart library.
- **Two-factor sign-in.** The QR code of the setup is computed by `uqr` (MIT, no dependencies) and drawn as SVG in
  the app: neither the browser nor .NET has a QR encoder. First passwords are four words from the BIP-39 English list
  of `@scure/bip39` (MIT), picked with the browser's cryptographic generator; only the list is used. The codes
  themselves are RFC 6238 over `System.Security.Cryptography`, without a library (ADR 0011).
- **Metric charts.** The Metrics screens draw their line charts, rings, and sparklines as SVG in a few small
  components. A chart library would add more weight than the few chart kinds need.
- **Tooling.** ESLint and Prettier for linting and formatting. Vitest and Testing Library for unit and component
  tests. Playwright for end-to-end tests, run at desktop (1440 × 900), wide desktop (2560 × 1440), tablet, and phone viewports against the built app, with
  the REST API answered by the tests.
- **Log Explorer.** React Router keeps the filters in the URL. TanStack Virtual renders only the rows in view, so
  thousands of loaded records stay fast. The histogram is plain HTML and CSS, so there is still no chart library.
- **Loading.** The first load carries the shell and each look's home only. Every other screen is its own file, which
  the route registry and the looks load with `lazyScreen` (React's `lazy`) when it is first opened, so the Overview
  does not wait for the code of Settings or Traces (VEY-119). The styles stay one stylesheet, loaded up front, since
  components rely on the stylesheet of the feature that owns them (`scripts/check-css-owners.mjs`).
- **Serving.** The API serves the built app from wwwroot. Its scripts, styles, and page go out compressed (Brotli or
  gzip, ASP.NET Core's response compression), never the API's JSON, so no secret can be read from a compressed
  length (BREACH). Files under `/assets` carry a hash of their content in their names and are cached for a year
  (`immutable`); `index.html` and the icons are checked each time (`no-cache`), so a release shows at once.
- **Starting.** The app starts once the session is known. The antiforgery token arrives beside the first reads, and
  only writes wait for it.
- **Documentation.** Every exported component, hook, function, and type has a TSDoc comment. See
  [`coding-standards.md`](../guides/coding-standards.md).

## Testing

- **Backend.** xUnit with its built-in assertions. FluentAssertions is not used, because version 8 and later
  need a paid licence for commercial use.
- **Integration tests.** Testcontainers for PostgreSQL, and `WebApplicationFactory` for the API. Email tests send to
  a Testcontainers Mailpit server, a real SMTP server that shows what it received.
- **Golden payloads.** Recorded OTLP payloads from real SDKs and Collectors are kept as test fixtures.

## Collection and operations

- **Browser sample.** `samples/Veyra.Sample.BlazorWasm` bundles the OpenTelemetry JavaScript SDK 3.x and `web-vitals`
  with esbuild into one file, as a monitored web app would (ADR 0038). .NET in the browser has no mature OpenTelemetry
  exporter, so the JavaScript SDK is the standard way; these packages belong to the sample, not to Veyra.

- **Collector.** The OpenTelemetry Collector Contrib distribution, pinned to one tested version for all
  configurations in `integrations/`: 0.140.0.
- **Metrics.** Stored in PostgreSQL as series and daily-partitioned points; rates and percentiles are computed when
  read ([ADR 0010](../adr/0010-metrics-storage.md)).
- **CI.** GitHub Actions (`.github/workflows/ci.yml`) restores, builds in Release, runs all tests, and checks
  formatting on every push and pull request. A frontend job lints, checks formatting, runs the unit tests, and
  builds the app. The end-to-end tests run in three jobs side by side, one for each screen size.
- **Images.** One multi-stage `Dockerfile` builds the API and the frontend into a single image.
