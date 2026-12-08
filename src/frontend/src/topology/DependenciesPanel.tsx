import { useId, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import type { Topology, TopologyEdge, TopologyNode } from "../api/types";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { edgeSentence, formatMs, formatRate, formatShare, kindWord, nodeFigures, shareTone } from "./topologyFormat";
import { focusCardHeight, layoutFocus, type FocusLayout, type Hop } from "./topologyLayout";
import { BlockDetails, FlowDetails } from "./TopologyDetails";
import { EdgeLine, EdgePill, edgeTone, Markers, markerIds, NodeCard } from "./TopologyParts";
import { useTopology } from "./useTopology";
import { BusyBox } from "../ui/BusyBox";
import "./topology.css";

/** Props for {@link DependenciesPanel}. */
export interface DependenciesPanelProps {
  /**
   * The block's ID on the map, such as `service:production:orders-api` or `database:production:<engine> <server>`, or
   * a host's, `host:<name>`, which stands for the blocks that run on it. A screen that does not know the block's
   * environment leaves it empty (`database::<engine> <server>`); the server finds the block when only one has it.
   */
  id: string;
  /** Its name, as its screen shows it. */
  name: string;
  /** Its environment, as its screen names it, or null for every one. */
  environment: string | null;
}

/**
 * A block's dependencies (ADR 0043, VEY-125): its callers on the left, the block in the middle, and what it calls on
 * the right, two hops each way, with the callers that would break if it fails in a band; then what breaks if it fails,
 * caller by caller. A host puts the blocks that run on it in the middle. Phones get the same blocks as a list. Every
 * block opens its own screen in the same range.
 *
 * @param props - The block or host, its name, and its environment.
 * @returns The panel.
 */
export function DependenciesPanel({ id, name, environment }: DependenciesPanelProps) {
  const { data, error } = useTopology({ focus: id, environment });
  // The block as the server found it, which may name the environment the screen left out.
  const found = data?.focus?.node ?? id;
  const members = useMemo(() => data?.focus?.members ?? [], [data]);
  const layout = useMemo(
    () =>
      data && members.some((member) => data.nodes.some((node) => node.id === member))
        ? layoutFocus(data, found, name)
        : null,
    [data, members, found, name],
  );
  const host = id.startsWith("host:");

  return (
    <section className="topo-deps" aria-labelledby="topo-deps-title">
      <header className="topo-deps-head">
        <div className="topo-deps-name">
          <h2 id="topo-deps-title">Dependencies</h2>
          <HelpTip label="Dependencies">
            {host ? (
              <>
                The blocks that run on {name}, who calls them, and what they call, two hops each way, from their traces
                over the time range. The callers in the amber band would break if {name} fails; what they call may be
                the cause when they are slow or failing.
              </>
            ) : (
              <>
                Who calls {name} and what it calls, two hops each way, from its traces over the time range. The callers
                in the amber band would break if {name} fails; what it calls may be the cause when it is slow or
                failing.
              </>
            )}{" "}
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
      {!data && !error && <BusyBox variant="inline" message="Reading the dependencies…" />}
      {data && !layout && (
        <p className="topo-message">
          No calls to or from {host ? `what runs on ${name}` : name} were seen in this range.
        </p>
      )}
      {data && layout && (
        <Dependencies map={data} layout={layout} id={found} name={name} members={members} environment={environment} />
      )}
    </section>
  );
}

/** Props for {@link Dependencies}. */
interface DependenciesProps {
  /** The focused answer. */
  map: Topology;
  /** Where everything goes. */
  layout: FocusLayout;
  /** The focused block's ID, or the host's. */
  id: string;
  /** Its name. */
  name: string;
  /** The blocks the focus stands for: the block alone, or what runs on the host. */
  members: string[];
  /** The environment the panel was read for, which the details read in too. */
  environment: string | null;
}

/**
 * The graph, its phone list, and what breaks if the block fails. A click on a block or a line selects it and shows its
 * details under the graph (VEY-214); a double-click, or the selected card's ↗, opens the block. Escape lets go.
 */
function Dependencies({ map, layout, id, name, members, environment }: DependenciesProps) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const markers = markerIds(useId());
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const blast = new Set(map.focus?.blastRadius ?? []);
  const label = (key: string) => byId.get(key)?.name ?? key;
  const open = (key: string) => {
    const href = byId.get(key)?.href;

    if (href) {
      void navigate(carryTime(href, params));
    }
  };
  const band = layout.band;
  const runsHere = (key: string) => map.edges.filter((edge) => edge.kind === "runs-on" && edge.to === key).length;
  // The block whose screen this is draws as a picture, not a button: for a host, its own declared block.
  const self = (node: TopologyNode) => node.id === id || (node.kind === "host" && node.name === name);
  // What is selected, in the address so Back returns to it (VEY-214): a block (`dep`) or a line (`depFlow`).
  const picked = params.get("dep");
  const flow = params.get("depFlow");
  const pickedNode = picked ? (byId.get(picked) ?? null) : null;
  const flowEdge = flow ? (map.edges.find((edge) => edge.id === flow) ?? null) : null;
  const choose = (next: { dep?: string; depFlow?: string }) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        updated.delete("dep");
        updated.delete("depFlow");

        for (const [key, value] of Object.entries(next)) {
          updated.set(key, value);
        }

        return updated;
      },
      { replace: false },
    );
  const pick = (key: string) => choose(key === picked ? {} : { dep: key });
  const pickFlow = (key: string) => choose(key === flow ? {} : { depFlow: key });
  const letGo = () => choose({});
  const focusNode = byId.get(id) ?? null;
  const between = pickedNode
    ? (map.edges.find(
        (edge) =>
          edge.kind !== "runs-on" &&
          ((edge.from === id && edge.to === pickedNode.id) || (edge.to === id && edge.from === pickedNode.id)),
      ) ?? null)
    : null;
  const lit = (key: string) =>
    !pickedNode && !flowEdge
      ? true
      : key === id || key === pickedNode?.id || key === flowEdge?.from || key === flowEdge?.to;
  const faint = (edge: TopologyEdge) =>
    (pickedNode !== null || flowEdge !== null) && edge.id !== flow && !(lit(edge.from) && lit(edge.to));

  return (
    <>
      <div
        className="topo-deps-graph"
        onKeyDown={(event) => {
          if (event.key === "Escape" && (picked || flow)) {
            letGo();
          }
        }}
      >
        <svg
          className="topo-svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          role="group"
          aria-label={`Dependencies of ${name}`}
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
              title={edgeSentence(placed.edge, label(placed.edge.from), label(placed.edge.to))}
              selected={placed.edge.id === flow}
              dim={faint(placed.edge)}
              onSelect={placed.edge.kind === "runs-on" ? undefined : pickFlow}
              keyboard={false}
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
                title={edgeSentence(placed.edge, label(placed.edge.from), label(placed.edge.to))}
                selected={placed.edge.id === flow}
                dim={faint(placed.edge)}
                onSelect={placed.edge.kind === "runs-on" ? undefined : () => pickFlow(placed.edge.id)}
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
                selected={self(placed.node) || placed.node.id === picked}
                dim={!lit(placed.node.id)}
                onSelect={self(placed.node) ? undefined : pick}
                onOpen={placed.node.href && !self(placed.node) ? open : undefined}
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
          <li className="topo-legend-note">
            Click a block or a line to see it below; double-click a block, or its ↗, to open it
          </li>
        </ul>
      </div>
      {pickedNode && focusNode && (
        <BlockDetails
          node={pickedNode}
          from={focusNode}
          edge={between?.id ?? null}
          environment={environment}
          onClose={letGo}
        />
      )}
      {flowEdge && <FlowDetails edge={flowEdge.id} environment={environment} onClose={letGo} />}

      <DependencyList map={map} hops={layout.hops} members={members} many={!members.includes(id)} />
      <WhatBreaks map={map} name={name} members={members} many={!members.includes(id)} />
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

/**
 * An edge's two lines on a block's own graph: its rate and errors, then its p95. "Runs on", "reads", and a declared
 * edge no call was seen on say only their kind.
 */
function pillWords(edge: TopologyEdge): [string, string | undefined] {
  if (edge.kind === "runs-on" || edge.kind === "reads" || edge.callsPerSecond === null) {
    return [kindWord(edge.kind), undefined];
  }

  return [`${formatRate(edge.callsPerSecond)} · ${formatShare(edge.errorRatio)}`, `p95 ${formatMs(edge.p95Ms)}`];
}

/** The words of each hop on the phone's list, for one block and for what runs on a host. */
const hopWords: [Hop, string, string][] = [
  [0, "", "Runs here"],
  [-1, "Calls it", "Calls them"],
  [-2, "2 hops up", "2 hops up"],
  [1, "It calls", "They call"],
  [2, "2 hops down", "2 hops down"],
];

/** Props for {@link DependencyList}. */
interface DependencyListProps {
  /** The focused answer. */
  map: Topology;
  /** Each block's hop from the middle. */
  hops: Map<string, Hop>;
  /** The blocks the focus stands for. */
  members: string[];
  /** Whether the focus is a host, which lists what runs on it first. */
  many: boolean;
}

/** The blocks on each side as a list, for phones, each opening its own screen in the same range. */
function DependencyList({ map, hops, members, many }: DependencyListProps) {
  const [params] = useSearchParams();
  const blast = map.focus?.blastRadius.length ?? 0;
  const edgeTo = (node: TopologyNode) =>
    map.edges.find(
      (edge) =>
        (members.includes(edge.from) && edge.to === node.id) || (members.includes(edge.to) && edge.from === node.id),
    );

  return (
    <div className="topo-deps-list">
      {hopWords.map(([hop, one, them]) => {
        const words = many ? them : one;
        const nodes = map.nodes
          .filter((node) => hops.get(node.id) === hop && (hop !== 0 || (many && members.includes(node.id))))
          .sort((a, b) => a.row - b.row);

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
                const edge = hop === 0 ? undefined : edgeTo(node);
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
                        className={`topo-strip-dot ${node.state === "ok" ? "ok" : node.state === "critical" ? "bad" : "warn"}`}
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

/** Props for {@link WhatBreaks}. */
interface WhatBreaksProps {
  /** The focused answer. */
  map: Topology;
  /** The focused block's name, or the host's. */
  name: string;
  /** The blocks the focus stands for. */
  members: string[];
  /** Whether the focus is a host, which stands for several blocks. */
  many: boolean;
}

/**
 * What breaks if the block fails: its blast radius by kind, then caller by caller with the path to it. For a host,
 * the callers of everything that runs on it, with the blocks on it each one calls.
 */
function WhatBreaks({ map, name, members, many }: WhatBreaksProps) {
  const [params] = useSearchParams();
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const callers = (map.focus?.blastRadius ?? []).flatMap((key) => {
    const node = byId.get(key);

    return node ? [node] : [];
  });
  const into = map.edges.filter(
    (edge) => members.includes(edge.to) && !members.includes(edge.from) && edge.kind !== "runs-on",
  );
  const kinds = new Map<string, number>();

  for (const node of callers) {
    kinds.set(node.label, (kinds.get(node.label) ?? 0) + 1);
  }

  const depending = into.reduce((sum, edge) => sum + (edge.callsPerSecond ?? 0), 0);

  return (
    <section className="topo-breaks" aria-labelledby="topo-breaks-title">
      <header className="topo-deps-head">
        <div className="topo-deps-name">
          <h2 id="topo-breaks-title">What breaks if {name} fails</h2>
          <HelpTip label="What breaks">
            The blast radius: every block that calls {many ? `what runs on ${name}` : name}, directly or through another
            block, two hops up. If {name} fails, these fail or slow down with it. From traces over the time range.
          </HelpTip>
        </div>
        <span className="topo-deps-meta">from traces</span>
      </header>
      {callers.length === 0 ? (
        <p className="topo-message">
          Nothing calls {many ? `what runs on ${name}` : name} in this range, so nothing breaks with it.
        </p>
      ) : (
        <>
          <ul className="topo-breaks-chips">
            {[...kinds].map(([label, count]) => (
              <li key={label} className="warn">
                {countWords(label, count)}
              </li>
            ))}
            {depending > 0 && (
              <li>
                {formatRate(depending).replace("/s", "")} calls/s depend on {many ? "them" : "it"}
              </li>
            )}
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
                  const own = into.filter((edge) => edge.from === node.id);
                  const onward =
                    own.length > 0
                      ? undefined
                      : map.edges.find(
                          (edge) =>
                            edge.from === node.id &&
                            into.some((direct) => direct.from === edge.to) &&
                            edge.kind !== "runs-on",
                        );
                  const edges = own.length > 0 ? own : onward ? [onward] : [];
                  const { rate, errors } = added(edges);
                  const called = own
                    .map((edge) => byId.get(edge.to)?.name ?? edge.to)
                    .sort((a, b) => a.localeCompare(b));

                  return (
                    <tr key={node.id}>
                      <th scope="row">
                        {node.href ? <Link to={carryTime(node.href, params)}>{node.name}</Link> : node.name}
                      </th>
                      <td>
                        {own.length > 0
                          ? many
                            ? `calls ${called.join(", ")}`
                            : "calls it directly"
                          : onward
                            ? `via ${byId.get(onward.to)?.name ?? onward.to}`
                            : "—"}
                      </td>
                      <td className="number">{rate === null ? "—" : formatRate(rate).replace("/s", "")}</td>
                      <td className={`number ${shareTone(errors)}`}>{formatShare(errors)}</td>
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

/**
 * The calls of a caller's edges added up: their rate, and their errors as a share weighted by each edge's calls.
 *
 * @param edges - The caller's edges toward the focus.
 * @returns The rate, or null without any, and the share of errors, or null without calls.
 */
function added(edges: TopologyEdge[]): { rate: number | null; errors: number | null } {
  const [only] = edges;

  if (edges.length <= 1) {
    return { rate: only?.callsPerSecond ?? null, errors: only?.errorRatio ?? null };
  }

  const rate = edges.reduce((sum, edge) => sum + (edge.callsPerSecond ?? 0), 0);
  const failed = edges.reduce((sum, edge) => sum + (edge.callsPerSecond ?? 0) * (edge.errorRatio ?? 0), 0);

  return { rate, errors: rate > 0 ? failed / rate : null };
}
