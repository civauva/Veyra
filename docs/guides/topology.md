# Topology and data flow

The topology shows who depends on whom: which services call which, what they store data in, what runs where, and
which Veyra agent reads which database server. It is drawn from the traces, the metrics, and the agents, and you add
what telemetry cannot see by hand. See ADR 0043 for the design.

## Where to find it

- **The Dependency map tile** on the Overview, in the Advanced view of the Console look (ADR 0046).
  - The tile fits the map to its size, never above 100%, and a small map makes the tile shorter (ADR 0048).
  - It comes in full, half, two thirds, large, and full tall.
  - **Expand**, or a click on the tile, grows it over the whole Overview with its controls, the selected block, and
    edit mode. **Close**, Escape, or Back returns to the board.
  - Expanded, the map's frame fills the window under its header, with the map fitted and centred in it, never above
    100%; on a large screen the side panel scrolls beside it. While the map is edited its zoom holds still, so cards
    do not move as a group grows; leaving edit mode fits it again.
  - The tile is on the Advanced board. The map reads the same one model as the City look's city (ADR 0052), and serves
    the Simple view too, without Veyra's agents, declared blocks, or editing.
- **Dependencies** on a block's own screen, in the Advanced view: two hops each way, and what breaks if it fails.
  - A service's screen shows that service.
  - A database server's shows the server, at the end of its Overview tab.
  - A host's shows the blocks that run on it in the middle, by their own host or a declared "runs on", with who calls
    them and what they call. **What breaks if** the host fails lists each caller with the blocks on the host it calls.
    A host serves every environment, so its panel shows them all.
  - On a phone the graph is a list, side by side. Every block opens its own screen in the same range.

The map follows the time range at the top of the screen. A call not seen in the range is not drawn.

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
- **In edit mode** a drag moves blocks instead, so move the map with the scroll bars or the arrows.
- **On a phone** the data flow stacks its columns instead of scaling down.

## Reading the map

- **Groups:** every group of the grouping is one frame, and the map and the City look draw the same arrangement
  ([ADR 0073](../adr/0073-one-arrangement-for-map-and-city.md)): a frame stands where its district stands, and a card
  where its building stands. Groups nobody placed stand in rows; blocks in no group have a frame of their own (**No
  system**, **No host**, **No environment**), and outside hosts stand in **outside**.
- **Columns inside a group:** entry points on the left, services in the middle (a chain of calls reads left to right),
  and databases and outside hosts on the right, until someone places them by hand.
- **Blocks** show their health from open alerts. **Edges** show calls per second, errors, and p95 latency; an edge is
  degraded from 1 % errors and failing from 5 %.
- **Group by** system (the default), host (a frame per host), or environment. Each grouping keeps its own
  arrangement. The choice is kept for you in this browser, and the City look's districts follow it too
  ([ADR 0052](../adr/0052-one-model-for-map-and-city.md)).
- **Where a block runs** ([ADR 0068](../adr/0068-where-blocks-run.md)): a service runs on the host its spans named
  last (`host.name`), else the one its metrics name; set `host.name` on the sender, see
  [.NET](../integrations/dotnet.md). A SQL Server or PostgreSQL server added on Settings runs on the machine its
  address names, or on its agent's machine when the address is `localhost` or `.`; a database known only from
  calls runs on a known host its address names, or on the caller's host when it was reached as `localhost`. An IP
  address names no machine. `app-01` and `app-01.corp.local` are one frame, named as the host that sends metrics.
  A block you declared to run on a host is framed on it.
- **One SQL Server, one block:** a call reaches a server added on Settings when its connection string names the
  server's name or its address, after `tcp:` and the port are removed (`tcp:sqlhost,1433` is `sqlhost`), on the same
  engine and, when both name one, the same instance. The calls then join that server's block, beside its agent.
- A block with an open alert carries the alert's **number**, as Needs you and the bell count them. The **way of the
  first alert**, from the block nobody calls to its cause, is drawn in red. Each frame's heading says how many of its
  blocks are on fire and glowing, and a host's own fire or glow. The City look draws the same marks
  ([ADR 0052](../adr/0052-one-model-for-map-and-city.md)).
- A **dashed** edge is a Veyra agent reading a database server, an uptime check watching its service, or a dependency
  someone declared.
- **Uptime checks** whose owners switched on **Show on the topology map** are blocks of the data column, coloured
  by their state (ADR 0049). A check that names the service it watches is joined to it by a `watches` line, and one
  that watches a host sits in its frame (ADR 0051); connect it to anything else as any block. See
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
  adds the slowest calls. A declared line says its kind, criticality, and note. Escape lets it go
  ([ADR 0069](../adr/0069-details-of-a-flow.md)).
- On a block's **Dependencies**, a click selects a block or a line and shows its details under the graph instead
  of leaving the page: a block's calls with the panel's block, its alert, and the ways to watch it; a line as above.
  **Double-click** a block, press the **↗** on the selected card, or use **Open** in its details to go to its
  screen. The selection is in the address, so Back returns to it.
- **Find a block** (or press `/`) marks the blocks whose names match, without hiding the others.

## Layout: what telemetry may change

The map is drawn from what arrives, so blocks come and go with traffic. **Layout** above the map says how much of
that it takes, for everyone, and the city follows it
([ADR 0074](../adr/0074-map-layout-modes.md)). Admins choose it; everyone else reads it.

- **Fixed.** The map stays as arranged: telemetry never adds, moves, or removes a block, while health and figures
  stay live. A block seen that has no place is not drawn; the note above the map counts it, and **Review** lists it.
  Admins **Add to the map** a block from the list, where it would stand.
- **Fixed, new allowed.** As arranged, and a block seen for the first time takes a free place in its group, marked
  **New**, without moving the others. Its panel offers **Keep it here**, **Move it** (edit mode), and **Hide it**.
- **Open** (the default). Drawn from what arrives. Every block keeps the place it was given, and a block first seen
  in the last day is marked **New**. Veyra starts remembering blocks when it is upgraded, so for its first day
  nothing is marked New. The note above the map says how many blocks are new and how many quiet, and
  **Show on the map** marks them.

Choosing a fixed layout places every group and block of every grouping where it stands, so the drawing you see is the
one kept. Edit mode on a fixed map shows the blocks left off it too, so you can place them.

A **quiet** block was seen before but had no calls in the range: it stays on its place, faded and dashed, with how
long it has been quiet ("quiet 3 h") and no lines. An open map keeps it for 7 days after its last call; a fixed one as
long as it has a place. Quiet blocks are not counted in the toolbar, and Simple and a focused map leave them out.

Lines run straight across and down with rounded corners, and end with a short straight run under the arrowhead.

## Editing it

Admins see **Edit** above the map (ADR 0046); everyone else reads it. Changes stay in a draft until you press
**Save**, which saves them for everyone at once. **Undo** and **Redo** (Ctrl+Z, Ctrl+Y) step through the draft, and
**Cancel** asks before it drops unsaved changes.

- **Select:** click a block or a declared edge; Shift adds blocks to the selection, and dragging over empty space
  selects every block inside.
- **Connect:** draw a dependency telemetry cannot see, such as a service that calls another by an IP address, a
  nightly job feeding a report, or an outside payment provider. Pick the block that depends, then the one it depends
  on, or name one outside the map; then its kind (`calls`, `reads`, `writes`, `runs-on`, `feeds`), how critical it
  is, and a note saying why it is there. A name Veyra has not seen, such as `adyen.com`, shows as a declared block.
- **Group:** put the selected blocks into a system, such as "Checkout", drawn as a frame with its name. A block's
  panel also moves it to another system.
- **Critical:** mark a block, a system, a host, or a dependency as critical, normal, or low. A host's criticality
  shows on its frame.
- **A frame's heading** selects its group: a system to rename, mark, empty, or remove; a host to rename (its display
  name, [ADR 0072](../adr/0072-display-names-and-editing-a-thing.md), saved at once), to mark, and to say which
  blocks run on it (**A block that runs here** lists the blocks telemetry puts on no host; **Take off** removes one);
  an environment to give a name of its own for the map and the city; the blocks in no group or outside to move.
  **Double-click** a heading to go straight to its name.
- **Move a group:** drag its heading, or press the arrow keys on it (Shift for small steps). Its blocks move with it.
- **Resize a group:** drag the handle at its bottom-right corner, or hold Alt with the arrow keys on its heading. A
  group is never smaller than its blocks; **Fit to its blocks** in its panel shrinks it to them.
- **Move a block:** drag it where it belongs inside its group, or move it with the arrow keys (Shift for small steps);
  its group grows to hold it. With several blocks selected, dragging one of them or pressing an arrow moves them all
  together. **Put back** returns the selected blocks to their group's columns.
- **The first move** of a grouping places every group and block where it stands, so nothing else moves. A new block
  later takes a free place in its group, and a new group stands below the rest. The map and the city show every move,
  and Save keeps it for everyone ([ADR 0073](../adr/0073-one-arrangement-for-map-and-city.md)).
- **Size:** a selected block has a handle at its bottom-right corner. Drag it, or hold Alt with the arrow keys, to
  make the card larger, for example so a long name fits. A card can be 128 to 480 units wide and 62 to 240 high.
  **Default size** in the block's panel resets it.
- **Arrange:** lay the grouping out again, inside each group, as one change you can undo:
  - **Automatic** forgets every place: groups stand in rows and blocks in their columns again.
  - **Waterfall** puts callers above what they call.
  - **Star** puts the selected block in the middle, or the block with the most lines if none is selected. Its
    neighbours go on a ring around it, the other blocks on an outer ring, and each system gets its own wedge.
  - **Grid** puts every block in even rows.

  Waterfall, Star and Grid place every block, so you can still move any of them afterwards. The city offers Arrange
  too.
- **Hide:** take noise off the map. Hidden blocks are listed in the **Hidden** tray under the map, from where **Show**
  brings them back.
- **Same as:** when one thing arrives under two names, say so on the block ([ADR
  0055](../adr/0055-a-block-the-same-as-another.md)). An application that reaches its SQL Server as `127.0.0.1` draws a
  block of that name, while the agent that reads the server names it `ec2-52-58-46-1…`; choose **Same as** on
  `127.0.0.1` and pick the agent's block. Its calls and lines join that block, which says "Also reached as 127.0.0.1". A
  database can be another database, an HTTP host a service or another host, and a service another service. The block's
  own pages keep their figures. **Draw it again** on the block it joined, or on Settings → Topology, undoes it. Fixing
  the name at the sender is better when you can: the connection string, or `server.address` in the instrumentation.
- A declared dependency can be edited or deleted (Delete key); one seen in telemetry cannot, but its blocks can be
  hidden.
- A line runs across and down with rounded corners and ends with a short straight run under its arrowhead. When the
  room on an edge's line is taken by another label or by a card, the edge's label moves along the line.

Editing works on a desktop or a tablet; on a phone the map can be read and focused, and says that editing needs a
wider screen.

## Settings → Topology

The same catalog in tables, on any screen and with the keyboard (ADR 0046): **Systems** (name, criticality, how
many blocks), **Connections** (the declared dependencies, with their note), **Blocks** (system, criticality, same as,
pinned, hidden), and **Hidden** (Bring back). The search asks the server for the rows that hold its words. Only
Admins change it; anyone else who opens Settings reads it. A block's panel on the map links here.

Changes stay in a draft until **Save for everyone**. The map's edit mode and this page save the same catalog, each
from the version it read: when someone saved in between, Save is refused and says who, and **Reload** shows their
change. A system keeps its ID when it is renamed, because teams can be limited to a system's blocks (ADR 0047).
Every save is in the audit trail, with what it changed.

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

A topology holds up to 200 systems, 2,000 blocks with settings, and 2,000 declared dependencies. Names are up to 100
characters and notes up to 500.
