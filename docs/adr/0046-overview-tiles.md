# 0046. Overview tiles: a board of sized tiles that people arrange, with the map and the data flow on it

Date: 2026-11-30
Status: Accepted; the map's and the data flow's sizes superseded by [0048](0048-map-and-flow-zoom.md); tile heights
added by [0050](0050-overview-tile-heights.md); the default boards and the opening superseded by
[0081](0081-overview-opens-with-the-answer.md)

## Context

The Overview (ADR 0023) shows the whole environment on one screen: eight figures and eight panels in fixed rows that
fill the window and scale their content to it, tables showing as many rows as fit. Since the dependency map (ADR
0043) and the data flow (ADR 0045), Advanced puts **Board**, **Map**, and **Data flow** in tabs at the top of the
Overview. People find that cramped: the map is a tab away from the board, the tabs crowd the header, and nobody can
choose what their own Overview shows.

What must hold, whatever changes:

- **Every tile's content scales to its size**, as today: tables fit their rows, charts fill their box, nothing
  overflows or scrolls sideways, at desktop, tablet, and phone, in both themes.
- **Simple stays short** (AGENTS.md): the name and state, at most four figures, at most one chart, and what needs you.
  Advanced-only parts never show in Simple.
- **Settings live in the database** (ADR 0017) and **filters run on the server**: a layout is not a browser setting.
- **One read for the board** (ADR 0023): opening the Overview stays one request for its figures and panels.

## Decision

The Overview becomes a **board of tiles** on a fixed grid. Each tile comes in a few **sizes it is designed for**;
people choose which tiles, their sizes, and their order, never free pixel sizes. Advanced is arranged per person,
with a default an Admin sets; Simple stays curated by Veyra. The map and the data flow become tiles, and the tabs go:
the Overview is one page, and Customize can redesign the whole of it.

![The Advanced board on a desktop, with the map and the data flow on it](0046-overview-tiles-board.svg)

### Tiles

Every panel of today is a tile, and so are the map and the data flow:

| Tile | Sizes | View |
| --- | --- | --- |
| Figures | full, medium (two rows of four) | both |
| Needs attention | small, medium, tall | both |
| Request activity | small, medium, wide, full, large | both |
| Applications, Infrastructure, SQL Server databases | small, medium, wide, tall | both |
| Pipeline executions | small, medium, wide | both |
| Telemetry ingestion, Host resource trends, Collector health | small, medium, wide | Advanced |
| Dependency map | large, full, full tall | Advanced |
| Data flow | large, full, full tall | Advanced |

A tile's sizes are spans on the grid of 12 columns: **small** 4 columns (a third), **medium** 6 (half), **wide** 8 (two
thirds), and **full** 12, each one row high; **tall** 4 and **large** 8, each two rows high; **full tall** 12 by 2
rows comes with the map and the flow. A tile offers only the sizes it was designed and tested for: the map has no
small. Veyra's own Advanced board is the Overview as it was before tiles: the figures, then three rows of three small
tiles.

### The grid, and how a tile scales

- **12 columns** when the Overview is at least 1,000 px wide, **6** from 600 px, as on a tablet, and **1** below, as
  on a phone. The board's own width decides, not the window's, so the sidebar counts. On 6 columns a third or a tall
  tile takes half and the others the whole width; on a phone every tile is full width, in the board's order, with its
  height from its content and a minimum.
- **Row height** fills the window on a desktop and a tablet, as the board did before, and never drops below 220 px: a
  board too tall for the window scrolls down, never sideways. Figures that lead the board keep their own height.
- **A tile scales to its own box**, not to the window, through CSS container queries: a table fits as many rows as its
  box holds (the server is asked for that many, as before) and leaves out its optional columns in a tile narrower than
  460 px, a chart fills its box, the figures wrap. The map and the flow fit their graph to the box and keep their full
  screen one click away.
- **Every tile is tested at every size it offers**, at the three screen sizes and in both themes; a tile and size that
  has not passed is not offered.

### Arranging

- **Customize**, in the Overview's header in Advanced, turns the board into its editing state: each tile shows its
  name, a size menu, move earlier and later, and remove; **Add a tile** lists the tiles not on the board. **Save**,
  **Cancel**, and **Reset to the default** end it, and an Admin also has **Save for everyone**. Everything works with
  the keyboard; dragging a tile is only a faster way to move it.
- On a phone the board shows the same tiles in the same order, and Customize is not offered: a 390 px screen is too
  small to arrange 12 columns.
- **Simple** shows Veyra's own short board: the figures, Needs attention, Request activity, and the three lists, and
  never an Advanced tile. It is not arranged; it follows the AGENTS.md rule for Simple.

![Customize: a size menu with only the sizes a tile offers, move, remove, and Add a tile](0046-overview-tiles-customize.svg)

![A phone: one column in the board's order, Advanced and Simple](0046-overview-tiles-phone.svg)

### Where layouts live

- The Access module keeps `access.overview_layout`: one row per person, and one default row an Admin sets. A layout is
  a list of tiles, each with its size, in order, at most 16. The server checks every tile and size against the
  catalogue; a tile it no longer knows is left out, and a person without a layout gets the default, then Veyra's.
- `GET /api/v1/overview/layout` answers the layout to show and whose it is; `PUT` saves the person's own; `DELETE`
  returns to the default; `PUT /api/v1/overview/layout/default` sets the default and `DELETE` drops it, Admins only,
  and each change is kept in the settings history (ADR 0017), under Look and feel.

### Reading

- **The board stays one read.** `GET /api/v1/overview` takes `tiles`, the tiles on the board, and builds only their
  parts: a board without host trends reads no host trends. Without `tiles` it answers everything, as today.
- **The map and the data flow read as they always did** (ADR 0043, ADR 0045), each in its own request with its own
  refresh, since their reads are larger and their tiles are optional.

### Teams and scope

Teams, scopes, and area permissions (VEY-134, its own ADR) are planned beside this. The board is built so it holds
when they arrive:

- **Every tile reads through the same endpoints as before**, filtered on the server for the person asking. No
  board data is cached across people; a cache, if any, is kept per person's scope.
- **A tile whose area the person cannot open is not on their board.** The server leaves it out of the layout it
  answers and refuses it in a layout saved for them; an Admin's default may hold it, and those without the area simply
  do not see it.
- **The map and the data flow show only the blocks in the person's scope.**

### One page: the map and the data flow are tiles, and a tile expands in place

Until now the map and the data flow lived as tabs on the Overview (ADR 0043, ADR 0045). The Overview becomes one page
with no tabs, and they get no screens of their own:

- **The map and the data flow are tiles** in the Advanced view, sized like any other, up to the whole width and two
  rows high. They draw their graph to fit the tile, and a block or a part still opens what is behind it.
- **A tile expands in place.** Its Expand button grows it over the whole Overview, below the top bar, with an address
  of its own (`/?expand=topology`), so it can be shared and Back closes it; Escape or Close returns to the board, in
  the same range. The map and the data flow offer it on every size; the other tiles do not need it, since their
  titles open the screens with their details.
- **The map's edit mode lives in its expanded view**, never on a tile on the board, so Customize and the map's edit
  mode never meet. On a phone the expanded map stays read only.
- **Simple** keeps its one line about the topology; it opens the expanded map in the Advanced view.
- **The data flow has nothing of its own to set.** What shapes it is already on Settings (Ingestion, Data and
  retention, Browser apps, Agents); each part of the data flow links to its section there.

### The topology is administered on Settings, by Admins

The topology catalog (ADR 0043) is shared configuration: its connections count in every blast radius, and its
systems will also decide what a team may see (VEY-134). Like every other setting (ADR 0017) it belongs to Admins, on
a Settings page:

- **Settings → Topology**, Admins only, is the complete home of the catalog, in tables with a search on the server,
  usable with the keyboard and on a phone: **Systems** (name, blocks, criticality), **Connections** (declared edges
  with their kind, criticality, and note), **Blocks** (criticality, hidden, pinned), and the hidden blocks to bring
  back. A block's side panel on the map links to its row.
- **The map's edit mode stays** in the expanded map as a second, visual way to change the same catalog, now for Admins
  only; Editors see the map but no longer change it. On a phone the map stays read only, and Settings → Topology is
  the way to edit there.
- **One catalog, one write.** Both write through `PUT /api/v1/topology/catalog`, which now carries the catalog's
  version: a save made from an older version is refused with what changed, so the map and Settings never overwrite
  each other. Every save is kept in the audit trail (ADR 0041) with what it changed.
- **A system keeps its ID for life.** Teams scope by `system:<id>` (ADR 0047), so renaming a system or changing its
  blocks keeps its ID, and a save never reuses the ID of a system it removes. Other modules read the catalog's
  systems through an interface in `Veyra.Core`, as modules never reference each other.

### What goes

The **Board / Map / Data flow** tabs leave the Overview, nothing takes their place but tiles, and Editors no longer
change the topology catalog.

## Alternatives considered

- **Free dragging and resizing on a pixel grid**, as in Grafana. Any size can be made, so a tile meets sizes it was
  never designed for and its content breaks; the size guarantee above would not hold. Dragging alone is also hard to
  use with a keyboard. A fixed set of sizes per tile keeps every combination testable.
- **A dashboard builder with a query per widget.** Far beyond what the Overview is for, and every widget would be its
  own read; the Metrics screen already charts any metric.
- **Layouts in the browser.** They would be lost on another device, and an Admin could not set a default; settings
  live in the database.
- **Arranging Simple too.** Simple is the short answer to "is everything fine?"; letting it grow would break that.
- **Keep the tabs, widen them.** The map would still be a tab away from what needs attention.
- **Screens of their own for the map and the flow**, `/topology` and `/data-flow` in the sidebar. A second and third
  place to look, when the owner wants one page that people shape themselves; the expanded tile has its own address,
  and an area permission (VEY-134) guards the tile instead.
- **No expanded view, only the largest size.** Editing a map inside a tile two rows high is cramped, and on a phone
  impossible.
- **Keep the catalog with Editors, on the map only.** Once systems are scope units, an Editor would change who sees
  what without an Admin; and the catalog could not be edited with the keyboard or on a phone.
- **Settings only, the map read only.** Simpler to build, but connecting and grouping blocks is quicker where they are
  drawn, so the map keeps its edit mode as a second way in.

## Consequences

- People see the map and the data flow beside what needs attention, and leave out what they never read.
- Each tile must be designed and tested for each size it offers: the end-to-end suite grows by tiles, sizes, three
  screen sizes, and two themes.
- The Overview's read gains `tiles`; without it nothing changes for other callers.
- The map and the flow tiles depend on ADR 0043's and ADR 0045's reads; a change there is a change to their tiles.
- Supersedes ADR 0043's Topology tab and its edit mode for Editors, and ADR 0045's Data flow tab.
- Two editors of one catalog must stay in step: the catalog's version guards every save, and both are tested against
  the same server checks.
- Building it is four steps: the grid with self-scaling tiles and the read by tiles; arranging and saved layouts; the
  map and the flow as tiles that expand in place, and the tabs removed; Settings → Topology, with the catalog's
  version, Admins only, and audit records. The last change touches the areas that teams and scopes (ADR 0047) add, so it
  is built on top of that work.
