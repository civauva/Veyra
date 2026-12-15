import type { Trace } from "../../../api/types";
import { formatCount } from "../../../logs/format";
import { spanRow } from "../../../traces/spanRows";
import { waterfallRows } from "../../../traces/traceMath";
import { drawnByLayer, layerColors, layerNames, layerOrder } from "../../../traces/timeSplit";
import { runsPage, type FoldRunsState } from "../../../traces/useFoldRuns";
import { HelpTip } from "../../../ui/HelpTip";
import { Waterfall, type WaterfallMoment, type WaterfallRow, type WaterfallZoom } from "../../../ui/instruments";

/** Props for {@link TraceWaterfall}. */
export interface TraceWaterfallProps {
  /** The trace, with the spans the server listed for the view and the figures of every span. */
  trace: Trace;
  /** The chosen span, or null. */
  selected: string | null;
  /** Whether only the failed spans and those above them are listed. */
  errorsOnly: boolean;
  /** The spans whose children are hidden. */
  collapsed: ReadonlySet<string>;
  /** The runs read for the folded rows (VEY-166). */
  runs: FoldRunsState;
  /** The zoomed window, as the address keeps it, or null for the whole trace. */
  zoom?: WaterfallZoom | null;
  /** Called with a new window, or null for the whole trace. */
  onZoom?: (zoom: WaterfallZoom | null) => void;
  /** Called with the span the person picks. */
  onSelect: (spanId: string) => void;
  /** Hides or shows the children of a span. */
  onToggle: (spanId: string) => void;
  /** Asks for the failed spans only, or for every span again. */
  onErrorsOnly: (errorsOnly: boolean) => void;
  /** Moments of the whole trace drawn across the rows, as the moment its caller cancelled it (VEY-217). */
  moments?: WaterfallMoment[];
}

/**
 * The spans on the shared waterfall (VEY-79, ADR 0058), in the server's tree order, indented under their parents, with
 * the minimap that zooms it. The spans of the critical path are bold and marked; failed spans are red and end in a mark;
 * a span's bar is light where it waited on the spans under it. A span with
 * children folds them away. Ten or more runs alike under one parent arrive as one row that says how many ran and how
 * long they took together (VEY-166); opening it reads its runs a page at a time. The browser draws only the rows on
 * screen, so a long trace scrolls smoothly.
 */
export function TraceWaterfall({
  trace,
  selected,
  errorsOnly,
  collapsed,
  runs,
  zoom,
  onZoom,
  onSelect,
  onToggle,
  onErrorsOnly,
  moments,
}: TraceWaterfallProps) {
  const { spans, summary } = trace;
  const path = new Set(summary.criticalPath);
  const repeated = new Set(summary.repeats.map((repeat) => repeat.firstSpanId));
  const runCount = spans.reduce((sum, span) => sum + (span.fold ? span.fold.count - 1 : 0), 0);
  // A trace a browser started is drawn by layer (ADR 0086), so the waterfall tells the same story as the split.
  const byLayer = drawnByLayer(summary.split);
  const layerOf = new Map(spans.map((span) => [span.spanId, span.layer ?? null]));

  const drawn: WaterfallRow[] = waterfallRows(spans, collapsed).flatMap((row): WaterfallRow[] => {
    const span = row.span;
    const fold = span.fold;

    if (!fold) {
      const hidden = collapsed.has(span.spanId);

      return [
        spanRow(span, {
          depth: row.depth,
          critical: path.has(span.spanId),
          note: row.missingParent && <small> · parent not received</small>,
          twist:
            row.children > 0
              ? {
                  open: !hidden,
                  label: `${hidden ? "Show" : "Hide"} the ${row.children} spans under ${span.name}`,
                  onToggle: () => onToggle(span.spanId),
                }
              : null,
        }),
      ];
    }

    const state = runs.folds[span.spanId];
    const open = state?.open ?? false;
    const header = spanRow(span, {
      key: `fold ${span.spanId}`,
      depth: row.depth,
      critical: false,
      anchored: !open,
      badges: (
        <>
          {/* Beside the name, not in it, so a long name never cuts the count off. */}
          <small className="ins-wf-count">×{formatCount(fold.count)}</small>
          {repeated.has(span.spanId) && <small className="ins-wf-flag"> · N+1</small>}
          {fold.failed > 0 && <small className="ins-wf-flag"> · {formatCount(fold.failed)} failed</small>}
        </>
      ),
      twist: {
        open,
        label: `${open ? "Hide" : "Show"} the ${formatCount(fold.count)} runs of ${span.name}`,
        onToggle: () => (open ? runs.close(span.spanId) : void runs.open(span.spanId)),
      },
    });

    if (!open || !state) {
      return [header];
    }

    const left = (state.total ?? fold.count) - state.runs.length;

    return [
      // While its runs show, the folded row is only their heading: the first run is the one marked as chosen.
      { ...header, heading: true },
      ...state.runs.map((run) =>
        spanRow(run, {
          key: `run ${run.spanId}`,
          depth: row.depth + 1,
          critical: path.has(run.spanId),
          note: run.spanId === fold.slowestSpanId && <small className="ins-wf-flag"> · slowest</small>,
        }),
      ),
      {
        kind: "note",
        key: `more ${span.spanId}`,
        depth: row.depth + 1,
        content: state.error ? (
          <span className="cn-bad" role="alert">
            Could not read the runs: {state.error}{" "}
            <button type="button" className="link-button" onClick={() => void runs.more(span.spanId)}>
              Try again
            </button>
          </span>
        ) : state.loading ? (
          "Reading the runs…"
        ) : left > 0 ? (
          <button type="button" className="link-button" onClick={() => void runs.more(span.spanId)}>
            Show {formatCount(Math.min(runsPage, left))} more of {formatCount(left)}
          </button>
        ) : (
          `All ${formatCount(state.runs.length)} runs, ${state.order === "slowest" ? "slowest first" : "by start"}`
        ),
      },
    ];
  });
  const rows = byLayer
    ? drawn.map((row) => {
        const layer = row.kind === "span" ? layerOf.get(row.spanId) : null;

        return layer ? { ...row, color: layerColors[layer] } : row;
      })
    : drawn;

  return (
    <section className="cn-card" aria-labelledby="tr-waterfall" data-assistant-part="waterfall">
      <header>
        <h2 id="tr-waterfall">Waterfall</h2>
        <HelpTip label="Waterfall">
          Every span of the trace on one timeline, indented under the span that called it. The bar shows when it ran and
          for how long; red ones failed and end in a red dot. A bar is light where the span waited on the spans under
          it, so its own work stands out. A flag across the rows marks a moment of the whole trace, such as when its
          caller cancelled it. The bold bars and the mark at the left are the critical path: the chain of spans the
          trace waited on. Drag across the strip on top to zoom into a part of the trace. Ten or more runs of the same
          thing under one span, such as one query for each item of a loop, are one row that says how many ran and how
          long they took together; open it to see the runs. N+1 marks such a row of database statements. Errors only
          asks the server for the failed spans and the spans above them.
        </HelpTip>
        <span className="cn-meta">
          <button
            type="button"
            className="tr-errors"
            aria-pressed={errorsOnly}
            disabled={summary.failed === 0 && !errorsOnly}
            onClick={() => onErrorsOnly(!errorsOnly)}
          >
            Errors only
          </button>{" "}
          {formatCount(spans.length + runCount)} of {formatCount(summary.spans)} spans
          {runCount > 0 && ` · ${formatCount(spans.length)} rows`}
        </span>
      </header>
      <Waterfall
        rows={rows}
        start={Date.parse(summary.start)}
        durationMs={summary.durationMs}
        selected={selected}
        zoom={zoom}
        onZoom={onZoom}
        moments={moments}
        span={(row) => ({ onOpen: () => onSelect(row.spanId), says: "Click to show the span beside the waterfall" })}
      />
      <footer>
        <span>
          <i className="tr-wf-mark on tr-wf-key" aria-hidden="true" /> marks the critical path: the spans the trace
          waited on
        </span>
        {byLayer && (
          <span className="tr-wf-layers">
            Coloured by layer:
            {layerOrder.map((layer) => (
              <span key={layer}>
                <i style={{ background: layerColors[layer] }} aria-hidden="true" /> {layerNames[layer]}
              </span>
            ))}
          </span>
        )}
        {errorsOnly && (
          <button type="button" className="link-button" onClick={() => onErrorsOnly(false)}>
            Show all {formatCount(summary.spans)} →
          </button>
        )}
      </footer>
    </section>
  );
}
