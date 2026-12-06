import { useMemo, useRef, useState, type PointerEvent } from "react";

import { anchorOf, axisOf, formatMs, momentOf } from "./format";
import { SvgMark, useOpenLead, type LeadOf } from "./marks";
import type { BandPick } from "./picks";
import { Readout } from "./Readout";
import { useBoxSize, useInstrumentHeight } from "./size";
import { useMarkCursor } from "./useMarkCursor";
import "./instruments.css";

/** One request, run, or statement: when it started and how long it took. */
export interface Dot {
  /** What it is, unique on the chart, as a trace ID. */
  id: string;
  /** When it started, as an ISO instant. */
  at: string;
  /** How long it took, in milliseconds. */
  value: number;
  /** How it went: drawn blue when ok, amber when slow, red when it failed. */
  tone: "ok" | "slow" | "failed";
  /** One more line for the readout, as "instance orders-api-2 · 46 spans". */
  detail?: string;
}

/** A line across the chart, such as the 95th percentile. */
export interface DotLine {
  /** Where it is, in milliseconds. */
  value: number;
  /** What it is, as "p95". */
  label: string;
}

/** Props for {@link DotChart}. */
export interface DotChartProps {
  /** What the dots are, short, as "Trace durations"; it names the chart's surface. */
  title: string;
  /** The sentence a screen reader hears for the whole chart, with its counts; the title when left out. */
  summary?: string;
  /** The dots, in time order; the server sends every failed and slow one and a sample of the rest. */
  dots: Dot[];
  /** The start of the time axis, as an ISO instant. */
  from: string;
  /** The end of the time axis, as an ISO instant. */
  to: string;
  /** Formats durations for the axis and the readout; as `412 ms` or `1.84 s` when left out. */
  format?: (milliseconds: number) => string;
  /** A line across the chart, as the 95th percentile; null or left out for none. */
  line?: DotLine | null;
  /** Where a dot leads: its request, run, or statement. */
  dot: LeadOf<Dot>;
  /** The time span and band picked earlier, drawn as a box; null or left out when none is. */
  pick?: BandPick | null;
  /** Called with the box the person drags; without it, dragging does nothing. */
  onPick?: (pick: BandPick) => void;
  /** The least height in pixels, 220 when left out. */
  height?: number;
  /** The most the chart grows with the window's height, in pixels (ADR 0058); left out, it keeps its least height. */
  tallest?: number;
  /**
   * The shortest duration the value axis reaches down to, in milliseconds. Left out, it reaches below 1 ms, so the
   * fastest requests show; job runs, which take minutes, start it near their shortest so they spread out.
   */
  lowest?: number;
}

const margin = { left: 52, right: 12, top: 10, bottom: 24 };

/** About how wide a character of the value axis is, in pixels, so a long label such as `1 min 40 s` widens the axis. */
const labelCharacter = 6.5;

/** Durations from 0.1 ms to a day, at 1-3-10 steps and then at whole minutes and hours, as the axis labels. */
const durationTicks = [
  0.1, 0.3, 1, 3, 10, 30, 100, 300, 1000, 3000, 10_000, 30_000, 100_000, 300_000, 600_000, 1_800_000, 3_600_000,
  10_800_000, 36_000_000, 86_400_000,
];

const toneWords: Record<Dot["tone"], string> = { ok: "OK", slow: "Slow", failed: "Failed" };

/**
 * One dot per request, run, or statement (ADR 0058): when it started against how long it took, on a logarithmic scale,
 * so an incident shows as a band of colour. Dragging a box picks a time span and a band of durations; a dot opens what
 * it stands for. The chart is one Tab stop: the arrow keys move between the dots in time order, the readout says each
 * one's time, duration, and what a click opens, Enter opens it, and Escape hides the readout.
 */
export function DotChart({
  title,
  summary,
  dots,
  from,
  to,
  format = formatMs,
  line = null,
  dot,
  pick = null,
  onPick,
  height: least = 220,
  tallest,
  lowest,
}: DotChartProps) {
  const frame = useRef<HTMLDivElement>(null);
  const { width: measured } = useBoxSize(frame);
  const width = Math.max(240, measured);
  const height = useInstrumentHeight(least, tallest);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const open = useOpenLead();
  const leads = useMemo(() => dots.map((one) => dot(one)), [dots, dot]);
  const cursor = useMarkCursor({
    count: dots.length,
    start: "last",
    onOpen: (index) => {
      const lead = leads[index];

      if (lead) {
        open(lead);
      }
    },
  });

  const band = useMemo(() => {
    const durations = dots.map((one) => one.value).filter((value) => value > 0);
    const low = lowest ?? Math.max(0.1, Math.min(1, ...durations) / 1.5);
    const high = Math.max(10, ...durations, line?.value ?? 0) * 1.5;

    return { low, high, ticks: durationTicks.filter((tick) => tick >= low && tick <= high) };
  }, [dots, line, lowest]);

  // The axis is as wide as its longest label. A screen may pass its format inline, a new function each render, so the
  // scale depends on that width, a number, rather than on the function.
  const widest = Math.max(0, ...band.ticks.map((tick) => format(tick).length));

  const scale = useMemo(() => {
    const { low, high, ticks } = band;
    const left = Math.max(margin.left, widest * labelCharacter + 14);
    const plotWidth = width - left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const start = Date.parse(from);
    const span = Math.max(1, Date.parse(to) - start);
    const logLow = Math.log10(low);
    const logSpan = Math.log10(high) - logLow;

    return {
      left,
      x: (time: number) => left + ((time - start) / span) * plotWidth,
      y: (ms: number) => margin.top + plotHeight * (1 - (Math.log10(Math.max(ms, low)) - logLow) / logSpan),
      time: (x: number) => start + ((x - left) / plotWidth) * span,
      ms: (y: number) => 10 ** (logLow + (1 - (y - margin.top) / plotHeight) * logSpan),
      ticks,
    };
  }, [band, widest, from, to, width, height]);

  const timeTicks = Array.from(
    { length: 6 },
    (_, i) => Date.parse(from) + ((Date.parse(to) - Date.parse(from)) * i) / 5,
  );
  const shown = cursor.active;
  const active = shown === null ? null : dots[shown];

  function place(event: PointerEvent) {
    const box = frame.current?.getBoundingClientRect();

    return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
  }

  function pressed(event: PointerEvent<HTMLDivElement>) {
    cursor.surface.onPointerDown(event);

    if (onPick && event.button === 0) {
      const at = place(event);

      setDrag({ x0: at.x, y0: at.y, x1: at.x, y1: at.y, moved: false });
    }
  }

  function moved(event: PointerEvent<HTMLDivElement>) {
    if (!drag) {
      return;
    }

    const at = place(event);
    const far = drag.moved || Math.hypot(at.x - drag.x0, at.y - drag.y0) > 6;

    if (far && !drag.moved) {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    setDrag({ ...drag, x1: at.x, y1: at.y, moved: far });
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
    onPick({
      from: new Date(scale.time(Math.min(drag.x0, drag.x1))).toISOString(),
      to: new Date(scale.time(Math.max(drag.x0, drag.x1))).toISOString(),
      low: Math.round(scale.ms(Math.max(drag.y0, drag.y1))),
      high: Math.round(scale.ms(Math.min(drag.y0, drag.y1))),
    });
  }

  return (
    <div className={onPick ? "ins-dots ins-pickable" : "ins-dots"} data-instrument="dot-chart">
      <div
        ref={frame}
        className="ins-plot"
        style={{ height }}
        role="application"
        aria-roledescription="chart"
        aria-label={`${title}: use the arrow keys to read each dot`}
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
        <svg width={width} height={height} role="img" aria-label={summary ?? title}>
          {scale.ticks.map((tick) => (
            <g key={tick}>
              <line
                className="chart-grid"
                x1={scale.left}
                x2={width - margin.right}
                y1={scale.y(tick)}
                y2={scale.y(tick)}
              />
              <text className="chart-axis value" x={scale.left - 8} y={scale.y(tick) + 4} textAnchor="end">
                {format(tick)}
              </text>
            </g>
          ))}
          {timeTicks.map((time, index) => (
            <text
              key={time}
              className="chart-axis time"
              x={scale.x(time)}
              y={height - 6}
              textAnchor={anchorOf(index, timeTicks.length)}
            >
              {axisOf(time, from, to)}
            </text>
          ))}
          {line && (
            <g>
              <line
                className="ins-line"
                x1={scale.left}
                x2={width - margin.right}
                y1={scale.y(line.value)}
                y2={scale.y(line.value)}
              />
              <text className="ins-line-label" x={scale.left + 6} y={scale.y(line.value) - 5}>
                {line.label} · {format(line.value)}
              </text>
            </g>
          )}
          {pick && (
            <rect
              className="ins-picked"
              x={scale.x(Date.parse(pick.from))}
              y={scale.y(pick.high)}
              width={Math.max(2, scale.x(Date.parse(pick.to)) - scale.x(Date.parse(pick.from)))}
              height={Math.max(2, scale.y(pick.low) - scale.y(pick.high))}
              rx={8}
            />
          )}
        </svg>
        <svg className="ins-marks" width={width} height={height} role="group" aria-label={`${title}: dots`}>
          {dots.map((one, index) => {
            const cx = scale.x(Date.parse(one.at));
            const cy = scale.y(one.value);

            return (
              <SvgMark
                key={one.id}
                kind="dot"
                lead={leads[index] ?? null}
                label={`${momentOf(one.at, from, to)}, ${format(one.value)}, ${toneWords[one.tone]}`}
                id={cursor.idOf(index)}
                className={`ins-dot ins-${one.tone}${shown === index ? " active" : ""}`}
                onShow={(how) => cursor.show(index, how)}
                onBeforeOpen={() => cursor.shouldOpen(index)}
              >
                <circle className="ins-hit" cx={cx} cy={cy} r={7} />
                <circle cx={cx} cy={cy} r={one.tone === "ok" ? 2.4 : 3.3} />
              </SvgMark>
            );
          })}
          {drag?.moved && (
            <rect
              className="ins-drag"
              x={Math.min(drag.x0, drag.x1)}
              y={Math.min(drag.y0, drag.y1)}
              width={Math.abs(drag.x1 - drag.x0)}
              height={Math.abs(drag.y1 - drag.y0)}
              rx={6}
            />
          )}
        </svg>
        {active && shown !== null && (
          <Readout
            title={`${momentOf(active.at, from, to)} · ${format(active.value)} · ${toneWords[active.tone]}`}
            lines={active.detail ? [{ name: active.detail, value: "" }] : []}
            says={leads[shown]?.says}
            x={scale.x(Date.parse(active.at))}
            y={scale.y(active.value)}
            width={width}
          />
        )}
      </div>
    </div>
  );
}
