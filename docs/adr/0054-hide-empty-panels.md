# 0054. Hide empty panels, or show them all

Date: 2026-12-02
Status: Accepted

## Context

Veyra's dashboards draw every panel they are made of, whatever the range holds. On a quiet range, or an install that
does not use part of Veyra, a dashboard shows many panels that only say there is nothing:

- "No job ran in the time range."
- a chart with "No data in this range"
- a table with a header and no rows

The panels that do have something are pushed down the page. Aspire's dashboard solves this with two icons at the top
right of a page: hide what is empty, or show all. The owner wants the same, mainly on the Overview and also on the
other dashboard-like pages (VEY-160).

Two existing rules bear on it:

- AGENTS.md says rows are never hidden in the browser, and the server filters them.
- ADR 0046 keeps a person's settings in the database, not in the browser.

## Decision

- **One choice per person, on the account.** `access.user_account.show_empty_panels` is false by default, so a new
  person's empty panels are hidden. `PUT /api/v1/account/panels` with `{ "showEmpty": true }` keeps it, and the
  session answers it as `showEmptyPanels`. It follows the person to any browser and is one choice for every dashboard.
  During View as (ADR 0047) the switch works for the preview only, and nothing is saved.
- **The switch** is two icon buttons at the top right of the page, in the screen bar beside the range and the view:
  - **Hide empty panels:** a grid with a dashed gap.
  - **Show all panels:** a full grid.
  - The one in effect is pressed. On a phone it stays on the trail's row, beside the view lens.
- **Nothing silently disappears.** While panels are hidden, a line under the dashboard says how many, such as "2 empty
  panels hidden", with **Show all**.
- **What empty means.** A panel is empty when its whole read has nothing in the range: no rows, no points above zero,
  nothing to list. A panel whose content is only a "not shown to you" note, such as ingestion for a team that sees some
  blocks, is empty too.
  - Every panel's own empty line says what is missing. Panels that drew an empty table or chart now say so in words,
    which also helps under Show all.
  - Parts that answer the question "is it healthy" are never hidden, even when they report nothing: the Overview's
    figures and Needs attention, City's Needs you, the SQL Server's Blocking card, and the service and host headers.
    "Nothing needs you" is an answer.
- **How a page marks it.** These are markers in the page, not new components:
  - The dashboard's root carries `data-panels="hide"` or `"all"`.
  - Each panel carries `data-panel`.
  - The line that says a whole panel is empty carries `data-panel-empty`. A chart that is all its panel holds passes
    `marksPanel`, so its "No data in this range" marks the panel.
  - One rule in `session/emptyPanels.css` hides `[data-panels="hide"] [data-panel]:has([data-panel-empty])`.
- **Hidden panels still read.** A hidden panel stays rendered and keeps reading, so it comes back by itself when data
  arrives, and the line's count follows. Grids close up around hidden panels. The SQL Server's row of four gives each
  card left an equal share on a wide screen.
- **Customize shows every tile.** While the Overview is being arranged it shows all tiles, so an empty one can still be
  moved, resized, or removed.
- **The pages:**
  - the Overview;
  - the service, host, and database pages;
  - a SQL Server's overview tab in Console and City;
  - the panel beside City's map.

## Why the browser hides them

AGENTS.md keeps filtering rows on the server, so the browser never decides which rows a person sees. This decision
filters no rows:

- every panel's read is the same in both choices;
- the server still decides every row inside a panel;
- a panel is hidden only when the server answered that it has nothing.

Whether a panel is empty is known only after its read, and several Overview tiles read their own endpoints. Asking
each read first and leaving panels out would mean a second round of reads, or the Overview read reaching into every
other module. The rule is like `advanced-only` (ADR 0046): presentation of what the server sent.

## Alternatives considered

- **Remembered in the browser, like Simple and Advanced.** This is less work. But the owner wanted it to follow the
  person, and ADR 0046 already keeps personal settings in the database.
- **A choice per page.** Each dashboard could remember its own choice, but that is more to think about for little
  gain. One choice matches how Aspire behaves.
- **The server leaves empty parts out of each read.** This would fit "the server filters" to the letter. But it needs
  a flag on every read, including the tiles with their own reads, and an empty panel could not come back without a new
  read.
- **Show all by default.** This keeps today's pages. The owner chose to hide empty panels by default, with the line
  that says how many are hidden, so nothing seems lost.

## Consequences

- A new panel on a dashboard needs `data-panel` and, where it can be empty, a marked line, or it is never hidden.
- A panel that is partly empty, such as one chart of two, is not hidden. Only a panel with nothing at all is.
- Tests that look for an empty panel's words must show all panels first, or look for the hidden-panels line.
