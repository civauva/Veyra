# 0081. The Overview opens with the answer: a hero, problem cards, and what is coming

Date: 2026-12-13
Status: Accepted; supersedes the board-only opening and the default boards of [0046](0046-overview-tiles.md)

## Context

The Overview (ADR 0023, ADR 0046) is a board of tiles. Opening it, a person meets counts, a small Needs attention
tile, an activity chart, and lists of equal weight, and has to read all of them to answer the one question they came
with: is anything wrong, and what should I do? The page never says what it covers or how things stand. Nothing on it
says whether the answer can be trusted: a quiet board looks the same when everything is healthy and when an agent
stopped sending.

What a person on call wants from the first screen, in order:

1. **Whether anything is wrong, and whether that answer can be trusted**: everything reporting, the data fresh.
2. **What needs them**, one line per problem, not one per alert: one outage that breaks three things is one problem.
3. **Who is on it**, so two people do not fix the same thing and nobody assumes someone else is.
4. **The evidence and the next step**, on the page, without opening five screens.
5. **What changed since they last looked**: releases, recoveries, things that went quiet.
6. **What is coming**: a disk filling, a certificate expiring.

What must hold, whatever changes:

- **Simple is short** (AGENTS.md): the state, a few figures, at most one chart, what needs you with how to fix it.
  Histories and timelines are Advanced.
- **Advice is never sent and never urgent** (ADR 0061): it stays in Advice and never reaches the opening of the page.
- **One read for the board** (ADR 0023) and filters on the server; scope and teams filter on the server (ADR 0047).
- The board of tiles, Customize, layouts per person, and tile heights (ADR 0046, ADR 0050) stay.

## Decision

The Overview opens with a **headline** built by one server read, then the board of tiles as **Everything, worst
first**, then **Coming up**. The headline replaces the Figures, Needs attention, and Request activity tiles on the
default boards; the boards Veyra ships are redesigned so each tile answers a question.

![Simple](0081-overview-simple.svg)

![Advanced](0081-overview-advanced.svg)

### The hero

- **A ring of every thing watched in the environment**, one segment each, coloured by its state, the worst first.
  In the middle, how many are healthy of how many.
- **A verdict**, one sentence the server writes: "Two things need you.", "All 14 are healthy.", with a second
  sentence that says the worst of it: "One is critical and nobody is on it yet."
- **A trust line**: how many things are reporting, the age of the newest data, and in Advanced how many agents are up.
  A thing that stopped reporting is a problem of its own, never a quiet green.
- **Since you looked** (Advanced): a timeline from the person's last look at the Overview to now, at most the last
  24 hours, with only changes of state: alerts at Warning or worse opened and resolved, and things that went quiet.
  Never raw events. The line marks when they happened; changes close together share one mark with their count, so a
  burst never piles up labels. The newest four are rows under it, each opening its alert or its thing; a click on a
  mark lists its changes. A line of the change's colour joins each row to its mark, as on a transit map: one trunk per
  mark, nested so no two cross, with a branch into each of its rows; pointing at a row lights its line and its mark.
- The hero's edge and the verdict take the colour of the worst open level; green when nothing is open.

### Problem cards

- **One card per open problem**, worst first, **at most two**. Alerts in one incident (ADR 0026) are one card that
  names the other things in it. Advice never makes a card.
- A card says its **level**, its **thing**, **how long** it has lasted, the problem in large words, and what it means.
- **Simple** shows two figures instead of a chart: the measure now and the level it crossed, such as `99%` log
  filling and `critical at 95%`. **Advanced** shows the chart the alert's own page draws, with its thresholds; a rule
  without one, such as the SQL Server catalogue's, keeps the two figures.
- **The Next step footer**, instead of a row of buttons: the rule's first fix step as one sentence in the accent
  colour, leading to the alert's fix (ADR 0062); **who is on it** ("Nobody on it" or "Ana is on it · 10:42") with
  **Take it**, the incident's acknowledge (ADR 0026), for Editors; and the ignore menu (ADR 0031). The other things of
  the incident are chips that open it.
- **Everything else open is one row**: "+ 3 more warnings", their things in a few words, and All alerts.

### Everything, worst first: the default boards

The boards Veyra ships answer a question per tile; people may still change theirs with Customize (ADR 0046).

| Board | Tiles |
| --- | --- |
| Simple | Databases, Applications, Infrastructure |
| Advanced | Map (large), Checks (tall), Databases, Applications, Infrastructure |

The lists order their things worst first and say each one's state in a word. Figures, Needs attention, Request
activity, and Veyra's own tiles stay in the catalogue for those who want them, but are no longer on a default board.
Veyra itself, its ingestion, collectors, and data flow, is one row at the bottom of Advanced that opens the data flow
over the page, and is never in Simple.

### Coming up

Below Everything, what is not a problem yet: a disk that will be full within 14 days at its pace (ADR 0012), a
certificate that expires within 21 days (ADR 0049). A disk or certificate whose own alert is already open is not
repeated here. A certificate is named only to those whose teams open Uptime, a disk only to those who open Metrics. Simple
shows at most two lines; Advanced at most six, nearest first. Nothing is drawn when nothing is coming.

### Reading

- `GET /api/v1/overview/headline` answers the hero, the cards, the rest in a row, the timeline, and Coming up in one
  read, for the person asking: their scope, their areas, Simple or Advanced. The server writes the verdict and Coming
  up; the cards use the alert words every other screen uses, so an alert reads alike everywhere.
- **The last look** is kept per person on the account, as a time (`GET` and `PUT /api/v1/account/overview-seen`,
  set by the server's clock), and moves when the person has had the Overview open for half a minute, not on every
  refresh, so a glance does not wipe what changed.
- City (ADR 0053) shows the same cards under its skyline from the same read. Forecast keeps its weather.

## Alternatives considered

- **A taller Needs attention tile.** It stays one tile among many, of the same weight, and still makes the person
  rank the page themselves.
- **A headline of chips and a list.** Tried in a mockup: it named the problems but never showed them; it read as
  generic and nobody would look at it twice.
- **One card per alert.** One database outage would fill the page with cards for every service it breaks.
- **Coming up above the board.** It would put what is not a problem between the person and what is.

## Consequences

- The first screen answers whether anything is wrong, whether that can be trusted, and what to do, in both views.
- One more read, built from what Alerting, Query, Uptime, and Agents already know, behind interfaces in Core.
- Not yet on the timeline: releases, since no record of a new `service.version` is kept; and no SQL Server
  end-of-support line in Coming up, since there is no table of support dates. Each needs its own change.
- Layouts saved before keep their tiles; only Veyra's defaults change.
- The headline's sentences and its limits (two cards, one row, two or six Coming up lines) are a contract the tests
  hold.
