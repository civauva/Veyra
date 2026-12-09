# 0075. The expanded map fills the window

Date: 2026-12-09
Status: Accepted; supersedes, for the expanded dependency map, the box's height in
[0048](0048-map-and-flow-zoom.md)

## Context

ADR 0048 made the zoom canvas no taller than the fitted drawing, up to the screen's height when the map is expanded.
A map wider than it is tall is fitted by its width, so its box ended well above the bottom of the screen: on a
2560-pixel screen, 481 pixels of the window stayed empty under it. The owner asked that the expanded map fill the
whole screen (VEY-226).

## Decision

- **Expanded, the map's frame fills the window** under its header, down to the page's margin, and at least 480
  pixels. The zoom canvas takes all of that height, and the drawing is fitted to it and centred, never above 100%,
  as ADR 0048 keeps.
- **The side panel scrolls inside the same height** on a large screen; below 1,200 pixels it follows under the map,
  which still fills the window, and the page scrolls to it.
- **While the map is edited, its zoom holds still.** A group that grows under a drag would otherwise refit the whole
  drawing and move every card under the pointer. Leaving edit mode fits it again, if it was fitted.
- The Overview tiles and the data flow keep ADR 0048's rule: no taller than the fitted drawing.

## Alternatives considered

- **Enlarge the drawing past 100% to fill the frame.** Rejected: ADR 0048 keeps a small map at its own size, as
  blown-up cards and text read worse than space around them.
- **Fill only on large screens.** Rejected: on a phone the map's frame then ended mid-screen above its side panel,
  which is the same empty space in a smaller window.

## Consequences

- The zoom canvas has a `fill` option: the box takes the height its holder gives it, instead of the fitted drawing's.
- A wide map has room above and below it in the frame; panning and zooming in use that room.
