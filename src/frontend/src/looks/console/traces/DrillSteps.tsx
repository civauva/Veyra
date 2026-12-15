import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Link } from "react-router";

import type { Trace, TraceSpan } from "../../../api/types";
import { exploreWith } from "../../../explore/exploreAddress";
import { termText } from "../../../logs/queryText";
import { databaseName, layerOfSpan, whereOf } from "../../../traces/callTree";
import { callerOf, drill, type DrillLeaf, type Step, type StepRow } from "../../../traces/drillSteps";
import { layerNames, percent } from "../../../traces/timeSplit";
import { formatDuration } from "../../../traces/traceMath";
import { isHidden } from "../../../ui/hidden";
import { SensitiveText } from "../../../ui/HiddenValue";
import { useBoxSize } from "../../../ui/instruments/size";
import "./drillSteps.css";

/** The narrowest a step's column is drawn; a step with less room folds into a rail. */
const columnMin = 280;

/** How wide a folded step's rail is, its gap to the next included. */
const railWidth = 40 + 22;

/** The gap between two columns, where the arrow runs. */
const gap = 22;

/** Below this width the steps show one at a time, with the way back as chips above. */
const narrowBelow = 520;

/** The most steps drawn as columns at once. */
const columnsAtMost = 4;

/** How far before and after the trace the traces with its statement are looked for. */
const aroundMs = 60 * 60_000;

/** Props for {@link DrillSteps}. */
export interface DrillStepsProps {
  /** The trace, with its split. */
  trace: Trace;
  /** The keys picked, from the address. */
  path: string[];
  /** Picks a path; each pick is a step of the history. */
  onPath: (path: string[]) => void;
  /** Shows a span on the waterfall and beside it. */
  onSpan: (spanId: string) => void;
}

/** An arrow from a picked row to the next step, ending on that step's border. */
interface Arrow {
  /** Where it starts, at the picked row's right edge. */
  x1: number;
  y1: number;
  /** Where its tip touches the next step. */
  x2: number;
  y2: number;
  /** The layer it is drawn in. */
  layer: string;
}

/**
 * Where the time went, drilled into one step at a time (ADR 0086). Each step is a list: the click's layers, then what
 * the row picked is made of, until a span or a piece of time that goes no deeper opens its details. On a wide screen
 * the steps stand side by side, an arrow running from each picked row into the step it opened; steps without room fold
 * into rails that keep the row picked, its time, and its arrow. Below 520 px one step shows at a time, the steps passed
 * as chips above it and a span's details as a sheet. A row goes deeper (›) or opens its details (↗); ‹, Esc, and Back
 * go back one step.
 */
export function DrillSteps({ trace, path, onPath, onSpan }: DrillStepsProps) {
  const box = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  const { width } = useBoxSize(box);
  const { steps, leaf } = drill(trace, path, formatDuration);
  const narrow = width < narrowBelow;
  const items = steps.length + (leaf ? 1 : 0);
  const full = fullColumns(width, items);
  const folded = narrow ? 0 : items - full;
  const arrows = useArrows(columns, `${path.join("/")}|${width}|${narrow}`);
  const pick = (index: number, row: StepRow) => onPath([...path.slice(0, index), row.key]);
  const back = () => onPath(path.slice(0, -1));

  return (
    <div
      className="ds"
      ref={box}
      data-assistant-part="split-steps"
      onKeyDown={(event) => {
        if (event.key === "Escape" && path.length > 0) {
          event.stopPropagation();
          back();
        }
      }}
    >
      {narrow ? (
        <OneStep trace={trace} steps={steps} leaf={leaf} path={path} onPath={onPath} onPick={pick} onSpan={onSpan} />
      ) : (
        <div className="ds-cols" ref={columns}>
          {steps.map((step, index) =>
            index < folded ? (
              <Rail key={`${index}:${step.key}`} step={step} onOpen={() => onPath(path.slice(0, index + 1))} />
            ) : (
              <Column
                key={`${index}:${step.key}`}
                step={step}
                newest={index === steps.length - 1 && !leaf}
                before={steps[index - 1] ?? null}
                onPick={(row) => pick(index, row)}
                onBack={() => onPath(path.slice(0, index - 1))}
              />
            ),
          )}
          {leaf && (
            <div className={`ds-col ds-detail ds-now ts-${leaf.row.layer}`} role="region" aria-label={leaf.row.name}>
              <button type="button" className="ds-back" onClick={back}>
                ‹ {leaf.step.title}
              </button>
              <Details trace={trace} leaf={leaf} onSpan={onSpan} />
            </div>
          )}
          <svg className="ds-arrows" aria-hidden="true">
            {arrows.map((arrow, index) => (
              <ArrowLine key={index} arrow={arrow} />
            ))}
          </svg>
        </div>
      )}
      <p className="ds-hint">
        {folded > 0
          ? `${folded === 1 ? "1 step is" : `${folded} steps are`} folded into rails: each keeps the row you picked, its time, and its arrow. Click one to open that step again.`
          : "A row goes deeper (›) or opens its details (↗). ‹, Esc, or Back go back one step."}
      </p>
    </div>
  );
}

/** How many of the steps fit as columns beside the rails of the ones before them; at least the newest. */
function fullColumns(width: number, items: number): number {
  for (let shown = Math.min(items, columnsAtMost); shown > 1; shown -= 1) {
    if (shown * columnMin + (items - shown) * railWidth + (shown - 1) * gap <= width) {
      return shown;
    }
  }

  return 1;
}

/**
 * The arrows from each step's picked row to the next step, measured once the steps are drawn and again whenever they
 * change size, such as when Advanced adds lines.
 */
function useArrows(columns: RefObject<HTMLDivElement | null>, drawn: string): Arrow[] {
  const [arrows, setArrows] = useState<Arrow[]>([]);

  useLayoutEffect(() => {
    const measure = () => {
      const found = columns.current ? arrowsOf(columns.current) : [];

      setArrows((current) => (JSON.stringify(current) === JSON.stringify(found) ? current : found));
    };
    const frame = requestAnimationFrame(measure);
    const row = columns.current;

    if (!row || typeof ResizeObserver === "undefined") {
      return () => cancelAnimationFrame(frame);
    }

    const observer = new ResizeObserver(measure);

    observer.observe(row);
    row.querySelectorAll(":scope > .ds-col, :scope > .ds-rail").forEach((part) => observer.observe(part));

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [columns, drawn]);

  return arrows;
}

/** The arrows of the steps as drawn: from each picked row, or a rail, to the left border of the step after it. */
function arrowsOf(row: HTMLElement): Arrow[] {
  const origin = row.getBoundingClientRect();
  const parts = [...row.querySelectorAll<HTMLElement>(":scope > .ds-col, :scope > .ds-rail")];
  const found: Arrow[] = [];

  parts.forEach((part, index) => {
    const next = parts[index + 1];
    const picked = part.querySelector<HTMLElement>("[data-picked]");

    if (!next || !picked) {
      return;
    }

    const from = (part.classList.contains("ds-rail") ? part : picked).getBoundingClientRect();
    const mark = picked.getBoundingClientRect();
    const to = next.getBoundingClientRect();
    const y1 = mark.top + mark.height / 2 - origin.top;

    found.push({
      x1: from.right - origin.left,
      y1,
      x2: to.left - origin.left,
      y2: Math.min(Math.max(y1, to.top - origin.top + 18), to.bottom - origin.top - 18),
      layer: picked.dataset.picked ?? "browser",
    });
  });

  return found;
}

/** A straight arrow whose tip touches the next step's outer border. */
function ArrowLine({ arrow }: { arrow: Arrow }) {
  const angle = Math.atan2(arrow.y2 - arrow.y1, arrow.x2 - arrow.x1);
  const length = 8;
  const half = 4.5;
  const baseX = arrow.x2 - length * Math.cos(angle);
  const baseY = arrow.y2 - length * Math.sin(angle);
  const sideX = -Math.sin(angle) * half;
  const sideY = Math.cos(angle) * half;

  return (
    <g className={`ds-arrow ts-${arrow.layer}`}>
      <line x1={arrow.x1} y1={arrow.y1} x2={baseX} y2={baseY} />
      <path d={`M${arrow.x2} ${arrow.y2} L${baseX + sideX} ${baseY + sideY} L${baseX - sideX} ${baseY - sideY}z`} />
    </g>
  );
}

/** Props for {@link Column}. */
interface ColumnProps {
  /** The step. */
  step: Step;
  /** Whether it is the newest step, which says what took the most and has the way back. */
  newest: boolean;
  /** The step before it, which ‹ goes back to; null for the click's. */
  before: Step | null;
  /** Picks a row. */
  onPick: (row: StepRow) => void;
  /** Goes back to the step before. */
  onBack: () => void;
}

/** One step as a column: its title, how its time splits, and its rows. */
function Column({ step, newest, before, onPick, onBack }: ColumnProps) {
  return (
    <div
      className={`ds-col ts-${step.layer}${newest ? " ds-now" : ""}`}
      role="region"
      aria-label={step.title}
      aria-current={newest ? "step" : undefined}
    >
      {newest && before && (
        <button type="button" className="ds-back" onClick={onBack}>
          ‹ {before.title}
        </button>
      )}
      <StepHead step={step} />
      <StepBody step={step} newest={newest} onPick={onPick} />
    </div>
  );
}

/** A step's title with its colour, its time, and where it ran. */
function StepHead({ step }: { step: Step }) {
  return (
    <div className="ds-head">
      <span className="ds-dot" aria-hidden="true" />
      <div>
        <h3 className="ds-title">{step.title}</h3>
        <p className="ds-sub">{step.sub}</p>
      </div>
    </div>
  );
}

/** Props for {@link StepBody}. */
interface StepBodyProps {
  /** The step. */
  step: Step;
  /** Whether it says what took the most. */
  newest: boolean;
  /** Picks a row. */
  onPick: (row: StepRow) => void;
  /** A row to show picked when the step's own pick is not drawn, such as on a phone. */
  lit?: string | null;
}

/** How a step's time splits between its rows, the sentence on the newest, and the rows. */
function StepBody({ step, newest, onPick, lit }: StepBodyProps) {
  const total = step.rows.reduce((sum, row) => sum + row.ms, 0);
  const largest = step.rows.reduce<StepRow | null>((most, row) => (!most || row.ms > most.ms ? row : most), null);
  const picked = lit === undefined ? step.picked : lit;

  return (
    <>
      <div className="ds-pieces" aria-hidden="true">
        {step.rows
          .filter((row) => row.ms > 0)
          .map((row) => (
            <i key={row.key} className={`ts-${row.layer}`} style={{ flexGrow: row.ms, flexBasis: 0 }} />
          ))}
      </div>
      {newest && largest && total > 0 && (
        <p className="ds-say">
          <b className={`ts-word ts-${largest.layer}`}>{largest.name}</b> took the most: {formatDuration(largest.ms)},{" "}
          {percent(largest.ms / total)}.
        </p>
      )}
      {step.rows.length > 0 ? (
        <ol className="ds-rows" aria-label={`${step.title}, the largest first`}>
          {step.rows.map((row) => (
            <li key={row.key}>
              <Row row={row} largest={largest?.ms ?? 0} picked={row.key === picked} onPick={() => onPick(row)} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="ds-quiet">No span of this trace is in this step; its time is what the spans around it left.</p>
      )}
    </>
  );
}

/** Props for {@link Row}. */
interface RowProps {
  /** The row. */
  row: StepRow;
  /** The largest row's time, for the meter. */
  largest: number;
  /** Whether it is the row picked. */
  picked: boolean;
  /** Picks it. */
  onPick: () => void;
}

/** One row: what it is, what is inside it, its time against the largest, and whether it goes deeper or ends. */
function Row({ row, largest, picked, onPick }: RowProps) {
  const time = formatDuration(row.ms);
  const does = row.goes ? "Go deeper" : "Open its details";
  const width: CSSProperties = { width: `${Math.max(3, largest > 0 ? (row.ms / largest) * 100 : 0)}%` };

  return (
    <button
      type="button"
      className={`ds-row ts-${row.layer}`}
      aria-pressed={picked}
      aria-label={`${row.name}, ${time}, ${row.inside}. ${does}.`}
      title={does}
      data-picked={picked ? row.layer : undefined}
      onClick={onPick}
    >
      <span className="ds-dot" aria-hidden="true" />
      <span className="ds-name">{row.name}</span>
      <b className="ds-time">{time}</b>
      <span className="ds-go" aria-hidden="true">
        {row.goes ? "›" : "↗"}
      </span>
      <span className="ds-inside">{row.inside}</span>
      <span className="ds-meter" aria-hidden="true">
        <span style={width} />
      </span>
    </button>
  );
}

/** A step folded into a rail: the row picked in it, its time, and a click that opens the step again. */
function Rail({ step, onOpen }: { step: Step; onOpen: () => void }) {
  const row = step.rows.find((one) => one.key === step.picked);

  if (!row) {
    return null;
  }

  return (
    <button
      type="button"
      className={`ds-rail ts-${row.layer}`}
      title={`Back to ${step.title}`}
      aria-label={`Back to ${step.title}; picked ${row.name}, ${formatDuration(row.ms)}`}
      onClick={onOpen}
    >
      <span className="ds-dot" data-picked={row.layer} aria-hidden="true" />
      <span className="ds-rail-time">{formatDuration(row.ms)}</span>
      <span className="ds-rail-name">{row.name}</span>
    </button>
  );
}

/** Props for {@link OneStep}. */
interface OneStepProps {
  /** The trace. */
  trace: Trace;
  /** The steps. */
  steps: Step[];
  /** The leaf, shown as a sheet. */
  leaf: DrillLeaf | null;
  /** The keys picked. */
  path: string[];
  /** Picks a path. */
  onPath: (path: string[]) => void;
  /** Picks a row of a step. */
  onPick: (index: number, row: StepRow) => void;
  /** Shows a span on the waterfall. */
  onSpan: (spanId: string) => void;
}

/** On a narrow screen: the steps passed as chips, the newest step, and a span's details as a sheet. */
function OneStep({ trace, steps, leaf, path, onPath, onPick, onSpan }: OneStepProps) {
  const index = steps.length - 1;
  const step = steps[index];

  if (!step) {
    return null;
  }

  const before = steps[index - 1] ?? null;
  const passed = steps.slice(0, index);

  return (
    <div className={`ds-one ts-${step.layer}`} role="region" aria-label={step.title}>
      {passed.length > 0 && (
        <nav className="ds-trail" aria-label="The steps you passed">
          <button type="button" className="ds-chip" onClick={() => onPath([])}>
            {steps[0]?.title}
          </button>
          {passed.map((one, at) => {
            const row = one.rows.find((candidate) => candidate.key === one.picked);

            return row ? (
              <span key={`${at}:${one.key}`} className="ds-trail-step">
                <span className="ds-sep" aria-hidden="true">
                  ›
                </span>
                <button
                  type="button"
                  className={`ds-chip ts-${row.layer}`}
                  title={`Back to ${row.name}`}
                  onClick={() => onPath(path.slice(0, at + 1))}
                >
                  <span className="ds-dot" aria-hidden="true" />
                  {row.name}
                </button>
              </span>
            ) : null;
          })}
        </nav>
      )}
      {before && (
        <button type="button" className="ds-back" onClick={() => onPath(path.slice(0, index - 1))}>
          ‹ {before.title}
        </button>
      )}
      <StepHead step={step} />
      <StepBody step={step} newest onPick={(row) => onPick(index, row)} lit={leaf ? step.picked : null} />
      {leaf && (
        <div className={`ds-sheet ts-${leaf.row.layer}`} role="region" aria-label={leaf.row.name}>
          <span className="ds-grab" aria-hidden="true" />
          <Details trace={trace} leaf={leaf} onSpan={onSpan} />
          <button type="button" className="ds-back ds-close" onClick={() => onPath(path.slice(0, -1))}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}

/** What a piece of time the browser measured means, for its details. */
const pieceStory: Record<string, string> = {
  "Before the first call":
    "The page handled the click and built its request before calling the server: validation, state, and the work its handler does first.",
  "Between the calls": "The page's own work between one call's answer and the next call.",
  "Drawing the answer":
    "The page drew the answer after it arrived: layout, style, and paint. Large lists and work done on the data in the page are the usual reasons; render less at once, or do the work on the server.",
  "Name lookup (DNS)": "Finding the server's address by its name. A cached name takes no time.",
  Connecting: "Opening the connection to the server. A connection kept open takes no time.",
  "TLS handshake": "Agreeing on the encryption with the server, once per connection.",
  "The trip and the wait":
    "The call's way there and back, and the wait for the server to start on it: distance, a proxy or gateway in front of the server, or a queue.",
};

/** Attributes worth a line in a span's details, in Advanced. */
const telling = [
  "db.system.name",
  "db.system",
  "db.operation.name",
  "db.response.returned_rows",
  "http.request.method",
  "http.response.status_code",
  "url.full",
  "server.address",
  "rpc.method",
  "messaging.system",
];

/** Where a span ran, said under its name. */
function placeLine(span: TraceSpan): string {
  if (layerOfSpan(span) === "database") {
    const server = whereOf(span);

    return server ? `${databaseName(span)} on ${server}` : databaseName(span);
  }

  return span.host ? `${span.service} on ${span.host}` : span.service;
}

/** What a span ran, with what to call it: its statement, its code, or its call. */
function whatRan(span: TraceSpan): { label: string; text: string } | null {
  const statement = span.attributes["db.query.text"] ?? span.attributes["db.statement"];

  if (statement) {
    return { label: "Statement", text: statement };
  }

  const fn = span.attributes["code.function.name"] ?? span.attributes["code.function"];
  const namespace = span.attributes["code.namespace"];

  if (fn) {
    return { label: "Code", text: namespace && !fn.includes(".") ? `${namespace}.${fn}` : fn };
  }

  const url = span.attributes["url.full"] ?? span.attributes["http.url"];
  const method = span.attributes["http.request.method"] ?? span.attributes["http.method"];

  if (url) {
    return { label: "What happened", text: method ? `${method} ${url}` : url };
  }

  return null;
}

/** Where a span sits on the click: its start and its length as shares of the whole, never past its end. */
function placed(startedAt: number, ms: number, whole: number): CSSProperties {
  const width = Math.min(100, Math.max(0.6, (ms / whole) * 100));
  const left = Math.min(100 - width, Math.max(0, (startedAt / whole) * 100));

  return { left: `${left}%`, width: `${width}%` };
}

/** Props for {@link Details}. */
interface DetailsProps {
  /** The trace. */
  trace: Trace;
  /** The row the drill ends on. */
  leaf: DrillLeaf;
  /** Shows a span on the waterfall. */
  onSpan: (spanId: string) => void;
}

/**
 * Where the drill ends: a span's figures, where it sat on the click, what it ran, who called it, and in Advanced its
 * attributes; or a piece of time the browser measured, with what it means.
 */
function Details({ trace, leaf, onSpan }: DetailsProps) {
  const { row, step, span } = leaf;
  const split = trace.summary.split;
  const whole = split?.totalMs ?? trace.summary.durationMs;
  const traceStart = Date.parse(trace.summary.start);
  const stepTotal = step.rows.reduce((sum, one) => sum + one.ms, 0);
  const startedAt = span
    ? Date.parse(span.start) - traceStart
    : row.name === "Before the first call"
      ? 0
      : row.name === "Drawing the answer"
        ? whole - row.ms
        : null;
  const on = split?.startsAt === "click" ? "click" : "request";
  const ran = span ? whatRan(span) : null;
  const called = span ? callerOf(trace.spans, span) : null;
  const summary = span?.attributes["db.query.summary"];
  const statementTraces =
    summary && !isHidden(summary)
      ? exploreWith("traces", {
          q: termText("attribute", summary, ":", "db.query.summary"),
          from: new Date(traceStart - aroundMs).toISOString(),
          to: new Date(traceStart + trace.summary.durationMs + aroundMs).toISOString(),
        })
      : null;
  const facts = span ? telling.filter((key) => span.attributes[key]) : [];
  const ofStep = step.title.length > 12 ? "its step" : step.title;

  return (
    <>
      <div className="ds-head">
        <span className="ds-dot" aria-hidden="true" />
        <div>
          <h3 className="ds-title">{row.name}</h3>
          <p className="ds-sub">{span ? placeLine(span) : layerNames[row.layer]}</p>
        </div>
      </div>
      <div className="ds-figures">
        <div>
          <small>Took</small>
          <b>{formatDuration(row.ms)}</b>
        </div>
        <div>
          <small>Of {ofStep}</small>
          <b>{percent(stepTotal > 0 ? row.ms / stepTotal : 0)}</b>
        </div>
        {startedAt !== null ? (
          <div>
            <small>Started</small>
            <b>+{formatDuration(Math.max(0, startedAt))}</b>
          </div>
        ) : (
          <div>
            <small>Of the {on}</small>
            <b>{percent(whole > 0 ? row.ms / whole : 0)}</b>
          </div>
        )}
      </div>
      {startedAt !== null && whole > 0 && (
        <>
          <p className="ds-label">On the {on}, from its start to its end</p>
          <div className="ds-place" aria-hidden="true">
            <i style={placed(startedAt, row.ms, whole)} />
          </div>
          <div className="ds-place-ends" aria-hidden="true">
            <span>0</span>
            <span>{formatDuration(whole)}</span>
          </div>
        </>
      )}
      {ran && (
        <>
          <p className="ds-label">{ran.label}</p>
          <pre className="ds-code">
            <SensitiveText value={ran.text} />
          </pre>
        </>
      )}
      {!span && pieceStory[row.name] && <p className="ds-story">{pieceStory[row.name]}</p>}
      {(called || facts.length > 0) && (
        <dl className="ds-kv">
          {called && (
            <>
              <dt>Called from</dt>
              <dd>{called.name}</dd>
            </>
          )}
          {span && (
            <>
              <dt className="advanced-only">status</dt>
              <dd className="advanced-only">{span.status === "Ok" ? "OK" : span.status}</dd>
            </>
          )}
          {span &&
            facts.map((key) => (
              <div key={key} className="ds-fact advanced-only">
                <dt>{key}</dt>
                <dd>
                  <SensitiveText value={span.attributes[key]} />
                </dd>
              </div>
            ))}
        </dl>
      )}
      {span && (
        <div className="ds-actions">
          <button type="button" className="cn-button" onClick={() => onSpan(span.spanId)}>
            Show on the waterfall
          </button>
          {statementTraces && (
            <Link className="cn-button" to={statementTraces}>
              Traces with this statement →
            </Link>
          )}
        </div>
      )}
    </>
  );
}
