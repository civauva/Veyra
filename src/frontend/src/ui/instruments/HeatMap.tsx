import { useMemo, useRef, useState, type PointerEvent } from "react";

import { anchorOf, axisOf, momentOf } from "./format";
import { SvgMark, useOpenLead, type LeadOf } from "./marks";
import type { CellPick } from "./picks";
import { gappedPath, tickIndexes } from "./plot";
import { Readout } from "./Readout";
import { useBoxSize, useInstrumentHeight } from "./size";
import { useMarkCursor } from "./useMarkCursor";
import "./instruments.css";

/** One step of a heat map's time axis, as the server bucketed it. */
export interface HeatColumn {
  /** Its start, as an ISO instant. */
  from: string;
  /** Its end, as an ISO instant. */
  to: string;
}

/** One bucket of a heat map's other axis, such as a latency bucket or a kind of wait. */
export interface HeatRow {
  /** What the bucket is, unique on the map; picks name rows by it. */
  key: string;
  /** Its name, as "1 s" or "Lock". */
  label: string;
  /** A second, smaller name, as SQL Server's own `LCK_M_*`. */
  code?: string;
}

/** One cell, as a lead and a readout receive it. */
export interface HeatCell {
  /** Its row. */
  row: HeatRow;
  /** Its column. */
  column: HeatColumn;
  /** The row's place, from 0 at the top. */
  rowIndex: number;
  /** The column's place, from 0 for the oldest. */
  columnIndex: number;
  /** Its count; null where the server has no data. */
  count: number | null;
}

/** A line across the map, such as the 95th percentile, through one place per column. */
export interface HeatLine {
  /** What it is, as "p95". */
  label: string;
  /** Per column, the row it passes through, from 0 at the top; fractions fall between rows; null for none. */
  rows: (number | null)[];
}

/** Props for {@link HeatMap}. */
export interface HeatMapProps {
  /** What the map shows, as "Request durations"; it names the map and heads the summary screen readers hear. */
  title: string;
  /** The time axis, oldest first, as the server bucketed it. */
  columns: HeatColumn[];
  /** The other axis, top to bottom, as the server bucketed it. */
  rows: HeatRow[];
  /**
   * The counts, one list per row in the rows' order, one count per column; null where there is no data. The server
   * buckets them: a metric histogram's buckets per step, or counts per hour. Raw spans or lines are never bucketed in
   * the browser (ADR 0058).
   */
  counts: (number | null)[][];
  /** Formats a count for the readout and the summary, as `96 requests` or `41 min waited`. */
  format: (count: number) => string;
  /** Where a cell leads: its slice, listed in the area below. */
  cell: LeadOf<HeatCell>;
  /** More lines for a cell's readout, as its share of the step or its head blocker. */
  describe?: (cell: HeatCell) => string[];
  /** A line across the map, such as the 95th percentile; left out for none. */
  line?: HeatLine | null;
  /** The cells picked earlier, outlined; null or left out when none are. */
  pick?: CellPick | null;
  /** Called with the cells the person drags across; without it, dragging does nothing. */
  onPick?: (pick: CellPick) => void;
  /** How wide the row labels are, in pixels; 90 when left out, wider for SQL Server's own names. */
  labelWidth?: number;
  /** The least height in pixels; 18 pixels a row when left out. */
  height?: number;
  /** The most the map grows with the window's height, in pixels (ADR 0058); left out, it keeps its least height. */
  tallest?: number;
}

/** How many shades the counts fall into, from the faintest to the strongest. */
const shades = 6;

const axis = 20;

/**
 * Cells of time against a bucket (ADR 0058), each coloured by its count on a scale from fewer to more, as a week of
 * waits by hour or every request's duration by step. The data comes bucketed from the server. A cell opens its slice;
 * dragging across cells picks a time span and the rows it covers. The map is one Tab stop: the arrow keys move between
 * cells, left and right along the time axis and up and down between rows, the readout says each cell's count and what a
 * click opens, Enter opens it, and Escape hides the readout.
 */
export function HeatMap({
  title,
  columns,
  rows,
  counts,
  format,
  cell,
  describe,
  line = null,
  pick = null,
  onPick,
  labelWidth = 90,
  height: least,
  tallest,
}: HeatMapProps) {
  const frame = useRef<HTMLDivElement>(null);
  const { width } = useBoxSize(frame);
  const height = useInstrumentHeight(least ?? Math.max(120, rows.length * 18 + axis), tallest);
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null);
  const swallowClick = useRef(false);
  const open = useOpenLead();
  const plotLeft = labelWidth + 8;
  const plotWidth = Math.max(1, width - plotLeft - 4);
  const plotHeight = Math.max(1, height - axis);
  const cellWidth = plotWidth / Math.max(1, columns.length);
  const cellHeight = plotHeight / Math.max(1, rows.length);
  const gap = cellWidth > 6 ? 1.5 : 0.5;
  const highest = Math.max(0, ...counts.flat().map((count) => count ?? 0));
  const cells = useMemo(
    () =>
      rows.flatMap((row, rowIndex) =>
        columns.map((column, columnIndex) => ({
          row,
          column,
          rowIndex,
          columnIndex,
          count: counts[rowIndex]?.[columnIndex] ?? null,
        })),
      ),
    [rows, columns, counts],
  );
  const leads = useMemo(() => cells.map((one) => cell(one)), [cells, cell]);
  const cursor = useMarkCursor({
    count: cells.length,
    columns: columns.length,
    onOpen: (index) => {
      const lead = leads[index];

      if (lead) {
        open(lead);
      }
    },
  });
  const shown = cursor.active === null ? null : cells[cursor.active];
  const first = columns[0]?.from ?? "";
  const last = columns.at(-1)?.to ?? "";
  const ticks = tickIndexes(columns.length, plotWidth, 8);
  const pickedRows = pick
    ? rows.map((row, index) => (pick.rows.includes(row.key) ? index : -1)).filter((i) => i >= 0)
    : [];
  const pickedColumns = pick
    ? columns.map((column, index) => (within(column, pick) ? index : -1)).filter((index) => index >= 0)
    : [];
  const summary = `${title}: ${rows.length} rows by ${columns.length} steps, most in one cell ${format(highest)}.`;

  /** The cell under a place, by index, or null outside the cells. */
  function cellAt(event: PointerEvent): number | null {
    const box = frame.current?.getBoundingClientRect();
    const x = event.clientX - (box?.left ?? 0) - plotLeft;
    const y = event.clientY - (box?.top ?? 0);
    const column = Math.floor(x / cellWidth);
    const row = Math.floor(y / cellHeight);

    if (column < 0 || column >= columns.length || row < 0 || row >= rows.length) {
      return null;
    }

    return row * columns.length + column;
  }

  function pressed(event: PointerEvent<HTMLDivElement>) {
    cursor.surface.onPointerDown(event);

    const at = cellAt(event);

    if (onPick && event.button === 0 && at !== null) {
      setDrag({ start: at, end: at });
    }
  }

  function moved(event: PointerEvent<HTMLDivElement>) {
    const at = cellAt(event);

    if (!drag || at === null) {
      return;
    }

    if (at !== drag.end) {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setDrag({ ...drag, end: at });
    }
  }

  function released() {
    if (!drag) {
      return;
    }

    setDrag(null);

    if (drag.start === drag.end || !onPick) {
      return;
    }

    swallowClick.current = true;
    onPick(pickOf(drag.start, drag.end, rows, columns));
  }

  const box = drag ? boxOf(drag.start, drag.end, columns.length) : null;

  return (
    <div className={onPick ? "ins-heat ins-pickable" : "ins-heat"} data-instrument="heat-map">
      <div
        ref={frame}
        className="ins-plot"
        style={{ height }}
        role="application"
        aria-roledescription="heat map"
        aria-label={`${title}: use the arrow keys to read each cell`}
        {...cursor.surface}
        onPointerDown={pressed}
        onPointerMove={moved}
        onPointerUp={released}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => {
          if (!drag) {
            cursor.setActive(null);
          }
        }}
        onClickCapture={(event) => {
          if (swallowClick.current) {
            swallowClick.current = false;
            event.stopPropagation();
            event.preventDefault();
          }
        }}
      >
        <svg width={width} height={height} role="img" aria-label={summary}>
          {rows.map((row, index) => (
            <text
              key={row.key}
              className="chart-axis value"
              x={labelWidth}
              y={(index + 0.5) * cellHeight + 4}
              textAnchor="end"
            >
              {row.label}
              {row.code && <tspan className="ins-code"> {row.code}</tspan>}
            </text>
          ))}
          {ticks.map((index, place) => {
            const column = columns[index];

            return column ? (
              <text
                key={index}
                className="chart-axis time"
                x={plotLeft + index * cellWidth}
                y={height - 4}
                textAnchor={anchorOf(place, ticks.length)}
              >
                {axisOf(column.from, first, last)}
              </text>
            ) : null;
          })}
        </svg>
        <svg className="ins-marks" width={width} height={height} role="group" aria-label={`${title}: cells`}>
          {cells.map((one, index) => {
            const words = `${one.row.label}, ${momentOf(one.column.from, first, last)}: ${
              one.count === null ? "no data" : format(one.count)
            }`;

            return (
              <SvgMark
                key={`${one.row.key} ${one.column.from}`}
                kind="cell"
                lead={leads[index] ?? null}
                label={words}
                id={cursor.idOf(index)}
                className={`ins-cell ins-heat-${shadeOf(one.count, highest)}${cursor.active === index ? " active" : ""}`}
                onShow={(how) => cursor.show(index, how)}
                onBeforeOpen={() => cursor.shouldOpen(index)}
              >
                <rect
                  x={plotLeft + one.columnIndex * cellWidth + gap / 2}
                  y={one.rowIndex * cellHeight + gap / 2}
                  width={Math.max(0.5, cellWidth - gap)}
                  height={Math.max(0.5, cellHeight - gap)}
                  rx={Math.min(2, cellWidth / 4)}
                />
              </SvgMark>
            );
          })}
          {line && (
            <path
              className="ins-line"
              d={stepsOf(line, plotLeft, cellWidth, cellHeight)}
              fill="none"
              aria-hidden="true"
            />
          )}
          {pickedRows.length > 0 && pickedColumns.length > 0 && (
            <rect
              className="ins-picked-cells"
              x={plotLeft + (pickedColumns[0] ?? 0) * cellWidth}
              y={(pickedRows[0] ?? 0) * cellHeight}
              width={pickedColumns.length * cellWidth}
              height={pickedRows.length * cellHeight}
              rx={3}
            />
          )}
          {box && (
            <rect
              className="ins-drag"
              x={plotLeft + box.column * cellWidth}
              y={box.row * cellHeight}
              width={box.columns * cellWidth}
              height={box.rows * cellHeight}
              rx={3}
            />
          )}
        </svg>
        {shown && cursor.active !== null && (
          <Readout
            title={`${momentOf(shown.column.from, first, last)}–${momentOf(shown.column.to, first, last)} · ${shown.row.label}`}
            lines={[
              { name: shown.count === null ? "No data" : format(shown.count), value: "" },
              ...(describe?.(shown) ?? []).map((text) => ({ name: text, value: "" })),
            ]}
            says={leads[cursor.active]?.says}
            x={plotLeft + (shown.columnIndex + 1) * cellWidth}
            y={shown.rowIndex * cellHeight}
            width={width}
          />
        )}
      </div>
      <p className="ins-scale" aria-hidden="true">
        fewer
        {Array.from({ length: shades }, (_, index) => (
          <i key={index} className={`ins-heat-${index + 1}`} />
        ))}
        more
      </p>
    </div>
  );
}

/**
 * The shade of a count, from 1 for the fewest to {@link shades} for the most, on a square-root scale so a few busy
 * cells do not wash out the rest; 0 for none, and `none` where there is no data.
 */
function shadeOf(count: number | null, highest: number): string {
  if (count === null) {
    return "none";
  }

  if (count <= 0 || highest <= 0) {
    return "0";
  }

  return String(Math.max(1, Math.ceil(Math.sqrt(count / highest) * shades)));
}

/** Whether a column lies inside a pick's window. */
function within(column: HeatColumn, pick: CellPick): boolean {
  return Date.parse(column.from) >= Date.parse(pick.from) && Date.parse(column.to) <= Date.parse(pick.to);
}

/** The box of cells between two cells, as its top-left cell and its size. */
function boxOf(start: number, end: number, columnCount: number) {
  const rowA = Math.floor(start / columnCount);
  const rowB = Math.floor(end / columnCount);
  const columnA = start % columnCount;
  const columnB = end % columnCount;

  return {
    row: Math.min(rowA, rowB),
    column: Math.min(columnA, columnB),
    rows: Math.abs(rowB - rowA) + 1,
    columns: Math.abs(columnB - columnA) + 1,
  };
}

/** The pick a box of cells stands for: the time from its first column's start to its last column's end, and its rows. */
function pickOf(start: number, end: number, rows: HeatRow[], columns: HeatColumn[]): CellPick {
  const box = boxOf(start, end, columns.length);

  return {
    from: columns[box.column]?.from ?? "",
    to: columns[box.column + box.columns - 1]?.to ?? "",
    rows: rows.slice(box.row, box.row + box.rows).map((row) => row.key),
  };
}

/** The line through each column's place, a step across the column, with gaps where a column has none. */
function stepsOf(line: HeatLine, plotLeft: number, cellWidth: number, cellHeight: number): string {
  return gappedPath(
    line.rows.map((row, index): [number, number][] | null => {
      if (row === null) {
        return null;
      }

      const y = (row + 0.5) * cellHeight;

      return [
        [plotLeft + index * cellWidth, y],
        [plotLeft + (index + 1) * cellWidth, y],
      ];
    }),
  );
}
