# Changelog

Every release of Veyra, newest first. The app shows these notes behind its version, and offers to reload when a newer
version is running. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions
follow [Semantic Versioning](https://semver.org/): each release has a heading `## [version] - date`, an optional
sentence, and its changes under Added, Changed, Fixed, or Removed, one line a change. See
`docs/guides/releasing.md`.

## [Unreleased]

### Changed

- **One address for every sender**: a browser app sends to the same address as servers, `/v1/logs`, `/v1/traces`,
  `/v1/metrics`, and reads its clicks at `/v1/config`; Veyra tells it by its `vbk_` key. `/browser/v1` still works.
- **Front ends** is a page of its own in Inventory. Admins add a web app there in three steps: name it and say where
  it runs, put the address and key in the app, and open it; the sheet turns green when the first page arrives, or
  names a refused site with a button that allows it. Settings → Browser apps now points there.
- A front end can run **on my machine**: any port of localhost, 127.0.0.1, and [::1], with no site listed.

### Fixed

- **Clicks from any browser setup**: Veyra marks everything a browser key sends as the browser's, so clicks and the
  split by layer show even when the page built its own resource without `telemetry.sdk.language`.
- **Web Vitals in the SDK's default form**: cumulative histograms and sums from a browser are turned into deltas per
  page load instead of being refused.
- In **Where the time went**, a long name without a space, such as a stored procedure's, no longer pushes the steps
  out of the card: it breaks inside its step, and a span's details show the whole name.
- **Every screen scrolls to its end**: Front ends, Uptime checks, a check's page, Advice, and the Audit trail in both
  looks, and an integration's page, a job's page, Settings, and an incident's confirmation in Forecast were cut off
  below the window, on a phone above all.
- In **Metrics**, choosing a service or host keeps the chart and its choices on screen, dimmed, while the next chart
  is read, so a host being typed is no longer wiped out by the service chosen just before.

## [0.6.16] - 2026-12-15

The lists open again in Simple.

### Fixed

- **The lists open again in Simple**: Services, Databases, Hosts, and Containers crashed with a page error when
  something needed you; the Assistant took each fresh copy of a list's reading as a change and drew the page
  without end.

## [0.6.15] - 2026-12-15

Old AI agent calls are cleaned up again.

### Fixed

- **AI agent calls are cleaned up**: answers older than 7 days and calls older than 90 are removed every day, as
  ADR 0084 says. Since 0.6.12 the cleanup failed and kept them.

## [0.6.14] - 2026-12-15

See where a click's time went, layer by layer; alerts, incidents, and notifications call things by their display names.

### Added

- **Where the time went** (ADR 0086): a trace opens with one bar of its time by layer — the browser, the network, the
  backend, the database, and other calls — split from the spans' durations only, with the largest named. A click in a
  browser app is traced from the click to the first paint with `trackAction`, and its spans are coloured by layer.
  Under the bar the time is drilled into one step at a time, from a layer to a request's services, databases, and
  outside calls, down to a span's details; steps stand side by side with arrows, fold into rails, or show one at a
  time on a phone. See the
  [guide](docs/guides/where-the-time-went.md).
- **Clicks of a browser app**: its service screen splits each action at p50 and p95 from its newest click traces.
  A share of each action's clicks is traced, about 30 an hour, adjusting itself, or fixed by an Admin per app.
- **Catch rules**: trace the next clicks of an action, or only your own with **Trace me**, until the rule caught
  enough or its time is up.

### Fixed

- **Explore keeps its cards apart**: on the Traces and Metrics tabs the figures, the charts, and the list no
  longer touch; they keep the gap they have on their own pages.
- **Alerts name things by their display names**: a service, host, database server, or container with a display name
  is called by it in alert titles, in what an alert means, on the Overview's problem cards and tiles, on the alert
  and incident pages, in incident titles, and in notifications: webhook text, incident documents, and emails. Links,
  commands, scripts, and a webhook document's `block` keep the name in telemetry.

## [0.6.13] - 2026-12-15

Watch a SQL Server now: its Live tab reads every 5 seconds for 10 minutes, and long queries show reliably.

### Added

- **Watch now on a SQL Server's Live tab** (ADR 0085): its agent reads what runs every 5 seconds instead of every 30,
  for 10 minutes, then goes back by itself; **Keep watching** adds 10 minutes, **Stop** ends it. Only that read runs
  more often, measured at about 64 ms of CPU a read, so a watch costs the server about 1.3% of one core while it runs.
  Everyone on the tab sees the watch; starting it needs Edit on Databases.
- **Agents keep their place in SQL Server statement text across restarts**: after the agent's Collector restarts, for
  a watch, a probe, or a changed setting, it reads on from where it was instead of reading all statements' text again.

## [0.6.12] - 2026-12-15

AI agents read Veyra over MCP, safely and watched live; a server that goes silent raises an alert.

### Added

- **An alert when a server or host stops reporting** (ADR 0083): after 5 minutes without figures, a database server
  or host raises **Not reporting**, saying why as its agent sees it: it cannot reach the server, the server refuses
  its login or certificate, or the agent stopped, with the agent's own error. When an agent stops, one alert goes on
  its host and names the servers that went silent with it. While a block is silent its other alerts stay open, and
  the maps, the City, and its page show it silent and since when.
- **Errors 825 and 833 are caught** (ADR 0083): the login script adds a small error watch, `veyra_errors`, which the
  agent reads with template 0.3.3. **Disk read retried** (825) is Critical at once; **Slow disk I/O** (833) warns at
  one an hour. A server's Coverage says **Error watch · Not set up** until the login script is run again.
- **AI agents can read Veyra over MCP** (ADR 0084). An Admin turns on **Settings → AI access** and makes a key per
  agent: the team it reads as, what sensitive data it may see, how long it lasts, and where it may connect from.
  Claude Code, Claude Desktop, Cursor, and VS Code connect to `/mcp` and get thirty read-only tools over alerts,
  incidents, issues, logs, traces, services, hosts, databases, metrics, advice, jobs, and checks, to find a cause
  and propose a fix. Agents never change anything; Settings, keys, users, and the audit trail are out of reach;
  every answer is masked, marked as data, and cut at 64 KB. See `docs/guides/ai-agents.md`.
- **See what each agent did, live** (ADR 0084). **Activity**, beside the keys, adds up the calls by hour, key, and
  tool, with what was refused, read, and masked, and lists every call as it happens; a call opens with its
  arguments and the exact answer the agent got. Calls are kept 90 days, answers 7 days, and each is in the audit
  trail.

### Changed

- **Explore reads from the top down**: the filters sit under the query in its card, the levels are pills under the
  log volume with their counts, each showing only its lines, and one card switches between the lines and their event
  types, whose templates read as text, fold when long, and show a bar per hour that opens those lines.
- **Services are called services everywhere**: the Overview tile that lists them is now **Services**, not
  Applications, and the Audit trail names the sender a Service. The tile keeps its place on saved boards.
- **Filters sit in the card they narrow, and screens share one head** (VEY-241): Explore's trace filters sit under
  the query, as its log filters do, and its Metrics find box too; the search and switches of Uptime checks, Inventory,
  Services, Hosts, and Databases sit in their list's card under its title; selects read as pills everywhere. Uptime
  checks, Notifications, and the Audit trail open with the same head as Explore and Jobs: the name with its badges, one
  sentence, and the actions at the right; the Audit trail's records and their filters share one card.
- **Times say the day first** (VEY-241): an issue's first and last seen, its routes and samples, and an alert's Logs
  around this read as `Today 07:34` or `Nov 9 07:34`, without milliseconds.
- **Simple shows what needs you, on every page** (ADR 0082). The Overview's Simple board is one list, **What needs
  you**: every service, host, container, database server, job, or check in trouble, worst first, each opening the
  fix, with how many more are fine. The Services, Hosts, Containers, Databases, Jobs, and Metrics lists show what
  needs you in Simple, with **Show them all**. Every page keeps Simple to four figures and one chart: histories,
  logs, inventories, and settings moved to Advanced, such as a job's Runs, an incident's Timeline, a host's Programs,
  a service's Logs, and a SQL Server's Jobs, Events, and Server areas.
- **What fixes it comes into Simple**: an incident says how to fix its likely cause, a SQL Server lists its open
  alerts with their fixes, and the SQL Server integration page says what is broken and how to fix it.

### Fixed

- **The City look's top bar fits on Linux.** Where fonts run wider, as on Linux, the bar ran 52 px past a 1440 px
  window; below 1680 px the view switch now shows its eye alone, with its name in a tooltip, as on a phone (VEY-243).
- **Teams keep to what they may read everywhere** (VEY-245): an alert rule on a log query keeps to its author's
  environments, blocks, and visible fields; only someone who sees every environment and block sets or undoes an
  ignore, which silences a rule everywhere; an issue's message is hidden with log bodies or request details; and the
  code inspector reads only source files, and only for people who see request details.
- **Keys send only what is theirs, and one broken rule no longer stops the others** (VEY-247): a browser app's key can
  no longer write to the audit trail or send the agents' records, and only an agent's key answers a connection probe;
  such records are refused and counted on Data flow. Each alert rule runs on its own, so one that fails is logged and
  the rest still run. The audit trail catches removed newest records, keeps a record from the future at its arrival
  time, and its nightly check runs even when partition upkeep fails. Log lines are capped like spans (128 attributes,
  4 KB values, 64 KB body), a map with a repeated key no longer fails a request, uptime checks refuse cloud metadata
  addresses written in IPv6 too, browser visitors are counted per app and per IPv6 /64, one person may hold at most
  10 live streams, and a notification claimed 10 times without finishing fails for good. Docker Compose now passes
  `VEYRA_AUDIT_RETENTION_DAYS` and `VEYRA_OIDC_CLIENT_SECRET` on, and the deployment guide says how to protect the
  unencrypted Data Protection keys.
- **No glued or cut words** (VEY-241): an N+1 finding shows its route with its environment on one line and the
  statement under it; SQL Server's Core counters keep each change under its value; Waits and Storage stack their bars
  in a narrow card, with whole wait names in mono; the week of backups sits in one row.
- **Advanced parts no longer show in Simple** on a trace, a PostgreSQL server, a SQL statement, the Metrics, and
  the Forecast look's alert, log, and trace screens, which did not say the view on their page.
- **A backup's waits have a row under Statements that waited.** SQL Server gives BACKUP, RESTORE, and DBCC no query
  hash, so a dark cell of Waits by hour could list nothing; such work is now a row of its own command with the program
  that ran it, and a backup opens the server's backups. An empty pick says why the map can still show waits (VEY-244).
- **The Topology tile fits its map into the tile.** On an Overview tile with a height, the topology map was drawn as
  tall as the Topology page allows and the tile cut off its bottom; it is now fitted into the tile, as the Dependency
  map tile is (VEY-239).
- **The Uptime tile's counts stand clear of its header.** Down, Waiting, Up, and Paused sat right on the line under
  the tile's title; they now have the same room above them as below the list (VEY-239).
- **Sign-in, single sign-on, and sessions are harder to abuse** (VEY-246): single sign-on matches an account by email
  only when the provider verified it, and never an Admin's or one with a second factor; it can no longer take the
  Admin role from the last Admin; wrong passwords sent at once all count toward the lock, and so do wrong passwords
  when changing the password or the second factor; an account takes at most five codes a minute; an IPv6 network
  shares one sign-in limit; a sign-in can no longer be sent to another site; recovery codes are stored salted and
  slow to search; a session ends after 30 days however busy (**End every session after** on Settings); Veyra believes
  forwarded addresses only from its proxy's networks (`VEYRA_TRUSTED_PROXIES`); and Caddy sends
  `Strict-Transport-Security`.

## [0.6.11] - 2026-12-13

The Overview opens with the answer, charts that are calm and say what they show, topology maps you can edit with
proper tools, and a SQL Server Performance chart that leads into the moment.

### Added

- **The Overview opens with the answer**: one sentence says whether anything needs you, beside a ring of every thing
  watched, with a line that says whether you can trust it; at most two cards, one per incident, with how long, what
  it means, its figures or chart, who is on it, Take it, and the next step; the rest in one row; Coming up, a disk
  filling or a certificate expiring, below everything; in Advanced, what changed since you last looked.

- **An alert leads to its rule**: a card on the Overview, an alert's page, the ignore menu, and the rule's page open
  Settings at just that rule, where Admins change when it warns and when it is critical; everyone else opens the
  rule's page.

- **Built-in rules show what is happening now**: a rule with alerts open now comes first, in the colour of its worst
  one and with how many are open; rules with alerts earlier in the period follow; a rule that raised none fades.

- **Performance on a SQL Server's Overview leads into the moment**: CPU, memory, and waits in short and in one chart,
  waits on a scale of their own; the range's alerts and server events marked where they happened; a click on an hour
  or a mark, or a drag, picks a window that says how it went, lists what went wrong in it, and opens its sessions,
  statements, waits, blocking, and events.
- **Topology map tools**: select many with Shift, Ctrl, a box, or Ctrl+A and move them together; resize blocks and
  zones from eight handles; snap to a grid and to other blocks with guides; line up, spread, make the same size, put
  in a zone, copy, paste, and duplicate from a strip, a right-click menu, or the keyboard; Find, a minimap, and a sheet
  of shortcuts.
- **Detect on topology maps**: calls seen between blocks on the map are drawn dashed while editing and kept with a
  click; what calls a block is suggested as well as what it calls; Add all, Link for blocks named like one seen, Bring
  in its neighbours, and a check for cards on one another, blocks outside their zone, and lines with no calls.
- **Group and Arrange**: zones made by system, tier, call clusters, host, or environment, and the map laid out by its
  calls, in a grid, or tidied, each shown Before and After first and applied as one Undo; blocks can be kept in place.

### Changed

- **Calmer charts that say what they show**: lines are smooth, and a line of more minutes than the chart has room for
  is drawn through their average with a faint band for the lowest and highest; a rule's levels tint the chart amber
  and red instead of dashed lines in the legend; an alert's chart says in one sentence where it stands now and how
  long it was above its level; the readout sits beside the pointer; labels never cover one another.
- **SQL Server Performance zooms**: drag across the chart, press + and −, or use Ctrl with the wheel; the zoom is in
  the address and its chip takes it out. Its issues are one lane of dots, red when one is critical; waits are a line
  of their own colour.
- **The default Overview boards**: Simple lists the databases, applications, and infrastructure; Advanced adds the
  map and the checks. The figures, Needs attention, the activity, and Veyra's own tiles stay in Customize.

### Fixed

- **A SQL Server's Server area no longer counts database alerts it never shows**: an integrity check overdue, a database
  offline, and damaged pages light Storage, which shows each database's, instead of Server.
- **The Performance chart no longer counts routine SQL Server events as issues**: system_health's heartbeat, network
  records, and the agent's own logins, which the server rates ok, are left out; an event is named by what it means,
  and the same event again within minutes is one issue that counts them.
- **A SQL Server's Performance tile says more**: memory is what SQL Server has committed, so it no longer reads 0%
  when the receiver answers 0 KB; the scale fits the values instead of always reaching 100%; and a gap in the data is
  left empty instead of filled with a wedge, in every chart.
- **Adding a suggestion while editing a topology map shows what it did**: it leaves the list, the page says it is
  drawn until saved, the block it added comes into view in a place no other block covers, and a second click no
  longer adds it twice.

## [0.6.10] - 2026-12-11

Topology maps you draw and keep, the City drawn from one, a dependency map that shows only what Veyra sees, and
agents you can update in place.

### Added

- **Topology maps.** Draw and keep maps of your systems apart from the dependency map: zones, blocks telemetry cannot
  see, and the blocks Veyra sees, linked so they show their health. Maps → Topology holds them; a map never changes by
  itself, and suggests the dependencies seen that it does not draw. The catalog kept on the dependency map becomes the
  first map.
- **The dependency map's own page.** Maps → Dependency map shows it filling the window, and **+ Add to topology** adds a
  selected block or group, with what it calls or what calls it, to a topology map.
- **A Topology tile** on the Overview draws a chosen topology map, in Simple and Advanced.
- **Update an agent in place.** An outdated agent's card on Settings → Agents gives the line that updates it on its
  machine, with no new code: its key, settings, and database servers stay, and if the new version does not keep
  running, the previous one comes back. On an Azure VM, Run command runs it without signing in.
- **Advice on outdated agents.** The Advice list and the host's page say when a Veyra agent runs an older release than
  this Veyra installs, with how to update it. It is never sent as a message.
- **What an agent costs.** Each agent's card on Settings → Agents says how much CPU and memory it uses on its machine,
  measured by the agent itself every minute.
- **A wider, clearer flow panel.** The panel beside the full map can be made wider by dragging its left edge, and a
  selected flow's calls show their duration, short error type, route, statement, and message whole, with all of it on
  hover.
- **More in the weekly digest.** Each slow service's slowest route, what each SQL Server waited on most, and the SQL
  Agent jobs that ran late, each linking to its page on the week.
- **The City draws a topology map.** Its zones are districts and its blocks buildings, where the map puts them; a block
  Veyra does not see stands as glass. **Map** above the city chooses which, and people who may edit topology maps move
  buildings and districts there and save the map.
- **A Topology maps area in Teams and access.** A team may view or edit the topology maps apart from the dependency
  map. Teams that saw the dependency map can view the topology maps.
- **Same as on Settings → Topology.** A block's row joins it to the block it really is.

### Changed

- **The dependency map is observed only.** It is laid out from telemetry and no longer edited: lines, blocks, and
  criticality drawn by hand, places, and layouts are on the topology maps. Admins still hide blocks from its panel, and
  set systems, hidden blocks, and same as on Settings → Topology, which no longer lists connections or criticality.
- **Topology** in Teams and access is now called **Dependency map**.

### Fixed

- **Security:** .NET packages move to 10.0.16, past two denial-of-service advisories in 10.0.14
  (CVE-2026-128145 and CVE-2026-136568).
- **Agents no longer show as Newer than Veyra expects** when they run its release: OpenTelemetry's 0.140.0 Collector
  reports 0.140.1, and versions now compare by release.

## [0.6.9] - 2026-12-09

The map keeps to the layout you choose, fills the window when expanded, and marks what is new and what went quiet.

### Added

- **Map layouts.** Admins choose how much telemetry may change the map and the city: **Fixed** keeps it as
  arranged and lists what arrives since; **Fixed, new allowed** gives a new block a free place, marked New, to keep,
  move, or hide; **Open** marks what is new in the last day.
- **Quiet blocks.** A block with no calls in the range stays on its place, faded, saying how long it has been quiet,
  for 7 days on an open map. A note above the map counts what is new and what went quiet.

### Changed

- **The expanded dependency map fills the window.** Its frame reaches the bottom of the screen, with the map fitted
  and centred in it, instead of ending where a wide map did. While the map is edited its zoom holds still.
- **Lines at right angles.** The map's lines run across and down with rounded corners.

## [0.6.8] - 2026-12-09

The map and the city share one arrangement, and everything in them can be moved.

### Changed

- **One arrangement for the map and the city.** A group stands in the same place, at the same size, in both
  pictures, and its blocks stand alike inside it. Moving or resizing something in one moves it in the other.
- **Move, resize, and rename groups.** On the map and in the city, drag a group by its name or resize it by its
  corner, or use the arrow keys (Alt with them resizes). Double-click a group's name to rename it: a system, a host's
  display name, or an environment's label.
- **Edit the city as the map.** Buildings and districts move by dragging; Put back and Arrange work in both.
  Put back replaces Pin; old pins are no longer read.

## [0.6.7] - 2026-12-08

The Assistant guides you through every page, and things can carry the names people know them by.

### Added

- **Display names.** An Admin can give any service, host, database server, or container a name people know it by,
  such as "Orders database" for `sql-prod-01`. Its page, lists, the map and the sidebar show it, with the name in
  telemetry under it; nothing is renamed, so its history stays whole.
- **Edit a thing from its page.** Admins have Edit (or the key E) in a thing's header: a sheet over the page with its
  display name and, for a database server, its connection, plus links to the rest of its settings. The pencil beside
  the name renames it in place.

### Changed

- **The Assistant guides through the page.** It names the page and what it is for, draws the page in small with
  each part in its colour and number, and lists the parts with what each shows and opens. Pointing at a part outlines
  it on the page; Walk me through it steps through them. One line says how the page stands right now; the figures'
  reading waits under More about this page.
- **The Assistant on every page.** The 36 pages that had no Assistant now have one: lists, explore, things,
  alerts, incidents, issues, advice, integrations, access, audit, notifications, settings, and your account. Where a
  page holds something that needs you, its line says what and where to start.
- A database server's "Name in Veyra" is fixed once it is added, so changing it can no longer split its history; give
  it a display name instead.

### Fixed

- The Assistant on the Overview no longer says "Reading…" for ever under What to do and Related: a page about no
  single thing leaves them out, as its needs are already at the top of the panel.

## [0.6.6] - 2026-12-08

Revoked keys can be deleted for good, and the Alerts screen shows its built-in rules as cards.

### Added

- **Delete a revoked key permanently.** On Ingestion keys an Admin can delete a revoked or expired key for good, after
  a yes or no, so it leaves the list. A key that still works must be revoked first.

### Changed

- **Built-in rules as cards.** On the Alerts screen the list of alerts takes the whole width, its rows marked by
  level like every list of open alerts. In the Advanced view the built-in rules follow it as cards, the busiest
  first: how many alerts each raised, and its levels as a bar from fine to critical, each part as wide as the values
  it spans, with the value where each starts. The Simple view no longer leaves an empty column beside the list.

## [0.6.5] - 2026-12-08

An Assistant that explains a page from its own figures, failed traces that say what happened, and a map that knows
where things run.

### Added

- **A failed trace says what happened.** It opens with the error's meaning and how to fix it, the caller, service,
  and database it passed with the steps numbered, a timeline of the request with the moment it was cancelled, and the
  service's own code where the error went unhandled. A request its caller cancelled (SQL Server error 3980, in
  English and German) is recognised as one, and the database is said to be fine. The failed query names its
  database, the machine it runs on, and how many traces ran the same statement.
- **Better timelines.** A request's timeline has lanes, tall bars split into its own work, its wait, and its answer,
  round times, and the cancel as a line with its words under the axis. The waterfall draws each span's own work light
  and its wait solid, writes its time in its bar, ends a failed span in a red dot, and draws a cancel across every row.

- **The map knows where things run.** The dependency map and the city frame a service on the host its spans name,
  a database server on the machine its address names, and each machine once, whether named `app-01` or
  `app-01.corp.local`. Set `host.name` on your services to see it (ADR 0068).
- **One SQL Server, one block.** A server added on Settings joins the calls that reach its address, such as
  `tcp:sqlhost,1433` or `localhost` on its agent's machine, instead of standing beside them.
- **Watch it from the map.** A selected block offers Follow, Add uptime check, and Alert on its logs, to whoever may.
- **Select a group on the map.** A frame's heading, or a district's name in the city, selects its system, host, or
  environment: its health, its blocks, and what breaks if it fails. In edit mode, Admins mark a host's criticality,
  say which blocks run on it, and drag a heading to move the whole group.
- **Open any block or line of a map.** On a service's Dependencies, a click selects a block or a line and shows it
  under the graph: its calls, failures, and p95 against the day before, a bar per minute that opens its traces, and
  the failed calls, each opening its trace. Double-click a block, or its ↗, to open it. On the full map a line
  opens the same in the side panel (ADR 0069).
- **The Assistant.** The spark icon in the top bar, or the A key, opens a panel that says what the page answers,
  what its figures say against your alert levels, what to do about what needs you, and what is related, within your
  rights. Show me on the page numbers its parts and figures; Walk me through it goes through them one by one. The
  Overview, a service, a host, and a SQL Server are explained first; other pages say they are not explained yet
  (ADR 0070).

### Changed

- A trace is named by the request as it was asked, such as `GET /api/global-search`, even when the error page
  answered it, and a span's attribute opens the traces that carry it instead of an empty list of lines.
- **Cleaner lists of what needs you.** Each open alert starts with a small tinted mark for its level, red, amber, or
  blue, holding its picture or its number; the line under its name says the level and how long it has been open, and
  "How to fix" lines up on every row. A thing's page drops the coloured edge and the pills, and the whole row opens.
  The Overview's Needs attention and City's Needs you use the same marks.
- **A new sign-in page.** The brand side in navy with a live heartbeat, and the form on its own beside it; a band
  above the form on phones. The password has a Show button, and the page says when a code comes next.

### Fixed

- On a busy day, the traces' duration chart no longer crowds its dots into the last hours: it reads its traces
  spread over the whole range, as do its p95, its median, and the slowest services.
- On a map whose blocks are pinned, a large frame no longer covers the smaller frames inside it, so their headings
  can be clicked.
- Incidents that were open when 0.6.3 was installed now get their reminders and resolutions on channels set to one
  message per incident, and such a channel hears an incident's resolution once, not each alert's as well.
- The incident lists mark an incident that is quiet and when it resolves on its own.
- My notifications lists a followed uptime check by its name, not its ID.
- The Advice filters take less room on a phone.
- Clearing all telemetry also clears the calls the map counts.

## [0.6.4] - 2026-12-07

Veyra takes over from Seq: alerts on your own log queries, counts by a property, keep and drop rules, and event
types.

### Added

- **Alerts on your own log queries.** In Explore, **Alert on this** turns a query into an alert rule: warn or page
  when more or fewer than a number of lines match in a window, on a service or host, in your own words for what it
  means and how to fix it. The rule's page previews the last day and where it would have fired; its alerts chart the
  lines against the rule and lead to them. Rules are counted as lines arrive, so checking them costs no query.
  Editors manage them under **Your rules** on the Alerts screen (Advanced); Admins set how many are kept.
- Explore counts log lines by a property: `service:orders | count by Tenant` charts the lines per tenant over the
  range, and `| p95 of Elapsed` works out a number per group. Service, environment, level, host, and indexed
  properties are counted as lines arrive, so such counts are quick over any range; each group opens its lines, and
  **Pin to Overview** keeps the count on your Overview.
- Admins keep some log lines longer than the rest on Settings → Logs, such as errors for 90 days, and drop noisy
  lines, such as health checks, before they are stored. Each rule says what it matched in the last 24 hours and the
  space it keeps or saves; searches over older days find the kept lines.
- Each ingestion key can drop log lines below a lowest level, such as Debug, as they arrive. Data flow counts the
  lines dropped by rules and levels.
- Log lines keep their message template, from Serilog or .NET logging, as an event type, as in Seq. Explore lists the
  event types in Advanced with their counts and trends, the new ones marked; `type:` finds the lines of one, and an
  opened line shows its template with its values. A new guide shows Serilog and .NET logging sending to Veyra, and
  where a Seq user finds each thing.

## [0.6.3] - 2026-12-07

Fewer alert messages, each to the people it is for, and one Advice list of what could be better.

### Added

- **Advice.** One list of what could be better, beside Incidents, Alerts, and Issues: advice-level alerts, N+1
  queries, SQL Server findings, and tuning advice, each saying why it matters, how to fix it, and since when, sorted
  by impact. Each thing's page has an Advice area with its own.

### Changed

- **Fewer alert messages.** A channel can hear one message per incident instead of one per alert: alerts that join it
  later send nothing until it gets worse, and a message waits 2 minutes for a critical and 5 for a warning, so a blip
  that ends sooner sends nothing. Email channels switch to this on their own; webhooks keep every alert until an Admin
  switches them. Each channel's waits are set on the Notifications screen.
- An incident resolves once it has been quiet for 5 minutes after its last alert, so an alert that comes back sooner
  continues the same incident instead of opening a new one.
- A critical incident nobody acknowledged is sent again every 4 hours by default, and acknowledging it tells the
  channels who took it and stops the reminders. Messages link to **Acknowledge** and **Ignore 1 hour**, which ask to
  confirm in Veyra, and an incident's emails are one thread.
- **Who hears an alert.** A notification channel can be for one team: it hears only incidents on that team's
  things, and its messages name only them. A channel can take only some areas, such as databases, and set quiet
  hours, when warnings wait for the morning and criticals still come.
- **Follow** a service, host, database server, container, or check from its page, and choose under Account → **My
  notifications** to get email about what you follow, or everything your teams see, with your own quiet hours.
- Webhooks set to one message per incident receive incident documents (`incident.opened`, `incident.worsened`,
  `incident.reminder`, `incident.acknowledged`, `incident.resolved`).

## [0.6.2] - 2026-12-07

Alerts say how urgent they are, log queries read like Seq's and stay fast, and an opened log line explains itself.

### Added

- Log queries take `OR`, `NOT` or `-`, brackets, `!=`, comparisons such as `Elapsed>2000`, wildcards such as
  `Tenant:ac*`, lists such as `env in [production, staging]`, and `has:Tenant`. Live and every log screen read them
  the same way.
- A log query that would test too many lines one by one is refused at once, with how to ask instead, and a button
  narrows the range to the longest that fits. A query never runs slowly without saying so.
- Veyra indexes the log properties your queries compare or match by a prefix, on its own, so they stay fast over any
  range: up to 5 by default, chosen hourly from the queries people ran. Admins pin or forbid properties on Settings →
  Logs, where each card says why it is indexed, how far its index is built, and the room it takes.
- Explore's query bar colours the query as the server reads it, underlines where it stops while you type, and offers
  the names your logs carry and their recent values.

### Changed

- **Alerts have three levels: Critical, Warning, and Advice.** Critical (red) means act now, Warning (amber) needs
  care but can wait a day, and Advice (blue) is a recommendation that is never sent. What was a warning is now
  critical and what was a caution is now a warning; N+1 queries and a query running 5 minutes are advice, and a disk
  full within a day and a certificate 30 days from expiry gain a level of their own. Saved thresholds, channels, and
  open alerts move over by themselves.
- Webhooks receive `"version": 2` and an alert's `severity` as `warning` or `critical`; receivers that looked for
  `warning` as the worst level should look for `critical`.
- A log line opened in Explore is now one card under a band in its level's tint: a head with the level, the full time,
  the service and its state, the host, and the environment beside its buttons; the message once; and in Advanced
  every attribute in a grouped table, with a Trace card beside it holding the trace's IDs and its records as a
  timeline. Nothing is listed twice, and long names wrap between their parts. On a phone it fits the screen.
- An opened log line explains itself: a band says what happened when Veyra knows the error, such as a SQL Server
  deadlock victim, with how often lines like it came and since which version; the message's parts are told apart;
  what it means and how to fix it follow, and Advanced draws the deadlock it lost, the lines like it by hour and day,
  its request, and IDs, paths, and names in code by their parts. A deadlock leads to **What a deadlock is**, the
  Deadlocks rule's page.

## [0.6.1] - 2026-12-06

Every thing's page now shows what needs you at the top of each area, and the figures say plainly what they count.

### Added

- **Open the only item directly**, under Account → Lists: when a list opened from the menu holds only one item, such
  as your only database server, its page opens in the list's place. Off until you switch it on.

### Changed

- A thing's open alerts are no longer a column beside its page: the header and the area strip run the full width,
  and **What needs you** opens the area's content with the alerts its count covers, each leading to what it means
  and how to fix it. **Routes 3** shows those 3, and the routes behind an alert come first, marked **5xx** or
  **slow**.
- The Overview's **Services** and **Hosts** say "4 of 6 healthy" and "6 of 7 online", split by state in a bar, with
  each state's count and the worst one named.
- A service's and a route's key figures are cards like a database server's, each with its line over the range and
  the whole card a link.
- Every kind of thing's page now opens with the header the SQL Server page had: its picture lit in its state, its
  name with one state pill that opens its alerts, the line saying what needs you, its facts with icons, and the pin
  and its own actions on the right. Services, hosts, containers, PostgreSQL servers, jobs, and uptime checks all
  wear it, in every look; an uptime check gets its own picture, a shield.
- The Data flow moves while it is live: dashes of light travel along each line that carries records, faster the busier
  it is, and the receiver, the queues, and the stores taking records in breathe. Lines with nothing on them hold still,
  as does everything while the view is paused or when the system asks for reduced motion.

### Fixed

- A page opened from the main menu no longer starts its trail with a way back to the page before, such as
  **← Databases** on the Overview; only pages reached by drilling in lead back.

## [0.6.0] - 2026-12-03

Veyra is now navigated by the things it watches: an Inventory, a page for each thing with its areas, charts
that all open what is behind them, Explore across logs, traces, and metrics, and incidents shaped like the things
they are about.

### Added

- **Inventory** lists every thing Veyra watches, every kind together, worst first, each with what needs you, which
  opens the right area of its page. Simple keeps to what needs you; Advanced lists every thing, with a tile per kind
  to narrow the list.
- Console and City have a new menu: **Overview**, **Inventory** with each kind and how many there are, **Pinned**,
  **Explore**, and **Settings**. Incidents, Alerts, and Issues are tabs of the Overview; Traces and Metrics are tabs of
  Explore; the admin screens are tabs of Settings. See `docs/guides/navigation.md`.
- A service, a host, and a database server each have one page: a row with its state, a line saying what needs you,
  and **☆ Pin**; a strip of areas, Now first and the rest worst first; and the open area under it, in the address.
- **Pin** up to 10 things to the menu, each with a dot for its state.
- On **Alerts**, a day of the weather log or a bar of the alerts per day lists that day's alerts; a chip names the
  day and how many opened on it, and clears it; the day stays in the address.
- An alert's chart marks when it opened, changed, peaked, and resolved, shades the time it was open, and draws the
  rule's levels. A moment or a mark opens the errors, records, or traces of that minute in **Explore**, or the host's
  resources for a disk. A frequent error, a route, a disk, and a line of the logs around it open what they stand for.
- A container, a job, and an uptime check have the same page: a row with **☆ Pin**, a strip of areas, and the open
  area. A container has a page of its own, named with its host; a job's runs and a check's outages and runs are areas
  of their own.
- A page opened from another starts its trail with **← where you came from**, which goes back to it as you left it.
- Simple keeps each area of a thing's page short: a few figures, one chart, and a short list from the server.
  Histories, breakdowns, and configuration are in Advanced.
- The API reads the Advanced instruments of ADR 0058: a service's latency heat map, its routes sorted on the server
  by any column with sparklines, a route's figures, its requests as dots and as a list with what each waited on,
  where its time goes against the period before, and a SQL Server's waits by hour with the statements that waited in
  a pick. See `docs/api/rest.md`.
- Charts can ask for their own number of steps, about one per pixel, with `steps` (12 to 1,000).
- **Containers** has its own place in the menu.
- **Explore** puts logs, traces, and metrics under one query bar, each a tab with how many match. Switching tabs
  keeps the query and the range. See `docs/guides/explore.md`.
- A tab that cannot use a term of the query, such as `level:` on traces, is greyed and says why, with **Remove it**,
  instead of reading without the term.
- On Explore's Logs tab, Simple says how many lines match, shows the volume, and lists the five newest. A line opens
  where it stands, with what matters about it, its request, its service and the service's state, and the lines
  around it. Advanced lists every line in the same place; an opened line adds its exception, stack trace, every
  attribute, and its trace's records, in place of the inspector beside the list.
- Traces read the query too: words match the request's name, and `host:`, `trace:`, and attributes keep to them.
  On Explore, Simple lists the five worst requests; Advanced adds the headings' filters and every page.
- Metrics on Explore keep to the query's service, host, and environment exactly, in the cards, the metric names,
  and the chart.
- A trace count that stopped at the newest 20,000 requests shows how many of them matched with a plus, and says so.
- On Explore's Traces, an attribute finds a request when any of its spans carries it, so a route page's statements and
  hosts lead to the requests that called them, among the newest 20,000 of the range, and only through the spans you
  may see. `http.route:` still means the request's own route.
- On **Logs**, clicking a bar of the volume chart shows only that slice of time, on every screen, as the top bar's
  range. **Back** widens it again. From the keyboard, Tab to the chart, read the bars with the arrows, and press
  **Enter**.
- A host's and a database server's screens show their **Dependencies** in the Advanced view, as a service's does. A
  host's puts what runs on it in the middle, with who calls it, what it calls, and what breaks if the host fails.
- An agent's card on **Settings → Agents** says **Outdated** when it runs an older version than this Veyra installs,
  with both versions and **New code** to install it again; an agent newer than Veyra expects says so too.
- While a screen or a panel is reading, Veyra shows **Please wait** with the Veyra mark, a signal travelling along it,
  what is starting, and the seconds it has taken. A quick read shows nothing; with reduced motion the mark stands
  still. A connection test through an agent shows the same mark.
- **Arrange** in the map's editor lays the whole map out again, as one change you can undo:
  - **Automatic** goes back to the layout's own columns.
  - **Waterfall**, **Star** around the selected block, and **Grid** pin every block where they put it.
- In the map's editor, a block's card can be made larger: drag its corner, or hold Alt with the arrow keys. The size
  is saved for everyone.
- With several blocks selected in the map's editor, dragging one of them, or pressing an arrow key, moves them all.
- On a phone, the trail folds its middle steps into **…**, which opens them.
- An incident's page has the shape of a thing's: a row with its title, how long it is open, its effect, who
  acknowledged it, **Acknowledge**, and the runbook; a strip of **Now**, the things in it with the likely cause
  first, and **Timeline**; and the open part under it, in the address.
- An incident's **Now** says in one sentence what spreads where and what ends it, with one chart of its things
  together and how it spreads. The likely cause is what the most others depend on, or else what opened first.
- A thing in an incident's strip opens the area its alert is about, as the thing's own page draws it, with the
  thing's page one click further.
- On the Overview, the alerts of one incident are one line of **Needs attention**, with the things in it. The line
  opens the incident, and each thing opens under its strip.
- A service's **Routes** area in Advanced maps every request's time as a heat map and lists every route in a table
  the server sorts, with each route's 95th percentile over the range and its share of the service's time. Dragging
  across the map lists the routes of that window only, and picked cells count only the requests of their durations,
  without changing the range.
- Every route has its own page, such as `/services/orders-api/routes/POST%20%2Forders`: one sentence and four figures
  on how it does against the period before, and in Advanced each request as a dot, where its time goes, and its
  slowest, failed, or newest requests, each opening its trace on its span. Every part of where its time goes leads
  on: a service to its route, a host to its page or its requests, a statement to the requests that ran it, and
  **Everything else** to the parts it adds up. **All its traces →** opens the route in Explore.
- A service that sends traces but no request metrics shows what its routes called in its **Routes** area.
- A trace keeps the span shown and the waterfall's zoom in the address. A value of a span's attribute opens Explore's
  logs with `key:value`; the span's service and host open their pages, and **Requests like it** opens its route.
- A SQL Server has a **Waits** area. Simple says in one sentence what the server waited for most against its usual
  and how to fix it, with four figures. Advanced adds the waits by hour in SQL Server's own names; picking cells ranks
  the statements that waited in them, with their blocker, plans, and advice, each opening its statement.
- A database server's backups show a grid of days; a day lists that day's backups, read from the server for that day.
  logs with `key:value`, unless your teams hide it; the span's service and host open their pages, and **Requests like
  it** opens its route.

### Changed

- On the Overview, every red or amber line and figure opens the thing it is about instead of a list: an alert its
  thing, a figure the worst thing behind it, a database its server's **Backups** or **Storage**, and a container its
  own page. The server names each figure's thing from its whole list, so the City's figures open it too, and
  **Hosts online** opens a silent host, never a container.
- A person who sees only some of an incident's blocks no longer sees the title of an alert on a block hidden from
  them: the incident's title, severity, and times come from the alerts they see.
- A resolved incident's strip opens its things over the incident's own time when the address names no range, and a
  service in an incident or on the Overview opens in its own environment.
- Services, hosts, databases, and checks moved to `/services`, `/hosts`, `/databases`, and `/checks`; older
  addresses lead to the new ones.
- Monitoring screens use the whole window, with no fixed maximum width; on a wide window, the cards on Metrics flow
  into more columns. Account, users, and notification channels keep a readable width.
- Charts, the traces' duration chart, the alerts' grid of days, and a trace's waterfall are drawn by one shared set of
  instruments. Every chart shows its values under the pointer, on a phone with a tap, and from the keyboard with the
  arrows; a value says what a click opens. See `docs/guides/instruments.md`.
- The thing an alert is about, and its rule, open their pages wherever they are named; a rule page's count of alerts
  opens them over the same 30 days. In the Simple view, **Alerts** lists the newest five and offers the Advanced view
  for the rest.
- Every chart and table of a database server is drawn by the instruments, and every mark leads on, keeping the range:
  a statement to its page, a plan to that plan, a moment to Live then, a database to its details, a wait type to
  Waits. The chosen plan, session, blocking chain, job, and run are in the address, so Back returns to them. The
  waits card moved from Blocking to Waits. See `docs/integrations/sqlserver.md`.
- A database server's tabs in the Forecast look are their own addresses, as in Console, so Back returns through them;
  Waits is a tab in the Simple view too. Waits' figures lead where their cause is, and its statements keep an order of
  their own.
- A trace's waterfall has a strip on top that zooms it: drag across it, or use the arrows on its window, and
  **Reset zoom** shows the whole trace again. The critical path is drawn bold.
- Logs, Traces, and Metrics moved to `/explore/logs`, `/explore/traces`, and `/explore/metrics`; older addresses and
  saved links lead to the new ones, with the Log explorer's filters written into the query.
- A host's page opens what its figures stand for. Its rings open the area they sum up, and a disk opens its rule. A
  moment of CPU and memory lists the programs then; one of network or disk I/O reads the host's logs then. A
  program's bar, or its line's name in the legend, opens its own memory and CPU; a link to a program the range did
  not read says so and offers to clear the pick. Simple lists the five biggest programs.
- A host's containers are a table whose rows open the container, with its open alert and its logs. A moment of a
  container's CPU reads its logs then.
- **Checks** is a table whose rows open the check. On a check in Advanced, a moment of the response chart lists the
  runs then, and an outage lists the runs around it. Simple leaves out the outages and the runs.
- A job's runs are dots on Now, red when a run failed and amber when it was slow; a dot opens its run. Console's runs
  table picks a run in the address, so **Back** returns to the one before, and picking one keeps the page where it is.
  Two runs that start in the same millisecond each open their own.
- On a SQL Server's integration page, a module's tile opens what it reads on the server, and a moment of the
  server's health opens the server then.
- On a wall, an hour of the last 24 opens its logs in Explore. Its bar keeps its weather tint, with the errors in red on
  top, and says its records and error share.
- The small lines in lists and cards show their value under the pointer. A service's requests line opens the
  service, keeping the time range.
- On a phone, the first tap on a chart's mark shows its values and a second opens it, on Android too. A swipe up or
  down over a chart that picks scrolls the page; a drag across still picks.
- A chart's readout stays inside the chart on a narrow screen, and a small line's value hides when the keyboard leaves
  it.
- A change marked on a chart, such as an alert opening, opens its own lead by a click or Enter, not the moment under it.
- On a SQL Server, a waits figure that opens the statements that read the most, or use the most CPU, lists them in that
  order in Simple too, and the list says its order. The waits heat map reads once when it opens.
- A service's 5xx figure in Simple opens its routes without asking for an order Simple does not show.
- A hand-edited pick in the address, such as one with a broken character, is no pick instead of an error.
- The last charts drawn on their own moved onto the shared instruments, and every mark leads on: a bar of the logs'
  volume, in Explore and in Forecast's Log Explorer, is a link to its slice with the query kept; a dot of the traces'
  durations is a link to its request; a moment of a metric's chart zooms to that step, and a service or host in its
  legend keeps the chart to it; on the Overview, a moment of **Request activity**, **Telemetry ingestion**, or **Host
  resource trends** opens the requests, the logs, or the hosts of that step. See `docs/guides/instruments.md`.
- Every link to logs or traces opens its tab in **Explore** at once, instead of going through the old `/logs` and
  `/traces` addresses, which still lead there: an alert's, a service's, a container's, a job's, a span's, a database's,
  and the Overview's and Home's. **Open logs** on a service keeps the page's range.
- An issue's errors over the range are a chart on its page, and a part opens its errors in **Explore**; in a list they
  are a small line that opens the issue. A channel's 14 days are a chart whose day lists that day's alerts, and a
  person's sign-in days are a chart whose day shows its attempts in the list below.
- A pick on a service's routes, a box on a route's requests, and a pick on a server's waits follow one rule: one that
  shares no time with the range shown, as after a narrower range, is dropped and leaves the address.
- A box dragged across the trace list's duration chart is now a pick, as on the other charts: the list below keeps to
  it on the server, a chip clears it, and **Use as range** makes its time the range. It no longer changes the range
  for every screen opened next.
- Links into Explore's Logs, from the Overview, a host's issues, a service, an alert, or an incident, write their
  service and level as terms of the query, and a link to traces names its service as a `service:` term. A word of the
  message that would read as a term, a joint, or a broken quote is quoted.

### Fixed

- A traced job whose latest run failed now raises an alert. The new **Failed jobs** rule (`job-failed`) opens a
  caution on the job, which its page's Now and the Inventory show, and lights its **Runs**; a later run that succeeds
  clears it. A job with no run in 30 days has its alert closed. The alert opens the job's Runs, and an incident with
  it shows the failed run's steps. The rule is switched on Settings → Alert rules, where **After failures in a row**
  can require more than one failure before it alerts. Its alerts can be ignored per job. A SQL Agent job's failure
  lights its job's Runs too.
- The Inventory's count of jobs now includes the jobs it lists because of an open alert, such as a nightly job that
  failed more than 6 hours ago, so the count and the list agree.
- Database migrations no longer time out after 30 seconds. A script that builds an index on a large table, such as
  the failed-runs index of this release, runs as long as it takes instead of failing and stopping Veyra at every
  start.
- Large metric reads sort in memory. PostgreSQL gets 16 MB of work memory (`POSTGRES_WORK_MEM`) instead of 4 MB,
  so a short incident's latency chart over a few hundred series no longer sorts on disk.
- A long incident opens quickly. Its charts past six hours have a point per hour, as the screens do, instead of
  one every 15 minutes, which read every 5-minute figure of the incident and took about a second.
- An incident's **Execution path** lists its steps down a rail, one row each, however many there are. A long path
  used to squeeze every step into a narrow column, so names and exceptions ran into each other.
- **Settings → Your look** shows each look in its own picture, as Account does; City had Forecast's.
- The dependency map tile fits its whole box again. It used to draw small when the tile grew to its chosen height
  after the page loaded, and it kept the old layout's height after blocks were pinned elsewhere.
- **Overview** in the expanded map's trail is a link back to the board, and it keeps the time range.
- Arrows curve into the block they enter, instead of meeting it at a kink under the arrowhead.
- Edge labels no longer hide under one another or behind a card.
- A span's `error.type`, such as the status code 400 of a failed call, shows under **Error** instead of
  **Exception**, as it is not an exception.
- The **Overview** opens in one go instead of stuttering: it reads once, for the environment it shows, draws your own
  board from the start, and shows the board when its parts have arrived, so nothing jumps while the page opens.
- The **Overview** opens faster on a small server: the lists of hosts, services, and databases it reads at once share
  one read of what Veyra knows, instead of each reading it and queuing for the processor.
- The space logs take is measured once a minute and shared, instead of several statements on every Overview load,
  data flow read, and digest.
- A SQL Server's **Integrations** page opens in a moment instead of many seconds over long ranges: its module
  figures are read from the 5-minute and hourly summaries, in buckets that start on their boundaries.
- The Overview over a range that ended in the past opens as quickly as one ending now: the blocks of that range are
  read once for the whole page, instead of once for each list.
- **Applications** and **Infrastructure** on the Overview take their rows from the Overview's one read, so the
  services and hosts lists are no longer built a second time while the page opens.
- A link into Logs with the older filters, such as `service` and `severity`, reads the lines once instead of twice,
  so the list no longer flashes as it opens.
- Live no longer reads the Logs tab again over a range of one's own, such as a bar's slice, and the lines loaded with
  **Load older** stay while Live brings new ones.
- An issue's **Show all** keeps the range, and the traces of a span, a line, a 5xx figure, and an incident's line keep
  it too.
- A database server's page inside an incident shows its server's figures and links, instead of an empty server.

## [0.5.21] - 2026-12-02

### Added

- **Keep parameter values in plans**, a choice per SQL Server under the Queries module: for a parameter-sniffing
  case, that server's plans arrive with the values they were compiled with. Off by default.
- A block on the map can be the same as another, for one thing that arrives under two names, such as the address an
  application reaches its SQL Server by and the name its agent gives it. Its calls and lines join the other block, in
  the map and the city; **Draw it again** undoes it (ADR 0055).
- A trace whose loop ran the same query thousands of times opens fast: ten or more spans alike under one span are one
  row in the waterfall, with how many ran and how long they took together. Open the row to see its runs, 50 at a
  time.
- Each N+1 on a trace is a card: the statement, how often it ran, its share of the trace, where it ran, and how to fix
  it in the service's language, with code that names its table. Show the slowest run goes straight to it.
- A span's attributes come in groups: request, database, client, and the rest folded. Long values get a line of their
  own, a query string is listed by parameter, a user agent reads as a browser and a system, and each value has a
  copy button.
- The trace list sorts by any column: click a heading, and again for the other way. Its funnel filters by that
  column, including by how many spans a trace has, and the headings keep their size (ADR 0057).
- The weekly digest names the five slowest services by p95, each with the week before, and the N+1s that began or came
  back. A Hosts and databases part names the disks nearly full or filling and the databases whose last full backup is
  old. Each part has its own switch on Settings, under Notifications and email.

### Changed

- A trace's start, in the trace list and on the trace, names its day as well as its time, and the year when it is
  not this one, so a long range or **Worst first** no longer mixes days that look alike. Hover it for the full time.

### Fixed

- Show the first run on an N+1 now goes to the run: it opens the Spans tab, unfolds the spans above it, scrolls
  to the row, and highlights it.
- An Azure SQL Database's integration page gives the grants for its database, not a server's.
- In the city's edit mode, **Pin to its lot** on a block with nothing else set is kept in the draft and saved.

## [0.5.20] - 2026-12-02

Empty panels hide, the login script comes before the connection test, plans leave without their values, and the
digest counts issues.

### Added

- Dashboards hide the panels that have nothing in the range, and two icons at the top right switch between Hide empty
  and Show all. Your choice is kept on your account. A line under the page says how many panels are hidden, with Show
  all. It covers the Overview, the service, host, and database pages, a SQL Server's overview, and the panel beside
  City's map. Customize still shows every tile.
- The weekly digest counts the issues that began or came back after being resolved, and names the five busiest
  with a link to each. Its own switch is on Settings, under Notifications and email.
- Each failing job in the weekly digest links to its page, on the week.

### Changed

- SQL Server template 0.3.2: the execution plans the agent sends no longer carry the values they were compiled with,
  such as an e-mail address a statement filtered by. Each value reads `(removed)` before it leaves the network; the
  parameters' names and types, the plan analysis, and the `.sqlplan` download stay as they were.
- Adding a SQL Server in the Console look asks where it is first, then the login with the script that creates it and
  a **Copy** button, and only then tests the connection, so the first test signs in with a login that exists.
- Every login script, for SQL Server, Azure SQL, and PostgreSQL, uses the login and password as entered and can run
  again without failing; run with a password, it gives an existing login that password.
- Changing a database server on Settings offers its grants alone, with **Copy**, since the stored password is never
  shown back; giving the login a new password shows the whole script.

### Fixed

- The Console wizard's login script for an Azure SQL Database creates a contained user in its database, as Settings
  does, instead of a server login.
- An alert's chart keeps the shaded time it was open inside the chart when the alert opened before the chosen range;
  it no longer spreads over the page. Its opened and resolved lines show only when they fall in the range.

## [0.5.19] - 2026-12-02

Each look shows a picture of its own home, and City counts the open alerts on Respond.

### Changed

- Each look on Account and Settings shows a picture of its own home, light or dark as the app is: Console's sidebar,
  tiles, and charts; Forecast's storm and its hours; City's buildings, one on fire.
- City's top bar counts the open alerts on Respond, the menu that holds Alerts, so they show while it is closed.

## [0.5.18] - 2026-12-01

City, a third look that draws the estate as a city, and uptime checks that name the service or host they watch.

### Added

- An uptime check can name the service or host it watches. The service's or host's page lists its checks, the check's
  page links back, and on the topology map a dashed line joins a check to its service. With no check yet, Editors can
  add one from the service's or host's page.
- The dependency map and the coming City look read one model (ADR 0052). The map now answers the way of an alert from
  the users to its cause, the health of every host, system, and environment, and a host's own alerts.
- `GET /api/v1/city`: the same model laid out as a city, with districts, lots that never move, and streets.
- City, a third look to pick on Account or as the default (ADR 0053): the estate as a city, each system a building in
  its district, burning with its alerts, the calls running along the streets, and the chosen alert's way drawn in red.
  Console's screens behind it, under one top bar with drop-down menus and a skyline of the estate.
- The dependency map and the city share one choice of grouping, by system, host, or environment.
- The dependency map numbers each block's alerts as Needs you does, draws the first alert's way in red, and says each
  frame's health on its heading.
- Admins edit the city as they edit the map, with the same tools and one Save for both, and pin a building to its lot.

### Changed

- "Service" now means only what sends telemetry. The Windows kind of check is "Windows service on a host", and the
  menu and screen say "Uptime checks", tests Veyra runs from outside, rather than another list beside Services.
- The dependency map is open to the Simple view, without Veyra's agents, declared blocks, or editing.

## [0.5.17] - 2026-12-01

Tiles on the Overview take the height you give them, as a share of the page.

### Added

- A height for each tile of the Advanced Overview, chosen in Customize as a share of the page: a quarter, a third, half,
  two thirds, three quarters, or the whole page. Lists show the rows that fit it.

### Removed

- The topology line on the Simple Overview, with its button to the map in Advanced. The view switch leads there.

### Fixed

- The Overview's tiles fill the width as they should on first load, too, where a window just wider than a tablet's
  laid them out in a tablet's columns until it was resized.

## [0.5.16] - 2026-12-01

Veyra checks your sites, ports, names, hosts, and Windows services, and says when one is down and when it is back.

### Added

- Uptime checks: Veyra checks web addresses, ports, names, and hosts itself, and watches Windows services through
  their agent. A check that goes down raises an alert, and the notification of its recovery says how long it was down.
- A certificate expiry rule warns before the certificate of an HTTPS check expires.
- An Uptime area for teams, at edit for the built-in team.
- Uptime checks on the topology map, for the checks that ask for it, coloured by their state.
- An Uptime checks tile for the Overview.

## [0.5.15] - 2026-12-01

### Fixed

- An agent reading IIS sites no longer opens every log IIS ever kept five times a second, which cost a quiet
  production VM 8 % of its CPU. It reads only each site's two newest logs, every 2 seconds. A site that changes to a
  coarser log rollover needs its old logs moved away; see the Windows guide.

## [0.5.14] - 2026-12-01

### Fixed

- The dependency map and the data flow always zoom out from Fit, down to 10%, or to half of Fit for a drawing fitted
  smaller. A large map fitted below a quarter could not be zoomed out at all.

## [0.5.13] - 2026-12-01

The dependency map and the data flow fit their tile, zoom and move, and take less room in a small environment.

### Added

- Zoom for the dependency map and the data flow, on the Overview and expanded:
  - Buttons beside Expand or under the map, Ctrl and the wheel, a pinch, and the keyboard.
  - Drag to move the drawing; Fit shows all of it again.
- The map and data flow tiles also come in half and two thirds of the width.

### Changed

- The dependency map and the data flow open fitted to their box and never above their own size, so a small
  environment is no longer blown up and its tile is only as tall as it needs.
- By system, hosts and other blocks with no line on the map fill the free places of their band instead of stacking
  in the last column, so the map is shorter.

## [0.5.12] - 2026-11-30

Teams decide what each person sees and may open, down to single blocks and with sensitive data hidden, and the
Overview is one page of tiles you can arrange.

### Added

- Teams and access: Admins put people in teams that decide what each person sees and may open: which environments,
  and None, View, or Edit for each part of Veyra. Teams add up, can follow single sign-on groups, and can keep people
  to the Simple view; View as previews exactly what a person sees, read-only. Everyone keeps today's access until
  teams are set up; a new person starts in no team.
- Teams can keep their people to systems from the topology and single blocks, and hide SQL statement text, log
  message bodies, and request details. The server enforces both everywhere, exports and live streams included: what
  is out of scope does not exist for the person, and a hidden value reads "hidden for your teams".
- Overview tiles: the Overview is one page, a board of tiles, each in the sizes it is made for, whose tables,
  charts, and figures fit whatever size it has. The dependency map and the data flow are tiles too, and Expand grows
  either over the whole page. In the Advanced view, Customize picks each tile's size, moves tiles earlier or later,
  removes them, and adds others; your board is kept for you on every device, and an Admin can save one for
  everyone. The Simple view keeps Veyra's own short board.
- Settings → Topology: the topology's systems, connections, blocks, and hidden blocks in tables, with a search, for
  Admins to change and anyone in Settings to read. A system keeps its ID when renamed, and every save of the
  topology is in the audit trail.

### Changed

- Only Admins edit the topology, and a new person sees nothing until they are in a team.
- People no longer carry a free-text team label; teams replace it.
- The Overview's Board, Topology, and Data flow tabs are gone: the map and the flow are tiles on the one page, and
  links to the old tabs open them expanded.
- A save of the topology names the version it was made from: when someone saved since, from the map or Settings,
  it is refused and says who, instead of overwriting their change.
- The Overview asks the server only for what its tiles show, and a narrow tile's table leaves out its optional
  columns instead of scrolling sideways.

## [0.5.11] - 2026-11-30

The Overview maps how your system hangs together and how telemetry flows through Veyra, people can sign in with
their work account, and an append-only audit trail keeps who changed what.

### Added

- Topology: the Overview's Advanced view maps who calls whom, from the traces, with each block's health, each
  call's rate and errors, the hosts as frames, and a block's blast radius: what breaks if it fails, and what may be the
  cause. A service's screen shows its own dependencies, two hops each way.
- Topology edit mode: Editors draw the dependencies telemetry cannot see, group blocks into systems, mark what is
  critical, pin blocks where they belong, and hide noise; Veyra agents show beside the databases they read.
- Data flow: the Overview's Advanced view shows how telemetry moves through Veyra, from each kind of sender through
  the receiver's queues into PostgreSQL and on to the screens, alerts, and notifications, with what was refused or
  lost, the ingest lag, and Veyra's own background work.
- A host's page lists its programs by memory: each program's processes added up, its share of the CPUs, and how
  much its memory grew. The Simple view shows the five biggest; the Advanced view all twenty, with their lines.
- A SQL Server's page offers Admins to watch its machine in one click, through the agent already on it.
- A service's screen keeps its N+1 queries: since when each runs, the most calls in one request, and when a
  deploy removed it or it came back. The Simple view says since when. Kept even with the N+1 rule off; Keep findings
  under N+1 queries on Settings turns it off.
- Single sign-on: people sign in with their work account through Microsoft Entra ID or any OpenID Connect provider,
  with their role from the provider's app roles. Admins set it up under Settings, Sign-in and security, and test it
  before switching it on; password sign-in keeps working beside it. See docs/guides/single-sign-on.md.
- The audit trail: records whose event.name starts with audit., such as sign-ins, rights given, and records
  deleted, are kept apart from the logs for a year, never changed or deleted, and checked every night for any change.
  Admins and the people they let read it see them under Audit trail, filter them, open one with its trace, and export
  them as CSV; every read is recorded in the trail too.

## [0.5.10] - 2026-11-30

A tuning advisor for SQL Server says what to change first, and agents on Windows hosts use far less CPU.

### Added

- A tuning advisor for SQL Server: the Queries tab opens with what to do first across the busiest statements, and
  each statement's page says how to make it faster, the worst first, from its plan and figures: lookups an index could
  answer, scans of large tables, conditions that cannot seek, scalar functions, costly sorts, missing statistics, and
  waiting more than working. Index scripts widen an index the server has rather than add a near copy.

### Fixed

- An agent watching a Windows host uses far less CPU: Windows hands it only the Event Log's errors and critical
  events, instead of every event of the busy Application and System logs for the agent to throw away.
- A Windows host with a volume that has no drive letter, such as a recovery partition, no longer makes its agent
  warn about it every 30 seconds.

## [0.5.9] - 2026-11-30

Web apps in the browser, such as Blazor WebAssembly, React, and Angular, send their errors, failed calls, and Web
Vitals to Veyra safely, and their service screens show how their pages feel to visitors.

### Added

- Browser apps: web apps such as Blazor WebAssembly send their errors, failed and slow API calls, and Web Vitals from
  the browser to `/browser/v1`. Settings → Browser apps gives each a key that can only send, the sites it may send
  from, and limits, and shows what it sent over the last hour. Veyra writes what arrives as the app's own service and
  removes personal data first. See `docs/integrations/blazor-webassembly.md`.
- A browser app's service screen shows its Web Vitals, LCP, INP, CLS, and TTFB at the 75th percentile and rated as
  Google rates a site; Advanced lists them per page. Browsers send metrics as deltas, which Veyra adds up per page.
- Guides for browser apps in React, Angular, and Blazor Server, on top of one page every browser app shares:
  `docs/integrations/browser-apps.md`.

### Fixed

- A histogram series that starts inside a time range now counts its first values, so a new service's latency
  percentiles no longer miss its first minute.

## [0.5.8] - 2026-11-30

Errors are grouped into issues that say when a release broke something, traces name N+1 queries, email channels can
receive a weekly digest, and the app opens faster.

### Added

- A trace names an N+1, a database statement that ran ten or more times under one span, says how to fix it, and
  marks its spans in the waterfall.
- A service's screen shows where its requests spend their time, route by route: the database statements and other
  hosts they called, per request, with the 95th percentile and the time together, from its newest traces. The Simple
  view says when there is an N+1.
- A built-in rule, off at first, raises a caution when a route's requests run one database statement ten times or
  more. Turn it on under Alert rules on Settings.
- Issues: every exception a service logs joins the issue of its type and the function it was caught in, with its
  errors, users, routes, trend, and first and latest release. Editors resolve, ignore, and reopen issues; a resolved
  issue that comes back opens again as a regression, with the release it came back in. An issue's page shows the stack
  trace of its latest error and its latest errors, which open the Logs screen.
- A built-in rule raises an alert for a new issue, and a warning for one that came back after it was resolved.
- A weekly digest by email: the week's alerts, job runs, and Veyra's own use, to the email channels that turn it on.
  Its day, hour, time zone, and parts are on Settings, under Notifications and email, with a preview.

### Changed

- Clearing all telemetry on Settings is kept in the Data section's history with who cleared and when, and the home,
  the Overview, and incidents read afresh at once instead of showing what was there for up to an hour.
- Veyra opens faster: the first load is about an eighth of what it was. The app's files are sent compressed and kept
  by the browser until the next release, each screen loads when you first open it, and the app asks for its data one
  round trip sooner.

## [0.5.7] - 2026-11-30

An event on the Logs screen opens large with its stack trace as frames and its attributes grouped, and a frame opens
the code around it and how often the service failed there.

### Added

- The event on the Logs screen opens large across the screen with ⤢, its details in two columns; Esc puts it back
  beside the events.
- Code sources on Settings link a service to its repository on GitHub, GitLab, Azure DevOps, or Bitbucket. A frame of
  that service's stack trace then opens the code around its line, at the commit the service sends in
  `vcs.ref.head.revision` or the branch, and says how often the service failed there in the range, with a link to
  those records.
- The log query language finds records by their stack trace: `stack:"SettingsController.cs:line 161"`.

### Changed

- An event's stack trace reads as frames: the service's own methods with their file and line, the framework's frames
  folded into one line that opens them.
- An event's attributes are grouped by what they describe, such as the request, the error, or the code, and a value
  that several keys repeat shows once. The Simple view leaves out the trace and span that Correlation already shows;
  the Advanced view shows every key.
- The event's message and stack trace no longer scroll inside the scrolling inspector.

## [0.5.6] - 2026-11-29

The Logs screen's event inspector has room to read a record, and its related records open when clicked.

### Changed

- The Logs screen's event inspector has room: it takes two fifths of the width, stays in view as tall as the screen
  while the events scroll, and JSON fills it. A long message keeps to three lines at the top and shows whole under
  Details, and attribute values read from the left beside their names.

### Fixed

- A record under Related in the event inspector opens when clicked, even one the list of events does not hold.

## [0.5.5] - 2026-11-29

An alert's screen follows the time range and reads its chart under the pointer, a service's screen finds its metrics
in any environment, and OTLP over gRPC gets through the proxy.

### Fixed

- OTLP over gRPC to `https://<host>` works on a server with a shared proxy: the proxy sent it to the web port, which
  answered 426 Upgrade Required, so senders using gRPC lost all their telemetry. Deploying now checks that gRPC gets
  through.
- A service's screen shows its HTTP and runtime metrics when they name an environment. Opened from the Services
  list, an alert, the Overview, a trace, or search, it said the service sent no metrics.
- An alert's screen follows the time range, Live, and the refresh in the top bar: its chart covers the range you chose
  and moves with Live. When the alert lies outside the range, the screen says so and offers the alert's own time.
- Hovering an alert's chart shows the moment under the pointer with its values: the error rate and records, the
  request durations and requests, or the disk's share in use. The arrow keys reach every moment.
- A service that sends only logs no longer opens to an empty screen. It shows its state, its log records, errors, and
  their share over the range, a chart of both, and links to its logs and errors; the Advanced view adds its records
  per level.

## [0.5.4] - 2026-11-29

The low-memory alert waits for memory to stay low and shows what Veyra saw, an agent restart raises no false
alerts, and the Indexes tab fills on servers with table-valued functions.

### Added

- A low-memory alert shows what Veyra saw over the last day: the free memory and its lowest, how often and how long
  the machine signalled, the memory SQL Server holds and aims for, and its max server memory, with a value to set and
  the statements that set it when SQL Server may take the whole machine.

### Fixed

- When a database server's agent restarts, such as after Update on its integration page, Veyra no longer counts the
  server's totals as new: no false deadlock alert, and no spike in its waits, I/O, or operations.
- The machine low on memory alert opens only when the signal lasts 5 minutes in a row, so a moment that passes by
  itself no longer opens and resolves a warning every few minutes. Settings changes the minutes under Held for.
- SQL Server template 0.3.1: the Indexes tab fills on a server with a table-valued function in a database. The
  indexes read failed there without a word; it now skips those functions, and any error it meets shows under the
  server's checks.

## [0.5.3] - 2026-11-29

Ignore an alert where it does not matter, let Veyra watch its own agents, and see the new brand. SQL Server is read
far more lightly, and its deadlocks and waits are counted right.

### Added

- Ignore an alert from its bell-off button on Needs attention, the Alerts list, or the alert's page. You can ignore
  just this line (such as one disk), the rule on the whole server or service, or, as an Admin, turn the rule off
  everywhere. It lasts an hour, a day, a week, or until you undo it.
- While a line is ignored it opens no alert, sends nothing, and leaves the health of its target alone. An alert that
  was open ends as Ignored, with who ignored it.
- A rule's page lists what is ignored with Stop ignoring, and a server's or service's screen does too in the Advanced
  view.
- Veyra watches its agents, so you do not have to: when the agent on a host refuses or drops telemetry, an alert on
  that host says so, shows what the agent wrote, and says how to fix it.
- A log's attributes read in plain words, such as Function and Source file instead of `code.function.name`; the key
  is under the name in the Advanced view.

### Changed

- Veyra wears its new brand. The signal ribbon and the rounded "Veyra" lockup appear in the sidebar of every look, and
  the ribbon alone when the sidebar is narrow.
- The sign-in card shows the lockup and the tagline "See Everything. Fix Faster."
- The app has a new icon and favicon, and can be installed with it.
- The Console look takes the brand's colours: navy and ink with cyan in the dark theme, and Light with blue in the
  light theme.
- Agents send only their own warnings and errors, not their routine lines such as "Memory usage after GC.".
- The Simple view of Logs leaves out the agents' own lines; the Advanced view shows them.
- An agent no longer counts as a service with an error rate.
- An alert's and an incident's title is two lines: what it is about, its kind dimmed and its name strong, and below it
  in bold what happened, such as "SQL Server PC-DRAZAN-2023" over "The machine has memory again".
- Resolved reads as good news: green with a tick, at the end of the title's second line. An open alert or incident
  keeps its severity's colour there.
- The SQL Server agent reads a busy server far more lightly (template 0.3.0): each statement's statistics look up
  text and database only for the busiest 100, deadlocks and events are one read that reads only what is new, and the
  live view is read every 30 seconds by default instead of every 10.
- Every read of the SQL Server agent gives way to the server's own work: it takes no shared locks, waits at most five
  seconds for a lock, and is the one SQL Server ends in a deadlock. A read still running at its timeout is ended.
- A statement's text arrives once, apart from its figures, so a statement whose values change no longer makes new
  series.

### Fixed

- In the Console look, a SQL Server tab the monitoring login may not read says so, with the statements that grant
  what it lacks, instead of saying all is well.
- On a phone, Simple and Advanced sits at the end of the trail's row instead of on a row of its own.
- The Veyra agent's own logins no longer count as failed logins, so an agent that restarts raises no Failed logins
  alert. The agent marks them from SQL Server template 0.2.1 on; Update a server on its integration page. The same
  error from any other login still counts.
- A blocking episode on a server whose live view is read every minute no longer breaks into one episode per read.
- The Indexes tab of a SQL Server with databases of its own now fills: the agent's indexes read failed there. It
  also fills when a database has a collation other than the server's.
- One deadlock opens a deadlock alert of one deadlock, not four: deadlocks are counted from how much the server's
  total rose, not from its rate. The seconds each wait type waited, on a SQL Server's Overview and Server tabs, are
  counted the same way and no longer run slightly high.

## [0.5.2] - 2026-11-27

The Simple view is short on every screen, and every screen draws what it is about.

### Changed

- The Simple view is short on every screen: a name and its state, a few figures, one chart, and what needs you with
  how to fix it. An alert shows its state, how long, its chart, and its fix; the rest is in the Advanced view.
- An incident and a job have Simple and Advanced views too.
- A database server's screen opens with its card: a picture lit in its state, its name, and its facts with icons;
  its figures and cards carry icons, and each card opens its tab from a chevron.
- Every detail screen shows a drawing of what it is about beside its title, lit in its state: a host, a service, a
  job, a trace, an incident, an alert, and an integration.

### Fixed

- An alert's trail and its affected blocks name a database server as people say it, not by its engine's code name.
- An alert whose logs are empty no longer shows a stray 0 under them.
- A yes-or-no rule shows one condition, not a caution and a warning level that say the same.

## [0.5.1] - 2026-11-27

Alerts that only check whether something is true say what they found, and How to fix reads clearly.

### Fixed

- A yes-or-no alert, such as SQL Server Agent stopped, says what it found in its own words, Stopped or Running, and
  shows when it began and when it was back instead of a peak and a threshold of "yes".
- The steps of How to fix are numbered beside their sentences, with each script under its sentence and apart from the
  next step, on every screen that shows them.

## [0.5.0] - 2026-11-27

Everything you see leads somewhere: details behind every tile, a fix behind every warning, and a lens for how much
each screen shows.

### Added

- Every figure, chart, row, and status pill with more behind it opens it: the resource lists, a SQL Server's tabs,
  Incidents, Traces, Metrics, and Alerts.
- Every warning leads to what it means and how to fix it: an alert opens at its fix, and a warning without an alert,
  such as a late backup, opens its rule's page with the steps and the open alerts.
- Links to a fix, or to a part of a screen, scroll to it and pulse its border, so you see where the click took you.
- Hovering a chart shows the moment under the pointer with each line's or bar's value; the arrow keys do the same.
- Add a server, watch a host, or connect a service from the lists that show them, for Admins.

### Changed

- Simple and Advanced is a lens in the top bar that says what each view shows, and every monitoring screen follows
  it: Simple keeps to what needs you, Advanced adds the plumbing, the extra columns, and the counters.
- The Alerts page puts its figures and the alerts per day in one compact band.
- Trails follow the menu: a host, a service, or a database server sits under its list, and a server's tab ends its
  trail.

### Fixed

- Monitoring settings on a database server's screen opens the database section of Settings.

## [0.4.1] - 2026-11-27

The Console look and its Overview, incidents, job runs, the SQL Server wizard, and release notes in the app.

### Added

- Console, a dense operations look, is the default; each person can pick Console or Forecast.
- The Overview: figures against the period before, what needs attention, request activity, telemetry arriving, the
  applications, hosts, databases, and jobs worst first, host resources, and the collectors.
- Tiles open their details: every figure, chart, and row of the Overview, and the figures on Alerts, Jobs, and a
  SQL Server's overview.
- One time range in the top bar for every screen, live updates, and a search across logs, traces, and resources.
- Incidents: alerts grouped by the blocks they touch, acknowledged by Editors, with runbook links and their context.
- Jobs and pipelines: runs recognised from traces and from SQL Server Agent, with their steps, kept 30 days.
- A SQL Server's overview, blocking chains, backup history against the policy, and storage growth.
- The SQL Server wizard: modules and intervals per server, a connection probe through the agent, and versioned
  templates.
- The log query language, saved views per person, levels, the host, and export from the server.
- The version in the sidebar opens these release notes, and a notice offers to reload when a newer version runs.

### Changed

- Every filter, sort, and count of every screen is worked out on the server.
- The Overview fills a large screen, and its lists show as many rows as fit.
- The open screen is marked in the sidebar by a band that runs to a lit edge.

### Fixed

- Collector health shows an online agent in green; it showed every state but a few words in red.
- Charts fill their tiles, and their labels and legends stay inside them.
- A database that shrank shows its growth as a negative size instead of raw bytes.
- The status lights in the sidebar's foot no longer touch their words.

## [0.2.1] - 2026-11-17

The first tagged release: logs, metrics, and traces over OTLP, alerts and notifications, SQL Server and host
monitoring through managed agents, and sign-in with roles.
