# 0043. Topology

Date: 2026-11-30
Status: Accepted; its Topology tab and editing by Editors superseded by [0046](0046-overview-tiles.md); its model shared
with the city and opened to the Simple view by [0052](0052-one-model-for-map-and-city.md); its columns across groups superseded by
[0073](0073-one-arrangement-for-map-and-city.md)

## Context

Blocks are not islands. A service calls other services, databases, queues, and outside hosts; it runs on a host;
an agent reads a database server. When something fails, the first questions are who depends on it and what it
depends on. ADR 0007 planned block links "from traces once traces exist, or from configuration", and ADR 0026 groups
alerts by related blocks, but only by "runs on a host". Nothing showed how the system hangs together, and the owner
asked for a map: who depends on whom, how work is orchestrated, how data flows, and a way to manage it by hand
(VEY-125, mockups approved on the work item).

Traces have the calls: a client span names its target in standard attributes. Reading them across every service
for a map on each Overview refresh would break the trace budgets (ADR 0014), as a window-wide join of client spans
to the server spans of other services is unbounded.

## Decision

### Calls counted when spans are stored

- **`storage.call_minute`**, daily partitions, one row per minute, environment, caller service, target kind, and
  target, with calls, errors, total duration, and 14 latency buckets for the 95th percentile. The span writer adds a
  batch's rows in the transaction that stores it, as it adds the ingest counts (ADR 0023), so the counts are exact.
- **Which spans:** client and producer spans. The target is `peer.service` (a service), else the database
  (`db.system.name` or `db.system`, then `server.address`, `db.namespace`), else the messaging destination, else
  `server.address` or the URL's host (an HTTP host). A span with none of these is not a call.
- **Incoming requests** of each service are counted the same way from its server and consumer spans, with the target
  kind `inbound`, so each node has its own rate, errors, and p95 without reading spans.
- **Kept 7 days**, as traces are (ADR 0014).

### The map, read in one call

- `GET /api/v1/topology` answers nodes, edges, and host groups of a window and environment. Nodes are services,
  databases (those the metrics know show even when no trace names them), and outside blocks: HTTP hosts and queues.
  Edges are calls, from the counts. Where a block runs is drawn as a frame around the blocks of one host, from the
  metric series' `host.name`, as the related blocks of ADR 0026. Each Veyra agent that reads a database server sits
  beside it with a dashed `reads` edge (source `agents`), from the agents' own reports.
- **Matching targets:** a target whose name, or the first label of its host name, is a known service becomes a
  service-to-service edge; a database target whose name or host matches a database server block becomes an edge to
  it; anything else is an outside block.
- **Columns:** entry (nodes nobody calls), services (by their longest path from an entry), and data and outside. The
  layout is computed on the server, so every person sees the same map; positions pinned by hand override it (part 2).
- **Health:** each node carries its open alerts (warning or caution) and its figures; an edge is failing at 5 %
  errors and degraded at 1 %.
- **Focus:** `?focus=<node>` answers the node's two hops each way, its **blast radius** (the callers that would break
  if it fails, followed upstream), and its **suspects** (what it calls, which may be the cause).
- Edges not seen in the window are left out; the map is of the window, as every screen is (ADR 0022).

### Where it shows

- A **Topology** tab on the Console Overview, in the Advanced view; the Simple view keeps one line: blocks, degraded
  paths, and healthy blocks. The Forecast home fits one screen without scrolling, so it has no tab; its people reach
  a block's dependencies on the block's screen.
- The map's services column is split by call depth in the browser, from the server's columns and rows, so a chain of
  services reads left to right.
- A **Dependencies** tab on a block's own screen, from the same read with a focus.
- The data flow into Veyra is part 3 of VEY-125.

### Managing it by hand

- What telemetry cannot see is kept in a **catalog** the Query module owns (`query.topology_system`,
  `query.topology_node`, `query.topology_edge`): **systems** (blocks grouped by hand, drawn as frames like hosts),
  each block's **criticality**, **pinned** position, and whether it is **hidden**, and **declared edges** (`calls`,
  `reads`, `writes`, `runs-on`, `feeds`) with a criticality and a note. A declared edge may name a block nobody
  has seen, such as `external::adyen.com`; the map shows it as a declared block.
- **Edit mode** on the map, for Editors and Admins, changes a draft in the browser (connect, group, pin, hide, mark
  critical, undo and redo) and **Save** replaces the whole catalog in one transaction (`PUT
  /api/v1/topology/catalog`), so nobody ever reads half a map. The server checks it first: names, limits (200
  systems, 2,000 blocks, 2,000 edges), IDs, and no edge from a block to itself.
- The map read joins the catalog in: declared edges count in the blast radius and suspects as calls do; agents'
  reads do not, since an agent neither breaks when a database fails nor causes it. Hidden blocks leave the map and
  are listed for the **Hidden** tray, so they can be brought back.
- Whole-catalog saves were chosen over one call per change: edit mode already keeps a draft for undo, a map is small,
  and one save gives one point in time for everyone.

## Alternatives considered

- **Read spans when the map is asked for.** Exact for the window, but unbounded work on every refresh; the counts
  answer in milliseconds.
- **Service-to-service edges from parent spans across services.** Exact even without `peer.service`, but it needs
  the callee's server span joined to the caller's client span, which arrives in other batches from other senders.
  Matching the target's name catches the usual case; a declared edge (part 2) covers the rest.
- **A layout library (elkjs, dagre).** Better for arbitrary graphs, but a dependency, and the map's columns follow
  from what blocks are, so a layered layout on the server is enough.

## Consequences

- The map costs one small table and an upsert per span batch.
- A service that calls another by an address unlike its name shows the callee as an outside host until someone
  declares the edge.
- Without traces, the map still shows hosts and what runs on them, from metrics.
