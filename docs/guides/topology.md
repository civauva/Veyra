# Topology and data flow

The topology shows who depends on whom: which services call which, what they store data in, what runs where, and
which Veyra agent reads which database server. It is drawn from the traces, the metrics, and the agents; what telemetry
cannot see is drawn on topology maps. See ADR 0043 for the design, and ADR 0078 and ADR 0079 for the two kinds of map.

Veyra keeps two kinds of map apart (ADR 0078):

- **The dependency map** is what Veyra sees: blocks and calls from telemetry, changing as your systems do. It is
  observed only: laid out from telemetry, never edited.
- **Topology maps** are what people draw and keep: zones such as DMZ or App tier, blocks telemetry cannot see such as a
  firewall or a payment provider, and the blocks of the dependency map they choose, linked so they show their health.
  A topology map never changes by itself.

## Where to find it

- **Maps → Dependency map** (`/dependencies`): the dependency map on its own page, filling the window. Select a block
  or a group's heading, and **+ Add to topology** in the side panel adds it to a topology map.
- **Maps → Topology** (`/topology`): the topology maps, one at a time, with a picker between them.
- **The Dependency map tile** on the Overview, in the Advanced view of the Console look (ADR 0046).
  - The tile fits the map to its size, never above 100%, and a small map makes the tile shorter (ADR 0048).
  - It comes in full, half, two thirds, large, and full tall.
  - **Expand**, or a click on the tile, grows it over the whole Overview with its controls and the selected block.
    **Close**, Escape, or Back returns to the board.
  - Expanded, the map's frame fills the window under its header, with the map fitted and centred in it, never above
    100%; on a large screen the side panel scrolls beside it.
  - The tile is on the Advanced board. The map serves the Simple view too, without Veyra's agents.
- **Dependencies** on a block's own screen, in the Advanced view: two hops each way, and what breaks if it fails.
  - A service's screen shows that service.
  - A database server's shows the server, at the end of its Overview tab.
  - A host's shows the blocks that run on it in the middle, by their own host, with who calls
    them and what they call. **What breaks if** the host fails lists each caller with the blocks on the host it calls.
    A host serves every environment, so its panel shows them all.
  - On a phone the graph is a list, side by side. Every block opens its own screen in the same range.

The map follows the time range at the top of the screen. A call not seen in the range is not drawn.

## Topology maps

A topology map is a drawing people keep (ADR 0078). Its parts:

- **Zones**: named boxes, which may sit inside one another. A network zone is dashed.
- **Blocks**: each with a kind and an icon. A block **linked** to a block of the dependency map shows that block's
  health, alerts, and figures, and opens its page; a block **drawn only** stands for what telemetry cannot see.
- **Lines** between two blocks. A line between two linked blocks shows the calls seen on it over the range, and opens
  them on the dependency map; a line drawn only is dashed.

**How a map grows.** On the dependency map, select a block or a group and choose **+ Add to topology**: pick a map or
make a new one, choose whether what it calls and what calls it come too, and a zone. The blocks are added linked, with
the lines between them, below what the zone holds or to the right of the map, so nothing already placed moves. A block
already on the map is not added twice.

**Suggestions.** When a linked block calls something the map does not draw, or something calls it, a line above the
map says how many such dependencies were seen. **Review** (or **Detect** while editing) lists them, busiest first; **Add** draws the line (and the called block, linked, if
it is not on the map), and **Dismiss** stops suggesting it on this map. Nothing is added without a click. Outside
edit mode Add saves at once; in edit mode it joins the draft: the suggestion leaves the list, the page says it is drawn
until you save, and the block it added comes into view in a place no other card covers.

**Detect** (ADR 0080) gathers what the map can learn from telemetry:

- **Seen between blocks on the map**: calls between two blocks the map has but does not join. While editing they are
  drawn dashed on the map with a pill of their calls; a click on the pill keeps the line. **Draw all** keeps them all.
- **Seen, not on this map**: calls to or from a block the map lacks. **Add** brings the block in beside the one it
  calls or that calls it; **Add all** brings them all.
- **Blocks to link**: blocks drawn only whose names match a block telemetry sees, such as "API.Stripe.com" and
  `api.stripe.com`. **Link** links one; **Link all** links them all.
- **Check the map**: cards on one another, blocks outside their zone, linked blocks that saw nothing in the range, and
  lines between linked blocks with no calls. **Show them** selects them.

Right-click a linked block while editing and choose **Bring in its neighbours** to add what it calls and what calls it.

**How a linked block stands.** It takes its block's health: critical, warning, or well. A linked block not seen in the
range says so; after 7 days without calls it fades as quiet. It is never removed by itself. A block your teams may not
see keeps its place as "A block you cannot see", without its name or figures.

**Editing.** People whose teams may edit the **Topology maps** area of Teams and access (Admins, unless teams say
otherwise) edit a map with **Edit**: move blocks and zones, resize them, add blocks, zones, and lines, rename, link, or delete
them, with Undo and Redo. **Save** stores the whole map from the version read; if someone saved it since, Veyra says so and the map is
read again. Every change is in the audit trail. On a phone a map is a list by zone, read only.

**Editing tools** (ADR 0080):

- **Select many**: Shift or Ctrl and a click adds to the selection, a box dragged on empty space selects what it
  catches (blocks it touches, zones it holds whole), and Ctrl+A selects everything. Dragging one moves them all.
- **Snap**: a moved selection snaps to an 8-unit grid and to the edges and centres of other blocks, with a guide drawn
  where they line up. Hold Alt to move freely. The arrow keys move by 8, with Shift by 40.
- **Resize**: a single selected block or zone has eight handles. Shift keeps its shape. Blocks are 120 to 600 wide and
  60 to 400 high; **Standard size** puts one back to the usual card.
- **The editing bar** holds, from the left: **Block** (by kind), **Zone**, and **Line**; **Group**, **Arrange**, and
  **Detect**; and the selection's tools: **Line up** (edges and centres, spread three or more evenly, the size of the
  first selected), put in a zone, fit a zone round what it holds, duplicate, paste, keep in place, and delete. Undo,
  Redo, Cancel, and Save sit at the top right of the page while editing.
- **Right-click** a block, a zone, or the map for what applies to it. Ctrl+C, Ctrl+V, and Ctrl+D copy, paste, and
  duplicate; copies are drawn only, as two blocks cannot stand for one thing. Ctrl+G puts the selection in a zone.
- **Find** (Ctrl+F) selects a block by name and brings it into view. **Minimap** shows the whole map small with the
  part in view; a click there goes to it. **?** lists every shortcut.
- **Group by** makes zones from the blocks' system, tier (from their kind), call clusters, host, or environment.
  **Arrange** lays the map out: **Flow** by calls from left to right, zones laid out inside first; **Grid** in rows;
  **Tidy** only snaps and pulls apart cards on one another. Both work on the selection when it holds two or more, else
  on the whole map, and show a preview with **Before** and **After** first; **Apply** makes it one step of Undo.
  Blocks kept in place (**Keep in place when arranging** on the block) never move.

**The first map.** The first time the maps are read, the systems, settings, and declared dependencies kept on the
dependency map's catalog become a map called "Topology", once. Deleted, it is not made again.

**Who sees them.** Teams and access has two areas for maps (ADR 0079): **Dependency map**, which is View or None,
and **Topology maps**, which is None, View, or Edit. A team may edit the topology maps without seeing the dependency
map. Teams that saw the dependency map before were given View on the topology maps.

**In the city.** The City look draws a topology map as a city ([City](city.md)): each zone a district and each block a
building, where the map puts it. A picker above it chooses the map. Moving a district or a building there saves the
topology map, for people who may edit it, in the Advanced view, on a larger screen.

**On the Overview.** The **Topology** tile draws a topology map fitted to the tile, with a picker for which map; it
shows in Simple and Advanced. The **Dependency map** tile stays on the Advanced board, and its title opens its page.

## Zoom and fit

The map and the data flow open fitted to their box, and you can zoom and move them (ADR 0048). Each view opens fitted
again.

- **The buttons** in the tile's header, under the expanded map, and in the expanded flow's tools:
  - zoom out, the zoom, and zoom in, from 10% (or half of Fit, for a drawing fitted smaller) to 200%;
  - **Fit**, which shows all of it and keeps it fitted as the box changes, including when a tile grows to the height
    chosen for it;
  - **1:1**, which shows the actual size.
- **Ctrl** (or **⌘**) with the wheel, a touchpad pinch, or two fingers zoom around the pointer.
- **Drag** to move it. A drag never opens what it started on.
- **The keyboard**, from the canvas (Tab to it): `+` and `−` zoom, `0` shows the actual size, `F` fits, and the arrows
  move it.
- **On a phone** the data flow stacks its columns instead of scaling down.

## Reading the map

- **Groups:** every group of the grouping is one frame, laid out in rows from telemetry. Blocks in no group have a frame of their own (**No
  system**, **No host**, **No environment**), and outside hosts stand in **outside**.
- **Columns inside a group:** entry points on the left, services in the middle (a chain of calls reads left to right),
  and databases and outside hosts on the right.
- **Blocks** show their health from open alerts. **Edges** show calls per second, errors, and p95 latency; an edge is
  degraded from 1 % errors and failing from 5 %.
- **Group by** system (the default), host (a frame per host), or environment. Systems are set on
  [Settings → Topology](#settings--topology). The choice is kept for you in this browser.
- **Where a block runs** ([ADR 0068](../adr/0068-where-blocks-run.md)): a service runs on the host its spans named
  last (`host.name`), else the one its metrics name; set `host.name` on the sender, see
  [.NET](../integrations/dotnet.md). A SQL Server or PostgreSQL server added on Settings runs on the machine its
  address names, or on its agent's machine when the address is `localhost` or `.`; a database known only from
  calls runs on a known host its address names, or on the caller's host when it was reached as `localhost`. An IP
  address names no machine. `app-01` and `app-01.corp.local` are one frame, named as the host that sends metrics.
- **One SQL Server, one block:** a call reaches a server added on Settings when its connection string names the
  server's name or its address, after `tcp:` and the port are removed (`tcp:sqlhost,1433` is `sqlhost`), on the same
  engine and, when both name one, the same instance. The calls then join that server's block, beside its agent.
- A block with an open alert carries the alert's **number**, as Needs you and the bell count them. The **way of the
  first alert**, from the block nobody calls to its cause, is drawn in red. Each frame's heading says how many of its
  blocks are on fire and glowing, and a host's own fire or glow.
- A **dashed** edge is a Veyra agent reading a database server, or an uptime check watching its service.
- **Uptime checks** whose owners switched on **Show on the topology map** are blocks of the data column, coloured
  by their state (ADR 0049). A check that names the service it watches is joined to it by a `watches` line, and one
  that watches a host sits in its frame (ADR 0051). See
  [Uptime checks](uptime-checks.md).
- Click a block, or press Enter on it, to **focus** it: its **blast radius** (what breaks if it fails) and its
  **suspects** (what it calls, which may be the cause). The panel beside the map links to its alerts and its screen.
- Click a frame's heading, or press Enter on it, to **select its group**: a system, a host, or an environment. Its
  blocks light up with their blast radius and suspects, and the panel beside the map says how many of them are on
  fire, glowing, and calm, lists them (each selects its block), and says what breaks if the group fails. A host also
  offers **Open**, **Follow**, and **Add uptime check**. Escape lets the group go.
- **Watch it**, in the panel beside the map and in a city building's drawer: **Follow** a service, host, or database
  to get email about its incidents; **Add uptime check** opens the check form already watching the service or host
  (Editors of uptime checks); **Alert on its logs** opens the service's lines in Explore, where **Alert on this**
  makes a log rule (Editors of alerts). What you may not do is not shown.
- Click a **line** or its figures, or press Enter on its figures, to **select the flow**: the panel beside the map
  shows its calls, failures, and p95 over the range against the same range a day earlier, a bar per minute (each opens
  the caller's traces of that minute), and its failed calls newest first, each opening its trace at the call. Advanced
  adds the slowest calls. Escape lets it go
  ([ADR 0069](../adr/0069-details-of-a-flow.md)). Each call is a card: its time, how long it took, its error type
  without the namespace (`SqlException`), then its route, its statement, and why it failed, wrapped rather than cut
  off; hover it for all of it, the full error type included.
- **Resize the side panel** by dragging its left edge, or focus the edge and use the arrow keys (Home and End for the
  narrowest and widest); double-click it to put it back. It is 280 to 760 px wide and never more than 60% of the
  window, and the width is kept in this browser. On a tablet or phone the panel is under the map.
- On a block's **Dependencies**, a click selects a block or a line and shows its details under the graph instead
  of leaving the page: a block's calls with the panel's block, its alert, and the ways to watch it; a line as above.
  **Double-click** a block, press the **↗** on the selected card, or use **Open** in its details to go to its
  screen. The selection is in the address, so Back returns to it.
- **Find a block** (or press `/`) marks the blocks whose names match, without hiding the others.

## Laid out from telemetry

The dependency map is drawn from what arrives, so blocks come and go with traffic, and **Laid out from telemetry**
above it says so (ADR 0079). Nobody places, connects, or sizes its blocks; that is what topology maps are for. A block
first seen in the last day is marked **New**, and the note above the map says how many blocks are new and how many
quiet; **Show on the map** marks them. Veyra starts remembering blocks when it is upgraded, so for its first day
nothing is marked New.

A **quiet** block was seen before but had no calls in the range: it stays, faded and dashed, with how long it has been
quiet ("quiet 3 h") and no lines, for 7 days after its last call. Quiet blocks are not counted in the toolbar, and
Simple and a focused map leave them out.

Lines run straight across and down with rounded corners, and end with a short straight run under the arrowhead.

## Hiding a block

Admins take noise off the map with **Hide it** in a selected block's panel, at once and for everyone. Hidden blocks
are listed in the **Hidden** tray under the map, from where **Show** brings them back; so does Settings → Topology. A
hidden block still sends telemetry and keeps its alerts.

## Settings → Topology

What sorts and hides the dependency map, in tables, on any screen and with the keyboard (ADR 0046, ADR 0079):

- **Systems**: name and how many blocks. A system groups blocks on the map under **Group by system**, and teams can be
  limited to a system's blocks (ADR 0047), so a system keeps its ID when it is renamed.
- **Blocks**: each block's system, whether it is hidden, and **Same as**. **Put it in** sets a block's system.
- **Hidden**: the hidden blocks, each with **Bring back**.

**Same as:** when one thing arrives under two names, say so on the block ([ADR
0055](../adr/0055-a-block-the-same-as-another.md)). An application that reaches its SQL Server as `127.0.0.1` draws a
block of that name, while the agent that reads the server names it `ec2-52-58-46-1…`; choose the agent's block in
**Same as** on `127.0.0.1`'s row. Its calls and lines join that block, which says "Also reached as 127.0.0.1". A
database can be another database, an HTTP host a service or another host, and a service another service. **Draw it
again** undoes it. Fixing the name at the sender is better when you can: the connection string, or `server.address` in
the instrumentation.

The search asks the server for the rows that hold its words. Only Admins change it; anyone else who opens Settings
reads it. Changes stay in a draft until **Save for everyone**, from the version it read: when someone saved in between
(here, or by hiding a block on the map), Save is refused and says who, and **Reload** shows their change. Every save
is in the audit trail, with what it changed.

Lines, blocks telemetry cannot see, criticality, and places are drawn on topology maps. What was declared on the
dependency map earlier became the first topology map (ADR 0078), and stays stored with the catalog untouched.

## Data flow

**The Data flow tile** on the Overview, in the Advanced view, shows how telemetry moves through Veyra itself; expanded,
it also shows the legend and Veyra's own background work:

- **Senders:** apps with an OpenTelemetry SDK, Collectors, Veyra agents, and browser apps, each with its records per
  second. A service sending through a Collector counts as the service.
- **Ingestion:** the OTLP receiver, the requests refused for a wrong key, and one queue per signal with how full it
  is. A queue above 80 % is a caution; when one is full, senders get `503` and retry, and a red pill shows it.
- **Storage:** PostgreSQL with the size and retention of logs, metrics, and traces.
- **Screens and alerts:** live streams open, open alerts, and notifications waiting or retrying.
- **Veyra's own work:** alert evaluation, outbox delivery, partitions and retention, and the rest, with when each last
  ran. A failed or overdue run is a caution.

While the view is live, the lines that carry records move: dashes of light travel the way the records go, faster
on a busier line. The parts taking records in breathe with a soft glow: the receiver while records arrive, a queue
while records enter it, and a store while its queue writes into it. A line with nothing on it, and every part while the
view is paused, holds still. When the system asks for reduced motion, nothing moves; the widths and rates say the same.

The top figures say what was received, stored, refused, and lost, and how long a record takes to become searchable.
The figures are counted in Veyra's memory and start again when Veyra restarts. When a queue keeps filling, raise its
limit under **Settings → Ingestion**, or give PostgreSQL more room to write.

## Limits

The dependency map's settings hold up to 200 systems and 2,000 blocks with settings. Names are up to 100 characters
and notes up to 500.
