# 0052. One model for the map and the city

Date: 2026-12-01
Status: Accepted; adds to [0043](0043-topology.md), [0007](0007-home-dashboards-blocks-and-groups.md), and
[0021](0021-looks.md); amends [0048](0048-map-and-flow-zoom.md) on phones; its grid of
districts and its pins to lots superseded by [0073](0073-one-arrangement-for-map-and-city.md)

## Context

ADR 0021 plans three looks. Console and Forecast exist. The third, **City**, draws the estate as a city: every
system is a building and buildings stand in districts (ADR 0007). The owner approved its mockups on VEY-151.

The dependency map (ADR 0043) already answers who depends on whom:

- nodes, edges, and their health
- frames for hosts and systems
- the blast radius
- a catalog people edit by hand

The city tells the same story in other pictures. Districts are groups, streets are calls, fire is a warning.

The owner set one rule for both: **the map and the city group and connect things the same way, and a feature of one
is supported in the other**, even though they are different stories. Two models would drift. A system made on the
map would be missing from the city, or a path drawn in the city would have no place on the map.

The owner also decided:

- The city can be edited in place, over the same catalog as the map.
- Both pictures serve the Simple view, trimmed. Until now the map was Advanced only.

## Decision

### One model, two drawings

- `TopologyLayout` builds the one model: blocks, dependencies, groups, health, focus, and the catalog joined in. The
  map draws it as columns and frames. The city draws it as districts and lots. Neither keeps data or rules of its
  own.
- `GET /api/v1/topology` answers the model. `GET /api/v1/city` answers the same model, built by the same code with the
  same parameters, plus the city's layout. A look never computes a figure (ADR 0021): the city's streets, lots, and
  heights come from the server, as the map's columns do.

### What each picture supports

| Feature | Map | City |
| --- | --- | --- |
| Group by system, host, or environment | Frames around cards | Districts of lots |
| Order inside a group: entry, services, then data and outside | Columns, left to right | Lots, front to back |
| A block's kind | The card's icon and word | The building's shape |
| Health from open alerts | The card's colour | Fire for a warning, glow for a caution |
| A host's own alerts | On its frame's heading | On its district, by host; elsewhere on a building with its name, when declared |
| Calls between blocks, with rate, errors, p95, and health | Edges between cards | Streets between districts; inside a district, alleys between lots |
| Outside blocks, uptime checks, and declared blocks | Cards in the data column | Beyond the city limits, masts, and dashed outlines |
| Veyra's agents reading a database (Advanced) | Dashed edges | Kiosks beside the database |
| Focus: blast radius and suspects | Lit cards | Lit buildings and streets |
| The path of an alert, from the users to its cause | **New:** a red path | A red line along the streets |
| Health per group: warnings, cautions, calm | **New:** on the frame's heading | On the district, and in the districts list |
| A block's open-alert number, as in Needs you | **New:** a numbered badge | A numbered badge |
| Hidden blocks, and the Hidden tray (Advanced) | As now | The same tray |
| Edit: connect, group into systems, mark critical, hide, pin | Edit mode, as now | **New:** edit mode, the same draft and Save |
| Values under the pointer and the keyboard | As now | As now |
| Zoom canvas (ADR 0048) | As now | The same canvas |

A feature added later to either picture is added to this table and built for both, in the same work item.

### The shared model gains

- **The path of an alert:** `?path=<node>` answers `path`, a list of nodes:
  - the shortest chain of calls and declared dependencies from an entry block (one nobody calls) to the node;
  - then, from the node onward, its failing dependencies, as long as one is failing.

  Both pictures draw it in red. Needs you asks for it for the alert a person selects.
- **Health per group:** every group carries the number of its blocks with a warning, with a caution, and calm.
- **A host's own state:** a host group carries the worst open alert on the host itself (ADR 0012). Hosts are frames
  on the map and districts in the city, not blocks, so their alerts had no place before.
- **Environment groups:** the server answers a group per environment, as it does for hosts and systems. Every grouping
  then comes from the server.

### The City read

`GET /api/v1/city` takes `from`, `to`, `environment`, `focus`, and `path` as the map does, plus these:

- **`group`:** `system` (the default), `host`, or `environment`. One choice per person serves both pictures and is
  kept in the browser, as the view is.
- **`view`:** `simple` or `advanced`; see Simple below.

It answers the model, plus:

- **Districts:** one for each group of the grouping, in the groups' order. A last district, **No system** or **No
  host**, takes the blocks outside every group, and outside blocks stand beyond the city limits. Each district has:
  - a plot on a grid of tiles, two districts to a row;
  - the street in front of its row;
  - the counts of the shared model.

  A plot is three lots wide and grows a row of lots at a time, so a lot keeps its place in its district.
- **Buildings:** one per block. Each has:
  - its district and lot;
  - floors from 2 to 8, from the block's calls per second on a log scale;
  - the share of lit windows, from the same calls against the busiest block;
  - whether it is a **ghost**: a block seen in the last 7 days but not in the window.
- **Streets:** one per pair of districts with calls between them. Each has:
  - the calls per second added up and the error ratio of the sum;
  - the worst health of its calls;
  - its route along the grid of streets, in tiles.

  Calls inside a district are alleys and keep their own route.
- **The users' entry**, the city limits, and the route of the path, in tiles.

### Stable lots

- A city must not move when a block appears. `query.city_lot` keeps each block's lot per grouping and environment
  scope: its district, lot number, name, kind, and when it was last seen.
- The read gives a new block the first free lot in its district. A block that moved to another group gets a lot in its
  new district. Lots are given under a transaction-level advisory lock on the grouping and scope, so two reads never
  give one lot twice.
- A block not seen in the window stays as a ghost on its lot for 7 days, then the lot is freed. Ghosts are history, so
  they show in the Advanced view only, and only to people who see their block.
- **Pins:** a building pinned in the city's edit mode keeps its lot and is never freed. The pin is saved with the
  catalog's Save (ADR 0046), in the same draft as the map's.

### Simple

- `topology` and `city` no longer require the Advanced view. A person kept to Simple (ADR 0047), or anyone asking with
  `view=simple`, gets the model trimmed **on the server**:
  - no agents and none of their `reads` edges;
  - no declared blocks or declared dependencies;
  - no Hidden tray;
  - `mayEdit` false;
  - in the city, no street rates.
- The Simple Overview stays Veyra's own board without the map (VEY-147). The data flow stays Advanced.

### Phones

- On a phone, a fitted city or map is too small to read. Both open at 100 %, centred on the building or card of the
  first alert, and pan from there. Everywhere else they still open fitted (ADR 0048).

## Alternatives considered

- **A city model of its own, from the blocks of the home (ADR 0007).** Rejected. It would group and connect things
  apart from the map, which is the drift the owner ruled out.
- **Districts and streets worked out in the browser from the topology read.** Rejected: a look never computes figures
  (ADR 0021), and the sums of a street must be the same for everyone.
- **Lots from a stable sort, without storing them.** Simpler, but a new block in the middle of the order would move
  every block after it. The design of ADR 0007 asks for a city that never moves.
- **Editing the city only from the map.** Less work, but the owner wants the city editable where people look at it.

## Consequences

- Every new feature of the map or the city costs the other one too. The table above is the checklist.
- The topology read is open to Simple, trimmed on the server, so a Simple person sees the same story.
- `query.city_lot` is written by a read, inside an advisory lock. Its rows are few, one per block per grouping, and
  rows unseen for 7 days are removed by the same read.
- Folding large groups into a campus (ADR 0007, about 200 buildings) is planned for both pictures. It is not built
  yet, because no estate yet comes near the limit and the model has no container blocks to fold.
