import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { formatMs } from "./format";
import { Mark, type LeadOf } from "./marks";
import { Readout } from "./Readout";
import "./instruments.css";

/** A twist that hides or shows what is under a row: a span's children, or a folded row's runs. */
export interface WaterfallTwist {
  /** Whether what is under the row shows. */
  open: boolean;
  /** What the twist does, for screen readers, as "Hide the 2 spans under POST /payments". */
  label: string;
  /** Hides or shows it. */
  onToggle: () => void;
}

/** One span of a waterfall, or a folded row of runs alike (ADR 0056). */
export interface WaterfallSpan {
  /** Says this row is a span. */
  kind: "span";
  /** Unique among the rows; a span and a run of it may share a span ID. */
  key: string;
  /** The span's ID; the selected row is the one whose ID is `selected`. */
  spanId: string;
  /** What it did, as "POST /charges". */
  name: string;
  /** Who did it, drawn small after the name, as the service. */
  who?: string;
  /** The service's colour, a CSS value. */
  color: string;
  /** When it started, in milliseconds since the epoch. */
  start: number;
  /** When it ended, in milliseconds since the epoch; for a folded row, when its last run ended. */
  end: number;
  /** How deep it sits under the root, from 0. */
  depth: number;
  /** Its duration as the row's end says it; for a folded row, the runs' time together. */
  time: string;
  /** More about the time, on hover, as "1.2 s together, 98 ms each in the middle". */
  timeTitle?: string;
  /** Whether it failed: its bar and time are red. */
  failed?: boolean;
  /** Whether it is on the critical path: its bar is bold and it carries the critical path's mark. */
  critical?: boolean;
  /** Whether the row stands for many runs alike: its bar is striped. */
  folded?: boolean;
  /** Words inside the span's mark after its name, as " · parent not received" or " · slowest". */
  note?: ReactNode;
  /** Badges beside the mark, as "×12" and "N+1". */
  badges?: ReactNode;
  /** Its kind in a word, as "client"; left out for internal spans. */
  tag?: string;
  /** Exceptions, as moments in milliseconds since the epoch, marked red on the bar. */
  exceptions?: number[];
  /** The twist that hides or shows what is under it; left out for a row with nothing under it. */
  twist?: WaterfallTwist | null;
  /**
   * Whether the row carries `data-span` with its span ID, so a screen can bring it into view; true when left out. An
   * open folded row leaves it to its first run, which has the same ID.
   */
  anchored?: boolean;
  /** Whether the row only heads the runs shown under it, so it is never marked as the chosen span. */
  heading?: boolean;
}

/** A row of words or controls between spans, such as "Show 50 more of 120" under a folded row's runs. */
export interface WaterfallNote {
  /** Says this row is a note. */
  kind: "note";
  /** Unique among the rows. */
  key: string;
  /** How deep it sits, as the rows it belongs to. */
  depth: number;
  /** Its words and controls. */
  content: ReactNode;
}

/** One row of a waterfall. */
export type WaterfallRow = WaterfallSpan | WaterfallNote;

/** A zoomed window of the trace, as shares of its length from 0 to 1. */
export interface WaterfallZoom {
  /** Where the window starts. */
  from: number;
  /** Where it ends. */
  to: number;
}

/** Props for {@link Waterfall}. */
export interface WaterfallProps {
  /** What the rows are, for screen readers; "Spans" when left out. */
  label?: string;
  /** The rows, top to bottom, in the server's tree order. */
  rows: WaterfallRow[];
  /** When the trace started, in milliseconds since the epoch. */
  start: number;
  /** How long the trace took, in milliseconds. */
  durationMs: number;
  /** The span shown beside the waterfall, or null. */
  selected: string | null;
  /** Where a span leads: usually an action that shows it beside the waterfall. */
  span: LeadOf<WaterfallSpan>;
  /** Whether to draw the minimap that zooms the waterfall; true when left out. */
  minimap?: boolean;
  /** The zoomed window when the screen keeps it, as in the address; the waterfall keeps its own when left out. */
  zoom?: WaterfallZoom | null;
  /** Called with a new window, or null for the whole trace, when the screen keeps the zoom. */
  onZoom?: (zoom: WaterfallZoom | null) => void;
}

/** The least share of the trace a zoom shows, so a window never shrinks to nothing. */
const leastZoom = 0.01;

/**
 * Spans in time (ADR 0058, ADR 0056): one row each, indented under their parents, on a timeline of the whole trace.
 * Bars take each service's colour; failed spans are red with their exceptions marked; the critical path is bold and
 * marked; ten or more runs alike are one striped row with its badges. The minimap above draws every row and zooms the
 * timeline: drag across it to pick a window, or use the arrow keys on its window. Each span's name is its mark, which
 * usually shows the span beside the waterfall.
 *
 * The span marks are one Tab stop: the up and down arrows move between them, the right arrow opens a row's twist and
 * the left arrow closes it, Enter opens a span, and Escape leaves the rows. The pointer or the focus on a row shows its
 * start, its duration, and what a click opens.
 */
export function Waterfall({
  label = "Spans",
  rows,
  start,
  durationMs,
  selected,
  span,
  minimap = true,
  zoom: kept,
  onZoom,
}: WaterfallProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [ownZoom, setOwnZoom] = useState<WaterfallZoom | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const zoom = kept === undefined ? ownZoom : kept;
  const setZoom = (next: WaterfallZoom | null) => (onZoom ? onZoom(next) : setOwnZoom(next));
  const length = Math.max(durationMs, 0.001);
  const from = zoom?.from ?? 0;
  const to = zoom?.to ?? 1;
  const at = (time: number) => (((time - start) / length - from) / Math.max(leastZoom, to - from)) * 100;
  const spans = rows.filter((row): row is WaterfallSpan => row.kind === "span");
  const leads = new Map(spans.map((row) => [row.key, span(row)]));
  const leading = spans.filter((row) => leads.get(row.key));
  const roving = leading.find((row) => !row.heading && row.spanId === selected) ?? leading[0];
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  function keyed(event: KeyboardEvent<HTMLUListElement>) {
    const marks = [
      ...(frame.current?.querySelectorAll<HTMLElement>(".ins-wf-rows [data-mark=span]:not([data-lead=none])") ?? []),
    ];
    const current = marks.indexOf(document.activeElement as HTMLElement);

    if (event.key === "Escape") {
      event.preventDefault();
      frame.current?.focus();

      return;
    }

    if (current < 0) {
      return;
    }

    const row = spans.find((one) => one.key === marks[current]?.closest("li")?.dataset.key);

    if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && row?.twist) {
      const wantOpen = event.key === "ArrowRight";

      if (row.twist.open !== wantOpen) {
        event.preventDefault();
        row.twist.onToggle();
      }

      return;
    }

    const next = stepTo(event.key, current, marks.length - 1);

    if (next !== null) {
      event.preventDefault();
      marks[next]?.focus();
    }
  }

  return (
    <div className="ins-wf" data-instrument="waterfall" ref={frame} tabIndex={-1} data-surface="">
      {minimap && spans.length > 1 && (
        <Minimap rows={spans} start={start} length={length} zoom={zoom} onZoom={setZoom} />
      )}
      <div className="ins-wf-row ins-wf-head" aria-hidden="true">
        <span>Span</span>
        <span className="ins-wf-ticks">
          {ticks.map((tick) => (
            <span key={tick} style={{ left: `${tick * 100}%` }}>
              {tick === 0 && from === 0 ? "0" : formatMs(length * (from + (to - from) * tick))}
            </span>
          ))}
        </span>
        <span className="ins-wf-time">Time</span>
      </div>
      <ul className="ins-wf-rows" aria-label={label} onKeyDown={keyed}>
        {rows.map((row) => {
          if (row.kind === "note") {
            return (
              <li key={row.key} className="ins-wf-row ins-wf-note" data-controls="">
                <span style={{ paddingLeft: `${row.depth * 14 + 20}px` }}>{row.content}</span>
              </li>
            );
          }

          const lead = leads.get(row.key) ?? null;
          const left = Math.max(0, at(row.start));
          const right = Math.min(100, at(row.end));
          const outside = right < 0 || left > 100;
          const width = Math.max(0.25, right - left);
          const isSelected = !row.heading && row.spanId === selected;

          return (
            <li
              key={row.key}
              data-key={row.key}
              data-span={row.anchored === false ? undefined : row.spanId}
              className={[
                "ins-wf-row",
                isSelected ? "selected" : "",
                row.failed ? "failed" : "",
                row.folded ? "folded" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onPointerEnter={() => setHovered(row.key)}
              onPointerLeave={() => setHovered(null)}
            >
              <span className="ins-wf-name" style={{ paddingLeft: `${row.depth * 14}px` }}>
                {row.twist ? (
                  <button
                    type="button"
                    className="ins-wf-twist"
                    data-control=""
                    tabIndex={-1}
                    aria-expanded={row.twist.open}
                    aria-label={row.twist.label}
                    onClick={row.twist.onToggle}
                  >
                    {row.twist.open ? "▾" : "▸"}
                  </button>
                ) : (
                  <span className="ins-wf-twist" />
                )}
                {row.critical ? (
                  <i className="ins-wf-critical on" title="On the critical path" />
                ) : (
                  <i className="ins-wf-critical" aria-hidden="true" />
                )}
                <i className="ins-wf-swatch" style={{ background: row.color }} aria-hidden="true" />
                <Mark
                  kind="span"
                  lead={lead}
                  className="ins-wf-pick"
                  pressed={isSelected}
                  tabIndex={row.key === roving?.key ? 0 : -1}
                  onShow={() => setHovered(row.key)}
                >
                  {row.name}
                  {row.note}
                </Mark>
                {row.who && <small className="ins-wf-who">{row.who}</small>}
                {row.tag && <span className="ins-wf-tag">{row.tag}</span>}
                {row.badges}
              </span>
              <span className="ins-wf-track" aria-hidden={hovered === row.key ? undefined : "true"}>
                {[0.25, 0.5, 0.75].map((tick) => (
                  <i key={tick} className="ins-wf-grid" style={{ left: `${tick * 100}%` }} />
                ))}
                {!outside && (
                  <span
                    className={[
                      "ins-wf-bar",
                      row.failed ? "failed" : "",
                      row.critical ? "critical" : "",
                      row.folded ? "folded" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    style={
                      { left: `${left}%`, width: `${Math.min(width, 100 - left)}%`, "--c": row.color } as CSSProperties
                    }
                  />
                )}
                {(row.exceptions ?? []).map((moment) => {
                  const place = at(moment);

                  return place < 0 || place > 100 ? null : (
                    <i key={moment} className="ins-wf-exception" style={{ left: `${place}%` }} />
                  );
                })}
                {hovered === row.key && (
                  <Readout
                    title={row.name}
                    lines={[
                      ...(row.who ? [{ name: row.who, value: "" }] : []),
                      { name: "Starts at", value: `+${formatMs(Math.max(0, row.start - start))}` },
                      { name: row.folded ? "Together" : "Took", value: row.time },
                    ]}
                    says={lead?.says}
                    side={left > 50 ? "right" : "left"}
                  />
                )}
              </span>
              <span className={row.failed ? "ins-wf-time failed" : "ins-wf-time"} title={row.timeTitle}>
                {row.time}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The span an arrow, Home, or End moves to, or null for any other key. */
function stepTo(key: string, at: number, last: number): number | null {
  switch (key) {
    case "ArrowDown":
      return Math.min(last, at + 1);
    case "ArrowUp":
      return Math.max(0, at - 1);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/** Props for {@link Minimap}. */
interface MinimapProps {
  /** Every span row, drawn one line each. */
  rows: WaterfallSpan[];
  /** When the trace started, in milliseconds since the epoch. */
  start: number;
  /** How long it took, in milliseconds. */
  length: number;
  /** The zoomed window, or null for the whole trace. */
  zoom: WaterfallZoom | null;
  /** Zooms to a window, or back to the whole trace. */
  onZoom: (zoom: WaterfallZoom | null) => void;
}

/** How tall the minimap draws, in pixels. */
const minimapHeight = 40;

/**
 * The whole trace in small above the waterfall (VEY-181 sketch a3): every row as a thin line, and the zoomed window as
 * a box. Dragging across it picks a window; its window takes the keyboard: the left and right arrows move it, the up
 * arrow narrows it and the down arrow widens it, and Home or Escape shows the whole trace again.
 */
function Minimap({ rows, start, length, zoom, onZoom }: MinimapProps) {
  const strip = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const from = zoom?.from ?? 0;
  const to = zoom?.to ?? 1;
  const lineHeight = Math.max(1, Math.min(3, (minimapHeight - 6) / Math.max(1, rows.length)));
  const step = (minimapHeight - 6) / Math.max(1, rows.length);

  function shareOf(event: PointerEvent): number {
    const box = strip.current?.getBoundingClientRect();

    return Math.min(1, Math.max(0, (event.clientX - (box?.left ?? 0)) / Math.max(1, box?.width ?? 1)));
  }

  function settle(a: number, b: number) {
    const low = Math.min(a, b);
    const high = Math.max(a, b);

    if (high - low < leastZoom) {
      return;
    }

    onZoom(low <= 0 && high >= 1 ? null : { from: low, to: high });
  }

  function keyed(event: KeyboardEvent<HTMLDivElement>) {
    const width = to - from;
    const move = width * 0.1;
    let next: WaterfallZoom | null | undefined;

    switch (event.key) {
      case "ArrowLeft":
        next = { from: Math.max(0, from - move), to: Math.max(0, from - move) + width };
        break;
      case "ArrowRight":
        next = { from: Math.min(1, to + move) - width, to: Math.min(1, to + move) };
        break;
      case "ArrowUp":
        next = { from: from + width * 0.1, to: to - width * 0.1 };
        break;
      case "ArrowDown":
        next = { from: Math.max(0, from - width * 0.125), to: Math.min(1, to + width * 0.125) };
        break;
      case "Home":
      case "Escape":
        next = null;
        break;
      default:
        return;
    }

    event.preventDefault();

    if (next === null || next.to - next.from >= 0.999) {
      onZoom(null);
    } else if (next.to - next.from >= leastZoom) {
      onZoom(next);
    }
  }

  return (
    <div className="ins-wf-minimap">
      <div
        ref={strip}
        className="ins-wf-strip"
        onPointerDown={(event) => {
          if (event.button !== 0) {
            return;
          }

          event.currentTarget.setPointerCapture?.(event.pointerId);
          setDrag({ a: shareOf(event), b: shareOf(event) });
        }}
        onPointerMove={(event) => drag && setDrag({ ...drag, b: shareOf(event) })}
        onPointerUp={() => {
          if (drag) {
            settle(drag.a, drag.b);
            setDrag(null);
          }
        }}
        onPointerCancel={() => setDrag(null)}
        onDoubleClick={() => onZoom(null)}
      >
        <svg
          width="100%"
          height={minimapHeight}
          preserveAspectRatio="none"
          viewBox={`0 0 1000 ${minimapHeight}`}
          aria-hidden="true"
        >
          {rows.map((row, index) => (
            <rect
              key={row.key}
              className={row.failed ? "failed" : undefined}
              x={((row.start - start) / length) * 1000}
              y={3 + index * step}
              width={Math.max(2, ((row.end - row.start) / length) * 1000)}
              height={lineHeight}
              style={{ fill: row.failed ? undefined : row.color }}
            />
          ))}
        </svg>
        <div
          className="ins-wf-window"
          role="slider"
          tabIndex={0}
          data-control=""
          aria-label="Zoom the waterfall: the arrows move and resize the window, Home shows the whole trace"
          aria-valuemin={0}
          aria-valuemax={Math.round(length)}
          aria-valuenow={Math.round(length * from)}
          aria-valuetext={`${formatMs(length * from)} to ${formatMs(length * to)}`}
          style={{ left: `${from * 100}%`, width: `${(to - from) * 100}%` }}
          onKeyDown={keyed}
        />
        {drag && (
          <div
            className="ins-wf-drag"
            style={{ left: `${Math.min(drag.a, drag.b) * 100}%`, width: `${Math.abs(drag.b - drag.a) * 100}%` }}
          />
        )}
      </div>
      <div className="ins-wf-zoom">
        <span>{zoom ? `Zoomed to ${formatMs(length * from)}–${formatMs(length * to)}` : "Drag across to zoom"}</span>
        {zoom && (
          <button type="button" className="ins-wf-reset" data-control="" onClick={() => onZoom(null)}>
            Reset zoom
          </button>
        )}
      </div>
    </div>
  );
}
