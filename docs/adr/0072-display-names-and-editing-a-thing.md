# 0072. Display names, and editing a thing from its page

Date: 2026-12-08
Status: Accepted

## Context

A thing's name in Veyra is its identity. A service, a host, and a container are named by their own telemetry. A
database server is named on Settings → Databases, and that name becomes `server.address` in the telemetry Veyra's
agent sends for it (ADR 0018, ADR 0020). Everything is filed under the name: metric series, alerts and their history,
findings, the activity store, job runs, the map's settings (ADR 0043), pins, follows, and ignores (ADR 0031).

People still need to call things what they are: `sql-prod-01` is "Orders database", `ip-10-0-4-21` is
"Payments host". Changing a database server's "Name in Veyra" today splits it: new telemetry arrives under the new
name while its history stays under the old one, with no warning.

Admins also need to reach a thing's definition from its page. Today a database page links to Settings → Databases and
a host page to Settings → Agents, as sections only: the person has to find the item again and open its editor.

## Decision

### Display names

- Every service, host, database server, and container may have a **display name**, set by an Admin. It is a
  label, not an identity: the thing keeps its name in telemetry and every store, and nothing is renamed or moved.
- Display names live in their own table in the Query schema, `query.display_name`, one row per thing, keyed by
  `kind:name` with no environment: a service named alike in two environments is one service to people. An uptime check
  has a name of its own, edited on its page, and needs none.
- `GET /api/v1/display-names` returns every display name the person may see: the server keeps a name only when the
  person's scope sees its thing in some environment (ADR 0047). `PUT /api/v1/display-names` with the kind, the name,
  and the display name sets one, and a blank display name clears it. Only Admins may, and the audit trail records
  who changed what. The name goes in the body, not the path, because names hold spaces and slashes.
- Where a thing is named, the display name comes first and the name in telemetry follows, smaller: a page's header,
  the inventory lists, the map and the city, and the sidebar's pins. Clearing the display name returns to the name.
- On Settings → Databases, "Name in Veyra" is set when a server is added and read-only after; its display name is
  edited instead. A server can no longer be split by mistake.

### Editing a thing from its page

- An Admin sees **Edit** in a thing's header (and the key E), and a pencil beside its name that gives it a display
  name in place. Edit opens a sheet over the page, so the page stays in view, with a tab for each definition the
  sheet edits itself:
  - every thing: **Name**, its display name, with its name in telemetry shown as fixed;
  - a database server added on Settings: **Connection**, Settings → Databases' own editor.
- The sheet reuses each definition's own editor and its own endpoint; rules stay on the server. The open sheet and
  tab are in the address (`?edit=connection`), so Back closes it and a link can open it.
- The definitions kept elsewhere on Settings are linked from the sheet's Name tab: a database server's monitoring,
  a host's agent, a service's code source (ADR 0034) and browser app (ADR 0038), and every block's place on the map
  (ADR 0055). Each can become a tab of its own later, reusing its editor the same way.
- An uptime check keeps its own Change on its page.

## Alternatives considered

- **A true rename**, rewriting the name in every store and the agent's configuration. It would touch every module's
  tables, including daily-partitioned metric points, and could not rename what telemetry names (services, hosts). A
  label gives people their names at once without moving data.
- **Display names in the topology catalog.** The catalog is saved whole, with a version, by the map's editor
  (ADR 0043); a name changed from a sheet would race the map's saves. Its own table keeps one row per thing.
- **Editing on Settings only**, with deep links. People would leave the page and come back; a sheet keeps the context.

## Consequences

- People see their own names; telemetry, rules, and history are untouched, and a display name is undone by clearing
  it.
- Alert titles, notifications, and search keep the name in telemetry for now; they will show display names in a later
  change, through an interface in Core, so Alerting need not read Query's table.
- Every place that names a thing uses one shared component for the display name and the name under it.
