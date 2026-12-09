# 0048. The map and the data flow fitted to their box, with zoom

Date: 2026-12-01
Status: Accepted; on phones, the map opens at 100 % on the first alert by [0052](0052-one-model-for-map-and-city.md); the
expanded map's height superseded by [0075](0075-expanded-map-fills-the-window.md)

## Context

ADR 0046 puts the dependency map and the data flow on the Overview as tiles, in large, full, and full tall, and lets
either expand over the page.

In a small environment both took too much room and looked oversized:

- The map's tile scaled its drawing up to the tile's width and grew to hold it, so a map of four blocks filled a
  screen with cards three times their size.
- The data flow was drawn at its full size, about 700 pixels high, whatever the tile.

Only the expanded map could zoom, and it opened at 100%.

## Decision

- **One zoom canvas** (`ui/ZoomCanvas`) holds the map and the flow, in the tile and expanded.
  - **It opens fitted** to its box and never above 100%, so a small environment is drawn at its own size.
  - **The box is no taller than the fitted drawing**, up to the most its place allows (`--zc-max`): 300 pixels in a
    one-row tile, 620 in a two-row tile, and the screen's height expanded.
- **Zooming:**
  - Buttons: zoom out, the zoom, zoom in, **Fit**, and **1:1**.
  - Ctrl or ⌘ with the wheel, and a touchpad pinch or two fingers, zoom around the pointer.
  - From the canvas, the keyboard zooms with + and −, 0 for 1:1, and F to fit; the arrows scroll.
  - Dragging moves the drawing, and a drag is never taken for a click.
  - Fit is kept as the box changes size, until the person zooms.
- **The buttons cover nothing.** They sit:
  - in the tile's header beside Expand;
  - under the expanded map, where they were;
  - in the expanded flow's toolbar.
- **The map is drawn at the zoom**, so its lines and text stay sharp. **The flow is laid out at least 1,100 pixels
  wide**, wide enough for its four columns, and scaled. On a phone the flow stacks its columns as before, without
  zoom, because it reads better unscaled.
- **Smaller tiles.** The map and the flow tiles come in **full, medium, wide, large, and full tall**. A newly added
  one is full, one row high. This supersedes their row in the size table of ADR 0046.
- **The zoom is not kept.** Each view opens fitted.
- **A compact map by system.** A block with a line on the map keeps its column. A block without one takes the free
  place in its band's earliest row nearest its own column, instead of stacking under the others. Such blocks include
  the hosts, whose runs-on lines are drawn by environment only. The spacing and the way pins are read stay as they
  were, so no pinned block moves.

## Alternatives considered

- **Scale the whole tile with CSS `zoom`.** Rejected: the expanded map's edit mode works in map units from the
  drawing's box, and a drawing at its own zoom keeps text sharp at every step.
- **Buttons over the drawing's corner.** Rejected: in the expanded flow they covered the legend, and in a tile they
  could cover a block.
- **Tighter map spacing.** Rejected: saved pinned places are stored in map units, so moving the rows would move every
  pinned block. Filling the free places of a band makes the map as compact without that.
- **Keep the zoom per person.** Not needed yet: a fitted view is the right start each time.

## Consequences

- A small environment gets small tiles. A large one is fitted and can be zoomed in.
- Any future drawing (a trace's map, a plan) can use the same canvas.
- By system, a host may sit under a column it does not belong to. Its card says what it is, and it has no line there
  to read wrongly.
