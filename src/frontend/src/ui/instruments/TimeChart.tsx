import { useId, useRef, useState, type PointerEvent, type SyntheticEvent } from "react";

import { anchorOf, axisOf, clockOf, momentOf } from "./format";
import { Mark, SvgMark, useOpenLead, type Lead, type LeadOf } from "./marks";
import { gappedPath, tickIndexes } from "./plot";
import type { TimePick } from "./picks";
import { Readout } from "./Readout";
import { useBoxSize, useInstrumentHeight } from "./size";
import { useMarkCursor } from "./useMarkCursor";
import "./instruments.css";

/** One value of a series at a moment; null where there is no data, series as a gap rather than a zero. */
export interface TimePoint {
  /** The moment's start, as an ISO instant. */
  at: string;
  /** The value, or null. */
  value: number | null;
  /**
   * A colour for this value alone, as an hour tinted by its weather; the series' colour when left out. Bars use it;
   * lines keep the series' colour.
   */
  color?: string;
}

/** One line, or one layer of stacked bars, over time. Every series of a chart has the same moments. */
export interface TimeSeries {
  /** Its name in the legend and the readout. */
  name: string;
  /** Its colour, a CSS value such as `var(--accent)`. */
  color: string;
  /** Its values, oldest first, one per moment. */
  points: TimePoint[];
  /** The value the legend shows; the last value with data when left out. */
  latest?: number | null;
  /** Drawn dashed, as a usual or a forecast. */
  dashed?: boolean;
  /** Filled below the line. */
  filled?: boolean;
  /**
   * Where the series' legend entry leads (ADR 0058, "a legend entry shows only its series"): usually the same screen
   * with the series in the address, as `?program=<name>`, where the screen shows that series on its own. When the
   * address names a series the screen's answer does not hold, the screen says so and offers to clear it. Left out or
   * null, the entry is plain text: the chart never hides a series itself.
   */
  lead?: Lead | null;
}

/** One moment of a time chart, as a mark's lead receives it. */
export interface TimeMoment {
  /** Its place, from 0 for the oldest. */
  index: number;
  /** Its start, as an ISO instant. */
  at: string;
  /** Its end, as an ISO instant: the next moment's start, or one step after the last. */
  until: string;
  /** Each series' value there, in the series' order. */
  values: { name: string; value: number | null }[];
}

/** A change marked on the chart, such as a release or a deploy. */
export interface TimeChange {
  /** When it happened, as an ISO instant. */
  at: string;
  /** What it was, short, as "v2.4.1". */
  label: string;
  /** Where its mark leads, as the release's page; null or left out for a change that stands for nothing more. */
  lead?: Lead | null;
}

/** Props for {@link TimeChart}. */
export interface TimeChartProps {
  /** What the chart shows; it names the chart for screen readers and heads the summary they hear. */
  title: string;
  /** The series; they share the time axis. */
  series: TimeSeries[];
  /** Formats values for the axis, the legend, and the readout. */
  format(value: number): string;
  /** Lines, or bars stacked in the series' order, as counts per step are. */
  kind?: "lines" | "bars";
  /** The top of the scale; a round number above the highest value when left out. */
  max?: number;
  /** The least height of the plot in pixels, 170 when left out. In a taller tile the plot grows to fill it. */
  height?: number;
  /**
   * The most the plot grows with the window's height, in pixels (ADR 0058); left out, the plot keeps its least height
   * unless its tile is taller.
   */
  tallest?: number;
  /** Whether the chart is all its panel holds, so a range without data makes the panel empty (ADR 0054). */
  marksPanel?: boolean;
  /** Where a moment leads, such as the logs of that minute; left out or null, moments only show their values. */
  moment?: LeadOf<TimeMoment>;
  /**
   * What a moment says in words, as `Now: 10,000 records, 5.8% errors`: it names the moment's bar and heads the
   * readout. Left out, the moment's time heads the readout and a bar is named by its time and each series' value.
   */
  momentWords?: (moment: TimeMoment) => string;
  /** Changes to mark on the chart, such as releases. */
  changes?: TimeChange[];
  /** The window picked earlier, series shaded; null or left out when none is. */
  pick?: TimePick | null;
  /** Called with the window the person drags across; without it, dragging does nothing. */
  onPick?: (pick: TimePick) => void;
  /**
   * A window to shade behind the series, as the time an alert was open; drawn only, never a mark. The chart's summary
   * says it, as `label` from its start to its end, since a shape inside the picture is never read out. Null or left
   * out for none.
   */
  shade?: (TimePick & { label: string }) | null;
  /**
   * Levels to draw across the plot as dashed lines, as a rule's threshold: each in the scale, labelled, and said in
   * the chart's summary; drawn only, never a mark. Left out for none.
   */
  guides?: TimeGuide[];
}

/** A level drawn across a time chart, such as the count a rule alerts at. */
export interface TimeGuide {
  /** The value it stands at. */
  value: number;
  /** What it is, short, as "threshold 5"; drawn beside the line and said in the summary. */
  label: string;
  /** Its colour: red for a critical level, amber for a warning, blue for advice; the muted line when left out. */
  tone?: "bad" | "warn" | "advice";
}

const left = 48;
const right = 8;
const axis = 20;

/**
 * Lines or stacked bars over time (ADR 0058), with a value axis, a time axis, a legend with each series' latest value,
 * changes such as releases marked on it, and a window picked by dragging. It follows the width and the height of its
 * tile; gaps without data stay gaps; a range without data says so. A legend entry with a lead opens its series.
 *
 * The plot is one Tab stop: the arrow keys, Home, and End move through the moments, the readout shows each series'
 * value there and what a click opens, Enter opens the moment, and Escape hides the readout. Bars are marks a pointer
 * clicks; a moment of a line opens with a click on the plot.
 */
export function TimeChart({
  title,
  series,
  format,
  kind = "lines",
  max,
  height: least = 170,
  tallest,
  marksPanel = false,
  moment,
  momentWords,
  changes = [],
  pick = null,
  onPick,
  shade = null,
  guides = [],
}: TimeChartProps) {
  const plot = useRef<HTMLDivElement>(null);
  const size = useBoxSize(plot);
  const grown = useInstrumentHeight(least, tallest);
  const width = size.width;
  const height = Math.max(grown, size.height);
  const gradient = useId();
  const [drag, setDrag] = useState<{ x0: number; x1: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const open = useOpenLead();
  const points = series[0]?.points ?? [];
  const count = points.length;
  const values = series.flatMap((one) => one.points.flatMap((point) => (point.value === null ? [] : [point.value])));
  const highest = Math.max(
    kind === "bars" ? Math.max(0, ...points.map((_, index) => stackAt(series, index))) : Math.max(0, ...values),
    ...guides.map((guide) => guide.value),
  );
  const scaleTop = max ?? (highest > 0 ? niceTop(highest * 1.1) : 1);
  const labelled = valueLabels(scaleTop, format, max === undefined && highest === 0);
  const top = changes.length > 0 ? 22 : 8;
  const plotBottom = height - axis;
  const plotRight = width - right;
  const plotWidth = Math.max(1, plotRight - left);
  const band = plotWidth / Math.max(1, count);
  const first = Date.parse(points[0]?.at ?? "");
  const stepMs = count > 1 ? Date.parse(points[1]?.at ?? "") - first : 60_000;
  const x = (index: number) => {
    if (kind === "bars") {
      return left + (index + 0.5) * band;
    }

    return left + (count > 1 ? (index / (count - 1)) * plotWidth : 0);
  };
  const xAt = (time: number) => {
    const share = (time - first) / Math.max(1, stepMs);

    if (kind === "bars") {
      return left + share * band;
    }

    return left + (count > 1 ? (share / (count - 1)) * plotWidth : 0);
  };
  const y = (value: number) => plotBottom - (Math.min(value, scaleTop) / scaleTop) * (plotBottom - top);
  const ticks = tickIndexes(count, width - left, 7);
  const moments = points.map((_, index) => momentAt(series, index, stepMs));
  const leads = moments.map((one) => moment?.(one) ?? null);
  const cursor = useMarkCursor({
    count: values.length > 0 ? count : 0,
    start: "last",
    onOpen: (index) => {
      const lead = leads[index];

      if (lead) {
        open(lead);
      }
    },
  });
  const shown = cursor.active;
  // A shaded window is part of what the picture says, as a shape inside it is never read out.
  const firstAt = points[0]?.at ?? 0;
  const lastAt = points.at(-1)?.at ?? 0;
  const shaded = shade
    ? ` ${shade.label} from ${momentOf(shade.from, firstAt, lastAt)} to ${momentOf(shade.to, firstAt, lastAt)}.`
    : "";
  const summary = `${title}: ${series
    .map((one) => `${one.name} ${latestOf(one) === null ? "no data" : format(latestOf(one) as number)}`)
    .join(", ")}.${shaded}${guides.map((guide) => ` ${guide.label}.`).join("")}`;

  /** The moment nearest a place across the plot. */
  function nearest(clientX: number): number | null {
    const box = plot.current?.getBoundingClientRect();

    if (!box || count === 0) {
      return null;
    }

    const offset = clientX - box.left - left;
    const index = kind === "bars" ? Math.floor(offset / band) : Math.round((offset / plotWidth) * (count - 1));

    return Math.min(count - 1, Math.max(0, index));
  }

  function placeOf(event: PointerEvent): number {
    const box = plot.current?.getBoundingClientRect();

    return event.clientX - (box?.left ?? 0);
  }

  function pressed(event: PointerEvent<HTMLDivElement>) {
    cursor.surface.onPointerDown(event);

    if (onPick && event.button === 0 && count > 1) {
      const at = placeOf(event);

      setDrag({ x0: at, x1: at, moved: false });
    }
  }

  function moved(event: PointerEvent<HTMLDivElement>) {
    const index = nearest(event.clientX);

    if (values.length > 0 && index !== null) {
      cursor.show(index, event.pointerType);
    }

    if (!drag) {
      return;
    }

    const at = placeOf(event);
    const far = drag.moved || Math.abs(at - drag.x0) > 5;

    if (far && !drag.moved) {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    setDrag({ ...drag, x1: at, moved: far });
  }

  function released() {
    if (!drag) {
      return;
    }

    setDrag(null);

    if (!drag.moved || !onPick) {
      return;
    }

    swallowClick.current = true;

    const box = plot.current?.getBoundingClientRect();
    const low = nearest(Math.min(drag.x0, drag.x1) + (box?.left ?? 0)) ?? 0;
    const high = nearest(Math.max(drag.x0, drag.x1) + (box?.left ?? 0)) ?? count - 1;
    const from = moments[low]?.at;
    const to = moments[high]?.until;

    if (from && to) {
      onPick({ from, to });
    }
  }

  return (
    <div className={onPick ? "line-chart ins-time ins-pickable" : "line-chart ins-time"} data-instrument="time-chart">
      <div
        className="line-chart-plot ins-plot"
        ref={plot}
        style={{ minHeight: grown }}
        role="application"
        aria-roledescription="chart"
        aria-label={values.length > 0 ? `${title}: use the arrow keys to read each moment` : title}
        {...cursor.surface}
        tabIndex={values.length > 0 ? 0 : undefined}
        aria-activedescendant={kind === "bars" && shown !== null ? cursor.idOf(shown) : undefined}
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
        onClick={(event) => {
          const index = kind === "lines" ? nearest(event.clientX) : null;
          const lead = index === null ? null : leads[index];

          if (index !== null && lead && cursor.shouldOpen(index)) {
            open(lead);
          }
        }}
      >
        <svg width={width} height={height} role="img" aria-label={summary}>
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.25" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((share) => (
            <g key={share}>
              <line className="chart-grid" x1={left} x2={plotRight} y1={y(scaleTop * share)} y2={y(scaleTop * share)} />
              {labelled.has(share) && (
                <text className="chart-axis value" x={left - 6} y={y(scaleTop * share) + 4} textAnchor="end">
                  {share === 0 ? "0" : format(scaleTop * share)}
                </text>
              )}
            </g>
          ))}
          {shade && (
            <rect
              className="ins-shade"
              aria-hidden="true"
              x={Math.max(left, xAt(Date.parse(shade.from)))}
              y={top}
              width={Math.max(
                0,
                Math.min(plotRight, xAt(Date.parse(shade.to))) - Math.max(left, xAt(Date.parse(shade.from))),
              )}
              height={plotBottom - top}
            />
          )}
          {pick && (
            <rect
              className="ins-picked"
              x={Math.max(left, xAt(Date.parse(pick.from)))}
              y={top}
              width={Math.max(
                2,
                Math.min(plotRight, xAt(Date.parse(pick.to))) - Math.max(left, xAt(Date.parse(pick.from))),
              )}
              height={plotBottom - top}
              rx={4}
            />
          )}
          {kind === "lines" &&
            series.map((one, index) => {
              const path = gappedPath(
                one.points.map((point, index) => (point.value === null ? null : [[x(index), y(point.value)]])),
              );

              return (
                <g key={`${one.name}-${index}`} style={{ color: one.color }}>
                  {one.filled && path && <path d={areaPath(one, x, y, plotBottom)} fill={`url(#${gradient})`} />}
                  {path && (
                    <path
                      d={path}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={one.dashed ? 1.5 : 2}
                      strokeDasharray={one.dashed ? "5 4" : undefined}
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            })}
          {guides.map((guide) => (
            <g key={guide.label} className={`ins-guide ${guide.tone ?? ""}`} aria-hidden="true">
              <line x1={left} x2={plotRight} y1={y(guide.value)} y2={y(guide.value)} />
              <text className="ins-guide-label" x={plotRight - 4} y={y(guide.value) - 4} textAnchor="end">
                {guide.label}
              </text>
            </g>
          ))}
          {changes.map((change) => (
            <line
              key={`${change.at}-${change.label}`}
              className="ins-change"
              x1={xAt(Date.parse(change.at))}
              x2={xAt(Date.parse(change.at))}
              y1={top - 4}
              y2={plotBottom}
            />
          ))}
          {ticks.map((index, place) => {
            const point = points[index];

            return point ? (
              <text
                key={index}
                className="chart-axis time"
                x={x(index)}
                y={height - 4}
                textAnchor={anchorOf(place, ticks.length)}
              >
                {axisOf(point.at, points[0]?.at ?? point.at, points.at(-1)?.at ?? point.at)}
              </text>
            ) : null;
          })}
          {shown !== null && kind === "lines" && (
            <g className="chart-hover" aria-hidden="true">
              <line x1={x(shown)} x2={x(shown)} y1={top} y2={plotBottom} />
              {series.map((one, index) => {
                const value = one.points[shown]?.value ?? null;

                return value === null ? null : (
                  <circle key={index} cx={x(shown)} cy={y(value)} r={3.5} style={{ fill: one.color }} />
                );
              })}
            </g>
          )}
          {drag?.moved && (
            <rect
              className="ins-drag"
              x={Math.min(drag.x0, drag.x1)}
              y={top}
              width={Math.abs(drag.x1 - drag.x0)}
              height={plotBottom - top}
              rx={4}
            />
          )}
        </svg>
        {kind === "bars" && count > 0 && (
          <svg className="ins-marks" width={width} height={height} role="group" aria-label={`${title}: bars`}>
            {points.map((point, index) => {
              let base = 0;
              const lead = leads[index] ?? null;
              const words =
                momentWords?.(moments[index] as TimeMoment) ??
                `${momentOf(point.at, points[0]?.at ?? point.at, points.at(-1)?.at ?? point.at)}: ${series
                  .map(
                    (one) =>
                      `${one.name} ${one.points[index]?.value === null ? "no data" : format(one.points[index]?.value ?? 0)}`,
                  )
                  .join(", ")}`;

              return (
                <SvgMark
                  key={point.at}
                  kind="bar"
                  lead={lead}
                  label={words}
                  id={cursor.idOf(index)}
                  className={shown === index ? "ins-bar active" : "ins-bar"}
                  onShow={(how) => cursor.show(index, how)}
                  onBeforeOpen={() => cursor.shouldOpen(index)}
                >
                  <rect className="ins-hit" x={x(index) - band / 2} y={top} width={band} height={plotBottom - top} />
                  {series.map((one) => {
                    const value = one.points[index]?.value ?? 0;
                    const bottom = y(base);

                    base += value;

                    return value > 0 ? (
                      <rect
                        key={one.name}
                        x={x(index) - Math.max(1, band * 0.36)}
                        y={y(base)}
                        width={Math.max(1, band * 0.72)}
                        height={Math.max(1, bottom - y(base))}
                        rx={Math.min(2, band * 0.2)}
                        style={{ fill: one.points[index]?.color ?? one.color }}
                      />
                    ) : null;
                  })}
                </SvgMark>
              );
            })}
          </svg>
        )}
        {changes.length > 0 && (
          // The labels sit over the plot but are marks of their own: their clicks, keys, presses, and focus stop here,
          // so the plot neither opens the moment under a label nor takes Enter from it.
          <ul
            className="ins-changes"
            aria-label="Changes"
            onClick={stopHere}
            onKeyDown={stopHere}
            onPointerDown={stopHere}
            onFocus={stopHere}
          >
            {changes.map((change) => (
              <li key={`${change.at}-${change.label}`} style={{ left: xAt(Date.parse(change.at)) }}>
                <Mark
                  kind="change"
                  lead={change.lead ?? null}
                  label={`${change.label} at ${clockOf(change.at)}`}
                  className="ins-change-label"
                >
                  {change.label}
                </Mark>
              </li>
            ))}
          </ul>
        )}
        {values.length === 0 && (
          <p className="chart-empty" data-panel-empty={marksPanel ? "" : undefined}>
            No data in this range
          </p>
        )}
        {shown !== null && points[shown] && (
          <Readout
            title={
              momentWords?.(moments[shown] as TimeMoment) ??
              momentOf(points[shown].at, points[0]?.at ?? "", points.at(-1)?.at ?? "")
            }
            lines={series.map((one) => {
              const value = one.points[shown]?.value ?? null;

              return { name: one.name, value: value === null ? "no data" : format(value), color: one.color };
            })}
            says={leads[shown]?.says}
            x={x(shown)}
            width={width}
          />
        )}
      </div>
      <ul className="chart-legend">
        {series.map((one, index) => {
          const latest = latestOf(one);
          const value = latest === null ? "—" : format(latest);
          const entry = (
            <>
              <i style={{ background: one.color }} aria-hidden="true" />
              {one.name} <b>{value}</b>
            </>
          );

          return (
            <li key={`${one.name}-${index}`}>
              {one.lead ? (
                <Mark kind="legend" lead={one.lead} label={`${one.name} ${value}`} className="ins-legend-lead">
                  {entry}
                </Mark>
              ) : (
                entry
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A series' latest value: the one it names, or its last value with data. */
function latestOf(series: TimeSeries): number | null {
  if (series.latest !== undefined) {
    return series.latest;
  }

  for (let index = series.points.length - 1; index >= 0; index -= 1) {
    const value = series.points[index]?.value;

    if (value !== null && value !== undefined) {
      return value;
    }
  }

  return null;
}

/** How high the bars stack at a moment. */
function stackAt(series: TimeSeries[], index: number): number {
  return series.reduce((sum, one) => sum + Math.max(0, one.points[index]?.value ?? 0), 0);
}

/** A moment with each series' value, for a lead. */
function momentAt(series: TimeSeries[], index: number, stepMs: number): TimeMoment {
  const points = series[0]?.points ?? [];
  const at = points[index]?.at ?? "";
  const until = points[index + 1]?.at ?? new Date(Date.parse(at) + stepMs).toISOString();

  return {
    index,
    at,
    until,
    values: series.map((one) => ({ name: one.name, value: one.points[index]?.value ?? null })),
  };
}

/**
 * The shares of the scale that carry a value label: the bottom, the middle, and the top, leaving out any that would
 * read the same as one below it, as small counts rounded by the format would. A chart without values labels only the
 * zero, since any other figure would be made up.
 */
function valueLabels(top: number, format: (value: number) => string, empty: boolean): Set<number> {
  const shown = new Set<number>([0]);

  if (empty) {
    return shown;
  }

  const words = new Set<string>(["0"]);

  for (const share of [0.5, 1]) {
    const word = format(top * share);

    if (!words.has(word)) {
      shown.add(share);
      words.add(word);
    }
  }

  return shown;
}

/** A round number above the highest value, so the top label reads well. */
function niceTop(value: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= value) ?? 10;

  return step * magnitude;
}

function areaPath(
  series: TimeSeries,
  x: (index: number) => number,
  y: (value: number) => number,
  bottom: number,
): string {
  const present = series.points
    .map((point, index) => ({ index, value: point.value }))
    .filter((point) => point.value !== null);
  const first = present[0];
  const last = present.at(-1);

  if (!first || !last) {
    return "";
  }

  const top = present.map((point) => `L${x(point.index).toFixed(1)} ${y(point.value ?? 0).toFixed(1)}`).join(" ");

  return `M${x(first.index).toFixed(1)} ${bottom} ${top} L${x(last.index).toFixed(1)} ${bottom} Z`;
}

/** Keeps an event of a change label from reaching the plot under it, whose own handlers would open a moment. */
function stopHere(event: SyntheticEvent) {
  event.stopPropagation();
}
