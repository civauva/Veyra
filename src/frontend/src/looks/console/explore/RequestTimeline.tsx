import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

import type { LogEntry, Trace } from "../../../api/types";
import { useRelatedLogs } from "../../../logs/useRelatedLogs";
import { carryTime } from "../../../time/carryTime";
import { useTrace } from "../../../traces/useTrace";
import { formatMs, SpanStrip, type Lead, type StripRecord, type StripSpan } from "../../../ui/instruments";
import { laneOf } from "../../../traces/traceStory";
import { LinePartHead } from "./LinePartHead";

/** The most failed spans drawn under the request; the trace page has the rest. */
const mostFailed = 3;

/** A line of a trace. */
type TracedEntry = LogEntry & { traceId: string };

/** Props for {@link RequestTimeline}. */
export interface RequestTimelineProps {
  /** The line, of a trace. */
  entry: TracedEntry;
  /** The searched window, in which the trace's records are read. */
  window: { from: string; to: string };
  /**
   * Opens another record of the trace, where it stands in the list or under this line.
   *
   * @param record - The record.
   */
  onOpen(record: LogEntry): void;
}

/** The tone of a record's dot, by its level. */
function toneOf(severity: LogEntry["severity"]): StripRecord["tone"] {
  switch (severity) {
    case "Information":
      return "info";
    case "Warning":
      return "warning";
    case "Error":
    case "Fatal":
      return "error";
    default:
      return "other";
  }
}

/**
 * The line's request as its mockup drew it (ADR 0062), a {@link SpanStrip}: the request as a grey bar, the spans that
 * failed under it as red bars where they ran, and the trace's records as dots on a line under them, this line ringed.
 * A bar opens its span on the trace page and a dot opens its record; the pointer or the keyboard on one says what it
 * is. The server keeps the failed spans and the spans above them, so a long trace stays one small read.
 *
 * @param props - The line, the searched window, and how another record opens.
 */
export function RequestTimeline({ entry, window, onOpen }: RequestTimelineProps) {
  const [params] = useSearchParams();
  const trace = useTrace(entry.traceId, entry.timestamp, true).data;
  const related = useRelatedLogs(entry.traceId, window.from, window.to).items;
  const titleId = `ex-line-request-${entry.id}`;
  const records = useMemo(() => related ?? [], [related]);
  const strip = useMemo(() => (trace ? stripOf(trace, records, entry.id) : null), [trace, records, entry.id]);
  const traceId = entry.traceId;
  const spanLead = useCallback(
    (span: StripSpan): Lead => ({
      href: carryTime(`/traces/${traceId}?span=${span.id}`, params),
      says: "Click to open the span",
    }),
    [traceId, params],
  );
  const recordLead = useCallback(
    (record: StripRecord): Lead | null => {
      const found = records.find((one) => String(one.id) === record.id);

      return record.own || !found ? null : { onOpen: () => onOpen(found), says: "Click to open the line" };
    },
    [records, onOpen],
  );

  if (!trace || !strip) {
    return null;
  }

  const lines = `${records.length} ${records.length === 1 ? "line" : "lines"}`;

  return (
    <section className="ex-line-request advanced-only" aria-labelledby={titleId}>
      <LinePartHead
        id={titleId}
        icon="route"
        title="In its request"
        note={`${lines} in ${formatMs(trace.summary.durationMs)}`}
      >
        The request this line was written in: the request itself, the spans under it that failed, and the trace&apos;s
        lines as dots where they fell, this line ringed. Click a bar to open its span, or a dot to open its line.
      </LinePartHead>
      <SpanStrip
        title="Its request"
        start={trace.summary.start}
        durationMs={trace.summary.durationMs}
        spans={strip.spans}
        records={strip.records}
        ownName="this line"
        span={spanLead}
        record={recordLead}
      />
    </section>
  );
}

/** The request's own span and the failed ones under it as bars, and the trace's records as dots, this line its own. */
function stripOf(trace: Trace, records: readonly LogEntry[], id: LogEntry["id"]) {
  const root = trace.spans.find((span) => span.depth === 0) ?? trace.spans[0];
  const failed = trace.spans.filter((span) => span.status === "Error" && span !== root).slice(0, mostFailed);
  // Each in a lane that says what it is and where it ran, the failed ones joined to the request (VEY-217).
  const spans: StripSpan[] = (root ? [root, ...failed] : failed).map((span) => ({
    id: span.spanId,
    name: span.name,
    role: span === root ? "Request" : "Failed",
    lane: laneOf(span),
    parent: span === root ? undefined : root?.spanId,
    start: span.start,
    durationMs: span.durationMs,
    failed: span !== root && span.status === "Error",
  }));
  const dots: StripRecord[] = records.map((record) => ({
    id: String(record.id),
    at: record.timestamp,
    tone: toneOf(record.severity),
    label: record.body,
    own: record.id === id,
  }));

  return { spans, records: dots };
}
