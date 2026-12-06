import type { ReactNode } from "react";

import type { TraceSpan } from "../api/types";
import type { WaterfallSpan, WaterfallTwist } from "../ui/instruments";
import { serviceColor } from "./serviceColors";
import { endOf, formatDuration, startOf } from "./traceMath";

/** How a span is drawn as a waterfall row, beyond what the span says itself. */
export interface SpanRowOptions {
  /** Unique among the rows; the span's ID when left out. */
  key?: string;
  /** How deep it sits; the span's own depth when left out. */
  depth?: number;
  /** Whether it is on the critical path. */
  critical: boolean;
  /** Words inside its mark after its name. */
  note?: ReactNode;
  /** Badges beside its mark. */
  badges?: ReactNode;
  /** The twist that hides or shows what is under it. */
  twist?: WaterfallTwist | null;
  /** Whether the row carries the span's ID for a screen to find it; true when left out. */
  anchored?: boolean;
}

/** Each kind of span in a word, as the row's tag shows it; internal spans need none. */
const kindWords: Record<TraceSpan["kind"], string | undefined> = {
  Unspecified: undefined,
  Internal: undefined,
  Server: "server",
  Client: "client",
  Producer: "producer",
  Consumer: "consumer",
};

/**
 * A trace's span as a row of the shared waterfall (ADR 0058): its service's colour, its times, its exceptions, and
 * whether it failed. A folded row (VEY-166) runs to its last run's end and shows the runs' time together.
 *
 * @param span - The span, or a folded row of runs alike.
 * @param options - How it is drawn.
 * @returns The row.
 */
export function spanRow(span: TraceSpan, options: SpanRowOptions): WaterfallSpan {
  const fold = span.fold ?? null;

  return {
    kind: "span",
    key: options.key ?? span.spanId,
    spanId: span.spanId,
    name: span.name,
    who: span.service,
    color: serviceColor(span.service),
    start: startOf(span),
    end: fold ? Date.parse(fold.until) : endOf(span),
    depth: options.depth ?? span.depth,
    time: formatDuration(fold ? fold.totalMs : span.durationMs),
    timeTitle: fold
      ? `${formatDuration(fold.totalMs)} together, ${formatDuration(fold.medianMs)} each in the middle`
      : undefined,
    failed: fold ? fold.failed > 0 : span.status === "Error",
    critical: options.critical,
    folded: fold !== null,
    note: options.note,
    badges: options.badges,
    tag: kindWords[span.kind],
    exceptions: span.events.filter((event) => event.name === "exception").map((event) => Date.parse(event.timestamp)),
    twist: options.twist ?? null,
    anchored: options.anchored,
  };
}
