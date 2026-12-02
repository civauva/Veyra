# 0055. A block the same as another

Date: 2026-12-02
Status: Accepted; adds to [0043](0043-topology.md) and [0052](0052-one-model-for-map-and-city.md)

## Context

The map draws blocks from what telemetry names (ADR 0043). One thing can arrive under two names, and the map then draws
it twice:

- **A database reached through another address.** An application's database spans carry `server.address` from its
  connection string. On the first production installation the string said `127.0.0.1`, so the map drew a SQL Server
  `127.0.0.1`, while the agent that reads the same server named it `ec2-52-58-46-1…`. Two blocks, one server; the
  application's line went to the one with no health, and the one with health had no line.
- **One of your services, called by host name.** A service that calls `payments.internal` over HTTP shows an HTTP host
  unless the host's first label is a service's name.
- **A service sent under two names**, before and after a rename.

Fixing the sender is best, and the guides say how. It is not always in reach: the connection string may be someone
else's, or the address may be right for the application and wrong for the map. The owner asked for a way to say on the
map that one block is the same as another (2 December 2026).

## Decision

### A block can be the same as another

- **What it holds.** A block's setting in the catalog (ADR 0046) gains `sameAs`: the map ID of the block it really is,
  `kind:environment:name`. It is saved with the rest of the catalog, by Admins, in the map's edit mode or on Settings →
  Topology, and recorded in the audit trail as every save is.
- **Which pairs.** A database as a database; an HTTP host as a service or another HTTP host; a service as a service.
  Other pairs are refused: an agent, a host, or a check is never another block. A block that is the same as another
  cannot be the target of one (no chains), nor the same as itself.
- **What it does.** When the map is built, every call to or from the block counts for the other, so the line runs to
  the block that has the health. Its declared dependencies move with it. It is drawn no more, in the map or in the city,
  which read one model (ADR 0052). Its own pages, figures, and alerts stay where they were: only the map joins them.
- **What it does not do.** It does not rename telemetry, change what is stored, or merge two blocks' histories. Undoing
  it draws the block again, with everything it had.
- **Where it shows.** The edit panel of a block offers **Same as**, with the blocks on the map of a kind that fits. The
  block it joined lists, in its edit panel, the names it stands for, each with **Draw it again**, and its reading panel
  says "Also reached as …". Settings → Topology shows in its Blocks table what each block is the same as, with **Draw it
  again**. In edit mode the map shows a new join at once, as it shows a hidden block; undoing a saved one shows after
  Save.
- **A target not seen.** A block may be named that has not sent anything in the window; it is drawn then, as a declared
  block is, so the line has somewhere to go.

### Teams

A team that does not see the target does not see the join: the block stays as it was for them (ADR 0047).

## Alternatives considered

- **Rewrite `server.address` in the Collector or on ingest.** Fixes the data for every screen, but only where Veyra
  runs the sender's Collector, which an instrumented application does not; and a rewrite of stored telemetry hides what
  the application really did.
- **Match database blocks by IP address.** Veyra does not know the address behind a server's name, and `127.0.0.1` is
  every machine's own.
- **Hide the second block.** Possible today, but the line goes with it, and the map then says the service uses no
  database.

## Consequences

- The map and the city show one block per thing, with the line where the health is.
- A wrong join is easy to make and easy to undo; it changes no data.
- The catalog's rules check the pairs, so a join the screen did not offer is refused on the server too.
