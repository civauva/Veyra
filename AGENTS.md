# AGENTS.md

Instructions for any AI agent or automated tool working in this repository. Human contributors should read it too.
When this file and a tool's default behaviour disagree, this file wins.

## 1. What Veyra is

Veyra is a self-hosted, open-source observability platform: logs, metrics, traces, incidents, and alerts for
applications, hosts, containers, cloud resources, databases, and background jobs. It receives telemetry over
OTLP (OpenTelemetry Protocol) and does not require Grafana, Loki, Prometheus, Tempo, Seq, Kafka, or Redis.

Status: pre-alpha. The current milestone is v0.1, a useful logging foundation. See `README.md` for the roadmap.

## 2. Decisions that are already made

Do not re-open these without a new ADR (see section 7).

| Topic | Decision | ADR |
| --- | --- | --- |
| Backend | ASP.NET Core WebAPI on .NET 10 (LTS), modular monolith | `docs/adr/0002` |
| Storage | PostgreSQL | `docs/adr/0003` |
| Frontend | React + TypeScript, Vite, served as static files by the API | `docs/adr/0004` |
| License | Apache License 2.0 | `docs/adr/0005` |
| Deployment | Docker Compose: Veyra container + PostgreSQL container | `docs/adr/0006` |
| Ingestion | OTLP only. Platform and database collection is done by the OpenTelemetry Collector; uptime checks are Veyra's own | `README.md` |
| Instrumentation | Applications use the standard OpenTelemetry SDKs. There is no Veyra-specific SDK | `README.md` |
| Home dashboards | Shared block and group model; Forecast (default) and City homes | `docs/adr/0007` |
| Security | Ingestion keys for senders; local or OIDC sign-in with cookies; Viewer, Editor, Admin | `docs/adr/0008` |
| Notifications | Channels in the database, a delivery outbox, encrypted webhook URLs, one webhook document | `docs/adr/0009` |
| Metrics | Series and daily-partitioned points in PostgreSQL; rates and percentiles computed when read | `docs/adr/0010` |
| Sign-in | Authenticator-app second factor, recovery codes, session rows, 90 days of sign-in history | `docs/adr/0011` |
| Alert rules | Built-in error-rate, latency, disk-space, disk-filling rules; alerts on services and hosts; 90 days | `docs/adr/0012` |
| Settings | Every setting in the database, edited by Admins on a Settings screen, applied without restart | `docs/adr/0017` |
| Infrastructure | Containers and database servers as blocks; Collector configs set identity; built-in rules per target | `docs/adr/0018` |
| Agents | Upstream Collector and OpAMP supervisor, managed by Veyra; monitored systems set up on Settings | `docs/adr/0019` |
| SQL Server | Fourteen areas read by DMV queries in the agent; activity store; findings; Simple and Advanced | `docs/adr/0020` |
| Looks | Looks arrange shared features; one route registry; import boundaries checked | `docs/adr/0021` |
| Time and live | One shared range, SSE live streams, search across signals, resource lists | `docs/adr/0022` |
| Overview | One read for the Overview; ingest counts per minute; availability from open critical alerts | `docs/adr/0023` |
| Log queries | Query language parsed on the server; saved views per person; host and levels; server export | `docs/adr/0024` |
| SQL Server overview | One read per server; backup history per backup; OS and RAM; coverage per area | `docs/adr/0025` |
| Incidents | Alerts grouped by related blocks; acknowledge by Editors; runbook links; context read in Query | `docs/adr/0026` |
| Job runs | Root spans with a job name attribute and SQL Agent runs, kept 30 days in one table | `docs/adr/0027` |
| Integrations | Modules and intervals per server; probes through the agent; versioned templates | `docs/adr/0028` |
| Console screens | Worst-first traces, line figures, alert context; Console is the default look | `docs/adr/0029` |
| Versions | One version in Directory.Build.props; CHANGELOG.md served in the app; notice of a newer build | `docs/adr/0030` |
| Ignoring alerts | Ignore a line or a rule on a target, with an end; everywhere is the rule's switch | `docs/adr/0031` |
| Watching agents | Agents ship warnings only; their lines are Advanced; a rule alerts when one loses telemetry | `docs/adr/0032` |
| Server totals | A database server's running totals restart only when they fall, not on an agent restart | `docs/adr/0033` |
| Trace insights | N+1 in a trace; a service's statements and hosts per route from its newest traces | `docs/adr/0035` |
| Issues | Errors grouped by service, type, and function as they arrive; regressions after a release | `docs/adr/0036` |
| Code sources | Services mapped to repositories; the server reads a frame's code; `stack:` terms | `docs/adr/0034` |
| Weekly digest | Email channels opt in; built once a week, stored, sent through its own outbox rows | `docs/adr/0037` |
| Audit trail | `audit.*` records only to an append-only, hash-chained, monthly store; Admins and auditors read | `docs/adr/0041` |
| Browser ingestion | `/browser/v1` with send-only keys per app; allowed sites; limits; personal data removed | `docs/adr/0038` |
| N+1 findings | The 5-minute reads keep each N+1 with first and last sighting; gone and back; 90 days | `docs/adr/0039` |
| Programs | Processes added up per program in the Collector as `program.*`; under 30 MiB dropped; top 20 read | `docs/adr/0040` |
| Browser metrics | Browsers send deltas, added up into one series per page; Web Vitals p75 per page | `docs/adr/0042` |
| Topology | Calls counted per minute when spans are stored; the map in columns, health, blast radius | `docs/adr/0043` |
| Tuning advisor | Rules over plans and figures; advice per statement; merged index advice per server | `docs/adr/0044` |
| Data flow | Ingestion measured in memory per sender and queue; background work reports its runs | `docs/adr/0045` |
| Overview tiles | One page of tiles in designed sizes; layouts per person; tiles expand in place; topology on Settings, Admins | `docs/adr/0046` |
| Teams and access | Teams with scope, None/View/Edit per area, sensitive data; teams add up; enforced on the server | `docs/adr/0047` |
| Map and flow zoom | One zoom canvas: fitted, never above 100%; zoom, pan, keyboard; buttons cover nothing; smaller tiles | `docs/adr/0048` |
| Uptime checks | Veyra checks targets itself; Windows services via the agent; down and certificate rules; map and tile | `docs/adr/0049` |
| Tile heights | A tile's height as a share of the visible page, per tile, on the Advanced board; figures fit content | `docs/adr/0050` |
| Check links | A check watches a service or host, shown on its page and the map; "service" means only what sends telemetry | `docs/adr/0051` |
| Map and city | One model for both: same groupings, connections, and features; the City read; stable lots; Simple | `docs/adr/0052` |
| City look | A variant of Console: its screens and controls, one top bar with drop-down menus, the skyline band | `docs/adr/0053` |
| Empty panels | Hidden by default, Show all per person on the account; a line says how many are hidden | `docs/adr/0054` |
| Same block | A block can be the same as another; its calls and lines join it on the map and the city | `docs/adr/0055` |
| Large traces | Ten or more alike spans fold into one row on the server; runs page in; N+1 cards say how to fix it | `docs/adr/0056` |
| Trace list order | Every column sorts both ways with its own cursor and index; span counts kept per trace; headings filter | `docs/adr/0057` |
| Navigation | Five menu parts; a thing's row, area strip, one open area; Simple short, Advanced deeper below | `docs/adr/0058` |
| Failed jobs | A traced job's failed run raises a warning on the job, its Runs; a later success clears it | `docs/adr/0059` |
| Log queries for Seq | One query tree in Core; indexed or refused; alerts matched as lines arrive; event types; keep and drop rules | `docs/adr/0060` |
| Alert levels | Critical acts now, Warning needs care, Advice is never sent; each rule maps its thresholds | `docs/adr/0061` |
| Opened lines | A known error says what it means and how to fix it; lines like it by hour and day; its request drawn | `docs/adr/0062` |
| Automatic indexing | Veyra indexes the log properties queries compare, within a budget; Admins pin or forbid | `docs/adr/0063` |
| Alert messages | One message per incident after a wait per level; quiet resolve; reminders until acknowledged; threads | `docs/adr/0064` |
| Who hears alerts | Channels for everyone or a team's scope; areas; quiet hours; people follow things and get email | `docs/adr/0065` |
| Advice | One list of advice alerts, N+1, SQL Server findings, tuning; findings stored by a sweep; per thing | `docs/adr/0067` |
| Where blocks run | Hosts from spans and addresses; one name per machine; a Settings server joins its calls; watch from the map | `docs/adr/0068` |
| Flow details | A slow and a failed sample call per line and minute; one read for a line; click to select, open to drill in | `docs/adr/0069` |
| Assistant | A panel per page from its own figures; numbers on demand; related and fixes by rights; an entry per route | `docs/adr/0070` |
| Assistant guide | A miniature of the page, its parts, a walk; one line on how it stands; parts by one attribute | `docs/adr/0071` |
| Display names | A label per thing, never a rename; Admins edit a thing's definitions in a sheet on its page | `docs/adr/0072` |
| Map and city arrangement | One arrangement per grouping: group boxes and block places, moved and resized in both | `docs/adr/0073` |
| Map layouts | Fixed, fixed with new blocks, or open; quiet blocks fade for 7 days; what is new is marked | `docs/adr/0074` |
| Expanded map | The expanded map fills the window; its zoom holds while it is edited | `docs/adr/0075` |
| Updating agents | An update line on the machine keeps the key; previous version back on failure; advice when outdated | `docs/adr/0076` |
| Agent cost | Agents send their own CPU and memory to their card; in memory by key, never stored as a service | `docs/adr/0077` |
| Topology maps | The dependency map observed only; topology maps designed, linked live, grown from it | `docs/adr/0078` |
| Topology map access | Topology maps an access area of their own; the City draws one; systems, hidden, same as on Settings | `docs/adr/0079` |
| Topology map tools | Select many, resize, snap; detect, group, arrange with a preview; block sizes and pins | `docs/adr/0080` |
| Overview opening | A verdict, ring, and trust line; two problem cards; Coming up below; new default boards | `docs/adr/0081` |
| Simple view | Lists in Simple ask the server for what needs you; the Overview's Simple board is one such list | `docs/adr/0082` |
| Silent servers | Alert when a server or host stops reporting, with its reason; an error watch session catches 825 and 833 | `docs/adr/0083` |
| MCP server | Read-only tools through the public API as an agent key's identity; masked, fenced, capped, audited | `docs/adr/0084` |
| Watch now | A SQL Server's live read every 5 seconds for 10 minutes, by a click; bounded so it costs the server little | `docs/adr/0085` |
| Where the time went | A click is a span; time split by layer from durations; per action from the newest traces; catch rules; rate per action | `docs/adr/0086` |
| Front ends | One address for every sender; browser data marked by Veyra; vitals either way; local development; a set-up check | `docs/adr/0087` |
| Monitoring scope | Targets, supported versions, and retention | `docs/architecture/monitoring-scope.md` |
| Tech stack | Libraries and tools beyond the ADRs | `docs/architecture/tech-stack.md` |

## 3. Repository map

```
AGENTS.md          this file
README.md          project vision and roadmap
CHANGELOG.md       release notes, shown in the app (ADR 0030)
LICENSE            Apache 2.0
.github/           CI workflows, issue and PR templates
docs/              documentation (adr/, architecture/, guides/, integrations/, api/)
src/               Veyra.sln, backend/ (one project per module), frontend/ (React app)
tests/             test projects mirroring src/backend
integrations/      OpenTelemetry Collector configs per target (azure, linux, docker, postgres, sqlserver)
samples/           instrumented sample app and telemetry generator
deploy/            Dockerfile, docker-compose.yml, reverse-proxy examples
marketing/         the brand kit (logos, icons, palette, guide), the source of the app's brand
scripts/           build, test, and local-stack helpers
```

Every folder has a `README.md` stating its purpose. Read it before adding files there. Do not create new top-level
folders without updating this map.

## 4. Architecture rules

- Modular monolith. Modules: `Core`, `Ingestion`, `Storage`, `Query`, `Alerting`, `Access` (ADR 0008), `Agents`
  (ADR 0019), `Uptime` (ADR 0049), and `Mcp` (ADR 0084). Host: `Api`.
- Modules reference `Veyra.Core` only. Modules never reference each other. `Veyra.Api` is the only composition root.
- Cross-module communication goes through interfaces or messages defined in `Veyra.Core`.
- Each module owns its configuration section, its database schema objects, and its migrations.
- Ingestion must be bounded: queues have limits, backpressure is explicit, and telemetry-loss behaviour is documented.
- Nothing in the backend may depend on a Veyra-specific client SDK existing in monitored applications.
- The frontend talks to the backend only through the public REST API. No server-rendered pages.
- Secrets never go in code, config files, or documentation. Use environment variables and document them in
  `deploy/.env.example`.

## 5. Coding conventions

### C# / .NET

- Target `net10.0`. `Nullable` and `ImplicitUsings` enabled. `TreatWarningsAsErrors` on.
- File-scoped namespaces. One public type per file. `record` for immutable data.
- Async methods end in `Async` and accept a `CancellationToken`.
- Use `ILogger<T>` with structured message templates. Never string-interpolate log messages.
- Follow `.editorconfig`. Run `dotnet format` before committing.
- Write code for human readers: blank lines between members and logical steps, braces always, one argument per
  line when a call wraps. See `docs/guides/coding-standards.md`.
- XML comments on every public and protected member, and on internal members whose purpose is not obvious.
  Comments explain why, not what.
- Tests: xUnit. Unit tests have no I/O. Integration tests use Testcontainers for PostgreSQL.
- Test names: `Method_Scenario_ExpectedResult`.

### TypeScript / React

- Strict TypeScript. Function components and hooks only. No `any` without a comment explaining why.
- Co-locate component, styles, and tests. Follow ESLint and Prettier configs in `src/frontend`.
- TSDoc comments on every exported component, hook, function, and type, with props documented field by field.
- Every screen must be responsive on desktop (1440 px and a wide 2560 px), tablet, and phone, work in light and dark
  themes, and be keyboard accessible.
- Every tile explains itself with a question mark (`HelpTip` in `src/ui`), and every alert rule says what its alert
  means and how to fix it.
- Every tile, figure, chart, and row that has more behind it opens it when clicked, keeping the time range. Every
  mark of a chart that stands for more opens it: a heat map cell, a dot, a bar, a span, an attribute (ADR 0058).
- Every page drilled into shows the way back: its trail, and "← where you came from" when opened from elsewhere. The
  view (area, pick, sort, filters) is in the address, so Back returns to it exactly.
- Monitoring screens use the whole window on large screens: no fixed maximum width; instruments grow with it.
- Every warning and error leads to what it means and how to fix it: its alert, or its rule's page
  (`/alerts/rules/:rule`). A link to a part of a screen scrolls to it and pulses it (`ui/useHashPulse.ts`).
- Every monitoring screen honours Simple and Advanced: parts only Advanced shows carry `advanced-only` under a
  root with `data-view`. Rows are never hidden in the browser; the server filters them.
- Simple is short: the name and its state, at most four figures that say whether it is healthy, at most one chart,
  and what needs you with how to fix it. Inventories, histories, breakdowns, configuration, logs, timelines, and
  Veyra's own plumbing are Advanced.
- Every chart shows the values under the pointer, and the keyboard reaches them.

### General

- Markdown for all documentation. Mermaid for diagrams.
- Line endings LF. UTF-8. See `.gitattributes`.
- Prefer small, focused changes. Do not reformat files you are not otherwise changing.

## 6. Commands

To be kept current as the solution grows. Run from the repository root.

```
bash scripts/check.sh --e2e
dotnet build src/Veyra.sln
dotnet test  src/Veyra.sln
dotnet format src/Veyra.sln --verify-no-changes
cd src/frontend && npm ci && npm run lint && npm run format:check && npm test && npm run build && npm run test:e2e
docker compose -f deploy/docker-compose.yml up
```

`scripts/check.sh` runs CI's Backend and Frontend jobs here, formatting first; `--e2e` adds the end-to-end tests.
Nothing is pushed until it passes: a push that CI fails is not done.

## 7. Decisions and documentation

- Any choice that is hard to reverse (framework, storage, protocol, auth model, public API shape) needs an ADR in
  `docs/adr/`. Use the template in `docs/adr/README.md`. Number sequentially. Never edit an accepted ADR;
  supersede it.
- Behavioural changes update the relevant page in `docs/`. A feature is not done until its documentation is.
- Keep `README.md` truthful about what exists. Do not describe unreleased features as available.

## 8. Git rules

- Branch from `main`. Branch names: `feature/<short-name>`, `fix/<short-name>`, `docs/<short-name>`.
- Every commit belongs to a Throughly work item. The commit title is `#<work item key>: type(scope): summary`,
  for example `#VEY-42: feat(ingestion): accept OTLP logs over HTTP`. The rest follows Conventional Commits:
  imperative mood, 72 characters max for the summary, body explains why. Types: `feat`, `fix`, `docs`, `refactor`,
  `test`, `build`, `ci`, `chore`.
- **No trace of AI tooling in git history.** Commit messages, commit trailers, and pull request descriptions must
  not contain `Co-Authored-By` lines naming an AI, "Generated with ...", "AI-assisted", or similar. Write commits
  in the project's own voice as the author would.
- Do not commit tool-specific files or folders (`.claude/`, `.cursor/`, `CLAUDE.md`, `.aider*`, and similar).
  They are ignored in `.gitignore`; keep them that way.
- Do not commit, push, tag, or open pull requests unless explicitly asked to.
- Pull requests are squash-merged. The pull request title is the commit title, including the work item key.
- Never rewrite history on `main`. Never force-push shared branches.

## 9. Working style for agents

- Read this file, then the `README.md` of the folder you are working in, before changing anything.
- Follow the existing structure. If the structure is wrong, say so and propose a change rather than working around it.
- When a task is ambiguous in a way that changes the result materially, ask. Otherwise decide, state the assumption,
  and continue.
- Work test-driven: a failing test first, then the code, then refactor. A bug fix starts with a failing test.
- For a longer session, set a plan in Throughly on the work item first, and report each step as it starts and ends.
- Audit every work item before closing it, using the checklist in `docs/guides/methodology.md`, and post the result
  on the work item.
- Finish the whole task, including tests and documentation. Report honestly what was not done or not verified.
- Do not add dependencies without stating why the standard library or an existing dependency is insufficient.
- Do not add features, abstractions, or configuration beyond what the task requires.

## 10. Definition of done

A change is done when:

1. It builds with zero warnings, all tests pass, and CI is green.
2. New behaviour has tests at the appropriate level.
3. Documentation and, if applicable, an ADR are updated.
4. `README.md`s and this file still describe reality.
5. No secrets, no generated artifacts, and no tool-specific files are included.
6. The audit at the end of the work item has passed.
7. The Assistant entry of every page the change touches says what the page now shows (ADR 0070).
