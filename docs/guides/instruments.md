# Instruments

Every chart, grid, and table a screen draws comes from one shared set of instruments in
`src/frontend/src/ui/instruments/` (ADR 0058). No screen draws its own chart. This page is for the people who build
screens: what each instrument does, its props, the mark contract, picks, steps, and sizes.

Import everything from the folder's index:

```ts
import { HeatMap, DataTable, usePick, cellPick, PickChip, expectNoDeadMarks } from "../ui/instruments";
```

## The rules every instrument keeps

- **Values under the pointer.** Each instrument shows the values of the mark under the pointer in a readout, and the
  readout ends with what a click opens, as "Click to list them · Enter opens".
- **The keyboard reaches the same marks.** Drawn instruments (time chart, dot chart, heat map, day grid, ranked bars)
  are one Tab stop. The arrow keys move between marks, Home and End go to the first and the last, Enter opens the mark,
  and Escape hides the readout. The heat map moves along time with left and right and between rows with up and down.
  Tables and the waterfall are lists of links: the up and down arrows move between rows, Enter opens one, and Escape
  leaves the rows.
- **Touch.** On a phone the first tap on a mark shows its values; a second tap on the same mark opens it. A tap gives
  the surface focus too, but only a key makes it the keyboard's, so the first tap never opens. On a touch screen a
  chart that picks takes a drag across and leaves a swipe up or down to the page, which scrolls past it.
- **Readout.** The readout sits beside the mark on the side where it fits whole; on an instrument too narrow for
  either side, as on a phone, it stays inside the instrument.
- **No dead marks.** A mark that stands for more opens it. A mark with nowhere to go is drawn, but it is never a link
  or a button and never takes the focus.
- **Data from the server.** Instruments draw what they are given, in the order given. They never sort, filter, or
  bucket rows in the browser. A heat map takes counts the server already bucketed.
- **Both themes.** Colours come from the tokens (`--accent`, `--error-fg`, `--warning-fg`, `--line`, `--panel`, and
  the others), so light and dark and each look's own tokens apply.
- **Accessible names.** The surface of a drawn chart (TimeChart, DotChart, HeatMap) has the `application` role and says
  how to read it, and its drawing has the `img` role with a summary. DayGrid and RankedBars are lists of marks in HTML,
  so their surface is a `group` with the same words, and a screen reader reads the list as it is. Marks are links or
  buttons named by their values and what a click opens.

## The mark contract

Each instrument takes, for every kind of mark it draws, where the mark leads. The caller builds it, so it keeps the
time range and carries the pick and the filters that led to it.

```ts
type Lead = { href: string; says: string } | { onOpen: () => void; says: string };
type LeadOf<T> = (item: T) => Lead | null;
```

- `href` is an address in the app. Build it with `carryTime` (`src/time/carryTime.ts`) so the range goes along.
- `onOpen` is for something on the same screen, such as a span shown beside the waterfall.
- `says` is the hint the readout and the accessible name end with, as "Click to open the trace".
- `null` means the mark stands for nothing more. It still shows its values.

| Instrument | Mark kind | Prop |
| --- | --- | --- |
| `TimeChart` | a moment (`bar` marks in bars mode), a change, a legend entry | `moment`, each change's and each series' `lead` |
| `DotChart` | `dot` | `dot` |
| `HeatMap` | `cell` | `cell` |
| `DayGrid` | `day` | `day` |
| `RankedBars` | `bar` | `bar` |
| `DataTable` | `row` | `row` |
| `Waterfall` | `span` | `span` |
| `Spark` | the whole spark (`spark`), only when it is not inside a mark already | `lead` |

Marks carry `data-mark` (the kind) and `data-lead` (`href`, `action`, or `none`). Instruments carry
`data-instrument`, their controls `data-control`, and their one Tab stop `data-surface`. A part that holds a caller's
own controls, such as "Show 50 more" under a folded row, carries `data-controls`.

### Testing the contract

`expectNoDeadMarks(container)` fails when a mark can be focused or clicked but leads nowhere, when a link has no
address, when a mark has no name, when something inside an instrument takes the focus without being a mark or a
control, and when the container holds no instrument at all. Every instrument's tests call it; call it in a screen's
tests too, after the data arrives.

```ts
const { container } = render(<RoutesArea />);
await screen.findByRole("application", { name: /Every request's time/ });
expectNoDeadMarks(container);
```

`deadMarks(container)` returns the same problems as a list, for a test that wants to look at them.

### No chart of its own

`ui/instruments/noOwnCharts.test.ts` fails when a component outside this folder draws SVG shapes (`<svg>`, `<rect>`,
`<path>`, `<polyline>`, `<polygon>`, `<line>`, `<circle>`, `<ellipse>`), tests left out. Pictures that are not
charts (icons, the brand, the QR code, the City, the topology map and its zoom canvas, the rings of one figure) are
listed in it by file, each with its reason; an entry whose file no longer draws fails too. A new chart belongs in an
instrument; a new icon or picture is added to the list.

It also fails on bars built of HTML: an inline `height` or `width` written as a percentage, either as a template that
ends in `%` or through a name or a call of a name that the same file sets to one. A percentage height is
never allowed, since bars that rise side by side are a chart over time or by category, which `TimeChart` and
`RankedBars` draw. A percentage width may be a meter of one share in its row, such as a disk's fill or a trace's
duration against the slowest, or one bar of a chart drawn on its own; the code cannot tell them apart, since a list is
mapped in one place and its row drawn in another. So every file that sizes by percentage is named in the test with
what its widths are, and an entry whose file no longer does fails too.

## The instruments

### TimeChart

Lines, or bars stacked in the series' order, over time. Changes such as releases are marked on it; dragging picks a
window. The legend shows each series' latest value; every series is always drawn, since hiding one in the browser
would be a filter the server never saw.

A legend entry "shows only its series" (ADR 0058) by leading somewhere: give the series a `lead`, usually the same
screen with the series in the address, as `?program=<name>` on a host's Programs, and have the screen show that series
on its own. When the address names a series the screen's answer does not hold, as a link kept from another range, the
screen says so and offers a link that clears it; it never shows an empty space. A series without a lead keeps a plain
legend entry. `legend="pills"` draws the legend as pills, for a legend whose entries are choices, as the levels under
Explore's log volume; a series with `quiet` is drawn faint there, as a level with nothing in the range.

```tsx
series={programs.map((program) => ({
  name: program.name,
  color: colorOf(program),
  points: program.memory.points,
  lead: { href: carryTime(`${base}?program=${encodeURIComponent(program.name)}`, params), says: "Click to show only it" },
}))}
```

| Prop | What it is |
| --- | --- |
| `title` | What the chart shows; names it and heads the summary. |
| `series` | `TimeSeries[]`: `name`, `color`, `points` (`{ at, value, color? }`, `null` for a gap; a point's `color` tints its bar, as the wall tints an hour by its weather), `latest`, `dashed`, `filled`, `right` (`{ format }`: drawn on a scale of its own at the right, read in its own unit, as waits in ms/s beside CPU in %; lines only), and an optional `lead` for its legend entry. A filled series is filled per run of values, so a gap stays empty. Every series has the same moments. |
| `format` | Formats values for the axis, the legend, and the readout. |
| `kind` | `"lines"` (default) or `"bars"`. |
| `max` | The top of the scale; a round number above the highest value when left out. |
| `height`, `tallest` | The least height (170), and the most it grows with the window's height. |
| `marksPanel` | The chart is all its panel holds, so a range without data empties the panel (ADR 0054). |
| `moment` | `LeadOf<TimeMoment>`: where a moment leads (`index`, `at`, `until`, `values`). |
| `momentWords` | Names a moment in words, as `14:00: 10,000 records, 5.8% errors`; it names the bar and heads the readout. Left out, the time and each series' value. |
| `changes` | `TimeChange[]`: `at`, `label`, and an optional `lead`. A label opens its own lead by a click or Enter; the moment under it does not open. Labels are small rounded tags over a faint hairline, moved apart so none covers another and kept inside the chart. |
| `events` | `TimeEvent[]`: `at`, `count`, `tone` (`bad`, `warn`, `advice`), `label`, and an optional `lead`. One lane of dots above the plot, as the issues of an hour: a dot grows with its count and shows it from 3, never text, so dots never cover one another. Its label joins the readout of its moment. |
| `guides` | `TimeGuide[]`: `value`, `label`, `tone`, and `zone` (`above` by default, `below` for a rule on too little). A guide with a tone tints the plot from its level to the next one, as a rule's warning and critical levels; its label sits at the right in a halo, beside the one below when they are close. Levels are drawn, never series: the legend and the readout name only what was measured. |
| `onZoom` | Called with a window half or twice as wide when the person presses + or − on the plot or turns the wheel with Ctrl, around the moment under the pointer or the cursor. The caller keeps the zoom in the address. |
| `pick`, `onPick` | The picked window (`TimePick`) and the callback for a new one; without `onPick`, dragging does nothing. |
| `shade` | A window marked as a thin bar under the plot, as the time an alert was open (`from`, `to`, `label`); drawn only, never a mark. The chart's summary says it, as "label from 06:58 to 07:34". |

Lines are drawn as smooth monotone curves through their values, so a line never swings past the values beside it. A
line with more moments than the plot has room for (more than one per 2 px) is drawn through the mean of each few
moments, with their lowest and highest values as a faint band around it; the readout still reads every moment exactly.
The readout sits beside the pointer at its height and flips to the other side at the edge (VEY-236).

A moment usually leads to its slice: `sliceHref(target, { from: moment.at, to: moment.until }, params)`
(`src/time/sliceHref.ts`) gives the target narrowed to that step, the preset and `around` dropped. Pass the address's
parameters for the same screen, so its view (the query, the metric) goes along; leave them out for another screen.

```tsx
moment={(moment) => ({
  href: sliceHref(explorePath("traces"), { from: moment.at, to: moment.until }),
  says: "Click to list the requests of this step",
})}
```

Thin wrappers over it:

- `LineChart` (`metrics/LineChart.tsx`) feeds a metric read's lines into it, with an optional `moment` and a `lead`
  per line. The metric browsers give it `metricChartLeads` (`metrics/metricLeads.ts`): a moment zooms the chart to its
  step, and a line split by `service.name` or `host.name` keeps the chart to that service or host.
- `Histogram` (`logs/Histogram.tsx`) is the Log Explorer's records per bucket, in bars mode; a bar is a link to its
  slice with the filters kept. Console's `Volume` (`looks/console/ConsoleLogs.tsx`) is Explore's volume by level, the
  same way. Both set each series' `latest` to the window's total, so the legend says the totals.
- The Overview's `ActivityChart`, `IngestionBars`, and `HostTrendsChart` (`overview/OverviewTiles.tsx`): a moment
  opens the requests, the logs, or the hosts of its step, and the ingestion's legend opens each signal's tab of
  Explore. A click on a chart in an Overview tile is the chart's; the tile's title opens its screen.

### Spark

A small line in a row, a card, or a tile: the shape of a figure over the window, without axes. It takes the width and
the height its box gets, which the screen's class sets. Its name says the latest and the highest value, which is what
the keyboard reaches, and the pointer reads each value.

A spark is part of the mark around it: in a card or a row that is one link, it leads nowhere by itself. Where the row is
not one link, as a column of a list, give it a `lead` to the row's item, and the whole spark becomes one link.

| Prop | What it is |
| --- | --- |
| `title` | What it shows, as "CPU of web-1"; names it and heads the readout. |
| `points` | `SparkPoint[]`: `value` (`null` for a gap) and an optional `at`. |
| `format` | Formats values for the name and the readout. |
| `color`, `max`, `filled` | Its colour, the top of its scale, and a soft fill below the line. |
| `height` | The height where its box has none (40). |
| `lead` | Where the whole spark leads; left out inside a mark. |
| `className` | The screen's class, which sets its size and place. |

`Sparkline` (`metrics/Sparkline.tsx`) and `MiniLine` (`resources/MiniLine.tsx`) are thin wrappers over it.

### CountSpark

Counts over equal steps drawn small, as `Spark` draws a line: thin bars standing on a line, or dots on a line sized
by their counts, without axes, for a part with little room such as an opened log line (ADR 0062). An empty step is a
stub or a small dot, so a quiet stretch reads as quiet. One step can be drawn in its own colour, as the line's own hour,
and one marked as a beginning, a diamond with its label above, as the release since which lines came. It is one Tab
stop: the arrows move between the steps from the newest, the readout says each step's time and count, and Enter or a
click opens it.

| Prop | What it is |
| --- | --- |
| `title` | What the counts are; names the surface and the readout's line. |
| `steps` | `CountStep[]`: `at` and `value`, oldest first, in equal steps. |
| `stepMs` | How long a step is: hours read as `14:00–15:00`, days as `11/26`. |
| `format` | Formats a count, as `5 lines`. |
| `shape` | `bars` (the default) or `dots`. |
| `marked`, `markColor` | The step drawn in its own colour, and that colour (the error colour). |
| `change` | `{ index, label }`: a step marked as a beginning. |
| `ends` | The words under the first and the last step. |
| `step` | `LeadOf<CountStep>`: usually the lines of that step. |
| `height` | The bars' height (54) or the dots' room (28). |

### SpanStrip

A request drawn small, as a short `Waterfall` (VEY-217): a few spans as tall bars where they ran, each in a lane named
by what it is and where it ran; a span made of parts drawn as its parts, its own work light, its wait solid, and its
answer after a failure hatched grey, each with its words in it or under it; failed spans hatched red, joined to the
span they ran under by a dashed line; the records written during it as dots on a line under them, the one it is drawn
for ringed; moments such as a cancel as a line across with a pill under the axis; and an axis of round times. With a
`caption` it has a heading with the whole time and a hint. It is as wide as its box, so its words keep their size. It
is one Tab stop: the arrows move through the spans, the records, and the flags, the readout says what each is and how
long it took or when it fell, and Enter or a click opens it.

| Prop | What it is |
| --- | --- |
| `title` | What it shows; names the surface. |
| `start`, `durationMs` | When the request started and how long it took. |
| `spans` | `StripSpan[]`: `id`, `name`, `start`, `durationMs`, `failed`, and optionally `role` and `lane` (its lane's two lines), `words` (in its bar), `parent`, and `phases` (`own` light, `wait` solid, `error` hatched grey, each with a `label`); the request's own first. |
| `caption` | A heading above it, as "When it was cancelled", with the whole time at the right and a hint under it. |
| `flags` | `StripFlag[]`: moments drawn across it, as a cancel: `id`, `at`, `label`, `tone` (`warning`, `error`); the keyboard reaches them after the records. |
| `records` | `StripRecord[]`: `id`, `at`, `tone` (`info`, `warning`, `error`, `other`), `label`, `own`. |
| `ownName` | The words before the ringed record's offset, as "this line". |
| `span`, `record` | Where a span and a record lead; null for the ringed record. |
| `format` | Formats durations; `formatMs` when left out. |

### DotChart

One dot per request, run, or statement: time against duration on a logarithmic scale. Dragging a box picks a time span
and a band of durations.

| Prop | What it is |
| --- | --- |
| `title`, `summary` | A short name for the surface, and the sentence a screen reader hears for the whole chart. |
| `dots` | `Dot[]`: `id`, `at`, `value` (milliseconds), `tone` (`ok`, `slow`, `failed`), `detail`. |
| `from`, `to` | The time axis, as ISO instants. |
| `format` | Formats durations; `formatMs` when left out. |
| `line` | A line across the chart, as `{ value, label: "p95" }`. |
| `dot` | `LeadOf<Dot>`: usually the trace or the run. |
| `pick`, `onPick` | The picked box (`BandPick`: `from`, `to`, `low`, `high`) and the callback. |
| `height`, `tallest` | The least height (220), and the most it grows. |
| `lowest` | The shortest duration the axis reaches down to, in milliseconds. Left out, it reaches below 1 ms. |

The axis is labelled at 1-3-10 steps up to 5 minutes, then at 10 and 30 minutes and whole hours up to a day. Job runs,
which take minutes or hours, set `lowest` to half their shortest run, so they spread over the chart rather than crowd
its top.

`DurationChart` (`traces/DurationChart.tsx`) and `RunDots` (`jobs/RunDots.tsx`) are thin wrappers. `DurationChart`
takes `href`, the address of a trace's page with the range kept, so each dot is a link to it. A run's dot
opens it in the job's Runs area; a run older than the 200 the page lists opens Runs over the second it started in.

### HeatMap

Cells of time against a bucket, coloured by count from fewer to more, as every request's duration by step or a week
of waits by hour. Dragging across cells picks a time span and the rows it covers.

| Prop | What it is |
| --- | --- |
| `title` | What the map shows. |
| `columns` | `HeatColumn[]`: `from`, `to` of each step, oldest first, as the server bucketed it. |
| `rows` | `HeatRow[]`: `key`, `label`, and an optional `code` (SQL Server's own name), top to bottom. |
| `counts` | One list per row, one count per column; `null` where there is no data. |
| `format` | Formats a count, as `96 requests`. |
| `cell` | `LeadOf<HeatCell>`: the slice the cell stands for (`row`, `column`, `rowIndex`, `columnIndex`, `count`). |
| `describe` | More readout lines for a cell, as its share of the step or its head blocker. |
| `line` | A line through one row per column, as the 95th percentile (`{ label, rows }`). |
| `pick`, `onPick` | The picked cells (`CellPick`: `from`, `to`, `rows`) and the callback. |
| `labelWidth`, `height`, `tallest` | The width of the row labels (90), the least height (18 a row), and the most it grows. |

### DayGrid

One cell per day, coloured by its worst state (`critical`, `warning`, `advice`, `ok`, `none`), with how many, today
last.

| Prop | What it is |
| --- | --- |
| `title` | What the grid shows. |
| `days` | `GridDay[]`: `date` (`2026-11-10`), `state`, `count`, `words` ("2 alerts, worst warning"). |
| `day` | `LeadOf<GridDay>`: the day's slice. |
| `label` | A cell's small label; the day of the month, and "Now" for today, when left out. |
| `art` | A drawing for a cell, such as its weather. |
| `className` | More classes for the list, to set how many cells a row holds. A week or less always sits in one row. |
| `selected` | The picked day, as `2026-11-10`, whose slice the area below lists; outlined, `aria-current`, and "picked" in its readout. |

`WeatherDays` (`alerts/WeatherDays.tsx`) is a thin wrapper; a day opens the Alerts screen's slice of that day.

### RankedBars

Where time or space goes, largest first, with a tick where each one usually is. The server ranks the items; the
instrument draws them in the order given.

| Prop | What it is |
| --- | --- |
| `title` | What the bars show, as "Where the time goes". |
| `items` | `RankedItem[]`: `key`, `label`, `detail`, `badge` (as "N+1"), `value`, `usual`, `tone` (`accent`, `warning`, `critical`). |
| `format` | Formats a value. |
| `max` | The value of a full bar; the largest value or usual when left out. |
| `bar` | `LeadOf<RankedItem>`: the dependency, statement, or file. |
| `shares` | Whether the readout says each bar's share of all of them; true when left out, false for values that are not parts of a whole, as a volume's fullness. |
| `mono` | Whether the names are code, as SQL Server's wait types, drawn in mono; false when left out. |

In a card narrower than 440 px the bars stack: the name and value on one line, the detail under it, and the bar
under that; a long name wraps instead of being cut.

### DataTable

A table whose every column sorts on the server. Each column has a priority, and the lowest go first on narrow screens:
priority 1 always shows, 2 goes below 720 pixels of table width, 3 below 1100.

| Prop | What it is |
| --- | --- |
| `label` | What the table lists; names the table. |
| `columns` | `TableColumn<T>[]`: `key` (the server's sort name), `title`, `cell`, `priority`, `align`, `sortable`, `firstDirection`, `main` (the column that holds the row's link). |
| `rows`, `rowKey` | The rows in the server's order, and each row's key. |
| `row` | `LeadOf<T>`: the item's own page. A click anywhere on the row opens it. |
| `sort` | The order the rows came in (`TableSort`: `key`, `direction`), or null. |
| `onSort`, `sortHref` | How a heading asks for its order: a callback, an address, or both. |
| `selected` | The key of the row opened beside the table; it carries `aria-current`, as a plain table has no selection. |
| `empty` | What shows without rows. |
| `rowId` | A row's ID, for a link that points at it, such as an alert's `#container-shop-worker`. |
| `rowClass` | More classes for a row, such as the severity of its open alert. |

`useSortParam(key = "sort", fallback)` keeps the order in the address as `sort=p95.desc` and gives `sort`, `setSort`,
and `sortHref`. The screen sends the order to the server.

### Waterfall

Spans in time: one row each, indented under their parents, with folded runs (ADR 0056), N+1 badges, the critical path
bold and marked, exceptions as red ticks, each span's own work light and its wait on the spans under it solid (its
readout says both), its time in its bar, round times on the axis, a failed span hatched and ending in a red dot,
guides for each level of the tree, and a minimap on top that zooms the timeline. Drag across the minimap to pick a
window; its window takes the arrows (left and right move it, up narrows it, down widens it), and Home or Escape shows
the whole trace.

| Prop | What it is |
| --- | --- |
| `rows` | `WaterfallRow[]`: span rows (`WaterfallSpan`) and note rows (`WaterfallNote`, for words and controls). |
| `start`, `durationMs` | When the trace started and how long it took. |
| `selected` | The span shown beside the waterfall. |
| `span` | `LeadOf<WaterfallSpan>`: usually an action that shows the span beside the waterfall. |
| `minimap` | Whether to draw the minimap; true when left out. |
| `zoom`, `onZoom` | The zoomed window, as shares from 0 to 1, when the screen keeps it in the address. |
| `label` | The list's name; "Spans" when left out. |
| `moments` | `WaterfallMoment[]`: moments of the whole trace (`at`, `label`, `tone`), a flag above the rows and a line across each. |

A `WaterfallSpan` has `key`, `spanId`, `name`, `who`, `color`, `start`, `end`, `depth`, `time`, and optionally
`timeTitle`, `failed`, `critical`, `folded`, `note` (inside the mark), `badges` (beside it), `tag`, `exceptions`,
`twist` (`{ open, label, onToggle }`), `anchored`, and `heading`. `traces/spanRows.ts` turns a trace's span into one.
`traces/Waterfall.tsx` and Console's `TraceWaterfall` are wrappers.

## Picks

Dragging picks a window or cells. The pick filters the area below the instrument and shows as a chip that clears it.
It never changes the shared time range by itself; **Use as range** does that on purpose (ADR 0022).

```tsx
const { pick, setPick, clear, asRange } = usePick(cellPick, "cells");

<Instrument
  title="Waits by hour"
  note="heat map · seconds waited in each hour"
  help="…"
  tools={pick && <PickChip label={pickWords(pick)} onClear={clear} onUseAsRange={asRange} />}
>
  <HeatMap … pick={pick} onPick={setPick} />
</Instrument>
```

- `usePick(codec, key = "pick", { within })` keeps the pick in the address, so Back, a reload, and a shared link show
  it. Each instrument on one screen that picks uses a key of its own.
- `within` is the window the instrument shows. A pick that shares no time with it, as one left in the address after
  the range changed, is no pick and leaves the address; any overlap keeps it, since a chart's first aligned step may
  start before the range does. Left out, or null while the window is not known, it keeps the pick. A service's routes,
  a route's box, and the box on the trace list's duration chart use the range's window as the page opened; a server's
  waits use the window the heat map answered.
- The codecs are `timePick` (`from~to`), `bandPick` (`from~to~low~high`), and `cellPick` (`from~to~row,row`).
  `cellCodec(true)` is `cellPick` that also takes a window alone as every row, as a service's Routes does. An edited
  value that is not a pick reads as none, a row key the browser cannot decode, such as `%E0`, included.
- `asRange()` sets `from` and `to` to the pick's window, drops `range` and `around`, and drops the pick.
- The screen's data hook reads the pick and sends it to the server as a filter of the area below.

## Steps

`useSteps()` measures the plot's width and says how many steps to ask the server for, and whether it has measured: one step per 6 pixels, within
`stepBounds` (12 to 180; 180 is the most points the server answers for a detail chart, `MetricWindow.DetailPoints`,
from the rollups of ADR 0015).

```tsx
const { ref, steps, measured } = useSteps<HTMLDivElement>();
const heat = useMetricData(`heat-${service}`, (signal) => read(service, steps, signal), {
  choices: String(steps),
  waiting: !measured,
});

return <div ref={ref}>{heat && <HeatMap … />}</div>;
```

The read waits until the width is measured, so it asks once at the steps the plot has room for rather than once at a
guess and again.

`stepWidth(lengthMs, steps)` gives the step the server reads for a window and a number of steps: the shortest of 1, 5,
15, or 30 minutes up to six hours, or of 1, 3, 6, 12, or 24 hours beyond, the same rule as `MetricWindow.StepFor`.

## Sizes

- **Width.** Instruments fill the width they get; there is no fixed maximum width.
- **Height.** `height` is an instrument's least height. With `tallest`, it grows to a third of the window's height
  (`heightShare`) up to that limit, so a tall screen shows more detail rather than more empty space
  (`useInstrumentHeight`). A time chart in a tile also grows to fill a taller tile.
- **Pairs.** `InstrumentPair` puts two instruments that belong together, such as a heat map and its table, side by
  side from 1920 pixels and one below the other on narrower screens. `columns` sets how the room is shared, as
  `"2fr 1fr"`.
- **Cards.** `Instrument` is the card an instrument sits in: its name in small capitals, a line on how to read it, the
  question mark with `help`, and `tools` at the right.

## An example: a route's requests

```tsx
const params = useSearchParams()[0];
const { pick, setPick, clear, asRange } = usePick(bandPick);

<Instrument
  title="Each request"
  note="time against duration · every failed and slow one, a sample of the rest"
  help="Each dot is one request. Drag a box to list the requests in it below."
  tools={pick && <PickChip label={bandWords(pick)} onClear={clear} onUseAsRange={asRange} />}
>
  <DotChart
    title="Each request"
    dots={requests.dots}
    from={window.from}
    to={window.to}
    line={{ value: requests.p95Ms, label: "p95" }}
    dot={(dot) => ({ href: carryTime(`/traces/${dot.id}`, params), says: "Click to open the trace" })}
    pick={pick}
    onPick={setPick}
    tallest={420}
  />
</Instrument>
```
