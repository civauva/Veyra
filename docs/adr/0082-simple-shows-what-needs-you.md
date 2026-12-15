# 0082. Simple shows what needs you

Date: 2026-12-14
Status: Accepted

## Context

AGENTS.md sets what Simple is: the name and its state, at most four figures, at most one chart, and what needs you
with how to fix it; inventories, histories, breakdowns, configuration, logs, timelines, and Veyra's own plumbing are
Advanced. A survey of every page (VEY-242) found the rule kept unevenly:

- Lists showed every row in Simple: the Overview's Simple board was three inventory tables (Services, Infrastructure,
  SQL Server databases, ADR 0081), and the Services, Hosts, Databases, Jobs, and Explore Metrics lists listed all.
- Figure strips ran past four (Jobs, Incidents, City home, a browser app's service page, SQL Server, PostgreSQL).
- Area strips put histories, logs, and inventories in Simple: a service's Logs, a host's Programs and Containers, a
  job's Runs, an incident's Timeline, and a SQL Server's Jobs, Events, and Server.
- Nine screens read the view but drew their page without a root that says it, so their `advanced-only` parts showed
  in Simple.
- The reverse too: what fixes an incident, and a SQL Server's open alerts, were only in Advanced.

## Decision

Simple answers "what needs me". Every page follows the rule above, and two shared means keep it:

1. **Lists in Simple show what needs you.** A list asks the server for only what is critical, warning, or silent
   (`health=critical,warning,silent`, or `status=failing` for jobs), worst first, and says how many more are fine,
   with **Show them all**, which switches to Advanced. No row is hidden in the browser. The Inventory page did this
   first (ADR 0058); the Services, Hosts, Containers, Databases, Jobs, and Explore Metrics lists now do too. Where a
   list cannot be asked for what needs you, as the Settings lists of database servers, agents, browser apps, and code
   sources, Simple says how many there are and how many need you, with **Show them**, and the list is Advanced.
2. **The Overview's Simple board is one list, "What needs you".** It holds every thing of any kind, service, host,
   container, database server, job, or check, that has an open critical alert or warning or went silent, worst first.
   Each row opens its thing, and what is wrong opens the area of its page that says how to fix it, keeping the range.
   A line counts how many more are fine and leads to their lists. This supersedes the Simple board of ADR 0081; its
   head, problem cards (now named **Problems now**), and Coming up stay, and the Advanced boards keep their tiles.
   - The rows come from the Overview's one read (ADR 0023) as a part named `needsYou`: Inventory's list, the same set
     as `health=critical,warning,silent`, within the person's access (ADR 0047), cut to the rows the tile fits
     (`things`, 1 to 50).
   - `needsYou` is a part of the read, not a tile of the catalog. The Simple board is Veyra's and never saved, so no
     saved layout changes and every stored tile id stays valid; Customize does not offer the list.
3. **Every screen that reads the view says it on its root** (`data-view`), checked by a test over the code.
4. **Simple's figures and charts are counted in each page's tests.** Figures carry `data-figure` and charts their
   instrument's `data-instrument`; `inSimple` counts those outside `advanced-only`.

The moves page by page are in `docs/guides/navigation.md`, under Simple and Advanced.

## Alternatives considered

- **Keep the full lists in Simple, worst first.** Every row then competes with the few that need you, and a long list
  pushes them below the fold; Advanced keeps the full lists for whoever wants them.
- **Filter the lists in the browser.** Quicker, but it breaks the rule that the server filters rows: the counts, the
  paging, and the export would disagree with what is shown.
- **Add the server filter to the Settings lists.** Their health is worked out in the browser today and the lists are
  short configuration; counting them in Simple and listing them in Advanced keeps to the rule at a fraction of it.
- **Reuse the Overview's Needs attention tile.** It lists open alerts, not things, and leaves out what went silent.

## Consequences

- Simple is shorter everywhere, and what needs you is first on every list and on the Overview.
- A person in Simple browses every service through **Show them all**, or by switching to Advanced; a person whose
  teams keep them to Simple sees the count without the button.
- New pages and lists follow the same means; a page test that counts Simple's figures and charts keeps them honest.
- Advanced people cannot add the What needs you list to their boards; that would make it a tile of the catalog.
