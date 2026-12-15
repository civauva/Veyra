# Finding your way around

Console and City share one menu and one shape of page for everything Veyra watches
([ADR 0058](../adr/0058-navigation-by-things-and-areas.md)). Forecast keeps its own menu.

## The menu

The menu has five parts:

| Part | What it holds |
| --- | --- |
| **Overview** | The home, with the open critical alerts and warnings counted beside it. Its tabs lead to **Incidents**, **Alerts**, and **Issues**. |
| **Inventory** | **Services**, **Databases**, **Hosts**, **Containers**, **Jobs**, and **Checks**, each with how many there are. **All** opens the Inventory page: every thing, worst first. |
| **Pinned** | Up to 10 things you pinned, in the order you pinned them, each with a dot for its state. |
| **Explore** | One query bar over **Logs**, **Traces**, and **Metrics**, each a tab with its count. See [Explore](explore.md). |
| **Settings** | Settings, with tabs for Integrations, Ingestion keys, Users, Notifications, and the Audit trail. You see the tabs you may open. |

Every entry and tab keeps the time range. A thing's page marks its kind in the menu, or its pin when it is pinned.
In City, the parts are the drop-down menus of the top bar.

**Open the only item directly**, under **Account → Lists**, opens a list's only item instead of the list: with one
database server you may see, **Databases** in the menu opens that server's page. It covers Services, Hosts,
Containers, Databases, Jobs, and Checks, and only lists opened from the menu; a list reached by **Back**, a trail, a
link, or narrowed by a filter stays a list. **Back** from the item returns to where you were before. It is off until
you switch it on, and your account keeps it for every browser.

## Inventory

**All** under Inventory opens every thing Veyra watches, every kind together, worst first: critical, warning,
things that went silent, then the rest, by name. Each row says what needs you, such as **Error rate and 1 more**, and
those words open the area of the thing's page it lights. The row itself opens the thing's page.

- **Simple** lists only what needs you, and says how many more are fine.
- **Advanced** lists every thing, with its environment and when it was last seen. A tile per kind, with how many
  hold the other filters, narrows the list to that kind; click it again for every kind.
- **Health** and **Find a thing** narrow the list on the server, and stay in the address.

## A thing's page

A service, a host, a database server, a container, a job, and an uptime check each have one page in three parts:

1. **The header**, the same card on every kind's page: its picture lit in its state, its name with one pill for its
   state, one line saying what needs you, its facts with icons, and on the right **☆ Pin** and the kind's own
   actions. The pill opens the thing's open alerts, and the line leads to the area that needs you most. Simple shows
   up to four facts; Advanced adds more. Pinned things show **★ Pinned**; click it to take the thing off the menu.
   On a phone the actions wrap under the card.

   | Kind | Facts | Actions |
   | --- | --- | --- |
   | Service | Runtime, environment, instances, last point; Advanced: the instances' names | Open logs, Open traces |
   | Host | OS, CPUs and memory, environment, last point | Open logs, Monitoring settings |
   | SQL Server | Version, OS, CPUs and memory, uptime; Advanced: edition, databases | Monitoring settings |
   | PostgreSQL server | Engine, CPUs and memory in use, uptime, environment; Advanced: last point | Monitoring settings |
   | Container | Its host, environment, image, last point; Advanced: its ID | Open logs, Open its host |
   | Job | Source, what it runs on, last run, usual length; Advanced: environment | Open what it runs on, Open in Logs |
   | Uptime check | Kind, target, what it watches, how often it runs; Advanced: certificate | Pause or Resume, Change (Editors) |
2. **The strip of areas**: **Now** first, then the rest, worst first. An area with open alerts shows its colour and
   how many.
3. **The open area**, under the strip. It starts with **What needs you** when the area has open alerts: each with its
   severity, how long it has been open, and **What it means and how to fix it**. Now lists every open alert of the
   thing; another area lists exactly the alerts its count on the strip covers, so **Routes 3** shows those 3. The
   header and the strip run the full width of the window; no column beside them holds the alerts. **×** hides the
   panel until an alert opens that was not open then.

A service's, a database server's, and a route's key figures are cards: the value, its line over the range, a red or
amber frame when it is in trouble, and the whole card a link to what it sums up. On a service's **Routes**, the routes
behind an open alert come first and say why: **5xx** when the route's share of server errors is at the error alert's
threshold or past it, **slow** when its p95 is at the latency alert's.

| Kind | Areas |
| --- | --- |
| Service | Now, Routes, Runtime (Advanced), Dependencies (Advanced), Logs, Checks |
| Host | Now, Resources, Programs, Containers, Dependencies (Advanced), Checks |
| SQL Server | Now, Blocking, Backups, Storage, Live, Queries, Waits, Jobs, Events, Server |
| Container | Now |
| Job | Now, Runs |
| Check | Now, Outages (Advanced), Runs (Advanced) |

A job whose latest run failed has an open alert (ADR 0059). Its Now starts with that alert, and its **Runs** shows the
alert's colour. The Inventory lists the job as a warning, and its line opens the job's Runs.

The open area is in the address, such as `/services/Orders.API/routes` or
`/databases/microsoft.sql_server/sql-01/backups`, so a link, a bookmark, and **Back** open it again. A container's
page is named with its host, such as `/containers/web-01/shop-api`, since two hosts may run containers of one name.
A pick inside an area is in the address too: a job's run as `?run=<id>`, a host's program as `?program=<name>`,
and a check's runs before a moment as `?before=<instant>`.

### Simple and Advanced

Each area keeps Simple short: at most one sentence with the fix, four figures, one chart, one short list of five,
and what fixes it. A list Simple shows is the server's short list, so nothing is hidden in the browser. Advanced adds
below, in the same layout: histories, breakdowns, inventories, configuration, and Veyra's own plumbing. For example,
a service's Routes in Simple lists its five busiest routes and says whether its requests repeat queries (N+1); Advanced
adds a heat map of every request's time, every route in a table the server sorts, what each request called, and the
N+1 findings.

A list in Simple shows only what needs you, critical, warning, or silent, as the server sends it, and says how many
more are fine: **Show them all** switches to Advanced, which lists everything (ADR 0082). Page by page, Simple shows:

- **Overview:** the head, the problem cards, one list of what needs you, and Coming up.
- **Services, Hosts, Containers, Databases, Inventory:** what needs you, with one figure and how many more are fine.
- **Jobs:** Failed, Success, and Running, and only the jobs whose latest run failed. **Incidents:** Open,
  Acknowledged, and the alerts in them; the totals of 30 days and the time to resolve are Advanced.
- **Explore Metrics:** four figures and the hosts, services, and database servers that need you.
- **A service:** three figures, or a browser app's four Web Vitals in their place, and its slowest routes; the Logs,
  Runtime, and Dependencies areas are Advanced.
- **A host:** its CPU, memory, and fullest disk; recent errors and the Programs, Containers, and Dependencies areas
  are Advanced.
- **A SQL Server:** what needs you with how to fix each, four figures, and the Performance chart; the Jobs, Events,
  and Server areas, the short performance list, and the largest databases are Advanced.
- **A PostgreSQL server:** the Connections and Wraparound rings, Blocked, and Deadlocks; its Databases area says how
  many there are and names those past amber, and the lists are Advanced.
- **A SQL statement:** what is wrong, its time per run, how to fix it, who runs it, and the statement; the Query
  Store history is Advanced.
- **A trace:** four figures, what failed, the N+1 cards, and the waterfall; its logs and services are Advanced.
- **An incident:** what spreads where, one chart, and **How to fix it** for the likely cause; the Timeline and the
  full investigation are Advanced.
- **An issue:** four figures, the trend, and the stack trace; the latest errors are Advanced.
- **A job:** four figures, the run durations, and the last run; the Runs area is Advanced.
- **A check:** up to four figures, the certificate the fourth when it has one; the last run is Advanced.
- **A route:** the sentence and four figures, each opening the route's traces.
- **A rule:** what it measures, means, and how to fix it, and its open alerts; what is ignored is Advanced.
- **A SQL Server integration:** one sentence of state, what needs you with each fix, validation, and one chart.
- **Settings:** each list of database servers, agents, browser apps, and code sources says how many there are and how
  many need you, with **Show them**; the lists are Advanced. **Account:** the recent sign-ins are Advanced.

### A service's routes

In a service's **Routes** area, Advanced maps every request's time: when it started across, how long it took up, and
the 95th percentile as a dashed line. Drag across the map to pick a window, or open cells to pick their window and
durations: the table of every route below counts only the requests in the pick, a chip names it, and the range stays
as it is. **Use as range** makes the window the range of every screen; the chip clears the pick. A pick that falls
outside the range, as one left in the address after the range changed, is ignored. A heading of the table sorts it on
the server, and the order is in the address, such as `?sort=requests.desc`; an order the server does not know is its
default.

A route opens its own page, such as `/services/orders-api/routes/POST%20%2Forders`: the method and the route are one
piece of the address. The page keeps the service's row and strip, with **Routes** marked, and **← All routes** leads
back. The address works when reloaded or shared, even when the route has a dot, such as `GET /v1.0/orders`. Simple
says in one sentence how fast the route answers against usual, the share of its requests that fail when it matters,
and, when one part grew, what each request now waits on longer. Four figures follow: calls, errors, the 95th
percentile, and the share spent waiting. Advanced adds:

- **Each request** as a dot, by when it started and how long it took; a dot opens its trace on the request's own span,
  and a box dragged across the dots lists only the requests in it (`?box=`).
- **Where the time goes**: each thing the route waits on, per request, against the period before. A bar of a service
  opens that service's route; a host opens its page when Veyra watches it, else Explore's traces of the route that
  called it; a statement opens Explore's traces of the route that ran it, unless your teams hide its text; the route's
  own code opens the slowest requests below; and **Everything else** lists the parts it adds up (`?parts=all`).
- **The slowest requests**, or the failed or newest ones (`?requests=failed`), each opening its trace on its span.
  **All its traces →** opens Explore's traces of the route, in the box when there is one.

A pick made on the service's map goes along as the route's box; a box outside the range is ignored. In **Where
requests spend their time**, a statement and a host lead the same way. An N+1 finding opens its route around when it
was last seen, in its own environment.

A service that sends traces but no request durations has no map and no table; a sentence says so, and its route pages
still list its traced requests. A service that sends no request metrics at all keeps its **Routes** area: a sentence
says its routes come from its traces, and Advanced lists what each route's requests called.

### A trace

A trace keeps its view in the address: the span shown beside the waterfall (`?span=`) and the waterfall's zoom
(`?zoom=0.25~0.5`, the share of the trace shown), so a reload or a shared link shows the same. A value of a span's
attribute opens Explore's logs with `key:value` in the same range, or around the trace when there is no range; a value
your teams hide is plain text. The
span's service and host open their pages, and a span that answered a route leads to **Requests like it**, the route's
own page. Ten or more runs alike under one span are one row that says how many ran; **N+1** marks runs of one
database statement.

## An incident's page

An incident has the same three parts as a thing's page
([ADR 0058](../adr/0058-navigation-by-things-and-areas.md)):

1. **The row**: its title, **Open** and for how long, one line of its effect, and who acknowledged it, or
   **Nobody has acknowledged it**. Editors and Admins have **Acknowledge**; **Runbook** opens the runbook of the
   likely cause's rule, or **How to fix it** its alert.
2. **The strip**: **Now**, the things in it with the likely cause first and marked **cause**, and **Timeline**, each
   with a dot for its state.
3. **The open part**, under the strip.

**Now** says in one sentence what spreads where and what ends it, draws the things together in one chart, each as a
share of its own peak, and lists how it spreads: what calls or runs on the cause. Advanced adds the figures, the
failing path, every chart and log, and what to check for each rule.

A thing of the strip opens, under the strip, the area its alert is about, as the thing's own page draws it, such as
sql-01's **Blocking**. **<thing>'s page** opens that page at the same area. **Timeline** in Simple tells when each
thing's trouble began, who acknowledged it, and when it ended; Advanced adds every alert, notification, and signal.

A resolved incident's strip keeps its own time: when the address names no range, its links carry the stretch from
30 minutes before it opened to 10 minutes after it resolved, so each thing shows the incident rather than the last
day. A container whose host is not known has no page, and its part says so.

The open part is in the address, such as `/incidents/<id>/timeline` or
`/incidents/<id>/database/microsoft.sql_server%20sql-01`. Incidents have no menu entry of their own: the Overview's
**Incidents** tab lists them, and Needs attention leads to the open ones.

## The Overview's lines

The Overview opens with the answer (ADR 0081). The **verdict** says in one sentence whether anything needs you, beside
a ring of every thing watched, one segment each, worst first, each opening its thing. Under it, a line says whether
you can trust that: how many things are reporting, how fresh the newest data is, and how many agents are up. In
Advanced, **Since you looked** pins what changed since your last visit, at most the last day: alerts opened and
resolved, things that went quiet; each pin opens its alert or its thing. A visit counts once you stayed half a minute.

Below it, at most two **cards**, one per incident or alert in none, worst first. Each says its level, its thing, how
long it has lasted, what it means, and, in Simple, the measure and the level it crossed; in Advanced, the chart of its
alert's page. Its **Next step** is the first fix step, which opens how to fix it; beside it, who is on it, or
**Take it** for an Editor, which acknowledges the incident, and the ignore menu. Anything else open is one row,
**+ 3 more warnings**, which opens All alerts. Then **Everything**, the board of tiles: in Simple one list,
**What needs you**: every service, host, container, database server, job, or check with an open critical alert or
warning or gone silent, worst first, each opening its thing and the area that says how to fix it, with how many more
are fine (ADR 0082); in Advanced the databases, services, and infrastructure, each worst first, the map and the
checks, and **Customize** arranges it. Last, **Coming up**: a disk that will be full within two weeks at its pace, a
certificate that expires within three weeks, each opening its host or check. In Advanced, **Veyra itself** opens the
data flow. The City look shows the same cards under its skyline.

On a board that has it, the alerts of one open incident are one line of **Needs attention**: its title, how many things it
holds and its likely cause, and the things, each opening under the incident's strip. The line opens the incident.
Every other red or amber line and figure opens the thing it is about, never a list: an alert its thing's page,
**Services** the worst service, **Hosts** the first silent host, **Error rate** the service with the
most errors, **Open alerts** the worst alert's thing, and **Jobs succeeded** the latest job that failed. The server
names each figure's thing from the whole list the figure counts, so the Overview, the City, and every board open the
same thing whichever tiles they show. A service opens in its own environment. A database
row opens its server at **Backups** when its backup is late, and at **Storage** otherwise; a container row opens the
container's page. From the Overview, the blocking session behind a slow checkout is two clicks away: the incident's
line, then its cause.

The Overview's charts lead on from every moment, over that step alone: a moment of **Request activity** lists the
requests then in Explore, a bar of **Telemetry ingestion** reads the logs that arrived then, and a moment of **Host
resource trends** lists the hosts then. In the ingestion's legend, **Logs**, **Spans**, and **Metric points** open their
tab of Explore over the range. A tile's title still opens its screen over the whole range.

**Services** and **Hosts** say which number is which, such as **4 of 6 healthy** and **6 of 7 online**, with a bar split
by state, each state and its count (a state with none is faded), and the name of the worst.

## The way back

The trail above a page leads back to the kind's list and to the thing's Now. A page opened from somewhere else starts
its trail with **← where you came from**, such as **← Overview**, **← Inventory**, or **← payments-gateway: Routes**.
It goes back to that page as you left it, with its filters, range, and scroll, as the browser's **Back** does; moving
between the areas of the same thing keeps it. A page opened from the main menu, its logo, the bell, or the account
menu starts afresh and shows only its trail, as does a page opened from outside Veyra, such as a bookmark or a link
in an email.

On a phone the trail keeps its last two steps, or the way back and the page's own name, on one row. The steps before
them fold into **…**, which opens them in a small menu; Tab reaches them, and **Escape** closes the menu and returns to
the **…**.

## Full page

Monitoring screens use the whole window beside the menu, with no fixed maximum width: the Overview, the inventory and
its lists, a thing's page, the alerts and an alert, incidents, issues, jobs, checks, and Explore. Only sentences keep a
readable line length. On a wide window, cards flow into more columns rather than growing wider.

Screens where you fill in a form or read about people keep a readable width in the middle: your account, the users
and teams, and the notification channels.

## Addresses that moved

Older addresses still work and lead to the new ones:

| Before | Now |
| --- | --- |
| `/resources/services`, `/resources/hosts`, `/resources/databases` | `/services`, `/hosts`, `/databases` |
| `/resources/hosts?kind=container` | `/containers` |
| `/metrics/services/<name>`, `/metrics/hosts/<name>` | `/services/<name>`, `/hosts/<name>` |
| `/metrics/databases/<engine>/<server>?tab=<tab>` | `/databases/<engine>/<server>/<tab>` |
| `/uptime`, `/uptime/<id>` | `/checks`, `/checks/<id>` |
| `/logs` | `/explore/logs`; in Console and City, `service`, `severity`, `text`, `traceId`, and `attribute` become terms of the query |
| `/traces` | `/explore/traces`, with its filters and order; a trace keeps `/traces/<id>` |
| `/metrics` | `/explore/metrics`; the metric search `q` becomes `find` |
