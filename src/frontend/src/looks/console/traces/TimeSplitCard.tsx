import { useState } from "react";
import { Link } from "react-router";

import type { ClickAction, Trace, TraceSpan } from "../../../api/types";
import { useClickAction } from "../../../traces/useClickAction";
import { useMayEdit } from "../../../session/useMayEdit";
import { formatDuration } from "../../../traces/traceMath";
import {
  layerNames,
  layerOrder,
  layerTotals,
  percent,
  splitParts,
  splitSentence,
  type SplitPart,
} from "../../../traces/timeSplit";
import { HelpTip } from "../../../ui/HelpTip";
import { DrillSteps } from "./DrillSteps";
import "./timeSplit.css";

/** Props for {@link TimeSplitCard}. */
export interface TimeSplitCardProps {
  /** The trace, whose summary carries the split. */
  trace: Trace;
  /** The request's own span: the click, a call of the page, or a server's request. */
  root: TraceSpan;
  /** The keys drilled into, from the address; none while it shows the click. */
  path: string[];
  /** Picks a path to drill into. */
  onPath: (path: string[]) => void;
  /** Shows a span on the waterfall and beside it. */
  onSpan: (spanId: string) => void;
}

/**
 * Where the time went (ADR 0086): one bar from the click to the screen, split into the browser, the network, the
 * services, the database, and the calls Veyra cannot see into, with the sentence that names the largest. Under it the
 * time is drilled into one step at a time, from the layers down to a span ({@link DrillSteps}); a part of the bar picks
 * its layer. Advanced adds how the action's clicks split at p50 and p95, and a button that catches the next clicks like this one.
 */
export function TimeSplitCard({ trace, root, path, onPath, onSpan }: TimeSplitCardProps) {
  const split = trace.summary.split;

  if (!split || split.totalMs <= 0) {
    return null;
  }

  const parts = splitParts(split);
  const sentence = splitSentence(split);
  const fromClick = split.startsAt === "click";
  const layer = layerOrder.find((one) => one === path[0]) ?? null;

  return (
    <section className="cn-card ts-card" id="ts-split" aria-labelledby="ts-title" data-assistant-part="split">
      <header>
        <h2 id="ts-title">Where the time went</h2>
        <HelpTip label="Where the time went">
          The request&apos;s time split by where it was spent: the browser handling the click and drawing the answer,
          the network between the page and the server, the services&apos; own work, the database, and calls to what
          Veyra cannot see into. Veyra splits it from the spans&apos; durations only, so it never compares two
          machines&apos; clocks: the network is the page&apos;s call minus the server&apos;s span. Click a layer, or its
          part of the bar, to go into it: each step lists what the row picked is made of, the largest first, down to a
          span and its details. ‹, Esc, or Back go back one step.
        </HelpTip>
      </header>
      <div className="sq-pad ts-body">
        <p className="ts-sentence">
          {sentence.lead}
          {sentence.layer && (
            <b className={`ts-word ts-${sentence.layer}`}>{layerNames[sentence.layer].toLowerCase()}</b>
          )}
          {sentence.rest}
        </p>

        <div className="ts-bar-wrap">
          <div className="ts-bar" role="group" aria-label="The time by layer">
            {parts.map((part) => (
              <BarPart
                key={part.key}
                part={part}
                fromClick={fromClick}
                picked={layer === part.layer}
                dimmed={layer !== null && layer !== part.layer}
                onOpen={() => onPath([part.layer])}
              />
            ))}
          </div>
          <div className="ts-ends" aria-hidden="true">
            <span>{fromClick ? "click" : split.startsAt === "fetch" ? "call" : "request"}</span>
            <span>{fromClick ? "first paint" : "answer"}</span>
          </div>
        </div>

        <DrillSteps trace={trace} path={path} onPath={onPath} onSpan={onSpan} />

        {fromClick && split.action && <ActionCompare trace={trace} root={root} action={split.action} />}
      </div>
    </section>
  );
}

/** Props for {@link BarPart}. */
interface BarPartProps {
  /** The part. */
  part: SplitPart;
  /** Whether the trace starts at a click, so the browser's parts say before and after the call. */
  fromClick: boolean;
  /** Whether its layer is open. */
  picked: boolean;
  /** Whether another layer is open, so this part steps back. */
  dimmed: boolean;
  /** Goes into its layer. */
  onOpen: () => void;
}

/** One part of the bar: its time inside when it fits, the whole under the pointer, a button that opens its layer. */
function BarPart({ part, fromClick, picked, dimmed, onOpen }: BarPartProps) {
  const name =
    part.layer === "browser" && fromClick
      ? part.after
        ? "Browser, drawing the answer"
        : "Browser, before the call"
      : layerNames[part.layer];
  const says = `${name}: ${formatDuration(part.ms)}, ${percent(part.share)}. Click to go into it.`;

  return (
    <button
      type="button"
      className={`ts-part ts-${part.layer}${part.after ? " ts-after" : ""}${dimmed ? " ts-dimmed" : ""}`}
      style={{ flexGrow: part.share, flexBasis: 0 }}
      title={says}
      aria-label={says}
      aria-pressed={picked}
      onClick={onOpen}
    >
      {part.share >= 0.05 && <span>{formatDuration(part.ms)}</span>}
    </button>
  );
}

/** Props for {@link ActionCompare}. */
interface ActionCompareProps {
  /** The trace. */
  trace: Trace;
  /** The click's span, whose service is the browser app. */
  root: TraceSpan;
  /** The action the click was. */
  action: string;
}

/**
 * Advanced: how this action's clicks split at p50 and p95 over the day up to this click, so one slow click can be told
 * from a slow action, and a button that catches the next 20 clicks like it for every visitor.
 */
function ActionCompare({ trace, root, action }: ActionCompareProps) {
  const mayEdit = useMayEdit("traces");
  const environment = root.environment ?? null;
  const { action: found, catchMore } = useClickAction(
    root.service,
    environment,
    action,
    Date.parse(trace.summary.start),
  );
  const [caught, setCaught] = useState<string | null>(null);

  return (
    <div className="advanced-only ts-compare" data-assistant-part="split-action">
      <h3>
        {action}, the day up to this click
        <HelpTip label="The action at p50 and p95">
          How this action&apos;s clicks split over the day up to this one: a typical click (p50) and a slow one (p95),
          from its newest traced clicks. A layer that grows from p50 to p95 is where slow clicks lose their time.
        </HelpTip>
      </h3>
      {found === undefined ? (
        <p className="ts-quiet">Reading the action&apos;s clicks…</p>
      ) : found === null || !found.enough || !found.p50 || !found.p95 ? (
        <p className="ts-quiet">
          {found ? `${found.traces} clicks traced` : "No other click traced"}; a split at p50 and p95 needs at least 20.
        </p>
      ) : (
        <div className="ts-rows">
          <ShareRow label="p50" share={found.p50} />
          <ShareRow label="p95" share={found.p95} />
          {found.slowestTraceId && found.slowestTraceId !== trace.traceId && (
            <Link
              className="ts-link"
              to={`/traces/${encodeURIComponent(found.slowestTraceId)}${found.slowestStart ? `?at=${encodeURIComponent(found.slowestStart)}` : ""}`}
            >
              Open the slowest click →
            </Link>
          )}
        </div>
      )}
      {mayEdit && environment && (
        <div className="ts-catch">
          <button type="button" className="cn-button" onClick={() => void catchMore().then(setCaught)}>
            Catch more like this
          </button>
          {caught && <span role="status">{caught}</span>}
        </div>
      )}
    </div>
  );
}

/** Props for {@link ShareRow}. */
interface ShareRowProps {
  /** What the row is, such as `p50`. */
  label: string;
  /** The split at that percentile. */
  share: NonNullable<ClickAction["p50"]>;
}

/** A thin bar of a percentile's split, each part with its time under the pointer. */
function ShareRow({ label, share }: ShareRowProps) {
  const totals = layerTotals(share);

  return (
    <div className="ts-row">
      <span className="ts-row-label">
        {label} <b>{formatDuration(share.totalMs)}</b>
      </span>
      <div className="ts-thin" role="group" aria-label={`${label} by layer`}>
        {totals.map((total) => {
          const says = `${label} ${layerNames[total.layer]}: ${formatDuration(total.ms)}, ${percent(total.share)}`;

          return (
            <span
              key={total.layer}
              className={`ts-thin-part ts-${total.layer}`}
              style={{ flexGrow: total.share, flexBasis: 0 }}
              title={says}
              aria-label={says}
              tabIndex={0}
            />
          );
        })}
      </div>
    </div>
  );
}
