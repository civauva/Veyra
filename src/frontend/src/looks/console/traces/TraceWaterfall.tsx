import type { ReactNode } from "react";

import type { Trace, TraceSpan } from "../../../api/types";
import { formatCount } from "../../../logs/format";
import { endOf, formatDuration, startOf, waterfallRows } from "../../../traces/traceMath";
import { runsPage, type FoldRunsState } from "../../../traces/useFoldRuns";
import { HelpTip } from "../../../ui/HelpTip";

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
  /** Called with the span the person picks. */
  onSelect: (spanId: string) => void;
  /** Hides or shows the children of a span. */
  onToggle: (spanId: string) => void;
  /** Asks for the failed spans only, or for every span again. */
  onErrorsOnly: (errorsOnly: boolean) => void;
}

/**
 * The spans on one timeline, in the server's tree order, indented under their parents (VEY-79). The spans of the
 * critical path carry a mark; failed spans are red. A span with children folds them away. Ten or more runs alike under
 * one parent arrive as one row that says how many ran and how long they took together (VEY-166); opening it reads its
 * runs a page at a time. The browser draws only the rows on screen, so a long trace scrolls smoothly.
 */
export function TraceWaterfall({
  trace,
  selected,
  errorsOnly,
  collapsed,
  runs,
  onSelect,
  onToggle,
  onErrorsOnly,
}: TraceWaterfallProps) {
  const { spans, summary } = trace;
  const path = new Set(summary.criticalPath);
  const repeated = new Set(summary.repeats.map((repeat) => repeat.firstSpanId));
  const start = Date.parse(summary.start);
  const length = Math.max(summary.durationMs, 0.001);
  const at = (time: number) => ((time - start) / length) * 100;
  const rows = waterfallRows(spans, collapsed);
  const runCount = spans.reduce((sum, span) => sum + (span.fold ? span.fold.count - 1 : 0), 0);

  function bar(from: number, to: number, className: string | undefined) {
    const left = at(from);
    const width = Math.max(0.3, at(to) - left);

    return (
      <span className="tr-wf-track" aria-hidden="true">
        <i className={className} style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }} />
      </span>
    );
  }

  function spanRow(span: TraceSpan, depth: number, twist: ReactNode, extra: ReactNode, key: string) {
    const onPath = path.has(span.spanId);
    const bad = span.status === "Error";

    return (
      <li key={key} data-span={span.spanId} className={span.spanId === selected ? "tr-wf-row selected" : "tr-wf-row"}>
        <span className="tr-wf-name" style={{ paddingLeft: `${depth * 14}px` }}>
          {twist ?? <span className="tr-wf-twist" />}
          {onPath ? (
            <i className="tr-wf-mark on" title="On the critical path" />
          ) : (
            <i className="tr-wf-mark" aria-hidden="true" />
          )}
          <button
            type="button"
            className="tr-wf-pick"
            aria-pressed={span.spanId === selected}
            onClick={() => onSelect(span.spanId)}
          >
            {span.name} <small>{span.service}</small>
            {extra}
          </button>
        </span>
        {bar(startOf(span), endOf(span), bad ? "bad" : onPath ? "critical" : undefined)}
        <span className={bad ? "tr-wf-time cn-bad" : "tr-wf-time"}>{formatDuration(span.durationMs)}</span>
      </li>
    );
  }

  return (
    <section className="cn-card" aria-labelledby="tr-waterfall">
      <header>
        <h2 id="tr-waterfall">Waterfall</h2>
        <HelpTip label="Waterfall">
          Every span of the trace on one timeline, indented under the span that called it. The bar shows when it ran and
          for how long; red ones failed. The mark at the left is the critical path: the chain of spans the trace waited
          on. Ten or more runs of the same thing under one span, such as one query for each item of a loop, are one row
          that says how many ran and how long they took together; open it to see the runs. N+1 marks such a row of
          database statements. Errors only asks the server for the failed spans and the spans above them.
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
      <div className="tr-wf-row tr-wf-head" aria-hidden="true">
        <span>Span</span>
        <span className="tr-wf-ticks">
          {[0, 1 / 3, 2 / 3, 1].map((share) => (
            <span key={share}>{share === 0 ? "0" : formatDuration(summary.durationMs * share)}</span>
          ))}
        </span>
        <span className="tr-wf-time">Time</span>
      </div>
      <ul className="tr-waterfall" aria-label="Spans">
        {rows.flatMap((row) => {
          const span = row.span;
          const fold = span.fold;

          if (!fold) {
            const twist =
              row.children > 0 ? (
                <button
                  type="button"
                  className="tr-wf-twist"
                  aria-expanded={!collapsed.has(span.spanId)}
                  aria-label={`${collapsed.has(span.spanId) ? "Show" : "Hide"} the ${row.children} spans under ${span.name}`}
                  onClick={() => onToggle(span.spanId)}
                >
                  {collapsed.has(span.spanId) ? "▸" : "▾"}
                </button>
              ) : null;

            return [
              spanRow(span, row.depth, twist, row.missingParent && <small> · parent not received</small>, span.spanId),
            ];
          }

          const state = runs.folds[span.spanId];
          const open = state?.open ?? false;
          const bad = fold.failed > 0;
          const header = (
            <li
              key={`fold ${span.spanId}`}
              data-span={open ? undefined : span.spanId}
              className={["tr-wf-row", "tr-wf-fold", !open && span.spanId === selected ? "selected" : ""]
                .filter(Boolean)
                .join(" ")}
            >
              <span className="tr-wf-name" style={{ paddingLeft: `${row.depth * 14}px` }}>
                <button
                  type="button"
                  className="tr-wf-twist"
                  aria-expanded={open}
                  aria-label={`${open ? "Hide" : "Show"} the ${formatCount(fold.count)} runs of ${span.name}`}
                  onClick={() => (open ? runs.close(span.spanId) : void runs.open(span.spanId))}
                >
                  {open ? "▾" : "▸"}
                </button>
                <i className="tr-wf-mark" aria-hidden="true" />
                <button
                  type="button"
                  className="tr-wf-pick"
                  aria-pressed={!open && span.spanId === selected}
                  onClick={() => onSelect(span.spanId)}
                >
                  {span.name} <small>{span.service}</small>
                </button>
                {/* Beside the name, not in it, so a long name never cuts the count off. */}
                <small className="tr-wf-count">×{formatCount(fold.count)}</small>
                {repeated.has(span.spanId) && <small className="tr-wf-repeat"> · N+1</small>}
                {bad && <small className="cn-bad"> · {formatCount(fold.failed)} failed</small>}
              </span>
              {bar(startOf(span), Date.parse(fold.until), bad ? "bad" : "fold")}
              <span
                className={bad ? "tr-wf-time cn-bad" : "tr-wf-time"}
                title={`${formatDuration(fold.totalMs)} together, ${formatDuration(fold.medianMs)} each in the middle`}
              >
                {formatDuration(fold.totalMs)}
              </span>
            </li>
          );

          if (!open || !state) {
            return [header];
          }

          const left = (state.total ?? fold.count) - state.runs.length;

          return [
            header,
            ...state.runs.map((run) =>
              spanRow(
                run,
                row.depth + 1,
                null,
                run.spanId === fold.slowestSpanId && <small className="tr-wf-repeat"> · slowest</small>,
                `run ${run.spanId}`,
              ),
            ),
            <li key={`more ${span.spanId}`} className="tr-wf-row tr-wf-more">
              <span style={{ paddingLeft: `${(row.depth + 1) * 14 + 20}px` }}>
                {state.error ? (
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
                )}
              </span>
            </li>,
          ];
        })}
      </ul>
      <footer>
        <span>
          <i className="tr-wf-mark on tr-wf-key" aria-hidden="true" /> marks the critical path: the spans the trace
          waited on
        </span>
        {errorsOnly && (
          <button type="button" className="link-button" onClick={() => onErrorsOnly(false)}>
            Show all {formatCount(summary.spans)} →
          </button>
        )}
      </footer>
    </section>
  );
}
