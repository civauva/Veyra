# 0073. One arrangement for the map and the city

Date: 2026-12-09
Status: Accepted; supersedes the map's columns across groups in [0043](0043-topology.md) and the city's grid of
districts and its pins to lots in [0052](0052-one-model-for-map-and-city.md)

## Context

ADR 0052 gave the map and the city one model: the same groups, connections, and features. They still did not stand
alike:

- **The map** laid its blocks out in columns across the whole map. A system was a band across every column. A host
  or an environment was a frame per column, so one host could be several frames.
- **The city** laid its districts out on a fixed grid, two to a row, with lots handed out by the server.

The owner found three problems (VEY-224):

- The city and the map were not related: a group stood in one place on the map and somewhere else in the city.
- Nothing in the city could be moved or resized.
- On the map, groups could not be resized, and only a system could be renamed.

The owner asked for everything to be movable in both pictures, and for groups to be movable and resizable. The owner
chose **one shared arrangement**, so that moving something in one picture moves it in the other.

## Decision

### One arrangement per grouping

- Each grouping (system, host, environment) has one arrangement:
  - **every group has a box:** a place and a size;
  - **every block has a place inside its group's box.**

  The blocks in no group form a group of their own (**No system**, **No host**, **No environment**), and blocks
  outside the estate form **outside**.
- The map draws the boxes as frames and the places as cards. The city draws the same boxes as districts and the same
  places as buildings: a column of cards is three tiles across, and a row of cards about three tiles deep.
- The arrangement is worked out in the browser, in `topology/arrangement.ts`, from the model and the places. Both
  pictures call it, so they cannot drift. It is a drawing, not a figure (ADR 0021). The server still answers every
  figure: heights, lit windows, ghosts, and the calls each street carries.

### What is kept

- The catalog (ADR 0043, ADR 0046) gains **group places** and **block places**, per grouping. They are saved whole
  with Save, in the same draft, with Undo and Redo, and the same version check.
  - A group place has a box in map units, and an environment's label.
  - A block place is measured from its group's corner, so a group carries its blocks when it moves. It names the
    group it was placed in, and counts only while the block is still in that group.
- `GET /api/v1/topology` and `GET /api/v1/city` answer the places of the groups and blocks the person sees.
- The audit record of a save says "rearranged the map and the city" when places changed.

### What nobody placed

- A group nobody placed stands in rows below the placed ones, in the model's order.
- Inside a group, a block nobody placed stands in its column, as the map's columns did: entry, the services by
  depth, then data and outside. It never stands on a card someone placed.
- **The first edit of a grouping places every group and block where it stands.** So moving one thing never moves the
  rest, and a new block later only takes a free place. This keeps ADR 0052's promise that a city does not move when a
  block appears.

### Editing, in both pictures

- **Move a block:** drag it, or use the arrow keys. It stays inside its group, under the heading, and the group grows
  to hold it.
- **Move a group:** drag its name (the map's heading, the city's name on the ground), or use the arrow keys on it.
- **Resize a group:** drag its corner (the map's bottom-right handle, the city's front diamond), or use Alt with the
  arrow keys. A group is never smaller than its blocks.
- **Rename a group** from its panel, or double-click its name:
  - a system: its name in the catalog;
  - a host: its display name (ADR 0072), saved at once;
  - an environment: a label for both pictures only, as telemetry and filters keep the environment's name.
- **Put back** returns blocks to their columns. **Arrange** lays one grouping out again inside each group. Automatic
  forgets every place.
- Pins on the map (VEY-169) and pins to a lot in the city (ADR 0052) give way to places. Old pins are no longer read.
  The city's lots stay on the server for its ghosts.

### Streets

- Each district has a road round it.
- A street runs between two districts' fronts, an alley between two buildings' fronts, and the path from the users
  through its buildings.
- The city limits are drawn only when the outside lies beyond every other district.

## Alternatives considered

- **Separate arrangements with the same groups.** Each picture would be easier to tune. Rejected by the owner: the
  pictures would drift apart, which is the problem this solves.
- **The arrangement worked out on the server.** It would follow ADR 0021 to the letter. Rejected because editing
  needs the arrangement at once, in the draft, before anything is saved. A server answer would lag every drag.
- **Keep the map's columns across groups and draw only the city from boxes.** Rejected: a host split into several
  frames cannot be moved or resized as one.

## Consequences

- The map changes look: groups are boxes in rows instead of bands and columns. Until someone arranges them, the
  columns live inside each group.
- Places are per grouping, so arranging by system leaves the host and environment arrangements as they were.
- A block moved to another group loses its place there and takes a free place in the new group.
- Editing the city now has the map's tools: Put back and Arrange too.
