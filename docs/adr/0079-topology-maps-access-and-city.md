# 0079. Topology maps: their own access, the City, and an observed dependency map

Date: 2026-12-11
Status: Accepted; supersedes parts of [0078](0078-topology-maps-apart-from-the-dependency-map.md),
[0052](0052-one-model-for-map-and-city.md), [0073](0073-one-arrangement-for-map-and-city.md), and
[0074](0074-map-layout-modes.md)

## Context

ADR 0078 split topology maps from the dependency map and delivered the maps first, leaving three things for a second
part: an access area of their own, the City drawing a topology map, and taking the editing tools off the dependency
map. It also said the dependency map's systems would come from `service.namespace` and the maps' system zones. In
practice systems are set by Admins today, teams are scoped by them (ADR 0047), and nothing sends
`service.namespace` reliably. Removing them would empty every team's scope.

## Decision

### Access

- **Topology maps** is an access area of its own (`topology-maps`), with None, View, and Edit. It covers the maps'
  pages, their reads and saves, the Topology tile, and arranging the City.
- The **Topology** area is named **Dependency map** on screen and stays View at most for teams, as before.
- The migration gives View on Topology maps to every team that could see the dependency map. Edit is granted by an
  Admin. A Viewer's role caps it at View.

### The dependency map is observed only

- It has no edit mode, no layout modes, and no dragging, sizing, or connecting. It is always laid out from telemetry
  ("open" in ADR 0074) and says so.
- Its read ignores what was drawn by hand: declared lines and blocks, criticality, places, and sizes. They stay stored
  in the catalog untouched, since the first topology map was made from them.
- What stays, set by Admins on Settings → Topology: **systems** for Group by system and for teams' scope, **hidden**
  blocks, and **same as** (ADR 0055). Hide and Show stay on the map's side panel and Hidden tray for Admins. Display
  names (ADR 0072) stay.

### The City draws a topology map

- The city draws the topology map the person chose above it, kept in the browser, the first otherwise: a zone is a
  district and a block a building at the map's place, in tiles of the same size as before.
- A linked block takes its block's calls, alerts, and drawer. A block only drawn stands as glass. Lines between zones
  are streets. The way of an alert follows the map's lines from the block nothing calls.
- People with Edit on Topology maps move buildings and districts and resize districts in the Advanced view, on larger
  screens; Save writes the topology map with its version check. Everything else is edited on the map's page.
- With no map, the city says how to make one. The parity of ADR 0052 and the shared arrangement of ADR 0073 now hold
  between a topology map and its city, not the dependency map.

## Consequences

- A team can draw and arrange topology maps without any right over what Veyra observes.
- The dependency map is plainly what telemetry saw; people who used to edit it use **+ Add to topology**.
- Group by system and team scopes keep working with no data changed.
- The catalog keeps fields the dependency map no longer reads. They can be dropped once no map needs migrating.
