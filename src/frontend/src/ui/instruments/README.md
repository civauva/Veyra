# Instruments

The shared charts, grids, and tables of ADR 0058: `TimeChart`, `DotChart`, `HeatMap`, `DayGrid`, `Waterfall`,
`RankedBars`, `DataTable`, `Spark` (a small line in a row or a card), `CountSpark` (counts drawn small as bars or dots),
and `SpanStrip` (a request drawn small), with the mark contract (`marks.tsx`, `deadMarks.ts`), picks kept in the address
(`picks.ts`, `PickChip`), steps and sizes (`size.ts`, `InstrumentPair`), and the card they sit in (`Instrument`).
Screens import them from `index.ts` and never draw a chart of their own; `noOwnCharts.test.ts` fails when one does, and
lists the pictures that are not charts, each with its reason.

How to use them: [`docs/guides/instruments.md`](../../../../../docs/guides/instruments.md).
