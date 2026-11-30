import { useId, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import type { Topology, TopologyEdge, TopologyNode } from "../api/types";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { edgeSentence, formatMs, formatRate, formatShare, nodeFigures, shareTone } from "./topologyFormat";
import { focusCardHeight, layoutFocus, type FocusLayout, type Hop } from "./topologyLayout";
import { EdgeLine, EdgePill, edgeTone, Markers, markerIds, NodeCard } from "./TopologyParts";
import { useTopology } from "./useTopology";
import "./topology.css";

/** Props for {@link DependenciesPanel}. */
export interface DependenciesPanelProps {
  /** The service's name. */
  service: string;
  /** Its environment, as its screen names it, or null for every one. */
  environment: string | null;
}

/**
 * A service's dependencies (ADR 0043, VEY-125): its callers on the left, the service in the middle, and what it calls
 * on the right, two hops each way, with the callers that would break if it fails in a band; then what breaks if it
 * fails, caller by caller. Phones get the same blocks as a list. Every block opens its own screen in the same range.
 *
 * @param props - The service and its environment.
 * @returns The panel.
 */
export function DependenciesPanel({ service, environment }: DependenciesPanelProps) {
  const id = `service:${environment ?? ""}:${service}`;
  const { data, error } = useTopology({ focus: id, environment });
  const layout = useMemo(
    () => (data && data.nodes.some((node) => node.id === id) ? layoutFocus(data, id) : null),
    [data, id],
  );

  return (
    <section className="topo-deps" aria-labelledby="topo-deps-title">
      <header className="topo-deps-head">
        <div className="topo-deps-name">
          <h2 id="topo-deps-title">Dependencies</h2>
          <HelpTip label="Dependencies">
            Who calls {service} and what it calls, two hops each way, from its traces over the time range. The callers
            in the amber band would break if {service} fails; what it calls may be the cause when it is slow or failing.
            A red path is failing (5% errors or more), an amber one degraded (1% or more).
          </HelpTip>
        </div>
        <span className="topo-deps-meta">two hops each way</span>
      </header>
      {error && !data && (
        <p className="topo-message" role="alert">
          The dependencies could not be read: {error}
        </p>
      )}
      {!data && !error && <p className="topo-message">Reading the dependencies…</p>}
      {data && !layout && <p className="topo-message">No calls to or from {service} were seen in this range.</p>}
      {data && layout && <Dependencies map={data} layout={layout} id={id} />}
    </section>
  );
}

/** Props for {@link Dependencies}. */
interface DependenciesProps {
  /** The focused answer. */
  map: Topology;
  /** Where everything goes. */
  layout: FocusLayout;
  /** The focused block's ID. */
  id: string;
}

/** The graph, its phone list, and what breaks if the block fails. */
function Dependencies({ map, layout, id }: DependenciesProps) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const markers = markerIds(useId());
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const focused = byId.get(id) as TopologyNode;
  const blast = new Set(map.focus?.blastRadius ?? []);
  const name = (key: string) => byId.get(key)?.name ?? key;
  const open = (key: string) => {
    const href = byId.get(key)?.href;

    if (href) {
      void navigate(carryTime(href, params));
    }
  };
  const band = layout.band;
  const runsHere = (key: string) => map.edges.filter((edge) => edge.kind === "runs-on" && edge.to === key).length;

  return (
    <>
      <div className="topo-deps-graph">
        <svg
          className="topo-svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          role="group"
          aria-label={`Dependencies of ${focused.name}`}
        >
          <Markers ids={markers} />
          {band && (
            <g className="topo-band">
              <rect x={band.x} y={band.y} width={band.width} height={band.height} rx={10} />
              {layout.bandLines.map((line, index) => (
                <text
                  key={line}
                  x={band.x + 14}
                  y={band.y + band.height - 12 - (layout.bandLines.length - 1 - index) * 16}
                >
                  {line}
                </text>
              ))}
            </g>
          )}
          {layout.heads.map((head) => (
            <text key={head.key} className={head.key === "0" ? "topo-head this" : "topo-head"} x={head.x} y={head.y}>
              {head.text.toUpperCase()}
            </text>
          ))}
          {layout.edges.map((placed) => (
            <EdgeLine
              key={placed.edge.id}
              placed={placed}
              markers={markers}
              title={edgeSentence(placed.edge, name(placed.edge.from), name(placed.edge.to))}
            />
          ))}
          {layout.edges.map((placed) => {
            const [first, second] = pillWords(placed.edge);

            return (
              <EdgePill
                key={`pill-${placed.edge.id}`}
                x={placed.label.x}
                y={placed.label.y}
                text={first}
                second={second}
                tone={edgeTone(placed.edge)}
                title={edgeSentence(placed.edge, name(placed.edge.from), name(placed.edge.to))}
              />
            );
          })}
          {layout.nodes.map((placed) =>
            placed.node.id === id ? (
              <NodeCard
                key={placed.node.id}
                node={placed.node}
                box={placed}
                figures={{ text: [placed.node.host, placed.node.environment].filter(Boolean).join(" · "), tone: "ok" }}
                selected
              >
                <FocusFigures node={placed.node} x={placed.x} y={placed.y} />
              </NodeCard>
            ) : (
              <NodeCard
                key={placed.node.id}
                node={placed.node}
                box={placed}
                figures={nodeFigures(placed.node, runsHere(placed.node.id))}
                tint={blast.has(placed.node.id) ? "blast" : null}
                onSelect={placed.node.href ? open : undefined}
              />
            ),
          )}
        </svg>
        <ul className="topo-legend" aria-label="Legend">
          <li>
            <span className="topo-key-pill" aria-hidden="true" />
            calls/s · errors, then p95
          </li>
          <li>
            <span className="topo-key-line failing" aria-hidden="true" />
            failing
          </li>
          <li>
            <span className="topo-key-line degraded" aria-hidden="true" />
            degraded
          </li>
          <li>
            <span className="topo-key-line runs-on" aria-hidden="true" />
            runs on
          </li>
          <li>
            <span className="topo-key-box band" aria-hidden="true" />
            blast radius
          </li>
          <li className="topo-legend-note">Click a block to open it, same time range</li>
        </ul>
      </div>

      <DependencyList map={map} hops={layout.hops} id={id} />
      <WhatBreaks map={map} focused={focused} />
    </>
  );
}

/** The focused block's own figures inside its card: calls, errors, and p95. */
function FocusFigures({ node, x, y }: { node: TopologyNode; x: number; y: number }) {
  const figures: [string, string, string][] = [
    ["calls", node.callsPerSecond === null ? "—" : formatRate(node.callsPerSecond), "ok"],
    ["errors", formatShare(node.errorRatio), shareTone(node.errorRatio)],
    ["p95", formatMs(node.p95Ms), "ok"],
  ];

  return (
    <g className="topo-focus-figures">
      {figures.map(([label, value, tone], index) => (
        <g key={label}>
          <text className="topo-kind" x={x + 10 + index * 38} y={y + focusCardHeight - 26}>
            {label}
          </text>
          <text className={`topo-focus-value ${tone}`} x={x + 10 + index * 38} y={y + focusCardHeight - 10}>
            {value}
          </text>
        </g>
      ))}
    </g>
  );
}

/** An edge's two lines on a block's own graph: its rate and errors, then its p95; "runs on" and "reads" alone. */
function pillWords(edge: TopologyEdge): [string, string | undefined] {
  if (edge.kind === "runs-on") {
    return ["runs on", undefined];
  }

  if (edge.kind === "reads") {
    return ["reads", undefined];
  }

  return [`${formatRate(edge.callsPerSecond)} · ${formatShare(edge.errorRatio)}`, `p95 ${formatMs(edge.p95Ms)}`];
}

/** The words of each hop on the phone's list. */
const hopWords: [Hop, string][] = [
  [-1, "Calls it"],
  [-2, "2 hops up"],
  [1, "It calls"],
  [2, "2 hops down"],
];

/** The blocks on each side as a list, for phones, each opening its own screen in the same range. */
function DependencyList({ map, hops, id }: { map: Topology; hops: Map<string, Hop>; id: string }) {
  const [params] = useSearchParams();
  const blast = map.focus?.blastRadius.length ?? 0;
  const edgeTo = (node: TopologyNode) =>
    map.edges.find((edge) => (edge.from === id && edge.to === node.id) || (edge.to === id && edge.from === node.id));

  return (
    <div className="topo-deps-list">
      {hopWords.map(([hop, words]) => {
        const nodes = map.nodes.filter((node) => hops.get(node.id) === hop).sort((a, b) => a.row - b.row);

        if (nodes.length === 0) {
          return null;
        }

        return (
          <section key={hop} aria-label={words}>
            <h3 className="topo-caps">
              {words} · {nodes.length}
            </h3>
            <ul>
              {nodes.map((node) => {
                const edge = edgeTo(node);
                const figures =
                  edge && edge.kind === "calls"
                    ? `${formatRate(edge.callsPerSecond)} · ${formatShare(edge.errorRatio)} · p95 ${formatMs(edge.p95Ms)}`
                    : nodeFigures(node).text;
                const tone = edge && edge.kind === "calls" ? edge.health : "ok";
                const inner = (
                  <>
                    <span className="topo-deps-row-name">
                      {node.name}
                      <i
                        className={`topo-strip-dot ${node.state === "ok" ? "ok" : node.state === "warning" ? "bad" : "warn"}`}
                      />
                    </span>
                    <span className={`topo-deps-row-figures ${tone}`}>{figures}</span>
                  </>
                );

                return (
                  <li key={node.id}>
                    {node.href ? <Link to={carryTime(node.href, params)}>{inner}</Link> : <div>{inner}</div>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {blast > 0 && (
        <p className="topo-deps-fails">
          ⚠ If it fails: {blast} {blast === 1 ? "block" : "blocks"} would break
        </p>
      )}
    </div>
  );
}

/** A kind word for a count, such as "2 services" or "1 browser app". */
function countWords(label: string, count: number): string {
  const word = /^[A-Z][a-z]/.test(label) ? label[0]?.toLowerCase() + label.slice(1) : label;

  return `${count} ${count === 1 ? word : word.endsWith("y") ? `${word.slice(0, -1)}ies` : `${word}s`}`;
}

/** What breaks if the block fails: its blast radius by kind, then caller by caller with the path to it. */
function WhatBreaks({ map, focused }: { map: Topology; focused: TopologyNode }) {
  const [params] = useSearchParams();
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const callers = (map.focus?.blastRadius ?? []).flatMap((key) => {
    const node = byId.get(key);

    return node ? [node] : [];
  });
  const direct = new Map(
    map.edges.filter((edge) => edge.to === focused.id && edge.kind !== "runs-on").map((edge) => [edge.from, edge]),
  );
  const kinds = new Map<string, number>();

  for (const node of callers) {
    kinds.set(node.label, (kinds.get(node.label) ?? 0) + 1);
  }

  const depending = [...direct.values()].reduce((sum, edge) => sum + (edge.callsPerSecond ?? 0), 0);

  return (
    <section className="topo-breaks" aria-labelledby="topo-breaks-title">
      <header className="topo-deps-head">
        <div className="topo-deps-name">
          <h2 id="topo-breaks-title">What breaks if {focused.name} fails</h2>
          <HelpTip label="What breaks">
            The blast radius: every block that calls {focused.name}, directly or through another block, two hops up. If{" "}
            {focused.name} fails, these fail or slow down with it. From traces over the time range.
          </HelpTip>
        </div>
        <span className="topo-deps-meta">from traces</span>
      </header>
      {callers.length === 0 ? (
        <p className="topo-message">Nothing calls {focused.name} in this range, so nothing breaks with it.</p>
      ) : (
        <>
          <ul className="topo-breaks-chips">
            {[...kinds].map(([label, count]) => (
              <li key={label} className="warn">
                {countWords(label, count)}
              </li>
            ))}
            {depending > 0 && <li>{formatRate(depending).replace("/s", "")} calls/s depend on it</li>}
          </ul>
          <div className="topo-breaks-scroll">
            <table className="topo-breaks-table">
              <thead>
                <tr>
                  <th scope="col">Block</th>
                  <th scope="col">Path</th>
                  <th scope="col" className="number">
                    Calls/s
                  </th>
                  <th scope="col" className="number">
                    Errors
                  </th>
                </tr>
              </thead>
              <tbody>
                {callers.map((node) => {
                  const own = direct.get(node.id);
                  const onward = own
                    ? undefined
                    : map.edges.find((edge) => edge.from === node.id && direct.has(edge.to) && edge.kind !== "runs-on");
                  const edge = own ?? onward;
                  const tone = shareTone(edge?.errorRatio ?? null);

                  return (
                    <tr key={node.id}>
                      <th scope="row">
                        {node.href ? <Link to={carryTime(node.href, params)}>{node.name}</Link> : node.name}
                      </th>
                      <td>
                        {own ? "calls it directly" : onward ? `via ${byId.get(onward.to)?.name ?? onward.to}` : "—"}
                      </td>
                      <td className="number">
                        {edge?.callsPerSecond == null ? "—" : formatRate(edge.callsPerSecond).replace("/s", "")}
                      </td>
                      <td className={`number ${tone}`}>{formatShare(edge?.errorRatio ?? null)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
