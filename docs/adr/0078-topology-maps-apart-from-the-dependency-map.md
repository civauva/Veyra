# 0078. Topology maps apart from the dependency map

Date: 2026-12-10
Status: Accepted; supersedes parts of [0043](0043-topology.md), [0052](0052-one-model-for-map-and-city.md),
[0073](0073-one-arrangement-for-map-and-city.md), and [0074](0074-map-layout-modes.md)

## Context

The dependency map (ADR 0043) is drawn from telemetry: who calls whom, where it runs, which agent reads which database.
Over time Admins were given ways to shape it: systems and groups, criticality, hidden blocks, dependencies declared by
hand (ADR 0046), places for groups and blocks shared with the city (ADR 0073), and layout modes that hold it still
(ADR 0074).

The result is one picture that is neither. As an observed map it is no longer plainly true: a fixed layout hides new
blocks, and declared lines sit beside seen ones. As a designed map it cannot hold what telemetry never sees, such as a
firewall, a load balancer, or a vendor, and it moves whenever the estate moves. People need both: what the systems
actually do, and the architecture as it is meant to be, which grows from what was seen and is then kept by hand
(VEY-228).

## Decision

### Two kinds of map

- **The dependency map** is observed only. It is built from telemetry as ADR 0043 says, laid out automatically in
  columns and frames by host, environment, or system, and nobody edits its structure. It keeps everything that reads
  it: the flow panel (ADR 0069), blast radius and suspects, the alert path, search, and Simple and Advanced. It has its
  own page, `/dependencies`, and its tile on the Overview.
- **A topology map** is designed and kept by people. There may be several, each with a name, such as "Production
  platform" or "Payments", and each has its own page, `/topology/:map`. A map holds:
  - **zones**: boxes with a name and a kind (environment, network zone, system, or plain), which may nest;
  - **blocks**: a name, a kind and its icon, and an optional **link** to one real block: a service, host, database
    server, outside block, or uptime check;
  - **lines** between blocks: a kind (calls, reads, sends, depends), a criticality, and a note.

### Growing from the dependency map

- On the dependency map, select everything, a group, or any blocks and lines, then **Add to topology**. A side sheet
  asks for the map, new or existing, and the zone they go in, shows what will be added, and adds it in one change.
- Added blocks are linked to the blocks they came from. Lines come with them where both ends are added. Their places
  are taken from the dependency map's layout and can be moved.
- A block already on that map is not added twice: it is matched by its link.

### Live, but never changed by telemetry

- A linked block shows its block's health from open alerts, its figures, and opens its page. A line between two
  linked blocks shows the calls seen between them; one with none seen says so. An unlinked block or line is drawn
  only, with a dashed outline.
- A topology map changes only when someone edits it. Veyra **suggests**:
  - dependencies seen between linked blocks, or from a linked block to one not on the map, since the map last
    changed: "3 new dependencies seen since 2 Dec: Review";
  - linked blocks quiet for 7 days, marked on the map.
  A suggestion is added, or dismissed for that map; nothing is added by itself.

### Who edits

- Topology maps use the Topology area of Teams and access (ADR 0047): View for reading, Edit for changing. Splitting
  them into an area of their own, so a team may edit the maps but not the dependency map, comes with moving the
  catalog's editing over (part 2).
  Editing works on a draft with Undo, Redo, and Save, with the version check of ADR 0046 and an audit record per save
  (ADR 0041).
- A team's scope limits what a person sees on a map: a linked block outside it is drawn without its figures or name,
  as "a block you cannot see".

### What moves from the dependency map

- **Moves to topology maps:** systems as groups, criticality, declared dependencies and blocks, places of groups and
  blocks (ADR 0073), and layout modes (ADR 0074). A topology map is always "fixed": it draws what it holds.
- **Stays on the dependency map:** grouping by host, environment, or system (systems now come from
  `service.namespace` and the topology maps' system zones), hidden blocks, display names (ADR 0072), and the person's
  zoom.
- **Migration:** the catalog's systems, declared lines and blocks, criticality, and places become one topology map
  named after the instance, "Topology", so nothing anyone arranged is lost.

### The Overview and the city

- The Overview has two tiles (ADR 0046): **Dependency map** and **Topology**, which shows the map the person chose
  in the tile, the first one otherwise. Each expands in place and opens its page.
- The city (ADR 0053) draws a topology map: zones are districts and blocks are buildings, with the same places
  (ADR 0073). It shows the map the person chose. With no topology map it offers to make one from the dependency map.

## Consequences

- The dependency map is plainly true again, and a topology map can show the architecture people mean, including what
  telemetry never sees.
- Two pictures can disagree. The suggestions and the dashed outlines make the difference visible rather than hiding it.
- The catalog's editing tools move to the topology page. People used to editing the dependency map find **Add to
  topology** in its place, and the migration keeps their work.
- The city's model changes from the observed map to a topology map. The parity rule of ADR 0052 holds between a
  topology map and its city instead.
- More to build: a store for maps, zones, blocks, and lines, a read per map, the add and suggestion reads, and two
  pages. It is delivered in parts, the migration first.
