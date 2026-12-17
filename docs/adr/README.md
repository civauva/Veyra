# Architecture Decision Records

An ADR captures one significant decision: the situation, the choice, the alternatives, and the consequences.
ADRs are numbered sequentially and are immutable once accepted. To change a decision, write a new ADR that
supersedes the old one and update both status lines.

| # | Title | Status |
| --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-backend-aspnet-core-net10.md) | Backend: ASP.NET Core WebAPI on .NET 10, modular monolith | Accepted |
| [0003](0003-storage-postgresql.md) | Storage: PostgreSQL | Accepted |
| [0004](0004-frontend-react-typescript.md) | Frontend: React + TypeScript with Vite | Accepted |
| [0005](0005-license-apache-2.md) | License: Apache 2.0 | Accepted |
| [0006](0006-deployment-docker-compose.md) | Deployment: Docker Compose with Veyra and PostgreSQL | Accepted |
| [0007](0007-home-dashboards-blocks-and-groups.md) | Home dashboards on a shared block and group model | Accepted; its top bar superseded by 0013, its shell split by 0021 |
| [0008](0008-authentication-roles-and-ingestion-keys.md) | Authentication, roles, and ingestion keys | Accepted |
| [0009](0009-alert-notifications.md) | Alert notifications: channels, a delivery outbox, and the webhook payload | Accepted; its two levels superseded by 0061; one message per alert event by 0064; every channel hearing every alert by 0065 |
| [0010](0010-metrics-storage.md) | Metrics storage: series and points in PostgreSQL | Accepted; its restart rule for database servers superseded by 0033 |
| [0011](0011-two-factor-sign-in.md) | Two-factor sign-in, sessions, and sign-in history | Accepted |
| [0012](0012-metric-alert-rules-and-alert-subjects.md) | Metric alert rules, alerts on hosts, and alert history | Accepted; its two levels superseded by 0061 |
| [0013](0013-left-sidebar-navigation.md) | Left sidebar navigation | Accepted; the Forecast look's shell since 0021 |
| [0014](0014-trace-storage.md) | Trace storage: spans in PostgreSQL | Accepted |
| [0015](0015-query-speed-budgets-and-counts.md) | Query speed: budgets, pre-counted logs, and metric rollups | Accepted; budgets added by 0060 |
| [0016](0016-word-search-by-hour.md) | Word search by hour | Accepted |
| [0017](0017-settings-in-the-admin-ui.md) | Settings in the admin UI | Accepted |
| [0018](0018-databases-and-containers.md) | Databases, containers, and Windows hosts | Accepted; its query events superseded by 0020 |
| [0019](0019-veyra-agent.md) | The Veyra agent: monitoring targets set up from the GUI | Accepted |
| [0020](0020-full-sql-server-monitoring.md) | Full SQL Server monitoring: scope, live view, drill-down, activity store | Accepted |
| [0021](0021-looks.md) | Looks: one app, several ways to show it | Accepted; City a variant of Console by 0053; Console's menu superseded by 0058 |
| [0022](0022-shared-time-live-and-search.md) | One time range, live updates, search across signals, and resource lists | Accepted; its Resources menu superseded by 0058 |
| [0023](0023-overview-figures.md) | The Overview's figures: ingest counts, availability, jobs, and databases across servers | Accepted; availability counts Critical alerts by 0061 |
| [0024](0024-log-queries-saved-views-export.md) | Log queries, saved views, levels, host, and export | Accepted; its refusal of OR and NOT superseded by 0060 |
| [0025](0025-sql-server-overview-and-backup-history.md) | A SQL Server's overview, backup history, and coverage | Accepted |
| [0026](0026-incidents.md) | Incidents: grouped alerts, acknowledge, runbooks, and what surrounds them | Accepted; resolving with the last alert and acknowledging without effect on messages superseded by 0064 |
| [0027](0027-job-runs.md) | Job runs: recognised from telemetry, SQL Server Agent first | Accepted |
| [0028](0028-integrations.md) | Integrations: setup wizard, modules, probes through the agent, and versioned templates | Accepted |
| [0029](0029-console-remaining-screens.md) | Console traces, metrics, alerts, and settings; Console the default look | Accepted |
| [0030](0030-versions-and-release-notes.md) | Versions, release notes in the app, and the notice of a newer version | Accepted |
| [0031](0031-ignoring-alerts.md) | Ignoring an alert on one line, on one target, or everywhere | Accepted |
| [0032](0032-veyra-watches-its-agents.md) | Veyra watches its agents, so people do not have to | Accepted |
| [0033](0033-server-totals-restart-when-they-fall.md) | A database server's running totals restart only when they fall | Accepted |
| [0035](0035-trace-insights.md) | Trace insights: N+1 queries and where a route's time goes | Accepted |
| [0036](0036-issues.md) | Issues: errors grouped by kind and place, and regressions after a release | Accepted |
| [0034](0034-code-sources.md) | Code sources: the code around a stack frame, and how often it failed there | Accepted |
| [0037](0037-weekly-digest.md) | The weekly digest: alerts, job runs, and Veyra's own use, by email once a week | Accepted |
| [0038](0038-browser-ingestion.md) | Browser ingestion: send-only keys per app, allowed sites, limits, and personal data removed | Accepted; its separate endpoint superseded by 0087 |
| [0039](0039-stored-n-plus-one-findings.md) | Stored N+1 findings: since when, gone, and back, from the reads every 5 minutes | Accepted |
| [0040](0040-programs-on-a-host.md) | Programs on a host: processes added up per program in the Collector, the biggest 20 read | Accepted |
| [0041](0041-audit-trail.md) | The audit trail: audit.* records apart from the logs, append-only, hash-chained, a year | Accepted |
| [0042](0042-browser-metrics.md) | Browser metrics: deltas added up into one series per page, and Web Vitals per page | Accepted |
| [0043](0043-topology.md) | Topology: calls counted per minute from spans; a map in columns with health and blast radius | Accepted; its tab and editing by Editors superseded by 0046, its model shared with the city by 0052 |
| [0044](0044-query-tuning-advisor.md) | Query tuning advisor: rules over plans and figures, per statement and per server | Accepted |
| [0045](0045-data-flow.md) | Data flow: ingestion measured in memory per sender and queue; background work reports its runs | Accepted; its tab superseded by 0046 |
| [0046](0046-overview-tiles.md) | Overview tiles: a board of sized tiles that people arrange, with the map and the data flow on it | Accepted; the map's and the flow's sizes superseded by 0048, heights added by 0050 |
| [0047](0047-teams-and-access.md) | Teams and access: scope, areas, sensitive data per team; teams add up; View as | Accepted |
| [0048](0048-map-and-flow-zoom.md) | The map and the data flow fitted to their box, with zoom, pan, and smaller tiles | Accepted; on phones amended by 0052; the expanded map's height superseded by 0075 |
| [0049](0049-uptime-checks.md) | Uptime checks: Veyra checks targets itself, and watches Windows services through the agent | Accepted; what a check watches added by 0051 |
| [0050](0050-overview-tile-heights.md) | Overview tile heights: a share of the visible page, per tile | Accepted |
| [0051](0051-what-a-check-watches.md) | What a check watches: a service or a host, and one meaning for "service" | Accepted |
| [0052](0052-one-model-for-map-and-city.md) | One model for the map and the city | Accepted; its grid of districts and pins to lots superseded by 0073 |
| [0053](0053-city-a-variant-of-console.md) | City, a variant of Console | Accepted; its drop-down menus superseded by 0058 |
| [0054](0054-hide-empty-panels.md) | Hide empty panels, or show them all | Accepted |
| [0055](0055-a-block-the-same-as-another.md) | A block the same as another | Accepted |
| [0056](0056-large-traces.md) | Large traces: repeated spans fold on the server, N+1s say how to fix them | Accepted |
| [0057](0057-trace-list-sorts-by-every-column.md) | The trace list sorts and filters by every column | Accepted |
| [0058](0058-navigation-by-things-and-areas.md) | Navigation by things and areas, with a short Simple and a deeper Advanced | Accepted |
| [0059](0059-failed-job-alerts.md) | A failed job raises an alert on the job | Accepted |
| [0060](0060-log-queries-to-replace-seq.md) | Log queries to replace Seq: one query tree, alerts on it, counts by property, event types, and rules | Accepted; its Admin choice of indexed properties superseded by 0063 |
| [0061](0061-alert-levels.md) | Alert levels: Critical, Warning, and Advice | Accepted |
| [0062](0062-an-opened-line-explains-itself.md) | An opened log line explains itself and says how often it came | Accepted |
| [0063](0063-automatic-indexed-properties.md) | Veyra chooses the indexed properties from the queries people run | Accepted |
| [0064](0064-fewer-alert-messages.md) | Fewer alert messages: one per incident, a wait, reminders, and acknowledge | Accepted |
| [0065](0065-who-hears-an-alert.md) | Who hears an alert: team channels, areas, following a thing, and quiet hours | Accepted |
| [0067](0067-one-advice-list.md) | One Advice list: alerts, N+1 findings, SQL Server findings, and tuning advice | Accepted |
| [0068](0068-where-blocks-run.md) | Where blocks run, when two database blocks are one, and watching a block from the map | Accepted |
| [0069](0069-details-of-a-flow.md) | Details of a flow on the map: sample calls per minute, and one read for a line | Accepted |
| [0070](0070-the-assistant.md) | The Assistant: each page explained from its own figures, with links the person may open | Accepted; its panel and marks superseded by 0071 |
| [0071](0071-the-assistant-guides-through-the-page.md) | The Assistant guides through the page: a miniature, its parts, a walk, and one line on how it stands | Accepted |
| [0072](0072-display-names-and-editing-a-thing.md) | Display names, and editing a thing from its page | Accepted |
| [0073](0073-one-arrangement-for-map-and-city.md) | One arrangement for the map and the city: groups and blocks placed once, moved and resized in both | Accepted |
| [0074](0074-map-layout-modes.md) | Map layouts: fixed, fixed with new blocks, and open with quiet blocks and what is new | Accepted |
| [0075](0075-expanded-map-fills-the-window.md) | The expanded map fills the window, its zoom held while it is edited | Accepted |
| [0076](0076-updating-agents.md) | Agents updated by a line on their machine, keeping their key; advice on outdated agents | Accepted |
| [0077](0077-agent-cost.md) | Agents send their own CPU and memory; kept in memory by key and shown on their card | Accepted |
| [0078](0078-topology-maps-apart-from-the-dependency-map.md) | The dependency map is observed only; topology maps are designed, linked live, grown from it | Accepted |
| [0079](0079-topology-maps-access-and-city.md) | Topology maps have their own access area; the City draws one; the dependency map is observed only | Accepted |
| [0080](0080-topology-map-tools.md) | Topology map tools: select, resize, detect, group, arrange, with block sizes and pins | Accepted |
| [0081](0081-overview-opens-with-the-answer.md) | The Overview opens with the answer: a hero, problem cards, and what is coming | Accepted; its Simple board superseded by 0082 |
| [0082](0082-simple-shows-what-needs-you.md) | Simple shows what needs you: lists ask the server, one list on the Overview | Accepted |
| [0083](0083-silent-servers-and-the-error-watch.md) | Silent servers and the error watch: alert when a block stops reporting; catch errors 825 and 833 | Accepted |
| [0084](0084-mcp-server-for-ai-agents.md) | An MCP server for AI agents: read-only tools through the public API, agent keys, masking, audit | Accepted |
| [0085](0085-watch-a-sql-server-now.md) | Watch a SQL Server now: the live read every 5 seconds for 10 minutes, by a click | Accepted |
| [0086](0086-where-the-time-went.md) | Where the time went: a click as a span, the split by layer, a catch list, and a rate per action | Accepted |
| [0087](0087-front-ends-one-address.md) | Front ends: one address for every sender, browser data marked by Veyra, and a set-up check | Accepted |

## Template

```markdown
# NNNN. Title

Date: YYYY-MM-DD
Status: Proposed | Accepted | Superseded by NNNN | Deprecated

## Context

What situation forces this decision. Constraints, requirements, and facts, not opinions.

## Decision

What we chose, in one or two sentences, then the details that matter.

## Alternatives considered

Each option with the main reason it was not chosen.

## Consequences

What becomes easier, what becomes harder, and what we commit to maintaining.
```
