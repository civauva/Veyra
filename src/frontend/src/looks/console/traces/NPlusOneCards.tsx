import { useState } from "react";

import type { Trace, TraceRepeat, TraceSpan } from "../../../api/types";
import { formatCount } from "../../../logs/format";
import { nPlusOneAdvice } from "../../../traces/nPlusOneAdvice";
import { formatDuration } from "../../../traces/traceMath";
import { SensitiveText } from "../../../ui/HiddenValue";

/** How many N+1s the trace's head lists; the rest wait in the waterfall. */
const shown = 3;

/** Props for {@link NPlusOneCards}. */
export interface NPlusOneCardsProps {
  /** The trace, with its N+1s in its summary, the longest first. */
  trace: Trace;
  /** The trace's root span, or its first span when the root has not arrived. */
  root: TraceSpan;
  /**
   * Brings a run into view on the waterfall and picks it. A run inside a folded row names that row and the order to
   * read its runs in, so the row opens first.
   */
  onShow: (spanId: string, fold?: { spanId: string; order: "start" | "slowest" }) => void;
}

/**
 * The N+1s of a trace (VEY-99, VEY-166), each a card: the statement, how often it ran, how long that took and what
 * share of the trace it is, where it ran, and how to fix it in the service's language. The longest is open; the others
 * are one line each until opened.
 */
export function NPlusOneCards({ trace, root, onShow }: NPlusOneCardsProps) {
  const repeats = trace.summary.repeats.slice(0, shown);
  const [open, setOpen] = useState<number>(0);

  if (repeats.length === 0) {
    return null;
  }

  return (
    <section className="tr-n1s" aria-label="N+1 queries" data-assistant-part="n-plus-one">
      {repeats.map((repeat, index) => (
        <NPlusOneCard
          key={`${repeat.parentSpanId} ${repeat.firstSpanId}`}
          trace={trace}
          root={root}
          repeat={repeat}
          index={index}
          of={trace.summary.repeats.length}
          open={open === index}
          onOpen={() => setOpen(open === index ? -1 : index)}
          onShow={onShow}
        />
      ))}
    </section>
  );
}

/** Props for {@link NPlusOneCard}. */
interface NPlusOneCardProps {
  /** The trace. */
  trace: Trace;
  /** Its root span. */
  root: TraceSpan;
  /** The N+1. */
  repeat: TraceRepeat;
  /** Its place among the trace's N+1s, from 0. */
  index: number;
  /** How many N+1s the trace has. */
  of: number;
  /** Whether the card shows its figures and its fix. */
  open: boolean;
  /** Opens or closes the card. */
  onOpen: () => void;
  /** Brings a run into view on the waterfall. */
  onShow: NPlusOneCardsProps["onShow"];
}

/** One N+1: a line when closed; open, its figures, where it ran, and how to fix it. */
function NPlusOneCard({ trace, root, repeat, index, of, open, onOpen, onShow }: NPlusOneCardProps) {
  const parent = trace.spans.find((span) => span.spanId === repeat.parentSpanId);
  const folded = trace.spans.find((span) => span.spanId === repeat.firstSpanId && span.fold);
  const share = Math.min(1, repeat.totalMs / Math.max(trace.summary.durationMs, 0.001));
  const percent = `${Math.round(share * 100)}%`;
  const advice = nPlusOneAdvice(repeat);
  const where = parent?.attributes["code.function.name"] ?? parent?.attributes["code.function"] ?? parent?.name;
  const route = root.attributes["http.route"];
  const id = `tr-n1-${index}`;

  return (
    <article className={open ? "tr-n1 open" : "tr-n1"} aria-labelledby={id}>
      <header>
        <span className="tr-n1-pill">
          N+1 · {index + 1} of {of}
        </span>
        <h2 id={id}>
          {open ? (
            `The same query ran ${formatCount(repeat.count)} times in one request`
          ) : (
            <SensitiveText value={repeat.statement}>
              <code>{repeat.statement}</code>
            </SensitiveText>
          )}
        </h2>
        <span className="tr-n1-share">
          {open
            ? `${percent} of the trace`
            : `${formatCount(repeat.count)} × · ${formatDuration(repeat.totalMs)} · ${percent}`}
        </span>
        <button
          type="button"
          className="tr-wf-twist"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          aria-label={open ? "Hide the details of this N+1" : "Show the details of this N+1"}
          onClick={onOpen}
        >
          {open ? "▾" : "▸"}
        </button>
      </header>

      {open && (
        <div id={`${id}-body`} className="tr-n1-body">
          <pre className="tr-n1-statement">
            <SensitiveText value={repeat.statement} />
          </pre>

          <dl className="tr-n1-figures">
            <div>
              <dt>Runs</dt>
              <dd>{formatCount(repeat.count)}</dd>
            </div>
            <div>
              <dt>Time in all</dt>
              <dd>
                {formatDuration(repeat.totalMs)}
                <span className="tr-n1-bar" aria-hidden="true">
                  <i style={{ width: percent }} />
                </span>
              </dd>
            </div>
            <div>
              <dt>Each, median</dt>
              <dd>{formatDuration(repeat.medianMs)}</dd>
            </div>
            <div>
              <dt>Slowest</dt>
              <dd>{formatDuration(repeat.maxMs)}</dd>
            </div>
          </dl>

          <p className="tr-n1-where">
            Under <code>{where ?? "one span"}</code>
            {parent && parent.name !== where && <> ({parent.name})</>}
            {route && (
              <>
                {" "}
                · route <code>{route}</code>
              </>
            )}
          </p>

          <div className="tr-n1-fix">
            <h3>How to fix it</h3>
            <p>{advice.why}</p>
            <ol>
              {advice.steps.map((step) => (
                <li key={step.text}>
                  {step.text}
                  {step.code && <pre className="tr-n1-code">{step.code}</pre>}
                </li>
              ))}
            </ol>
            {advice.savingMs > 0 && (
              <p className="tr-n1-saving">
                Expected: {formatCount(repeat.count)} queries become one, or a few in batches. Up to{" "}
                {formatDuration(advice.savingMs)} of this request saved.
              </p>
            )}
          </div>

          <div className="tr-n1-actions">
            <button type="button" className="cn-button" onClick={() => onShow(repeat.firstSpanId)}>
              Show the first run
            </button>
            <button
              type="button"
              className="cn-button"
              onClick={() =>
                onShow(repeat.slowestSpanId, folded ? { spanId: folded.spanId, order: "slowest" } : undefined)
              }
            >
              Show the slowest run ({formatDuration(repeat.maxMs)})
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
