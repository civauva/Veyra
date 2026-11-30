# 0047. Teams and access

Date: 2026-11-30
Status: Accepted

## Context

Until now every signed-in person saw all of Veyra's data. Their role (ADR 0008) only decided what they could change:
Viewers read, Editors also acknowledge and edit, Admins also manage users and settings. Many people use one Veyra,
and not everyone should see the same things or open the same screens (VEY-134; mockups approved on the work item).

The owner decided:

- A team's access is what it may see, its **scope**, and which **areas** it may open.
- **Sensitive data** is controlled per team in the same way.
- A person may belong to **several teams**; what they get is everything their teams allow together.
- A team can be **limited to the Simple view**, and the access screens have the Simple/Advanced toggle.

## Decision

### Teams

- A team has a name, a description, members, a scope, a level per area, three sensitive-data switches, and a
  Simple-only switch. It may follow a **single sign-on group**: on each sign-in through the provider, the person is
  put into the teams whose group the provider names in the groups claim, and taken out of those it no longer names.
  People added by hand stay until an Admin removes them.
- Only Admins create, change, and delete teams and their members, and only Admins make someone an Admin. Seeing or
  changing people (the Users area) never lets anyone widen their own access.
- Every change to a team, its members, or its rules is written to the audit trail (ADR 0041).

### Areas

- Fourteen areas, each None, View, or Edit: Overview, Logs, Traces, Metrics (with the Services and Hosts screens),
  Databases, Jobs, Alerts and incidents, Issues, Topology, Data flow, Integrations, Settings (with ingestion keys,
  notification channels, agents, database servers, browser apps, and code sources), Users, and Audit trail.
- Every endpoint names its area and level as a policy, `veyra.area.<area>.<view|edit>`, checked on the server. A
  request for an area the person may not open answers `403`; the menu leaves the area out.
- Integrations, Settings, Users, and the audit trail open to View at most in a team: only Admins change them, so
  nobody widens their own access. Topology and Data flow are View at most too: only Admins edit the topology catalog
  (ADR 0046), and the data flow has nothing to change.
- A person's level in an area is the highest any of their teams gives, capped by their **role**: a Viewer never gets
  more than View, an Editor at most Edit. **Admins have every area and every block**, whatever their teams.
- The auditor flag (ADR 0041) still opens the Audit trail; an area level of View does too.
- Signing in, one's own account, saved views, About, the environment list, and search are open to everyone signed
  in. Search answers only from the areas the person may open.

### Scope

- A team's scope is its environments (all, or a list) and its blocks (all, or a list of systems from the topology
  catalog, ADR 0043, and single services, hosts, containers, and databases). New blocks in a system join its teams'
  scope as they join the system.
- What is out of scope does not exist for the person: every read is filtered on the server, and a request for one
  thing outside the scope answers `404`. Shared caches (the Home snapshot, ADR 0015) are keyed by scope.
- A log record or span belongs to its service and to the host it was sent from; a metric series, job, issue, or alert
  to the block it is about. A host, database server, or container whose telemetry names no environment belongs to
  every environment (ADR 0018), so it is in scope when the team lists its block in any environment. Systems are
  resolved from the topology catalog on each request, from a copy in memory that a save of the catalog drops.
- Teams add up grant by grant: a person sees what any one team grants, that team's blocks within that team's
  environments. A team that sees an environment whole adds every block of it, but never a host, database server, or
  container that names no environment; one team's blocks never widen another team's environments.
- Figures counted for the whole installation or per environment only cannot be split by block: the metric and log
  storage figures are left out for a person limited to some environments or blocks, and the live ingest rates and the
  Overview's ingestion chart for a person limited to some blocks. The data flow answers `403` to both.

### Sensitive data

- Three switches per team: SQL statement text, log message bodies, and request details (attributes of logs and
  spans). A person sees a kind when any of their teams shows it. Hidden values are replaced on the server by
  "hidden for your teams" before the answer leaves Veyra; exports and live streams are filtered the same way.
- Hidden request details keep the attribute keys that name what sent a record and how it is built (service, host,
  environment, container, route, method, status, database system, exception type, and the like), which every screen
  shows elsewhere anyway; the record says the rest is hidden. Copies of a kind are hidden with it: a statement in a
  span's name or its `db.query.text` is SQL text, and SQL Server's job and error messages, which quote statements,
  are SQL text as well as messages. A query plan, which holds its statement, is not found.
- A search through a hidden kind would tell what it holds, so it is refused: words of log messages without bodies,
  and `stack:` terms or filters on other attributes without request details. The search across signals leaves out
  its count of log records instead.

### The Simple view

- A person is limited to the Simple view when every one of their teams is. The server refuses the Advanced-only
  parts it serves (the Topology and Data flow tabs, Advanced settings) with `403`, and the app hides the toggle.
- The Simple view is about how much a screen shows, not a security boundary: what must stay hidden is hidden with
  areas, scope, and sensitive data, which the server enforces everywhere.

### Moving to teams

- A built-in team **Everyone (today's access)** has every environment and block, Edit on the monitoring areas, View
  on Topology and Data flow, and None on Integrations, Settings, Users, and Audit trail. Every existing person is put
  in it, so nobody's access changes until an Admin sets up teams, except that editing the topology is the Admins' now
  (ADR 0046). It can be changed or left, but not deleted.
- A new person, added by hand or by single sign-on, starts in no team and sees nothing until an Admin or a
  single sign-on group puts them in one.

### Computing access

- A person's access is computed from their role and teams when their session is checked on each request (ADR 0011
  already reads the session and user then) and kept in memory per person until any team changes. Other modules read
  it through `ICallerAccess` in Core, so they never reference Access.
- The session answer tells the app the person's areas, Simple-only, and sensitive-data switches, for the menu and the
  screens; the server never relies on the app for any of it.
- Admins can **view as** a person: a read-only preview within the Admin's own session that answers every request with
  that person's access and role, while anything recorded still names the Admin. Every change is refused until the
  preview ends; starting and ending it are written to the audit trail. A preview ends by itself when the Admin stops
  being one or the person is switched off.

## Alternatives considered

- **Roles per area instead of teams.** Fewer tables, but the same rules would be repeated on every person; teams
  state them once and follow single sign-on groups.
- **Deny rules.** A team that takes access away is harder to reason about; teams only add, and a person who should
  see less leaves a team.
- **Filtering in the app.** Simpler, but anything the server sends can be read; every rule is enforced on the server.

## Consequences

- It lands in two steps. The first enforces areas, environments, the Simple view, single sign-on groups, and View as;
  the second enforces blocks within an environment and sensitive data. Until then the screens leave those two out,
  and teams keep every block and show every kind of data, so the second step changes nothing for teams made before.
- Every query path takes the caller's scope, and the shared caches are kept per scope instead of once.
- Access changes apply on the person's next request, without signing out.
- A single sign-on setup must send group IDs or names in its token for teams to follow groups; without them,
  Admins add people to teams by hand.
