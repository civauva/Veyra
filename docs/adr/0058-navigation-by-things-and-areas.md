# 0058. Navigation by things and areas, with a short Simple and a deeper Advanced

Date: 2026-12-03
Status: Accepted

## Context

The owner finds Veyra takes too many clicks and spreads one problem over many pages (VEY-181). What Console
offers today:

- **A menu of 18 entries in four groups** (ADR 0021): Observe, Resources, Respond, and Manage.
- **A thing's state spread over many pages.**
  - A service's errors are on its page.
  - Its alert, its traces, its issues, its incident, and its logs each have a page of their own.
  - The links between them carry only some of the context.
- **Long walks to an answer.**
  - On call, from the Overview to the call that fails: 5 clicks.
  - A DBA, from the menu to a database server's backups: 3 clicks, before reaching the cause of a failed backup.
- **Separate addresses for lists and details.**
  - Lists are at `/resources/services`, `/resources/hosts`, and `/resources/databases`.
  - A thing's details are under `/metrics/…`.
  - Console's menu needs a table (`consoleOwners`) to know which entry a detail page belongs to.

Two kinds of people use it, and both matter:

- **On call** starts from what is wrong.
- **A DBA or an application owner** starts from a thing they look after, and wants all of it, not only its problems.

The owner also asked for two things:

- **A short Simple view.** Simple is to be short and calm. VEY-181's sketch of a database server's Storage in Simple
  is the standard for every screen.
- **No loss of depth in Advanced.** Advanced must keep today's detailed drilling in, or go deeper. That includes the
  instruments that work well, such as the trace chart that zooms to a window and the grids of days. It also needs a
  much nicer look.

Five walkthroughs were sketched and accepted on VEY-181:

1. On call, from the Overview to the failing call.
2. A DBA, from the database servers to a failed backup's cause.
3. A healthy pinned server, Simple and Advanced.
4. Digging by a customer's ID in Explore.
5. An incident across a database server and two services.

## Decision

### The menu

Console's menu becomes five parts, flat, with one heading:

- **Overview**, the home and the summary of everything.
- **Inventory**, a heading with an "All n" link to every thing, then one entry per kind with its count:
  - Services
  - Databases
  - Hosts
  - Containers
  - Jobs
  - Checks
- **Pinned**, the things a person pinned.
- **Explore**, one screen for logs, traces, and metrics.
- **Settings**.

Details of each part:

- **Kind entries.** Each opens its kind's list, worst first. "All" lists every kind together, worst first, with
  each kind as a filter. Lists filter and sort on the server, as today (ADR 0022).
- **Pinned.** It is stored per person, on the account, like Show all (ADR 0054).
  - "☆ Pin" on a thing's page adds the thing, and "★ Pinned" removes it.
  - Each pin has a dot that shows the thing's state live, from the same state the lists read.
  - The menu shows at most 10 pins, in the order they were pinned.
- **Settings.** It takes in what Manage holds today:
  - integrations and agents
  - ingestion keys
  - users and teams
  - notifications
  - the audit trail
  - the topology editor
  - every setting

  A person sees Settings when they may open any one of its sections. An auditor sees the audit trail there
  (ADR 0041).
- **Lists outside the menu.** Incidents, alerts, and issues keep their pages and addresses but leave the menu:
  - The Overview reaches them: its Needs attention leads to each item, and "History" leads to the lists.
  - A thing's page reaches the ones about that thing.
  - Search (Ctrl K) reaches all three.
- **Reach.** A pinned thing is 1 click from anywhere. Any other thing is 2: its kind, then the thing. Search reaches
  any thing by name.
- **City.** City (ADR 0053) shows the same five parts as its drop-down menus. Forecast keeps its own menu
  (ADR 0013).

### A thing's page

Every thing has one page, in the same three parts for every kind:

1. **One row.** It holds:
   - the name and the kind;
   - its state chip;
   - one line: "Nothing needs you" when healthy, what needs you when not;
   - the pin.
2. **A strip of areas.**
   - Each area has a dot for its state: red for an open critical alert, amber for a warning, blue for advice, green
     for well, and grey for no data.
   - "Now" always comes first. The rest follow worst first, and ties keep the kind's own order.
   - An area's state comes from the open alerts whose rule belongs to it (every built-in rule names its area) and
     from findings (ADR 0020).
   - An area with no data is hidden by ADR 0054's rule, and Show all shows it greyed.
3. **One open area under the strip.** Opening another area replaces it. The strip and the row stay, so the person
   never loses their place.

The areas per kind are listed in the route registry (ADR 0021):

- **Services:** Now, Routes, Dependencies, Traces, Logs, Issues, Instances, Jobs, Checks, Runtime.
- **Database servers:** Now and the areas of ADR 0020, for SQL Server: Queries, Blocking, Backups, Storage,
  Integrity, Agent jobs, Availability, Security, Events, Live, and the rest of its fourteen.
- **Hosts:** Now, CPU and memory, Disks, Programs, Containers, Logs, Checks.
- **Containers, jobs, and checks:** Now and their own short lists of areas, set when each is built.

**Now** is the first area:

- **When something is wrong,** Now shows the worst open alert on the thing:
  - what it means, as one sentence with the fix;
  - one chart of its signal, with what changed marked on it (a release, a deploy);
  - the three facts behind it: the failing call, its log line, and what changed. These come from the alert's
    context (ADR 0026).
  - its actions: open the trace, acknowledge, and its incident.
- **When all is well,** Now shows:
  - one sentence;
  - the kind's main chart;
  - up to three things worth knowing (advice, a forecast, the next job), each leading to its area.

**Items.** An item inside an area has its own page under the thing, so drilling in never loses the thing:

- Item pages keep the thing's row and strip, with their area marked.
- Examples are a route, a statement, a session, a database file, a job run, and an instance.
- Its address is `/services/orders-api/routes/POST%20%2Forders`, and the same pattern holds for the other kinds.

**Addresses.** A thing is at `/<kind>/<name>/<area>`, as in `/services/orders-api/routes`. Its default area is
`now`. A database server is at `/databases/<engine>/<server>/<area>`. Every address keeps the shared time range
(ADR 0022).

**One read for the row and the strip.** `GET /api/v1/things/{kind}/{id}/summary` answers:

- the state and the line;
- each area's state, already in order;
- the pin.

Each area then reads its own data, through today's endpoints.

### An incident's page

An incident has the same shape as a thing's page:

- **The row:** its name, open since, one line of its effect, and who acknowledged it.
- **The strip:** Now, then the things in it, the likely cause first, then Timeline.
- **Opening a thing** in the strip shows, under the strip, the area its alert is about, as on its own page. The
  thing's page is one click further.
- **On the Overview,** the alerts of one open incident show as one line with the things in it.
  - An incident line opens the incident.
  - Every other red or amber line and tile opens the thing it is about, never a list.

### Explore

Logs, Traces, and Metrics become one screen, Explore:

- **One query bar,** in the query language of ADR 0024. The server parses it for every signal:
  - logs and traces understand the same terms;
  - a term that a signal cannot use, such as `level:` on traces or an attribute that is not a metric label, makes
    that signal's tab greyed out and say why.
- **A count on each tab,** where the query matches.
  - Each count is the total its own list reads: the histogram for logs, and the figures for traces, within the
    bound of ADR 0057.
  - The visible tab loads first.
  - A count past its bound shows as "20,000+".
- **Switching tabs keeps the query and the time range.**
- **A line opens where it stands,** with its message and the attributes that matter. It leads to its request, to
  its service with its state, and to the lines around it.
- **Addresses.** Explore is at `/explore/logs`, `/explore/traces`, and `/explore/metrics`.

### Simple and Advanced

Simple and Advanced keep ADR 0020's split by who reads them. This ADR fixes how each looks on every screen.

**One layout, one set of data.**

- An area in Advanced starts with exactly what Simple shows: the same sentence, figures, chart, and data.
- Advanced only adds below it, in a part marked "Advanced". It never rearranges or replaces Simple's part.

**Simple is short.** Per area, Simple has at most:

- one sentence, with the fix when something is wrong;
- four figures that say whether it is well;
- one chart;
- one short list: five rows, or three "worth knowing";
- the actions that fix what needs fixing.

Inventories, histories, breakdowns, configuration, raw lines, and Veyra's own plumbing are Advanced. A person
limited to Simple (ADR 0047) sees only this part. The server sends the short list, with `view=simple`. Rows are
never hidden in the browser.

**Advanced goes deep.**

- **Nothing is lost.** Every drill-in Console has today stays, moved into the area it belongs to:
  - every table;
  - every chart and tab;
  - every attribute, plan, timeline, and history.
- **A coverage test** maps every old screen and tab to an area or an item page before the old address redirects to
  it.
- **Deeper.** Advanced adds item pages for what today ends in a row, so a route, a statement, a file, or a session
  can be opened and read in full.

**Instruments.** Advanced draws its detail with one shared set of instruments in `src/ui`, in the clean look of the
VEY-181 sketches. No screen draws its own chart.

| Instrument | What it does | Starts from |
| --- | --- | --- |
| Time chart | Lines or bars over time; a marked change, such as a release; dragging picks a window | `LineChart`, the logs' volume bars (VEY-180) |
| Dot chart | One dot per request or run, time against duration; dragging picks a time span and a duration band | `DurationChart` |
| Heat map | Cells of time against a bucket (latency, hour of day); colour by count; a cell filters to its slice | new, from histogram buckets (ADR 0010) and counts per hour |
| Day grid | One cell per day, its worst state, and how many | `WeatherDays`, the backups' grid of 7 days (ADR 0025) |
| Waterfall | Spans in time, with folded runs and N+1 marks | `Waterfall` (ADR 0056) |
| Ranked bars | Where time or space goes, largest first | the storage and route panels |
| Table | Sorts and filters by every column on the server | the trace list (ADR 0057) |

The instruments follow these rules:

- **Picking a window filters the area below it,** and a chip clears the pick. The pick never changes the shared time
  range. A "Use as range" button lets the person change the range on purpose (ADR 0022).
- **Every instrument shows the values under the pointer.** The keyboard reaches them, and they work on a phone.
- **Heat maps read data the server has already bucketed.** That means a metric histogram's buckets per step, or
  counts per hour. They never bucket raw spans or lines in the browser.

### Drilling in

Every mark that stands for more opens it. There are no dead marks.

| Mark | Opens |
| --- | --- |
| A figure | the instrument or area it sums up |
| A heat map cell, a day grid cell, a bar | its slice: the area below lists what is in it |
| A dot | its request, run, or statement |
| A table row | the item's own page |
| A ranked bar | the dependency, statement, or file it stands for |
| A span | the span, beside the waterfall |
| An attribute's value | Explore, with `key:value` as the query |
| A service, host, or database named anywhere | that thing's page |
| A legend entry | shows only its series |

The rules for drilling in:

- **Every open keeps the time range,** and carries the pick and the filters that led to it.
- **The pointer and the keyboard reach the same marks.** Enter opens a mark. The value under the pointer also says
  what a click opens, as in "Click to list them".
- **Instruments are built to have no dead marks.** Each instrument takes, for every kind of mark it draws, where the
  mark leads. A component test fails when a drawn mark can be focused but leads nowhere.
- **Drilling has no fixed depth.** The thing leads to its area, then to an item, then to the item's own items:
  - a route, then its request, then a span;
  - a database server, then a statement, then its plan, then an operator.

### The way back

Wherever drilling in leads, the way back is on the page.

- **A trail on every page.** It runs kind › thing › area › item › sub-item, as in "Services › orders-api › Routes ›
  POST /orders".
  - Each step is a link, and each keeps the time range.
  - On a phone the middle steps fold into "…", which opens them.
- **"← where you came from".** A page opened from somewhere other than its own trail starts the trail with a link
  back to it. Examples are "← Overview", "← Slow checkout", and "← Explore: customer.id:88412".
  - The link returns to that page as it was: its open area, pick, sort, filters, query, and scroll position.
  - It is the previous entry of the browser's history. A page opened from a link outside Veyra has no previous entry
    and shows only the trail.
- **The address holds the view.** The open area, the pick, the sort, the filters, and an opened row are in the
  address. The browser's Back, a shared link, and a reload all show the same view.

### Full page

Monitoring screens use the whole window.

- **Panels fill the width beside the menu,** with no fixed maximum width. Only sentences keep a readable line
  length.
- **Instruments use the room they get.**
  - Time charts and heat maps ask the server for as many steps as they have pixels for, within the bounds of
    ADR 0015.
  - Tables show more columns as the width allows. Each column has a priority, and the lowest go first on narrower
    screens.
- **From 1920 pixels, instruments that belong together sit side by side,** such as a heat map and its table. Each
  area names its pairs.
- **Charts grow with the window's height,** up to a limit per instrument, so a tall screen shows more detail rather
  than more empty space.
- **E2E checks run at a wide desktop as well,** 2560 by 1440, beside the desktop, tablet, and phone of today.

### What leaves

- Console's groups, Observe, Resources, Respond, and Manage.
- `consoleOwners`: a thing's address now names its kind.
- The separate Logs, Traces, and Metrics entries.

Old addresses redirect, so saved links keep working:

- `/resources/*`
- `/metrics/services/*`, `/metrics/hosts/*`, and `/metrics/databases/*`
- `/logs`, `/traces`, and `/metrics`

## Alternatives considered

- **Tabs on today's pages and a menu of six entries** (VEY-181's first sketches). The owner judged that this only
  moves the navigation from the sidebar onto the page, and wins no clicks.
- **Kinds indented under Inventory, or grouped under several headings** (menus B to D). The owner rejected the
  indentation. One flat heading reads faster.
- **Simple and Advanced as two layouts, or two sets of data.** The first Storage sketch did this, and the two views
  read as different screens. One layout, with Advanced only adding below, keeps a person's place when they switch.
- **Everything on one long page per thing.** It is short to reach but long to read. Simple would no longer be short.
- **Incidents, alerts, and issues in the menu.** Each problem would be reachable three ways, and the menu would grow
  back to today's size. The Overview and the thing's Now lead to them in fewer clicks.
- **A red tile opens its alert.** The alert shows only the alert. The thing's Now shows the alert with everything
  around it, and one more click reaches the alert's own page.
- **A new look for this.** A new look would split the features between looks that ADR 0021 keeps shared. This
  changes Console and City, and Forecast keeps its menu.

## Consequences

- On call reaches the failing call from the Overview in 2 clicks instead of 5. A DBA reaches a failed backup's cause
  in 3 clicks, and a pinned thing is 1 click away.
- Every thing, incident, and area has an address that names it, so links in alerts, digests, and chats open exactly
  that view.
- The work is large. It is built in steps, each its own work item:
  1. the menu, the thing's page with its row and strip, and today's screens placed in the areas as Advanced;
  2. Simple's part of each area;
  3. the instruments, restyled, replacing each screen's own charts;
  4. Explore;
  5. the Overview's incident lines and incidents in the shape of a thing.
- Sketches of Advanced's instruments in the new look come before step 3, for the owner to accept.
- Each instrument must be told where every one of its marks leads, so drawing a chart costs a little more. In return
  nothing on a screen is a dead end, and the trail with "← where you came from" always leads back.
- Keeping the view in the address makes addresses longer. They stay readable: names, not IDs, where names are unique.
- The coverage test keeps the promise that Advanced loses nothing. A screen cannot redirect until its content has an
  area.
- One more read per thing page (the summary), and one per-person list (the pins), are new on the server.
- Explore's per-signal parse of the query language is new in the Query module. Terms that do not apply to a signal
  are reported, not silently ignored.
- "Now" and "Inventory" are the names in the accepted sketches. They can change without a new ADR.
