# 0070. The Assistant: each page explained from its own figures, with links the person may open

Date: 2026-12-08
Status: Accepted; its panel and the marks on the page superseded by [0071](0071-the-assistant-guides-through-the-page.md)

## Context

Veyra has grown to many screens, and even Simple pages hold figures whose meaning is not obvious: is 71% memory on a
SQL Server bad, why is a log backup's age amber, what is related to this page and who can fix it. Help today is a
question mark per tile (`HelpTip`) and a Help menu that links the guides on GitHub. Neither says what the figures on
screen mean right now.

The help must:

- explain the page in front of the person, from its own figures, not in general terms;
- be short, with more on request, and use pictures where words would run long;
- offer only links and actions the person may use: rights are enforced on the server (ADR 0047), and the browser
  never hides rows (AGENTS.md section 5);
- ship with each version and match it, work without internet, and be part of every feature's definition of done;
- not need explaining itself.

An interactive prototype with three designs was tried (VEY-215): a side panel, numbers on the page, and one line
under the title. A side panel with numbers on demand was chosen.

## Decision

An **Assistant** panel, opened from one icon in the top bar (with a tooltip, and the key A), explains the page that
is open. It reads the figures the page has already loaded and explains them against what is normal for each. It shows
the page's parts with numbers on request. Related links and fixes come from the server, filtered by the person's
rights. No AI model is involved: every sentence is written, reviewed, and versioned with the code.

### What the panel says

In this order, each part short:

1. **This page answers**: the question the page is for, about this thing ("Is sql-prod-01 coping, and is its data
   safe?"), and one line on what the thing is to the person ("The SQL Server that checkout-api and billing write orders
   to").
2. **In short**: one verdict from the figures on screen, naming the worst thing in plain words ("Coping well, one
   risk: orders could lose 26 hours of changes").
3. **Show me on the page**: a button that puts a number inline beside each part's heading on the page. A number opens
   a note on that part, with what it says now; **Walk me through it** steps through the parts. Numbers sit in the flow
   of the heading, never floating over the content, and a note never covers another number. Marks never share a name:
   a part is a number in a circle (1, 2, 3), and a figure inside a part is its part's number and a letter in a rounded
   box (2a, 2b), beside its label on the page and on its line in the panel.
4. **What the figures say**: each figure with its value and what that value means against its limit ("CPU 34%: plenty
   of room. Veyra warns above 85% for 15 minutes"). Pointing at one, or focusing it, outlines it on the page.
5. **What to do**: for each warning or error on the page, the fix steps of its rule's guidance, which every rule
   already carries with its meaning (ADR 0061). The steps depend on the person's rights: an Editor gets the action,
   a Viewer learns who may act (the Editors of the teams whose scope holds the thing) and can follow it (ADR 0065).
6. **Related**: links to things that belong with this one, each with one line saying why ("SQL Agent jobs:
   LogBackup-orders failed last night, the cause of the warning"). Links the person may not open are not sent.
7. **More about this page**: where the figures come from, drawn as a small flow; what the colours mean; the words the
   page uses; and a link to the guide. Closed until asked.

The panel follows Simple and Advanced: in Simple it explains the parts Simple shows; Advanced adds its own parts.
On phones it is a sheet from the bottom. It is keyboard accessible: the icon is a button, the panel is a labelled
complementary region, Esc closes it, and focus returns to the icon. It stays open across pages until closed, and
remembers that per person as other view choices are.

### One entry per page, beside its screen

Each route in `app/routes.tsx` (ADR 0021) has an Assistant entry: a TypeScript module next to its screen, named
`<screen>.assistant.ts`. It holds:

- **`question`** and **`about`**: the two lines of part 1, as templates over the page's data.
- **`parts`**: the page's parts, in reading order, each with its heading and one sentence. A part is marked on the
  screen by an `AssistantPart` with the same ID, which also draws the inline number.
- **`read(data, limits)`**: a pure function from the data the screen already holds and the limits in force to the
  verdict and the figures' readings. It does not fetch.
- **`more`**: the flow of where the figures come from, the terms, and the guide's path.

The words live in code because they are made from the page's data and must keep step with it. The compiler checks
part IDs and route IDs, and unit tests check readings at the limits.

### Limits are the rules' limits

A reading never repeats a limit in its text. `read` takes the limits that apply to this thing, the same thresholds its
alert rules use, after ignores and per-target settings (ADR 0031, ADR 0061). The page asks for them with
`GET /api/v1/alerts/limits?thing=<thing id>`, which answers the limits of the rules that watch the thing. When an
Admin changes a limit, the Assistant's text changes with it.

### Related and fixes from the server

`GET /api/v1/assistant/related?thing=<thing id>` answers the related things and who may act on each open alert:

- `related`: `[{ "label", "href", "why", "count"?, "needs"? }]`, where `needs` is `Editor` or `Admin` when only that
  role sees the link, so the panel can tag it.
- `fixes`: per open alert on the thing, whether this person may act on it and, if not, who may. The steps themselves
  are the rule's guidance, which the app already holds for every rule.

Each module contributes what it knows through one Core interface, `IRelatedThings`, as the thing summary's areas do
(ADR 0058): Query adds the services and databases that call the thing or that it calls, from the map's lines; Alerting
adds its open alerts and who may act on them, its advice, and for Admins the alert levels. Each keeps to the person's
access (role, team scope, areas; ADR 0047). The Query module merges them, one link per page, and keeps at most eight,
most relevant first. A thing outside the person's scope answers 404, as its page does.

The question mark per tile (`HelpTip`) stays: it explains one tile where the person is looking. The Assistant
explains the page. Both share the entry's part sentences, so they cannot disagree.

### Kept current

- A unit test fails when a route has no entry, when an entry's part has no `AssistantPart` on its screen, or when a
  link names a route that does not exist.
- A test per entry renders its screen with known data and checks the verdict and the readings at, below, and above each
  limit.
- AGENTS.md section 10 gains: "The Assistant entry of every page the change touches says what the page now shows."
  The audit checklist in `docs/guides/methodology.md` checks it.
- The guides stay in `docs/`; the entries link to them. The Throughly wiki keeps the team's plans and decisions, not
  the product's help.

## Alternatives considered

- **Numbers only, on the page.** Nothing new to learn, but no room for a verdict, for related links, or for what to do.
  Kept as the panel's "Show me on the page".
- **One line under each page's title.** Cheap and always visible, but it cannot explain the figures, and it would make
  every page one line longer for people who never read it.
- **Help pages in Markdown, served by Veyra.** Easy to write, but they cannot read the page's figures. Fixed text
  goes stale against the data: "high memory is bad" is wrong for SQL Server.
- **The Throughly wiki.** Not shipped with Veyra, not versioned with it, not available offline or to other teams who
  install Veyra, and it cannot know the person's rights.
- **A language model answering questions.** Fluent, but its answers can be wrong or differ from one ask to the next,
  it needs a model service (against a self-hosted, private install), and it would need its own guard rails to respect
  rights. The Assistant must be predictable.

## Consequences

- Every page gains an entry and part marks. The pages that exist get them in batches, the busiest first: Home, a SQL
  Server, a service, a host, Alerts, Incidents, Logs. The test that every route has an entry starts with an allowlist
  of those still to do, which may only shrink.
- Every feature costs a little more: its entry and its readings, with tests. In return the help cannot drift from the
  page, and the review of the entry is a review of whether the page makes sense.
- Readings are code, so the words are reviewed like code. Wording follows the coding standards' plain language.
- One more read per page (`related`), small and bounded, and one for limits, cached per thing for the time range.
- The panel takes width on desktops; the page beside it keeps working, using the rest of the window.
