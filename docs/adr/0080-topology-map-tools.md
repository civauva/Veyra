# 0080. Topology map tools: select, resize, detect, group, arrange

Date: 2026-12-11
Status: Accepted; extends [0078](0078-topology-maps-apart-from-the-dependency-map.md)

## Context

ADR 0078 made topology maps something people draw and keep, grown from the dependency map. Editing one had only the
basics: add a block, a zone, or a line, drag one thing at a time, resize a zone from one corner, and review the
dependencies seen one by one in a side list. Every block had the same size. Laying out a map of thirty blocks, or
keeping it in step with what telemetry sees, was slow handwork. People asked why Veyra could not find the
dependencies, group the blocks, and lay them out itself, and for selection and resizing.

## Decision

### The map keeps a size and a pin per block

- A block has an optional **width** and **height** in map units; none means the standard card (170 × 90). The server
  refuses sizes below 120 × 60 or above 600 × 400.
- A block can be **pinned**: Arrange and Group never move a pinned block.
- Both are part of the saved map (`TopologyMapBlock`). Maps saved before read as standard, unpinned blocks, so no
  migration is needed.

### Editing tools (Part 1)

- **Selection**: a click selects one item; Shift- or Ctrl-click adds and removes; a box dragged on empty space selects
  the blocks and zones it touches; Ctrl+A selects every block. One item selected keeps its place in the address
  (`?block=`, `?zone=`, `?line=`); a selection of many is a look of the editing session and is not.
- What is selected moves together, by dragging or with the arrow keys (Shift for bigger steps). Moving a zone moves
  what it holds.
- A selected block or zone has **eight handles**; Shift keeps its shape. A zone can **fit its contents**.
- **Snap**: places snap to an 8-unit grid, and to the edges and centres of other blocks within 6 units, drawing a guide
  where they line up. Alt while dragging turns it off.
- A floating bar over a selection of two or more offers **Align**, **Distribute**, **Same size**, **Put in a zone**,
  **Arrange**, and **Delete**. A right-click menu offers the same for what is under the pointer, with Copy, Paste,
  Duplicate, and Pin.
- **Find a block** (Ctrl+F) selects a block by name and brings it into view; a **minimap** shows the whole map and
  where the view is; **?** shows the shortcuts.

### Detect, Group, and Arrange (Part 2)

- **Detect** reads only what the map's read already answers; it adds nothing to the map until a click.
  - Dependencies seen between two blocks on the map are drawn on the canvas as dashed lines; a click keeps one, and
    **Add all** keeps every one. Suggestions now also include **callers** of a linked block that are not on the map, so
    a block's neighbours both ways can be brought in.
  - **Blocks to link**: for each block that is drawn only, the server names a block of the dependency map the person
    sees with the same name, not linked on the map yet. **Link all** links them.
  - **Neighbours of the selection** adds what the selected blocks call or are called by.
  - **Check the map** lists lines between linked blocks not seen in the range, linked blocks gone quiet, blocks that
    cover one another, and blocks that could be linked; **Show them** selects them.
- **Group** puts blocks into zones by a rule: **System** (the dependency map's systems), **Tier** (entry, services,
  data, outside, from kinds and from what calls what), **Call clusters** (blocks joined by lines, weakly connected),
  **Host**, or **Environment**. The read answers each linked block's system, host, and environment for this.
- **Arrange** lays blocks out: **Flow** (layers from the lines, callers left of what they call, ordered by the
  barycentre of their neighbours to cut crossings, inside each zone, zones side by side), **Grid**, or **Tidy** (keep
  places, snap them, push overlapping blocks apart, fit zones).
- Group and Arrange work on the whole map or the selection, show a **preview** with Before and After, and change the
  draft only on **Apply**, as one Undo step. Pinned blocks never move.
- All of it runs in the browser on the draft, from the map and its read; nothing is stored until Save.

## Consequences

- The saved map's block has three more optional fields; older clients ignore them, and the City draws blocks at their
  size.
- The read of a map answers more: callers as suggestions, link matches, and each linked block's system, host, and
  environment. It stays one read of the dependency map, as before.
- Layout is heuristic. Flow keeps the map readable, not optimal; people can always move blocks and pin them.
- The canvas handles more gestures; touch keeps tap to select and drag to move, without a box selection, and a phone
  still shows the map as a list.
