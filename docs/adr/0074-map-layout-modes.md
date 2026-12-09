# 0074. Map layout modes, quiet blocks, and what changed

Date: 2026-12-09
Status: Accepted; amends the map of the window in [0043](0043-topology.md) and builds on
[0073](0073-one-arrangement-for-map-and-city.md)

## Context

The map is drawn from what arrives (ADR 0043). A block no call reached in the window left the map, and a new one
appeared wherever the arrangement put it, so the owner saw the map change by itself and expected a fixed drawing
(VEY-225). ADR 0073 gave the map and the city one stored arrangement, but nothing said whether telemetry may still
add to it, and a quiet block still vanished.

The owner asked for three ways to lay the map out, chosen on purpose:

1. a fixed drawing that nothing external changes;
2. the fixed drawing, with new blocks allowed in;
3. an open drawing that follows the data, designed better than before.

## Decision

### One layout mode, in the catalog

- The catalog (ADR 0043) gains a **layout**: `open` (the default), `fixed`, or `fixed-new`. It is saved with the
  catalog, by Admins, with the same version check and audit record, and is the same for everyone.
- The map's toolbar has a **Layout** menu that names the mode and what each does. Admins change it there; everyone
  else reads it.
- Choosing a fixed mode places every group and block of all three groupings where it stands (ADR 0073's first
  edit), so the drawing the Admin sees is the one kept.

### What each mode draws

| | Fixed | Fixed, new allowed | Open |
| --- | --- | --- | --- |
| A block with a place | Where it was placed | Where it was placed | Where it was placed |
| A block nobody placed | Not drawn; counted in the note, with **Review** | Takes a free place, marked **New** | Takes a free place |
| A block quiet in the window | Stays on its place, faded | Stays on its place, faded | Stays faded for 7 days, then goes |
| Health, figures, lines | Live | Live | Live |

- **Review** lists the blocks not on a fixed map; an Admin adds one, which places it where it would stand.
- A **New** block offers **Keep it here** (places it), **Move it** (edit mode), and **Hide it** (the Hidden tray).
- The city follows the same mode: the arrangement is the same function for both pictures (ADR 0073), and the mode
  is applied there.

### Quiet and new blocks, remembered on the server

- `query.topology_seen` keeps, per block, when it was first and last seen, and what it was: kind, name, environment,
  column, host, label, link. The map read writes it, at most once an hour per block unless its host or column
  changed, as the city's lots are written (ADR 0052).
- A block seen before the window's end but not in the window is answered as **quiet**, with no figures and no
  lines: for 7 days after it was last seen, and for as long as it keeps a place in a fixed mode. Never a block
  someone hid, never outside the person's scope, never in Simple or in a focused read.
- Every block carries when it was first seen. The note above the map says what changed in the last day: how many
  blocks are new and how many are quiet, with **Show on the map**, which marks them.

### The open drawing

- Lines run at right angles with rounded corners, between the columns ADR 0073 keeps inside each group, so a label
  never sits on a card.

## Alternatives considered

- **A mode per person.** Rejected: the map is shared, as places are (ADR 0073); two people would see different
  maps and talk past each other.
- **A mode per environment.** Rejected for now: the catalog and its places are not per environment, so the mode
  would apply to one half of a place and not the other.
- **Keeping quiet blocks in the city's lots.** Rejected: lots are per grouping and scope, written by the city read;
  the map needs one record per block, whatever the grouping.

## Consequences

- A fixed map may show a block with no calls for a long time; it stays until an Admin hides it or the mode changes.
- The block count in the toolbar counts drawn blocks that are not quiet.
- `topology_seen` grows by one row per block ever seen. A map read reads only the rows seen in the last 7 days,
  the blocks it drew, and the blocks with a place, by index, and writes in one order so two reads never deadlock.
- A read records its blocks as seen at the window's end, never later, so a past range does not make a block seen now.
- Veyra starts remembering blocks when it is upgraded. Blocks first seen in the day after that were there before, so
  for that day nothing is marked new; the map answers `seenSince` for this.
- Choosing a layout, keeping a new block, or adding one places what is drawn and keeps every other place as it was:
  blocks of other environments, hidden ones, and quiet ones no longer answered.
