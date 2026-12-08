# 0071. The Assistant guides through the page: a miniature, its parts, a walk, and one line on how it stands

Date: 2026-12-08
Status: Accepted. Supersedes what [0070](0070-the-assistant.md) puts in the panel and on the page; its entries per
route, limits, and related things from the server stay.

## Context

The Assistant of ADR 0070 read every figure of the page again in its panel: a verdict, a figure list with values and
what each means, what to do, and related things, with numbers put on the page on request. In use it repeated what the
page already shows, and only four pages had an entry; the other 36 said "does not explain this page yet". Asked what
the Assistant is for, the answer was: the page already shows everything needed; the Assistant is there to guide
through it and explain what it is. Figures may be shown, but come second. A first redesign as a verdict and a
briefing was turned down for the same reason; a guide drawn as a map of the page, richer in pictures, was chosen
(VEY-221).

## Decision

The panel guides. Its header stays at the top: the Assistant's picture, a compass, on a coloured tile, and the name of
the page it guides through as its title, under "Assistant · your guide to". The top bar's button wears the same
compass. Below it, in this order:

1. **This page**: one sentence on what it is for; on a page about one thing, the question it answers
   about that thing.
2. **Right now**: one line, tinted by its tone, on how the page stands ("Needs you now. payments-gateway logs 21.6%
   errors."), and **Start at n** when one part needs the person first. This is the only place figures remain.
   A page with nothing to judge, such as Settings, leaves it out.
3. **The page in small**: a miniature drawn from where the parts sit on the page now, measured in the browser: the
   page's outline, the part in view as a dashed frame, and each part as a box in its colour with its number. It
   follows scrolling, resizing, and the page filling in.
4. **Walk me through it**: a card with a dot per part, the step's number and name, what the part shows now, Back and
   Next. Each step outlines its part on the page and scrolls it into view; a part not on the page now is stepped over.
5. **Its parts**: each part with a picture and its number in its colour, its name, and one or two sentences on what it
   shows and what clicking in it opens. Pointing at one, in the list or the miniature, outlines it on the page in its
   colour with its number in its corner; clicking walks to it. A part not on the page now is greyed with "not on the
   page now".
6. **More about this page**, closed until asked: the figures' reading of ADR 0070 for pages that have one, what to do
   and related things for a page about one thing, where the figures come from, what the colours mean, the words, and
   the guide.

Nothing is put on the page except the outline of the part pointed at or walked to. The inline numbers and notes of
ADR 0070 (`AssistantMark`, `AssistantPartHead`) are removed: a part is any element with `data-assistant-part` set to
its ID, so marking a page is one attribute on an element it already has.

Parts take their colour from their number, from one fixed set of eight (blue, violet, teal, pink, indigo, cyan,
fuchsia, sky) that stays clear of the colours of fine, warning, and critical, so a part's colour never reads as a
state.

On a phone the panel is a sheet; while walking it keeps only the walk card, so the part walked to stays in sight.

### The entry

`<screen>.assistant.ts` keeps its place and its tests. It holds `route`, `name`, `purpose`, the `parts` with an `icon`
each (one of a fixed set: state, figures, chart, list, table, map, filter, search, time, alert, settings, people, key,
link, text, action, heat), and `more`. `question`, `about`, `figures`, and `read` are optional: a page that reads its
figures returns the verdict, the part to `start` at, the parts' words now, and the figures' readings. The four pages
that read figures use `ReadingEntry`, which requires them.

## Alternatives considered

- **Keep the reading of every figure first.** Rejected: it repeats the page and buries the guide.
- **Numbers on the page, as in ADR 0070.** They need a component in each part's heading, crowd the page, and only
  four pages had them. The miniature shows the same numbers without touching the page.
- **A screenshot of the page as the miniature.** Exact, but heavy, stale as soon as the page changes, and it cannot
  be pointed at part by part.

## Consequences

- Every page can have an entry with one attribute per part on its screen; the remaining routes get theirs, busiest
  first, and the list of routes still to do only shrinks.
- The miniature reads the page's layout in the browser, every second and on every scroll and resize while the panel
  is open. It measures only the page's few parts, so the cost stays small.
- The panel reads related things for a page about one thing when it opens, as before, and shows them under More.
