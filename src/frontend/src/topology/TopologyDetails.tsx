import { Link, useSearchParams } from "react-router";

import type { TopologyFlow, TopologyFlowCall, TopologyNode } from "../api/types";
import { exploreWith } from "../explore/exploreAddress";
import { formatClock, formatCount } from "../logs/format";
import { termText } from "../logs/queryText";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { TimeChart, type LeadOf, type TimeMoment } from "../ui/instruments";
import { alertWords, criticalityWord, formatMs, formatShare, kindWord, shareTone } from "./topologyFormat";
import { iconOf, TopologyIcon } from "./TopologyParts";
import { Figure } from "./TopologySide";
import { useTopologyFlow } from "./useTopologyFlow";
import { WatchBlock } from "./WatchBlock";
import { BusyBox } from "../ui/BusyBox";

/** Props for {@link FlowDetails}. */
export interface FlowDetailsProps {
  /** The selected line's ID, as the map answers it. */
  edge: string;
  /** The environment the map was read for; missing to follow the shell's. */
  environment?: string | null;
  /** Lets the line go. */
  onClose: () => void;
}

/**
 * A selected line's details (VEY-214, ADR 0069), under a block's Dependencies panel or beside the full map: both ends,
 * its state, its calls, failures and p95 against a day earlier, its calls and failures per step (each bar opens the
 * caller's traces of that step), its failed calls newest first and, in Advanced, its slowest calls, each opening its
 * trace. A declared line says what was declared on it instead.
 *
 * @param props - The line, the environment, and how to let it go.
 * @returns The details.
 */
export function FlowDetails({ edge, environment, onClose }: FlowDetailsProps) {
  const [params] = useSearchParams();
  const { data, error } = useTopologyFlow(edge, environment);

  return (
    <section className="topo-details topo-details-flow" aria-labelledby="topo-flow-title">
      <header className="topo-details-head">
        <h2 id="topo-flow-title" className="topo-caps">
          Selected flow
        </h2>
        <HelpTip label="the selected flow">
          The calls of one block to another over the time range, from their traces: how many, how many failed, and how
          long they took, against the same range a day earlier. The failed and slowest calls are examples, one a minute;
          each opens its trace.
        </HelpTip>
        {data && data.health !== "ok" && (
          <span className={`topo-chip ${data.health === "failing" ? "bad" : "warn"}`}>
            {data.health === "failing" ? "Failing" : "Degraded"} · {formatShare(ratio(data.errors, data.calls))}
          </span>
        )}
        <button type="button" className="topo-details-close" aria-label="Let the flow go" onClick={onClose}>
          ✕
        </button>
      </header>

      {error && !data && (
        <p className="topo-message" role="alert">
          The flow could not be read: {error}
        </p>
      )}
      {!data && !error && <BusyBox variant="inline" message="Reading the flow…" />}
      {data && (
        <>
          <h3 className="topo-flow-ends" aria-label={`${data.from.name} ${kindWord(data.kind)} ${data.to.name}`}>
            <span>{data.from.name}</span>
            <span aria-hidden="true"> → </span>
            <span>{data.to.name}</span>
          </h3>
          <p className="topo-details-sub">
            {[
              kindWord(data.kind),
              data.source === "declared" ? "declared by hand" : `seen in ${data.source}`,
              data.from.environment,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>

          {data.source === "declared" && data.calls === 0 ? (
            <Declared flow={data} />
          ) : (
            <>
              <FlowFigures flow={data} />
              <FlowChart flow={data} caller={data.from.name} />
              <FlowCalls
                title="Failed calls · newest first"
                help="The newest failed call of each minute, up to 20. Each opens its trace."
                empty="None of its calls failed in this range."
                calls={data.failed}
              />
              {data.slowest && (
                <FlowCalls
                  title="Slowest calls"
                  help="The slowest call of each minute, slowest first, up to 10. Each opens its trace."
                  empty="No calls in this range."
                  calls={data.slowest}
                />
              )}
            </>
          )}

          <div className="topo-actions">
            {data.from.kind === "service" && data.calls > 0 && (
              <Link
                className="button primary topo-open"
                to={carryTime(
                  exploreWith("traces", {
                    q: termText("service", data.from.name),
                    ...(data.errors > 0 ? { show: "failed" } : {}),
                  }),
                  params,
                )}
              >
                {data.errors > 0 ? `Failed traces of ${data.from.name} →` : `Traces of ${data.from.name} →`}
              </Link>
            )}
            {data.from.href && (
              <Link className="button topo-traces" to={carryTime(data.from.href, params)}>
                Open {data.from.name}
              </Link>
            )}
            {data.to.href && (
              <Link className="button topo-traces" to={carryTime(data.to.href, params)}>
                Open {data.to.name}
              </Link>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Props for {@link BlockDetails}. */
export interface BlockDetailsProps {
  /** The selected block. */
  node: TopologyNode;
  /** The block whose panel this is, from which the figures are seen. */
  from: TopologyNode;
  /** The line between the two, when there is one, whose calls are the figures. */
  edge: string | null;
  /** The environment the panel was read for. */
  environment?: string | null;
  /** Lets the block go. */
  onClose: () => void;
}

/**
 * A block selected on another block's Dependencies panel (VEY-214): what it is and where it runs, its calls as the
 * panel's block makes them (or receives them), a chart of them, what needs you, and in Advanced its slowest calls,
 * the ways to watch it, and the way to open it.
 *
 * @param props - The block, the panel's block, the line between them, and how to let it go.
 * @returns The details.
 */
export function BlockDetails({ node, from, edge, environment, onClose }: BlockDetailsProps) {
  const [params] = useSearchParams();
  const { data } = useTopologyFlow(edge, environment);
  const alerts = alertWords(node);
  const calls = data && data.from.id === from.id ? `Calls from ${from.name}` : `Calls to ${from.name}`;

  return (
    <section className="topo-details topo-details-block" aria-labelledby="topo-block-title">
      <header className="topo-details-head">
        <h2 className="topo-caps">Selected block</h2>
        <HelpTip label="the selected block">
          A block of this map, with its calls as {from.name} sees them over the time range, and what needs you on it.
          Open it for its own screen; a double-click on its card opens it too.
        </HelpTip>
        {alerts && <span className={`topo-chip ${node.state === "critical" ? "bad" : "warn"}`}>{alerts}</span>}
        <button type="button" className="topo-details-close" aria-label="Let the block go" onClick={onClose}>
          ✕
        </button>
      </header>

      <div className="topo-who">
        <span className="topo-who-icon">
          <TopologyIcon name={iconOf(node)} size={18} />
        </span>
        <div>
          <h3 id="topo-block-title">{node.name}</h3>
          <p>
            {[
              node.label,
              node.environment,
              node.host ? `runs on ${node.host}` : null,
              criticalityWord(node.criticality),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {node.href && (
          <Link className="button primary topo-open" to={carryTime(node.href, params)}>
            Open {node.name} →
          </Link>
        )}
      </div>

      <dl className="topo-figures">
        <Figure name={data ? calls : "Calls"} help={`How many calls went between it and ${from.name} in the range.`}>
          {data ? data.calls.toLocaleString() : "—"}
        </Figure>
        <Figure
          name="Errors"
          tone={shareTone(data ? ratio(data.errors, data.calls) : null)}
          help="The share of those calls that failed. Amber from 1%, red from 5%."
        >
          {data ? formatShare(ratio(data.errors, data.calls)) : "—"}
        </Figure>
        <Figure name="p95" help="95 of every 100 of those calls took this long or less.">
          {formatMs(data?.p95Ms ?? null)}
        </Figure>
        <Figure
          name="Needs you"
          tone={node.state === "critical" ? "bad" : node.state === "warning" ? "warn" : "ok"}
          help="Alerts open on this block now. Open them for what they mean and how to fix them."
        >
          {node.alerts}
        </Figure>
      </dl>

      {data && <FlowChart flow={data} caller={data.from.name} />}

      {node.alerts > 0 && (
        <Link
          className={`topo-alert ${node.state === "critical" ? "bad" : node.state === "warning" ? "warn" : "advice"}`}
          to={carryTime(`/alerts?${new URLSearchParams({ state: "open", q: node.name })}`, params)}
        >
          <b>
            {alerts} open on {node.name}
          </b>
          <span>What it means and how to fix →</span>
        </Link>
      )}

      {data?.slowest && (
        <FlowCalls
          title={`Slowest calls from ${data.from.name}`}
          help="The slowest call of each minute between the two, slowest first, up to 10. Each opens its trace."
          empty="No calls in this range."
          calls={data.slowest}
        />
      )}

      <WatchBlock node={node} />
    </section>
  );
}

/** The share of calls that failed, or null without calls. */
function ratio(errors: number, calls: number): number | null {
  return calls === 0 ? null : errors / calls;
}

/** A line's four figures: its calls, failures, p95, and the change in failures against a day earlier. */
function FlowFigures({ flow }: { flow: TopologyFlow }) {
  const now = ratio(flow.errors, flow.calls);
  const then = ratio(flow.before.errors, flow.before.calls);
  const change = now === null || then === null ? null : (now - then) * 100;

  return (
    <dl className="topo-figures">
      <Figure name="Calls" help="How many calls it carried in the range.">
        {flow.calls.toLocaleString()}
      </Figure>
      <Figure
        name="Failed"
        tone={shareTone(now)}
        help="How many of them failed, and their share. Amber from 1%, red from 5%."
      >
        {flow.errors.toLocaleString()} · {formatShare(now)}
      </Figure>
      <Figure name="p95" help="95 of every 100 calls took this long or less.">
        {formatMs(flow.p95Ms)}
      </Figure>
      <Figure
        name="vs day before"
        tone={change !== null && change >= 1 ? "warn" : "ok"}
        help="The share that failed now, against the same range a day earlier, in percentage points."
      >
        {change === null ? "—" : `${change > 0 ? "↑" : change < 0 ? "↓" : ""} ${Math.abs(change).toFixed(0)} pp`}
      </Figure>
    </dl>
  );
}

/** Props for {@link FlowChart}. */
interface FlowChartProps {
  /** The line. */
  flow: TopologyFlow;
  /** The calling service, whose traces a bar opens. */
  caller: string;
}

/**
 * A line's calls and failures per step as stacked bars (the shared TimeChart, ADR 0058), failures in red under the
 * rest. Minutes without calls are bars of nothing, so every step of the line's first to last call has its moment.
 * Each moment opens the caller's traces of that step, the failed ones when it had failures.
 */
function FlowChart({ flow, caller }: FlowChartProps) {
  const [earliest] = flow.steps;
  const latest = flow.steps.at(-1);

  if (!earliest || !latest) {
    return null;
  }

  const step = flow.stepSeconds * 1000;
  const first = new Date(earliest.start).getTime();
  const count = Math.min(120, Math.round((new Date(latest.start).getTime() - first) / step) + 1);
  const byStart = new Map(flow.steps.map((one) => [new Date(one.start).getTime(), one]));
  const moments = Array.from({ length: count }, (_, index) => {
    const at = first + index * step;

    return { at: new Date(at).toISOString(), one: byStart.get(at) };
  });
  const minutes = flow.stepSeconds / 60;
  const lead: LeadOf<TimeMoment> = (moment) => {
    const failed = (moment.values[0]?.value ?? 0) > 0;

    return {
      href: exploreWith("traces", {
        q: termText("service", caller),
        ...(failed ? { show: "failed" } : {}),
        from: moment.at,
        to: moment.until,
      }),
      says: failed ? `Click to open ${caller}'s failed traces of then` : `Click to open ${caller}'s traces of then`,
    };
  };

  return (
    <div className="topo-flow-chart">
      <TimeChart
        title={`Calls and failures per ${minutes === 1 ? "minute" : `${minutes} minutes`}`}
        kind="bars"
        height={120}
        format={formatCount}
        series={[
          {
            name: "failed",
            color: "var(--error-fg)",
            points: moments.map(({ at, one }) => ({ at, value: one ? one.errors : 0 })),
          },
          {
            name: "succeeded",
            color: "var(--muted)",
            points: moments.map(({ at, one }) => ({ at, value: one ? one.calls - one.errors : 0 })),
          },
        ]}
        moment={lead}
      />
    </div>
  );
}

/** Props for {@link FlowCalls}. */
interface FlowCallsProps {
  /** The list's heading. */
  title: string;
  /** What the list is, for its question mark. */
  help: string;
  /** What it says without calls. */
  empty: string;
  /** The calls. */
  calls: TopologyFlowCall[];
}

/**
 * A list of sample calls, each a card opening its trace at its time (VEY-227): its time, how long it took, its short
 * error type and the way to its trace on the first line, then its route and statement and, when it failed, why,
 * wrapping rather than cut off. The whole of it, the full error type included, is the card's hint.
 */
function FlowCalls({ title, help, empty, calls }: FlowCallsProps) {
  return (
    <section className="topo-flow-calls" aria-label={title}>
      <h3 className="topo-caps">
        {title}
        <HelpTip label={title}>{help}</HelpTip>
      </h3>
      {calls.length === 0 ? (
        <p className="topo-hint">{empty}</p>
      ) : (
        <ul>
          {calls.map((call) => {
            const status = call.status ?? (call.failed && !call.message ? "failed" : null);

            return (
              <li key={`${call.traceId}-${call.spanId}`} className={call.failed ? "topo-flow-failed" : undefined}>
                <Link
                  to={`/traces/${call.traceId}?${new URLSearchParams({ at: call.start }).toString()}`}
                  title={callHint(call)}
                  aria-label={callName(call, status)}
                >
                  <span className="topo-flow-time">{formatClock(call.start)}</span>
                  <span className="topo-flow-ms">{formatMs(call.durationMs)}</span>
                  {status ? <span className="topo-flow-status">{shortType(status)}</span> : <span />}
                  <span className="topo-flow-go">Trace →</span>
                  <span className="topo-flow-name">
                    {call.route && <b>{call.route}</b>}
                    <code>{call.name}</code>
                  </span>
                  {call.message && <span className="topo-flow-message">{call.message}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * An error type without its namespace, as people say it: "SqlException" for "Microsoft.Data.SqlClient.SqlException".
 * An HTTP status or a phrase with spaces is kept whole.
 */
function shortType(status: string): string {
  return /^[\w$]+(\.[\w$]+)+$/.test(status) ? (status.split(".").at(-1) ?? status) : status;
}

/**
 * A call's name for assistive technology: short, as the card's first line and its route read, without the statement
 * and the message the card shows and its hint holds.
 */
function callName(call: TopologyFlowCall, status: string | null): string {
  return [
    `${call.failed ? "Failed call" : "Call"} at ${formatClock(call.start)}`,
    formatMs(call.durationMs),
    status && shortType(status),
    call.route,
    "open its trace",
  ]
    .filter(Boolean)
    .join(", ");
}

/** A call's hint: all of it, each part on its line, and what a click does. */
function callHint(call: TopologyFlowCall): string {
  return [
    `${call.failed ? "Failed call" : "Call"} at ${formatClock(call.start)}, took ${formatMs(call.durationMs)}`,
    call.status,
    call.route && `Route: ${call.route}`,
    call.name,
    call.message,
    "Click to open its trace.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** What someone declared on a line no calls were seen on: its kind, criticality, and note. */
function Declared({ flow }: { flow: TopologyFlow }) {
  return (
    <dl className="topo-declared">
      <div>
        <dt>Kind</dt>
        <dd>{kindWord(flow.kind)}</dd>
      </div>
      <div>
        <dt>Criticality</dt>
        <dd>{criticalityWord(flow.criticality) ?? "Normal"}</dd>
      </div>
      <div>
        <dt>Why it is there</dt>
        <dd>{flow.note ?? "No note."}</dd>
      </div>
    </dl>
  );
}
