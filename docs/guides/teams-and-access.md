# Teams and access

Many people can use one Veyra without everyone seeing the same things. **Teams** decide what each person sees and
which parts of Veyra they may open. See ADR 0047 for the design.

## How access works

- Everyone signs in as themselves and belongs to one or more teams.
- A team has a **scope**, the environments and blocks it sees, an **area level** for each part of Veyra: None, View,
  or Edit, and three switches for **sensitive data**.
- **Teams add up.** A person gets the most any of their teams allows. Someone in Payments and DBA sees what either
  team sees, may open what either team opens, and sees a sensitive kind when either team shows it.
- A person's **role** is the most they may ever do: a Viewer only reads, whatever their teams allow. **Admins see and
  may do everything**, whatever their teams.
- Everything is enforced on the server. What is outside a person's scope is never sent to them: it does not exist for
  them, in lists, search, charts, the map, alerts, live streams, or exports.
- Someone who does not see every environment sees nothing that names no environment, and cannot open the Data flow,
  which describes Veyra's own ingestion across every environment.
- Every change to teams and their members is written to the audit trail.

## Systems and blocks

A team can see less than whole environments: pick **systems** and single **blocks** under its scope.

- A **system** is a group of blocks of the dependency map, set by Admins on Settings → Topology.
  A new block that joins the system joins the team's scope with it.
- A **block** is one service, host, container, or database, named with its environment.
- A team's blocks are seen **within the team's own environments** only. A team that sees an environment whole sees
  every block of it.
- **Teams add up grant by grant.** Each team gives its own blocks in its own environments; one team's blocks never
  widen another team's environments. A host, database server, or container that names no environment is seen when a
  team lists it, in any of that team's environments.
- A log record or span belongs to its service and to the host that sent it; a metric, job, issue, or alert to the
  block it is about. What is outside the scope does not exist for the person, and opening it by its address answers
  that it was not found.
- Some figures are counted for the whole installation and cannot be split by block: the log and metric storage
  figures, the live ingest rates, and the Overview's ingestion chart. A person limited to some environments or blocks
  does not see the storage figures, and one limited to some blocks does not see the rates or the chart either; the
  screens say "Your teams see part of Veyra, so installation-wide figures are left out."

## Sensitive data

Three switches per team decide what its people may read. All three are on for a new team.

| Switch | What it hides when off |
| --- | --- |
| **SQL statement text** | The text of statements on the database screens: Queries, a statement's page, Live sessions, blocking chains, deadlocks, and running and top queries; and of N+1 findings and database calls on a service's screen. Downloading a statement's plan is not offered, as the plan holds the text. |
| **Log message bodies** | The message of every log record: in the Log Explorer, a trace's, an incident's, or an alert's records, exports, and live streams. |
| **Request details** | The attributes of log records and spans, apart from those that say what sent them and where they ran. |

Copies of these values are hidden with them. A message is a log message body: an alert's top errors, an incident's
exception message, its first error and the details of its failing path, a span's status message, a trace's cause,
and a job run's and its steps' messages. An incident's exception stack trace is a request detail. SQL Server's job
and error messages quote statements, so they are SQL text, and a SQL Agent job's messages are hidden when either
switch is off.

- A person sees a kind when **any** of their teams shows it. Admins see everything.
- Veyra replaces a hidden value on the server, before the answer leaves it, with the words **hidden for your teams**,
  drawn with a small lock. Names Veyra works out itself stay visible, such as "Update of Orders by CustomerId" for a
  statement, as do the tuning advice and its scripts.
- With request details hidden, a record or span keeps the attributes that say what sent it and where: `service.*`,
  `deployment.environment`, `host.name` and `host.id`, `container.*`, Kubernetes names, `telemetry.sdk.*`, the
  instrumentation scope, the HTTP method, route, status code, scheme, and server address, `db.system`,
  `db.operation`, `db.query.summary`, `error.type`, `exception.type`, and the code's function and namespace.
  Below them the screen says **Request details are hidden for your teams.**
- A database span named after its statement is named after the statement's summary instead, or `<db.system> query`.
- With log bodies hidden, searching their words is off: the Log Explorer's search box takes no words, the global
  search does not count log matches, and a query with words is refused. With request details hidden, filtering by an
  attribute outside the list above, and by a stack frame, is off and refused the same way. With SQL text hidden,
  filtering by a statement's text, and splitting a metric chart by it, is refused too.
- An issue's message is an exception's message or a line's body, so it is hidden when either log bodies or request
  details are. A stack frame's code is a request detail: with request details hidden, the inspector reads no code.
  Veyra reads only source files for a frame, never settings, keys, or environment files.
- An alert rule on a log query keeps to what its author may read, since its alert says whether lines came: a person
  who sees only some environments must give it one of them; one who sees only some blocks must keep its query to the
  rule's service or host (`service:billing AND …`); and its query may not search what their teams hide.
- An ignore silences its rule on a target in every environment, so only someone whose teams see every environment and
  block may set or undo one.

## After the upgrade

Nothing changes until you set up teams. Everyone who had an account is in the built-in team **Everyone (today's
access)**, which sees every environment and block with nothing hidden, and opens the monitoring areas as their role
allows. Integrations, Settings, Users, and the audit trail stay with the Admins, as before, and only Admins change the
dependency map's settings. Teams that saw the dependency map were given View on **Topology maps** when that area came
(ADR 0079); give a team Edit there to let it draw them.

**A new person starts in no team** and sees nothing until an Admin adds them to one, or their single sign-on group
does. The People list warns about anyone in no team.

## Setting up a team

Open **Users & teams**, then **Teams**, and choose **New team**. Only Admins change teams.

- **Members:** add people by hand, or tie the team to a **single sign-on group**: the people the provider puts in that
  group join the team when they sign in, and leave it when the provider no longer names them. People added by hand
  stay until an Admin removes them.
- **Scope:** pick the environments the team sees, or all of them, including those that appear later, and the systems
  and blocks within them, or all blocks. See [Systems and blocks](#systems-and-blocks).
- **Areas:** None, View, or Edit for each part of Veyra. **Dependency map** is the map Veyra draws from telemetry;
  **Topology maps** are the maps people draw, so Edit there lets a team draw and arrange them, in the City too,
  without any right on the dependency map. Integrations, Settings, Users, the audit trail, Dependency map, and Data
  flow open to View at most: only Admins change them, so nobody can widen their own access. People who may only
  view Settings, Ingestion keys, Notifications, or Integrations see them read-only.
- **Sensitive data:** show or hide SQL statement text, log message bodies, and request details. See
  [Sensitive data](#sensitive-data).
- **Keep to the Simple view:** the team's people see only the Simple view of every screen. A person is kept to it only
  when every one of their teams is. The Simple view is about how much a screen shows; to keep something from someone,
  use the scope, the areas, and the sensitive data switches.

The **What the team sees** card adds up the choices before you save.

## Checking a person's access

Open a person under **Users & teams**. **Effective access** lists each area with its level and the team it comes from,
the environments, systems, and blocks they see with the teams that give each, and which sensitive kinds they see.

**View as** shows Veyra exactly as that person sees it: their menu and their data. The preview is read-only, a banner
says whose eyes you are looking through, and **Exit preview** returns you to your own view. Starting and ending a
preview are written to the audit trail under your name.

## Single sign-on groups

For teams to follow groups, the provider must send the groups a person is in. With Microsoft Entra ID, add the
**groups claim** to the app registration's token configuration; Veyra reads the claim named under **Settings, Sign-in
and security, Groups claim** (`groups` by default). Use the group's object ID, as Entra ID sends it, as the team's
group. Without a groups claim, add people to teams by hand.
