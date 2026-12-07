import { useMemo, useRef } from "react";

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
  /** Its name, as "UPDATE BoardImport"; written in or beside its bar. */
  name: string;
  /** When it started, as an ISO instant. */
  start: string;
  /** How long it took, in milliseconds. */
  durationMs: number;
  /** Whether it failed, which draws it red. */
  failed: boolean;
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
  /** When the request started, as an ISO instant. */
  start: string;
  /** How long the request took, in milliseconds. */
  durationMs: number;
  /** The spans to draw, the request's own first; a few, such as the request and the spans that failed under it. */
  spans: StripSpan[];
  /** The records written during it, oldest first. */
  records: StripRecord[];
  /** The words before the offset of the record the strip is drawn for, as "this line"; "this one" when left out. */
  ownName?: string;
  /** Where a span leads, as the span on the trace page. */
  span: LeadOf<StripSpan>;
  /** Where a record leads, as the record opened in its list; null for the record the strip is drawn for. */
  record: LeadOf<StripRecord>;
  /** Formats durations; as `41 ms` or `1.84 s` when left out. */
  format?: (milliseconds: number) => string;
}

/** A bar's height and the gap under it, the room for a dot's label, and the drawing's inset at each side, in pixels. */
const barHeight = 18;
const rowGap = 6;
const labelRoom = 72;
const inset = 8;

/** About how wide a character of a bar's words is, in pixels, so the words go inside a bar only when they fit. */
const characterWidth = 6.4;

/**
 * A request drawn small (ADR 0058), as a short {@link Waterfall}: its spans as bars where they ran, the request's own
 * grey and the failed ones red, and the records written during it as dots on a line under them, the record it is drawn
 * for ringed (ADR 0062). It is as wide as its box, so its words keep their size on any screen.
 *
 * It is one Tab stop: the arrow keys move through the spans and then the records, the readout says what each is, how
 * long it took or when it fell, and Enter opens it, as a click does; the pointer reads each one too.
 */
export function SpanStrip({
  title,
  start,
  durationMs,
  spans,
  records,
  ownName = "this one",
  span,
  record,
  format = formatMs,
}: SpanStripProps) {
  const frame = useRef<HTMLDivElement>(null);
  const { width: measured } = useBoxSize(frame);
  const width = Math.max(160, measured);
  const open = useOpenLead();
  const leads = useMemo<(Lead | null)[]>(
    () => [...spans.map((one) => span(one)), ...records.map((one) => record(one))],
    [spans, records, span, record],
  );
  const cursor = useMarkCursor({
    count: spans.length + records.length,
    onOpen: (index) => {
      const lead = leads[index];

      if (lead) {
        open(lead);
      }
    },
  });
  const begin = Date.parse(start);
  const length = Math.max(1, durationMs);
  const x = (at: number) =>
    Math.min(width - inset, Math.max(inset, inset + ((at - begin) / length) * (width - 2 * inset)));
  const line = spans.length * (barHeight + rowGap) + 10;
  const height = line + 24;
  const offsetOf = (one: StripRecord) => Date.parse(one.at) - begin;
  const whenOf = (one: StripRecord) => {
    const offset = offsetOf(one);

    return offset < 0 ? `${format(-offset)} before it` : `${format(offset)} into it`;
  };
  const spanName = (one: StripSpan) => `${one.name}, ${format(one.durationMs)}${one.failed ? ", failed" : ""}`;
  const ownX = records.find((one) => one.own);
  const labelled = labelledRecords(records, (one) => x(Date.parse(one.at)), ownX ? x(Date.parse(ownX.at)) : null);
  const active = cursor.active;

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
          {spans.map((one, index) => {
            const left = x(Date.parse(one.start));
            const barWidth = Math.max(4, x(Date.parse(one.start) + one.durationMs) - left);
            const y = index * (barHeight + rowGap);
            const words = `${one.name} · ${format(one.durationMs)}${one.failed ? " · failed" : ""}`;
            const room = characterWidth * words.length + 16;
            const inside = barWidth > room;
            const after = left + barWidth + room < width;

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
                <rect x={left} y={y} width={barWidth} height={barHeight} rx={4} />
                <text
                  x={inside ? left + 8 : after ? left + barWidth + 6 : left - 6}
                  y={y + 13}
                  textAnchor={inside || after ? "start" : "end"}
                >
                  {words}
                </text>
              </SvgMark>
            );
          })}
          <line className="ins-strip-line" x1={0} x2={width} y1={line} y2={line} />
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
                    textAnchor={one.own ? "end" : at < 30 ? "start" : "middle"}
                  >
                    {one.own ? `${ownName} · ${words}` : words}
                  </text>
                )}
              </SvgMark>
            );
          })}
        </svg>
        {active !== null && (
          <StripReadout
            index={active}
            spans={spans}
            records={records}
            ownName={ownName}
            format={format}
            whenOf={whenOf}
            says={leads[active]?.says}
            x={
              active < spans.length
                ? x(Date.parse(spans[active]?.start ?? start))
                : x(Date.parse(records[active - spans.length]?.at ?? start))
            }
            width={width}
          />
        )}
      </div>
    </div>
  );
}

/** The readout of the part under the pointer or the keyboard: a span's name and time, or a record's place and words. */
function StripReadout({
  index,
  spans,
  records,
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
  ownName: string;
  format: (milliseconds: number) => string;
  whenOf: (record: StripRecord) => string;
  says: string | undefined;
  x: number;
  width: number;
}) {
  const span = index < spans.length ? spans[index] : undefined;
  const record = span ? undefined : records[index - spans.length];

  if (span) {
    const lines = [{ name: span.failed ? "Failed after" : "Took", value: format(span.durationMs) }];

    return <Readout title={span.name} lines={lines} says={says} x={x} width={width} />;
  }

  if (!record) {
    return null;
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
