import { useState } from "react";

import type { TraceSpan, TraceSummary } from "../api/types";
import { formatCount } from "../logs/format";
import { Waterfall as SpanWaterfall, type WaterfallZoom } from "../ui/instruments";
import { spanRow } from "./spanRows";
import { formatDuration, waterfallRows } from "./traceMath";

/** Props for {@link Waterfall}. */
interface WaterfallProps {
  /** The spans the server listed for the view. */
  spans: TraceSpan[];
  /** The figures of the whole trace: its start and length set the timeline, and its critical path. */
  summary: TraceSummary;
  /** The selected span's ID, or null. */
  selected: string | null;
  /** Called with the span the person selects. */
  onSelect: (spanId: string) => void;
  /** Whether to draw the critical path. */
  showCriticalPath: boolean;
  /** The zoomed window, as the address keeps it, or null for the whole trace. */
  zoom?: WaterfallZoom | null;
  /** Called with a new window, or null for the whole trace. */
  onZoom?: (zoom: WaterfallZoom | null) => void;
}

/**
 * The spans of a trace on the shared waterfall (ADR 0058), one row each, indented under their parents, with the
 * minimap that zooms it. Bars take each service's colour; failed spans are red; exceptions show as red marks at the
 * moment they happened. With the critical path on, the spans that decided the duration are bold. A span whose parent
 * has not arrived is marked, so a gap is visible where it is (ADR 0014). Ten or more runs alike are one row that says
 * how many ran, and N+1 when they are one database statement run again and again (VEY-99). A span's name shows it
 * beside the waterfall.
 */
export function Waterfall({ spans, summary, selected, onSelect, showCriticalPath, zoom, onZoom }: WaterfallProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const critical = new Set(showCriticalPath ? summary.criticalPath : []);
  const repeated = new Set(summary.repeats.map((repeat) => repeat.firstSpanId));

  function toggle(spanId: string) {
    const next = new Set(collapsed);

    if (next.has(spanId)) {
      next.delete(spanId);
    } else {
      next.add(spanId);
    }

    setCollapsed(next);
  }

  const rows = waterfallRows(spans, collapsed).map((row) => {
    const span = row.span;
    const hidden = collapsed.has(span.spanId);

    return spanRow(span, {
      depth: row.depth,
      critical: critical.has(span.spanId),
      note: (
        <>
          {row.missingParent && <small> · parent not received</small>}
          {span.fold && (
            <small title={`${formatDuration(span.fold.totalMs)} together`}>
              {" "}
              · ×{formatCount(span.fold.count)} runs
            </small>
          )}
          {span.fold && repeated.has(span.spanId) && <small className="ins-wf-flag"> · N+1</small>}
        </>
      ),
      twist:
        row.children > 0
          ? {
              open: !hidden,
              label: `${hidden ? "Show" : "Hide"} the ${row.children} spans under ${span.name}`,
              onToggle: () => toggle(span.spanId),
            }
          : null,
    });
  });

  return (
    <div className="waterfall">
      <SpanWaterfall
        rows={rows}
        start={Date.parse(summary.start)}
        durationMs={summary.durationMs}
        selected={selected}
        zoom={zoom}
        onZoom={onZoom}
        span={(row) => ({ onOpen: () => onSelect(row.spanId), says: "Click to show the span beside the waterfall" })}
      />
    </div>
  );
}
