import { useId, useMemo, useRef } from "react";

import { formatMs } from "./format";
import { SvgMark, useOpenLead, type Lead, type LeadOf } from "./marks";
import { Readout } from "./Readout";
import { useBoxSize } from "./size";
import { useMarkCursor } from "./useMarkCursor";
import "./instruments.css";

/** One span of the request: a bar where it ran. */
export interface StripSpan {
  /** Its ID, unique in the strip. */
  id: string;
  /** Its name, as "UPDATE BoardImport"; written in or beside its bar unless {@link StripSpan.words} says otherwise. */
  name: string;
  /** When it started, as an ISO instant. */
  start: string;
  /** How long it took, in milliseconds. */
  durationMs: number;
  /** Whether it failed, which draws it hatched red. */
  failed: boolean;
  /** What it is, written bold at the left of its lane, as "Request" or "Query". */
  role?: string;
  /** Where it ran, written under its role, as the service or "SQL Server". */
  lane?: string;
  /** The words in its bar, as "78 ms · 3980"; its name and duration when left out. */
  words?: string;
  /** The span it ran under, drawn as a dashed line from that bar down to this one where it starts. */
  parent?: string;
  /**
   * The parts of its bar, in order, when it is more than one thing: its own work, the time it waited on a call, and the
   * time it spent answering after a failure. The bar is drawn as these parts, each with its words.
   */
  phases?: StripPhase[];
}

/** A part of a span's bar. */
export interface StripPhase {
  /** When it started, as an ISO instant. */
  start: string;
  /** How long it took, in milliseconds. */
  durationMs: number;
  /** What it was, as "in the API · 209 ms", "waiting on SQL", or "→ 500"; written in it, or under it when it is small. */
  label: string;
  /** `own` for the span's own work, drawn light; `wait` for time waiting on a call, solid; `error` for time answering a failure, hatched grey. */
  kind: "own" | "wait" | "error";
}

/** A moment of the request drawn across it, as the moment its caller cancelled it. */
export interface StripFlag {
  /** Its ID, unique in the strip. */
  id: string;
  /** When it happened, as an ISO instant. */
  at: string;
  /** What happened, written in its pill under the axis. */
  label: string;
  /** Its colour: amber for a warning, red for an error. */
  tone: "warning" | "error";
}

/** One record written during the request: a dot where it fell. */
export interface StripRecord {
  /** Its ID, unique in the strip. */
  id: string;
  /** When it was written, as an ISO instant. */
  at: string;
  /** Its level, which colours its dot. */
  tone: "info" | "warning" | "error" | "other";
  /** What it says, for its name and its readout. */
  label: string;
  /** Whether it is the record the strip is drawn for, which is ringed and named by {@link SpanStripProps.ownName}. */
  own?: boolean;
}

/** Props for {@link SpanStrip}. */
export interface SpanStripProps {
  /** What it shows, as "Its request"; it names the surface. */
  title: string;
  /** A heading drawn above it, as "When it was cancelled", with the request's whole time at the right; none when left out. */
  caption?: string;
  /** When the request started, as an ISO instant. */
  start: string;
  /** How long the request took, in milliseconds. */
  durationMs: number;
  /** The spans to draw, the request's own first; a few, such as the request and the spans that failed under it. */
  spans: StripSpan[];
  /** The records written during it, oldest first. */
  records: StripRecord[];
  /** Moments drawn across the request, as the moment its caller cancelled it; none when left out. */
  flags?: StripFlag[];
  /** The words before the offset of the record the strip is drawn for, as "this line"; "this one" when left out. */
  ownName?: string;
  /** Where a span leads, as the span on the trace page. */
  span: LeadOf<StripSpan>;
  /** Where a record leads, as the record opened in its list; null for the record the strip is drawn for. */
  record: LeadOf<StripRecord>;
  /** Formats durations; as `41 ms` or `1.84 s` when left out. */
  format?: (milliseconds: number) => string;
}

/** A bar's height, the gap between rows, the room under a bar for the words of a small part, and the inset at each side. */
const barHeight = 28;
const rowGap = 20;
const underRoom = 30;
const inset = 8;

/** The room for a dot's label. */
const labelRoom = 72;

/** The width of the lanes at the left, drawn only when the strip is at least {@link lanesFrom} wide; above, else. */
const laneWidth = 128;
const lanesFrom = 480;
const laneAbove = 16;

/** The heading's room, the room above the bars for a flag, and the room of the axis's words and of the pills under it. */
const captionRoom = 28;
const flagRoom = 18;
const axisRoom = 24;
const pillRoom = 36;
const pillHeight = 24;

/** About how wide a character of a bar's words is, in pixels, so the words go inside a bar only when they fit. */
const characterWidth = 6.6;

/**
 * Round times for the axis: the start, three times near the quarters rounded to a step people read, and the end.
 *
 * @param length - The request's time, in milliseconds.
 * @returns The times to mark, from 0 to the length.
 */
export function stripTicks(length: number): number[] {
  const unit = 10 ** Math.floor(Math.log10(Math.max(length / 4, 0.001))) / 2;
  const quarters = [0.25, 0.5, 0.75].map((share) => Math.round((length * share) / unit) * unit);

  return [0, ...quarters.filter((tick) => tick > 0 && tick < length * 0.92), length];
}

/**
 * A request drawn small (ADR 0058), as a short {@link Waterfall} (VEY-217): its spans as tall bars where they ran, each
 * in a lane named by what it is and where it ran; a span made of parts drawn as its parts, its own work light, its
 * waiting solid, and its answering after a failure hatched grey, each with its words; failed spans hatched red, with a
 * dashed line down from the span they ran under; the records written during it as dots on a line under them, the
 * record it is drawn for ringed (ADR 0062); moments such as a cancel as a line across it with a pill under the axis;
 * and an axis of round times with lines across. It is as wide as its box, so its words keep their size on any screen.
 *
 * It is one Tab stop: the arrow keys move through the spans, the records, and then the flags, the readout says what each
 * is, how long it took or when it fell, and Enter opens it, as a click does; the pointer reads each one too.
 */
export function SpanStrip({
  title,
  caption,
  start,
  durationMs,
  spans,
  records,
  flags = [],
  ownName = "this one",
  span,
  record,
  format = formatMs,
}: SpanStripProps) {
  const frame = useRef<HTMLDivElement>(null);
  const { width: measured } = useBoxSize(frame);
  const width = Math.max(160, measured);
  const id = useId().replace(/:/g, "");
  const bad = `${id}-bad`;
  const tail = `${id}-tail`;
  const named = spans.some((one) => one.role || one.lane);
  const gutter = named && width >= lanesFrom;
  const above = named && !gutter ? laneAbove : 0;
  const left0 = (gutter ? laneWidth : 0) + inset;
  const open = useOpenLead();
  const leads = useMemo<(Lead | null)[]>(
    () => [...spans.map((one) => span(one)), ...records.map((one) => record(one))],
    [spans, records, span, record],
  );
  const cursor = useMarkCursor({
    count: spans.length + records.length + flags.length,
    onOpen: (index) => {
      const lead = leads[index];

      if (lead) {
        open(lead);
      }
    },
  });
  const begin = Date.parse(start);
  const length = Math.max(1, durationMs);
  const right0 = width - inset;
  const x = (at: number) => Math.min(right0, Math.max(left0, left0 + ((at - begin) / length) * (right0 - left0)));
  const fits = (words: string, room: number) => room > characterWidth * words.length + 12;
  // The words of a part too small for them go under the bar, a line lower when they would run into the words before.
  const levels = spans.map((one) => {
    let lastEnd = -Infinity;
    let level = 0;

    return (one.phases ?? []).map((phase) => {
      const from = x(Date.parse(phase.start));
      const size = x(Date.parse(phase.start) + phase.durationMs) - from;

      if (fits(phase.label, size)) {
        return null;
      }

      const half = (characterWidth * Math.max(phase.label.length, format(phase.durationMs).length)) / 2 + 4;
      const centre = from + size / 2;

      level = centre - half < lastEnd ? level + 1 : 0;
      lastEnd = centre + half;

      return level;
    });
  });
  const under = levels.map((row) => row.reduce<number>((most, level) => Math.max(most, (level ?? -1) + 1), 0));
  const head = (caption ? captionRoom : 0) + (flags.length > 0 ? flagRoom : 4);
  const rowsTop: number[] = [];
  let y = head;

  for (const [index] of spans.entries()) {
    rowsTop.push(y + above);
    y += above + barHeight + (under[index] ?? 0) * underRoom + rowGap;
  }

  const barsEnd = y - rowGap + 8;
  const line = barsEnd + 6;
  const axis = records.length > 0 ? line + 26 : barsEnd;
  const pills = flags.length > 0;
  const height = axis + axisRoom + (pills ? pillRoom : 0);
  const offsetOf = (one: { at: string }) => Date.parse(one.at) - begin;
  const whenOf = (one: { at: string }) => {
    const offset = offsetOf(one);

    return offset < 0 ? `${format(-offset)} before it` : `${format(offset)} into it`;
  };
  const spanName = (one: StripSpan) => `${one.name}, ${format(one.durationMs)}${one.failed ? ", failed" : ""}`;
  const ownX = records.find((one) => one.own);
  const labelled = labelledRecords(records, (one) => x(Date.parse(one.at)), ownX ? x(Date.parse(ownX.at)) : null);
  const active = cursor.active;
  const ticks = stripTicks(length);
  const rowOf = new Map(spans.map((one, index) => [one.id, index]));

  return (
    <div className="ins-strip" data-instrument="span-strip">
      <div
        ref={frame}
        className="ins-plot"
        style={{ height }}
        role="application"
        aria-roledescription="chart"
        aria-label={`${title}: use the arrow keys to read each part`}
        {...cursor.surface}
        onPointerLeave={() => cursor.setActive(null)}
      >
        <svg className="ins-marks" width={width} height={height} role="group" aria-label={title}>
          <defs>
            <pattern id={bad} patternUnits="userSpaceOnUse" width={6} height={6} patternTransform="rotate(45)">
              <rect className="ins-strip-bad-a" width={6} height={6} />
              <rect className="ins-strip-bad-b" width={3} height={6} />
            </pattern>
            <pattern id={tail} patternUnits="userSpaceOnUse" width={6} height={6} patternTransform="rotate(45)">
              <rect className="ins-strip-tail-a" width={6} height={6} />
              <rect className="ins-strip-tail-b" width={3} height={6} />
            </pattern>
          </defs>
          {caption && (
            <g className="ins-strip-caption">
              <text className="ins-strip-heading" x={0} y={16}>
                {caption}
              </text>
              <text x={width} y={16} textAnchor="end">
                {format(length)} in all
              </text>
            </g>
          )}
          {ticks.map((tick, index) => {
            const at = x(begin + tick);
            const edge = index === 0 || index === ticks.length - 1;

            return (
              <g key={tick} className={edge ? "ins-strip-tick edge" : "ins-strip-tick"}>
                <line className="ins-strip-grid" x1={at} x2={at} y1={head - 4} y2={axis} />
                <text
                  x={at}
                  y={axis + 16}
                  textAnchor={index === 0 && !gutter ? "start" : index === ticks.length - 1 ? "end" : "middle"}
                >
                  {tick === 0 ? "0" : format(tick)}
                </text>
              </g>
            );
          })}
          {spans.map((one, index) => {
            const top = rowsTop[index] ?? head;
            const left = x(Date.parse(one.start));
            const barWidth = Math.max(4, x(Date.parse(one.start) + one.durationMs) - left);
            const phases = one.phases ?? [];
            const words = one.words ?? `${one.name} · ${format(one.durationMs)}`;
            const inside = fits(words, barWidth);
            const after = left + barWidth + characterWidth * words.length + 16 < width;
            const parentRow = one.parent === undefined ? undefined : rowOf.get(one.parent);
            const parentTop = parentRow === undefined ? undefined : rowsTop[parentRow];

            return (
              <SvgMark
                key={one.id}
                kind="span"
                lead={leads[index] ?? null}
                label={spanName(one)}
                id={cursor.idOf(index)}
                className={`ins-strip-span${one.failed ? " failed" : ""}${active === index ? " active" : ""}`}
                onShow={(how) => cursor.show(index, how)}
                onBeforeOpen={() => cursor.shouldOpen(index)}
              >
                {(one.role || one.lane) &&
                  (gutter ? (
                    <>
                      {one.role && (
                        <text className="ins-strip-role" x={0} y={top + 12}>
                          {one.role}
                        </text>
                      )}
                      {one.lane && (
                        <text className="ins-strip-lane" x={0} y={one.role ? top + 27 : top + 18}>
                          {one.lane.length > 18 ? `${one.lane.slice(0, 17)}…` : one.lane}
                        </text>
                      )}
                    </>
                  ) : (
                    <text className="ins-strip-lane" x={left0} y={top - 5}>
                      {[one.role, one.lane].filter(Boolean).join(" · ")}
                    </text>
                  ))}
                {parentTop !== undefined && (
                  <line className="ins-strip-link" x1={left} x2={left} y1={parentTop + barHeight} y2={top} />
                )}
                <rect
                  className="ins-strip-bar"
                  x={left}
                  y={top}
                  width={barWidth}
                  height={barHeight}
                  rx={6}
                  style={one.failed ? { fill: `url(#${bad})` } : undefined}
                />
                {phases.map((phase, place) => {
                  const from = x(Date.parse(phase.start));
                  const size = Math.max(3, x(Date.parse(phase.start) + phase.durationMs) - from);
                  const last = place === phases.length - 1;
                  const level = levels[index]?.[place] ?? null;
                  const below = top + barHeight + 14 + (level ?? 0) * underRoom;
                  // Words under a part at an edge stay inside the drawing.
                  const half = (characterWidth * Math.max(phase.label.length, format(phase.durationMs).length)) / 2;
                  const centre = Math.min(width - half, Math.max(left0 + half, from + size / 2));

                  return (
                    <g key={phase.start + phase.label} className={`ins-strip-phase ${phase.kind}`}>
                      <rect
                        x={from}
                        y={top}
                        width={size}
                        height={barHeight}
                        rx={place === 0 || last ? 6 : 0}
                        style={phase.kind === "error" ? { fill: `url(#${tail})` } : undefined}
                      />
                      {/* A middle part keeps square ends where it meets the parts beside it. */}
                      {place === 0 && phases.length > 1 && (
                        <rect x={from + size - 6} y={top} width={6} height={barHeight} />
                      )}
                      {last && phases.length > 1 && (
                        <rect
                          x={from}
                          y={top}
                          width={Math.min(6, size)}
                          height={barHeight}
                          style={phase.kind === "error" ? { fill: `url(#${tail})` } : undefined}
                        />
                      )}
                      {level === null ? (
                        <text x={from + size / 2} y={top + 18} textAnchor="middle">
                          {phase.label}
                        </text>
                      ) : (
                        <text className="ins-strip-under" x={centre} y={below} textAnchor="middle">
                          <tspan x={centre}>{format(phase.durationMs)}</tspan>
                          <tspan x={centre} dy={13}>
                            {phase.label}
                          </tspan>
                        </text>
                      )}
                    </g>
                  );
                })}
                {phases.length === 0 && (
                  <text
                    className="ins-strip-words"
                    x={inside ? left + barWidth / 2 : after ? left + barWidth + 8 : left - 8}
                    y={top + 18}
                    textAnchor={inside ? "middle" : after ? "start" : "end"}
                  >
                    {words}
                  </text>
                )}
              </SvgMark>
            );
          })}
          {records.length > 0 && <line className="ins-strip-line" x1={left0} x2={right0} y1={line} y2={line} />}
          {records.map((one, place) => {
            const index = spans.length + place;
            const at = x(Date.parse(one.at));
            const offset = offsetOf(one);
            const words = offset < 0 ? `${format(-offset)} before` : format(offset);

            return (
              <SvgMark
                key={one.id}
                kind="record"
                lead={leads[index] ?? null}
                label={`${whenOf(one)}: ${one.own ? ownName : one.label}`}
                id={cursor.idOf(index)}
                className={`ins-strip-record ${one.tone}${one.own ? " own" : ""}${active === index ? " active" : ""}`}
                onShow={(how) => cursor.show(index, how)}
                onBeforeOpen={() => cursor.shouldOpen(index)}
              >
                <rect className="ins-hit" x={at - 9} y={line - 9} width={18} height={18} />
                {one.own && <circle className="ins-strip-ring" cx={at} cy={line} r={8} />}
                <circle cx={at} cy={line} r={5} />
                {(one.own || labelled.has(one.id)) && (
                  <text
                    x={one.own ? Math.max(at - 12, 110) : at}
                    y={line + 20}
                    textAnchor={one.own || at > width - 30 ? "end" : at < 30 ? "start" : "middle"}
                  >
                    {one.own ? `${ownName} · ${words}` : words}
                  </text>
                )}
              </SvgMark>
            );
          })}
          {flags.map((one, place) => {
            const index = spans.length + records.length + place;
            const at = x(Date.parse(one.at));
            const pillWidth = characterWidth * one.label.length + 28;
            const pillLeft = Math.min(width - pillWidth, Math.max(0, at - pillWidth / 2));
            const pillTop = axis + axisRoom + 6;
            const toLeft = at + 36 > width;

            return (
              <SvgMark
                key={one.id}
                kind="flag"
                lead={null}
                label={`${whenOf(one)}: ${one.label}`}
                id={cursor.idOf(index)}
                className={`ins-strip-flag ${one.tone}${active === index ? " active" : ""}`}
                onShow={(how) => cursor.show(index, how)}
              >
                <rect
                  className="ins-hit"
                  x={at - 7}
                  y={head - flagRoom}
                  width={14}
                  height={pillTop - head + flagRoom}
                />
                <line className="ins-strip-flag-line" x1={at} x2={at} y1={head - flagRoom + 2} y2={axis + 2} />
                <line className="ins-strip-flag-stem" x1={at} x2={at} y1={axis + 22} y2={pillTop} />
                <path
                  d={
                    toLeft
                      ? `M${at} ${head - flagRoom + 2}h-30l8 8-8 8h30z`
                      : `M${at} ${head - flagRoom + 2}h30l-8 8 8 8h-30z`
                  }
                />
                <rect
                  className="ins-strip-pill"
                  x={pillLeft}
                  y={pillTop}
                  width={pillWidth}
                  height={pillHeight}
                  rx={12}
                />
                <text x={pillLeft + pillWidth / 2} y={pillTop + 16} textAnchor="middle">
                  {one.label}
                </text>
              </SvgMark>
            );
          })}
        </svg>
        {active !== null && (
          <StripReadout
            index={active}
            spans={spans}
            records={records}
            flags={flags}
            ownName={ownName}
            format={format}
            whenOf={whenOf}
            says={leads[active]?.says}
            x={
              active < spans.length
                ? x(Date.parse(spans[active]?.start ?? start))
                : active < spans.length + records.length
                  ? x(Date.parse(records[active - spans.length]?.at ?? start))
                  : x(Date.parse(flags[active - spans.length - records.length]?.at ?? start))
            }
            width={width}
          />
        )}
      </div>
      {caption && <p className="ins-strip-hint">Hover a part for its values · click a bar to open it</p>}
    </div>
  );
}

/** The readout of the part under the pointer or the keyboard: a span's name and time, or a record's place and words. */
function StripReadout({
  index,
  spans,
  records,
  flags,
  ownName,
  format,
  whenOf,
  says,
  x,
  width,
}: {
  index: number;
  spans: StripSpan[];
  records: StripRecord[];
  flags: StripFlag[];
  ownName: string;
  format: (milliseconds: number) => string;
  whenOf: (moment: { at: string }) => string;
  says: string | undefined;
  x: number;
  width: number;
}) {
  const span = index < spans.length ? spans[index] : undefined;
  const record = span ? undefined : records[index - spans.length];

  if (span) {
    const lines = [
      ...(span.lane ? [{ name: span.lane, value: "" }] : []),
      { name: span.failed ? "Failed after" : "Took", value: format(span.durationMs) },
      ...(span.phases ?? []).map((phase) => ({ name: phase.label, value: format(phase.durationMs) })),
    ];

    return <Readout title={span.name} lines={lines} says={says} x={x} width={width} />;
  }

  if (!record) {
    const flag = flags[index - spans.length - records.length];

    return flag ? <Readout title={whenOf(flag)} lines={[{ name: flag.label, value: "" }]} x={x} width={width} /> : null;
  }

  const lines = [{ name: record.own ? ownName : record.label, value: "" }];

  return <Readout title={whenOf(record)} lines={lines} says={says} x={x} width={width} />;
}

/**
 * The records whose offset is written under their dot: each far enough from the last one written and from the record
 * the strip is drawn for, whose own words are wider, so no two figures run into each other.
 *
 * @param records - The records, oldest first.
 * @param xOf - Where a record falls on the drawing.
 * @param ownX - Where the record the strip is drawn for falls, or null when there is none.
 * @returns The IDs of the records to label.
 */
function labelledRecords(
  records: readonly StripRecord[],
  xOf: (record: StripRecord) => number,
  ownX: number | null,
): Set<string> {
  const labelled = new Set<string>();
  let last = -Infinity;

  for (const one of records) {
    const at = xOf(one);
    const clear = ownX === null || Math.abs(ownX - at) >= labelRoom * 1.6;

    if (!one.own && at - last >= labelRoom && clear) {
      labelled.add(one.id);
      last = at;
    }
  }

  return labelled;
}
