import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type SyntheticEvent,
} from "react";

import { anchorOf, axisOf, clockOf, momentOf } from "./format";
import { Mark, SvgMark, useOpenLead, type Lead, type LeadOf } from "./marks";
import { smoothPath, thinned, tickIndexes, type Thinned } from "./plot";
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
   * Drawn against a scale of its own at the right, in its own unit, as waits in milliseconds beside CPU in percent:
   * lines only. Its readout, legend, and summary use this format instead of the chart's.
   */
  right?: { format: (value: number) => string };
  /**
   * Where the series' legend entry leads (ADR 0058, "a legend entry shows only its series"): usually the same screen
   * with the series in the address, as `?program=<name>`, where the screen shows that series on its own. When the
   * address names a series the screen's answer does not hold, the screen says so and offers to clear it. Left out or
   * null, the entry is plain text: the chart never hides a series itself.
   */
  lead?: Lead | null;
  /** Its legend entry drawn faint, as a level with nothing in the window; it still opens its lead. */
  quiet?: boolean;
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

/**
 * Something that happened, drawn as a dot in one lane above the plot (VEY-236), as the issues of an hour: dots never
 * carry text, so they never cover one another. Its words join the readout of its moment.
 */
export interface TimeEvent {
  /** When it happened, as an ISO instant; it belongs to the moment it falls in. */
  at: string;
  /** How many it stands for; the dot grows with it and shows it from 3. */
  count: number;
  /** Red for something critical, amber for a warning, blue for advice. */
  tone: "bad" | "warn" | "advice";
  /** What it was, short, as "3 issues" or "Log backup late": its name and its line in the readout. */
  label: string;
  /** Where the dot leads; null or left out for a dot that only shows. */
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
   * How the legend is drawn: a line of names, or pills, for a legend whose entries are choices, as the levels of the
   * log volume, each opening its own (VEY-238). A line when left out.
   */
  legend?: "line" | "pills";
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
  /** Things that happened, as one lane of dots above the plot (VEY-236); left out for none. */
  events?: TimeEvent[];
  /**
   * Called with a narrower or a wider window when the person zooms (VEY-236): + and − on the plot, or Ctrl with the
   * wheel, around the moment under the pointer or the cursor. Without it, the chart does not zoom.
   */
  onZoom?: (window: TimePick) => void;
}

/** A level drawn across a time chart, such as the count a rule alerts at. */
export interface TimeGuide {
  /** The value it stands at. */
  value: number;
  /** What it is, short, as "threshold 5"; drawn beside the line and said in the summary. */
  label: string;
  /** Its colour: red for a critical level, amber for a warning, blue for advice; the muted line when left out. */
  tone?: "bad" | "warn" | "advice";
  /**
   * Which side of the level its zone tints (VEY-236): above it up to the next level, or below it down to the next
   * lower one, for a rule that alerts on too little. Only a level with a tone has a zone; above when left out.
   */
  zone?: "above" | "below";
}

const left = 48;
const right = 8;
// Room at the right for the labels of a series drawn on its own scale there.
const rightRoom = 56;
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
  legend = "line",
  momentWords,
  changes = [],
  pick = null,
  onPick,
  shade = null,
  guides = [],
  events = [],
  onZoom,
}: TimeChartProps) {
  const plot = useRef<HTMLDivElement>(null);
  const size = useBoxSize(plot);
  const grown = useInstrumentHeight(least, tallest);
  const width = size.width;
  const height = Math.max(grown, size.height);
  const gradient = useId();
  const [drag, setDrag] = useState<{ x0: number; x1: number; moved: boolean } | null>(null);
  // Where the pointer is down the plot, so the readout sits beside it rather than pinned to the top.
  const [pointerY, setPointerY] = useState<number | null>(null);
  const swallowClick = useRef(false);
  const open = useOpenLead();
  const points = series[0]?.points ?? [];
  const count = points.length;
  const valuesOf = (some: TimeSeries[]) =>
    some.flatMap((one) => one.points.flatMap((point) => (point.value === null ? [] : [point.value])));
  const values = valuesOf(series);
  const lefts = series.filter((one) => !one.right);
  const rights = series.filter((one) => one.right);
  const rightFormat = rights[0]?.right?.format ?? format;
  const highestRight = Math.max(0, ...valuesOf(rights));
  const rightTop = highestRight > 0 ? niceTop(highestRight * 1.1) : 1;
  const labelledRight = valueLabels(rightTop, rightFormat, highestRight === 0);
  const formatOf = (one: TimeSeries) => one.right?.format ?? format;
  const highest = Math.max(
    kind === "bars"
      ? Math.max(0, ...points.map((_, index) => stackAt(series, index)))
      : Math.max(0, ...valuesOf(lefts)),
    ...guides.map((guide) => guide.value),
  );
  const scaleTop = max ?? (highest > 0 ? niceTop(highest * 1.1) : 1);
  const labelled = valueLabels(scaleTop, format, max === undefined && highest === 0);
  const top = changes.length > 0 || events.length > 0 ? 24 : 8;
  const plotBottom = height - axis;
  const plotRight = width - (rights.length > 0 ? rightRoom : right);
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
  const yRight = (value: number) => plotBottom - (Math.min(value, rightTop) / rightTop) * (plotBottom - top);
  const yOf = (one: TimeSeries) => (one.right ? yRight : y);
  const ticks = tickIndexes(count, width - left, 7);
  // More moments than the plot has room for are drawn calm: one point per few pixels, through their mean, with their
  // range as a faint band. The readout still reads each moment exactly.
  const per = kind === "lines" && count > plotWidth / 2 ? Math.ceil(count / Math.max(1, plotWidth / 3)) : 1;
  // Each level tints the plot from it up to the next level, so where the values sit says how they stand.
  const rising = [...guides].sort((one, other) => one.value - other.value);
  const ups = rising.filter((guide) => guide.zone !== "below");
  const downs = rising.filter((guide) => guide.zone === "below").reverse();
  const zones = [
    ...ups.flatMap((guide, index) => {
      const upTo = Math.min(scaleTop, ups[index + 1]?.value ?? scaleTop);

      return guide.tone && guide.value < upTo ? [{ guide, from: y(upTo), to: y(guide.value) }] : [];
    }),
    ...downs.flatMap((guide, index) => {
      const downTo = downs[index + 1]?.value ?? 0;

      return guide.tone && guide.value > downTo
        ? [{ guide, from: y(Math.min(scaleTop, guide.value)), to: y(downTo) }]
        : [];
    }),
  ];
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
  const lastUntil = moments.at(-1)?.until ?? "";
  // Each event belongs to the moment it falls in, so its words join that moment's readout.
  const eventsAt = (index: number) => {
    const moment = moments[index];

    return moment
      ? events.filter(
          (one) => Date.parse(one.at) >= Date.parse(moment.at) && Date.parse(one.at) < Date.parse(moment.until),
        )
      : [];
  };

  /** Asks for a window half or twice as wide, around a moment, kept inside the chart's own span when narrower. */
  function zoom(around: number, inward: boolean) {
    if (!onZoom || count < 2) {
      return;
    }

    const from = Date.parse(points[0]?.at ?? "");
    const to = Date.parse(lastUntil);
    const centre = Date.parse(moments[around]?.at ?? "") + stepMs / 2;
    const span = (to - from) * (inward ? 0.5 : 2);
    let start = centre - span / 2;

    if (inward) {
      start = Math.min(Math.max(from, start), to - span);
    }

    onZoom({ from: new Date(start).toISOString(), to: new Date(start + span).toISOString() });
  }

  const zoomRef = useRef(zoom);

  // The wheel listener lives across renders; it reads the latest zoom through the ref.
  useEffect(() => {
    zoomRef.current = zoom;
  });

  // Ctrl with the wheel zooms; the listener is not passive so the browser does not zoom the page as well.
  useEffect(() => {
    const target = plot.current;

    if (!target || !onZoom) {
      return;
    }

    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey || event.deltaY === 0) {
        return;
      }

      event.preventDefault();

      const box = target.getBoundingClientRect();
      const offset = event.clientX - box.left - left;
      const index = Math.min(count - 1, Math.max(0, Math.round((offset / plotWidth) * (count - 1))));

      zoomRef.current(index, event.deltaY < 0);
    };

    target.addEventListener("wheel", wheel, { passive: false });

    return () => target.removeEventListener("wheel", wheel);
  }, [onZoom, count, plotWidth]);

  function keyed(event: KeyboardEvent<HTMLDivElement>) {
    if (onZoom && (event.key === "+" || event.key === "=" || event.key === "-")) {
      event.preventDefault();
      zoom(shown ?? count - 1, event.key !== "-");

      return;
    }

    setPointerY(null);
    cursor.surface.onKeyDown(event);
  }
  // A shaded window is part of what the picture says, as a shape inside it is never read out.
  const firstAt = points[0]?.at ?? 0;
  const lastAt = points.at(-1)?.at ?? 0;
  const shaded = shade
    ? ` ${shade.label} from ${momentOf(shade.from, firstAt, lastAt)} to ${momentOf(shade.to, firstAt, lastAt)}.`
    : "";
  const summary = `${title}: ${series
    .map((one) => `${one.name} ${latestOf(one) === null ? "no data" : formatOf(one)(latestOf(one) as number)}`)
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
    const box = plot.current?.getBoundingClientRect();

    setPointerY(event.clientY - (box?.top ?? 0));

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
        onKeyDown={keyed}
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
          {[0, 0.25, 0.5, 0.75, 1].map((share) => (
            <g key={share}>
              <line className="chart-grid" x1={left} x2={plotRight} y1={y(scaleTop * share)} y2={y(scaleTop * share)} />
              {labelled.has(share) && (
                <text className="chart-axis value" x={left - 6} y={y(scaleTop * share) + 4} textAnchor="end">
                  {share === 0 ? "0" : format(scaleTop * share)}
                </text>
              )}
              {rights.length > 0 && labelledRight.has(share) && share > 0 && (
                <text className="chart-axis value" x={plotRight + 6} y={y(scaleTop * share) + 4} textAnchor="start">
                  {rightFormat(rightTop * share)}
                </text>
              )}
            </g>
          ))}
          {zones.map(({ guide, from, to }) => (
            <rect
              key={`zone-${guide.label}`}
              className={`ins-zone ${guide.tone ?? ""}`}
              aria-hidden="true"
              x={left}
              y={from}
              width={Math.max(0, plotRight - left)}
              height={Math.max(0, to - from)}
            />
          ))}
          {shade && (
            <rect
              className="ins-shade"
              aria-hidden="true"
              x={Math.max(left, xAt(Date.parse(shade.from)))}
              y={plotBottom + 1}
              rx={1.5}
              width={Math.max(
                0,
                Math.min(plotRight, xAt(Date.parse(shade.to))) - Math.max(left, xAt(Date.parse(shade.from))),
              )}
              height={3}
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
              const yOne = yOf(one);
              const runs = runsOf(
                thinned(
                  one.points.map((point) => point.value),
                  per,
                ),
              );
              const through = (run: Thinned[], value: (group: Thinned) => number) =>
                run.map((group): [number, number] => [x(group.at), yOne(value(group))]);
              const path = runs.map((run) => smoothPath(through(run, (group) => group.mean))).join(" ");
              const band =
                per > 1 && !one.dashed
                  ? runs
                      .filter((run) => run.length > 1)
                      .map(
                        (run) =>
                          `${smoothPath(through(run, (group) => group.high))} ${smoothPath(
                            through([...run].reverse(), (group) => group.low),
                            "L",
                          )} Z`,
                      )
                      .join(" ")
                  : "";
              const area = one.filled
                ? runs
                    .map((run) => {
                      const first = run[0] as Thinned;
                      const last = run.at(-1) as Thinned;

                      return `${smoothPath(through(run, (group) => group.mean))} L${x(last.at).toFixed(1)} ${plotBottom} L${x(first.at).toFixed(1)} ${plotBottom} Z`;
                    })
                    .join(" ")
                : "";

              return (
                <g key={`${one.name}-${index}`} style={{ color: one.color }}>
                  {area && (
                    // Each fill has its own gradient inside the series' group, so it fades from the series' colour.
                    <>
                      <defs>
                        <linearGradient id={`${gradient}-${index}`} x1="0" x2="0" y1="0" y2="1">
                          <stop offset="0" stopColor={one.color} stopOpacity="0.2" />
                          <stop offset="1" stopColor={one.color} stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path d={area} fill={`url(#${gradient}-${index})`} />
                    </>
                  )}
                  {band && <path className="ins-range" d={band} />}
                  {path && (
                    <path
                      className="ins-series"
                      d={path}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={one.dashed ? 1.5 : 1.75}
                      strokeDasharray={one.dashed ? "4 4" : undefined}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}
                </g>
              );
            })}
          {guideLabels(rising, y, plotRight).map(({ guide, x: labelX, y: labelY }) => (
            <g key={guide.label} className={`ins-guide ${guide.tone ?? ""}`} aria-hidden="true">
              <line x1={left} x2={plotRight} y1={y(guide.value)} y2={y(guide.value)} />
              <text className="ins-guide-label" x={labelX} y={labelY} textAnchor="end">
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
                  <circle key={index} cx={x(shown)} cy={yOf(one)(value)} r={4} style={{ fill: one.color }} />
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
            {labelPlaces(
              changes.map((change) => ({ change, at: xAt(Date.parse(change.at)) })),
              width,
            ).map(({ change, at }) => (
              <li key={`${change.at}-${change.label}`} style={{ left: at }}>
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
        {events.length > 0 && (
          // One lane of dots above the plot: marks of their own, like the change labels, so the plot under them
          // neither opens a moment nor takes Enter from them.
          <ul
            className="ins-events"
            aria-label="Issues"
            style={{ left, width: plotWidth }}
            onClick={stopHere}
            onKeyDown={stopHere}
            onPointerDown={stopHere}
            onFocus={stopHere}
          >
            {events.map((event) => (
              <li key={`${event.at}-${event.label}`} style={{ left: xAt(Date.parse(event.at)) - left }}>
                <Mark
                  kind="change"
                  lead={event.lead ?? null}
                  label={`${event.label} at ${clockOf(event.at)}`}
                  className={`ins-event ${event.tone}`}
                  style={{ "--size": `${Math.round(8 + Math.min(8, event.count * 1.5))}px` } as CSSProperties}
                >
                  {event.count >= 3 ? event.count : ""}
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
            lines={[
              ...series.map((one) => {
                const value = one.points[shown]?.value ?? null;

                return { name: one.name, value: value === null ? "no data" : formatOf(one)(value), color: one.color };
              }),
              ...eventsAt(shown).map((one) => ({ name: one.label, value: "" })),
            ]}
            says={leads[shown]?.says}
            x={x(shown)}
            y={Math.min(height - 90, pointerY ?? yOf(series[0] as TimeSeries)(series[0]?.points[shown]?.value ?? 0))}
            width={width}
          />
        )}
      </div>
      <ul className={legend === "pills" ? "chart-legend pills" : "chart-legend"}>
        {series.map((one, index) => {
          const latest = latestOf(one);
          const value = latest === null ? "—" : formatOf(one)(latest);
          const entry = (
            <>
              <i style={{ background: one.color }} aria-hidden="true" />
              {one.name} <b>{value}</b>
            </>
          );

          return (
            <li key={`${one.name}-${index}`} className={one.quiet ? "quiet" : undefined}>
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

/**
 * The runs of a thinned series between its gaps, so a line or a fill stops where there was no data and never joins
 * across it.
 *
 * @param groups - The thinned groups, null for a gap.
 * @returns The runs, each in order.
 */
function runsOf(groups: (Thinned | null)[]): Thinned[][] {
  const runs: Thinned[][] = [];
  let run: Thinned[] = [];

  for (const group of groups) {
    if (group === null) {
      run = [];
    } else {
      if (run.length === 0) {
        runs.push(run);
      }

      run.push(group);
    }
  }

  return runs;
}

/**
 * Where each level's label sits: at the right above its line, or, when it would cover the label of the level below,
 * beside that label to its left, so close levels such as 1% and 5% both stay readable.
 *
 * @param rising - The levels, lowest first.
 * @param y - The y of a value.
 * @param right - The plot's right edge.
 * @returns Each level with its label's place.
 */
function guideLabels(rising: TimeGuide[], y: (value: number) => number, right: number) {
  const placed: { guide: TimeGuide; x: number; y: number }[] = [];

  for (const guide of rising) {
    const below = placed.at(-1);
    const own = y(guide.value) - 5;

    if (below && Math.abs(below.y - own) < 13) {
      // About 6.2 px a character at the label's size, and a gap.
      placed.push({ guide, x: below.x - below.guide.label.length * 6.2 - 12, y: below.y });
    } else {
      placed.push({ guide, x: right - 5, y: own });
    }
  }

  return placed;
}

/**
 * Where each change label's middle sits along the top (VEY-236): at its change where there is room, pushed aside just
 * enough that no label covers another, and kept inside the chart at both ends. Its line stays at the change itself.
 *
 * @param labels - The changes with the x of each, in time order.
 * @param width - The chart's width.
 * @returns The changes with the x of each label's middle.
 */
function labelPlaces<T extends { change: TimeChange; at: number }>(labels: T[], width: number): T[] {
  // About 6 px a character at the label's size, its dot, and its padding.
  const half = (label: TimeChange) => (Math.min(140, label.label.length * 6 + 24) + 4) / 2;
  const placed = labels.map((one) => ({ ...one }));

  for (let index = 0; index < placed.length; index += 1) {
    const one = placed[index] as T;
    const before = placed[index - 1];
    const least = before ? before.at + half(before.change) + half(one.change) : half(one.change);

    one.at = Math.max(one.at, least);
  }

  for (let index = placed.length - 1; index >= 0; index -= 1) {
    const one = placed[index] as T;
    const after = placed[index + 1];
    const most = after ? after.at - half(after.change) - half(one.change) : width - half(one.change);

    one.at = Math.min(one.at, most);
  }

  return placed;
}

/** Keeps an event of a change label from reaching the plot under it, whose own handlers would open a moment. */
function stopHere(event: SyntheticEvent) {
  event.stopPropagation();
}
