# 0050. Overview tile heights: a share of the visible page, per tile

Date: 2026-12-01
Status: Accepted; adds to [0046](0046-overview-tiles.md)

## Context

ADR 0046 made the Advanced Overview a board of tiles that people arrange: which tiles, their widths from the sizes each
is made for, and their order. Heights came from the rows: every row at least 220 px, the rows sharing the window's
height, and a tile one or two rows high.

The owner wants to set how tall a tile is as a part of the whole page (VEY-148): a chart over half the screen, a list
of alerts down the whole of it, a small list in a quarter. Rows that share the window give every tile on a row the
same height, and the height changes with the number of rows on the board, so no tile has a height of its own.

The owner decided:

- The height is set **per tile**, as a **share of the visible page**.
- It belongs to the **Advanced board**, per person and as the Admins' default, like the rest of a layout. The Simple
  view stays Veyra's own board.

## Decision

- **A tile may have a height**: a quarter, a third, half, two thirds, three quarters, or the whole of the visible page.
  Without one it takes its row's height, as before. Customize shows a height menu beside the size menu; its first
  entry, **Row height**, clears it.
- **The visible page** is the Overview's own scrolling area under the top bar, less its padding. The board measures it
  as the window changes and keeps it in the style `--ov-page`. A share counts the gaps between tiles, so two halves
  stacked, or four quarters, fill exactly the page.
- **A tile is never lower than 220 px**, a row's least under ADR 0046, so a quarter of a short window still shows its
  content. A board taller than the page scrolls down, never sideways.
- **Widths, rows, and order stay as ADR 0046 has them.** A row is as tall as its tallest tile; a tile two rows high
  spans two rows, so two halves fit beside a whole page. A board with a height on any tile keeps its rows at the top
  instead of stretching them over the screen.
- **Content fits the height.** A list in a tile with a height shows the rows that fit it, fewer than its usual least
  if it must, and never a row cut at its foot; a chart fills the box; the map and the data flow fit their drawing to
  the tile's room.
- **Every tile but the figures** offers every height. The figures fit their content and take none.
- **On a phone** tiles take their content's height in one column, as before; heights are for a desktop and a tablet.
- **Stored with the layout.** A tile in a layout has an optional `height`; the catalogue lists the heights each tile
  offers; the server refuses a height a tile does not offer and drops a stored one Veyra no longer knows. Layouts are
  JSON, so boards saved before keep working without a migration.

## Alternatives considered

- **A height per row.** Every tile on a row would share it, so a list beside a chart could not be shorter than the
  chart, and moving a tile to another row would change its height.
- **Dragging a tile's edge.** It is hard to reach with a keyboard, and any pixel height can be made, which ADR 0046
  ruled out for widths for the same reason: tiles would meet heights they were never tested at. Fixed shares keep every
  height testable.
- **Heights in pixels or rows.** They do not follow the window: half of a laptop's screen is not half of a large
  monitor's, and the owner asked for a share of the page.

## Consequences

- People shape the board to their screen: a whole-page list of alerts, a chart over half of it.
- Every tile is tested at every height on the three screen sizes, beside the sizes of ADR 0046.
- A list's fitting in a tile with a height may ask the server for fewer rows than it does in a row, so the Overview's
  reads and the resource lists answer any limit from one row.
- A layout in the API carries `height` on each tile and `heights` on each tile of the catalogue.
