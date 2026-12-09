import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import type { Topology, TopologyEdge, TopologyFocus, TopologyNode } from "../api/types";
import { useMayView } from "../session/useMayView";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { formatClockTime } from "../metrics/metricFormat";
import { alertWords, edgeLabel, formatMs, formatRate, formatShare, quietFor, shareTone } from "./topologyFormat";
import { iconOf, TopologyIcon } from "./TopologyParts";
import { WatchBlock } from "./WatchBlock";
import { exploreQuery } from "../explore/exploreAddress";
import { termText } from "../logs/queryText";

/** Props for {@link TopologySide}. */
export interface TopologySideProps {
  /** The whole map. */
  map: Topology;
  /** The selected block, or null when none is. */
  node: TopologyNode | null;
  /** The selected block's blast radius and suspects, once read, or null. */
  focus: TopologyFocus | null;
  /** Whether the blast radius is highlighted. */
  highlight: boolean;
  /** Turns the highlight on or off. */
  onHighlight: (on: boolean) => void;
  /** Selects another block on the map. */
  onSelect: (id: string) => void;
  /**
   * What an Admin may do with a block new on the map (ADR 0074): keep it where it stands, move it in edit mode, or hide
   * it. Left out when the block is not new or the person may not change the map.
   */
  newBlock?: { onKeep: () => void; onMove: () => void; onHide: () => void; saving: boolean } | null;
}

/**
 * The panel beside the map: the selected block's kind, name, host, and environment, its four figures, its open
 * alerts with the way to what they mean, what calls it and what it calls, the way to its own screen and its traces,
 * and the blast radius switch. Each block in its lists selects that block on the map.
 *
 * @param props - The map, the selected block, its focus, and the switch.
 * @returns The panel.
 */
export function TopologySide({
  map,
  node,
  focus,
  highlight,
  onHighlight,
  onSelect,
  newBlock = null,
}: TopologySideProps) {
  const [params] = useSearchParams();
  const byId = new Map(map.nodes.map((one) => [one.id, one]));
  const alerts = node ? alertWords(node) : null;
  const maySettings = useMayView("settings");

  return (
    <aside className="topo-side" aria-labelledby="topo-side-title">
      <header className="topo-side-head">
        <h2 id="topo-side-title" className="topo-caps">
          Selected block
        </h2>
        <HelpTip label="the selected block">
          The block you selected on the map, with its figures over the time range, what calls it, and what it calls.
          Select a block with a click, or with Tab and Enter.
        </HelpTip>
        {alerts && <span className={`topo-chip ${node?.state === "critical" ? "bad" : "warn"}`}>{alerts}</span>}
      </header>

      {node ? (
        <>
          <div className="topo-who">
            <span className="topo-who-icon">
              <TopologyIcon name={iconOf(node)} size={18} />
            </span>
            <div>
              <h3>{node.name}</h3>
              <p>{[node.label, node.host, node.environment].filter(Boolean).join(" · ")}</p>
              {node.standsFor && node.standsFor.length > 0 && (
                <p className="topo-stands">Also reached as {node.standsFor.join(", ")}</p>
              )}
            </div>
          </div>

          {node.quiet && (
            <p className="topo-side-note quiet">
              <b>{quietFor(node, map.to)}</b>
              {node.lastSeen && <> · last call {formatClockTime(node.lastSeen)}</>}. It keeps its place and fades; an
              open map lets it go after 7 days without calls.
            </p>
          )}
          {newBlock && (
            <div className="topo-side-note new">
              <p>
                <b>New on the map.</b> It took a free place without moving the others. Keep it there, move it, or hide
                it.
              </p>
              <div className="topo-side-note-acts">
                <button type="button" className="button primary" disabled={newBlock.saving} onClick={newBlock.onKeep}>
                  Keep it here
                </button>
                <button type="button" className="button" disabled={newBlock.saving} onClick={newBlock.onMove}>
                  Move it
                </button>
                <button type="button" className="button" disabled={newBlock.saving} onClick={newBlock.onHide}>
                  Hide it
                </button>
              </div>
            </div>
          )}

          <dl className="topo-figures">
            <Figure
              name="Calls"
              help="Calls it answered per second over the time range: requests for a service, statements for a database."
            >
              {node.callsPerSecond === null ? "—" : formatRate(node.callsPerSecond)}
            </Figure>
            <Figure
              name="Errors"
              tone={shareTone(node.errorRatio)}
              help="The share of the calls it answered that failed. Amber from 1%, red from 5%."
            >
              {formatShare(node.errorRatio)}
            </Figure>
            <Figure name="p95" help="95 of every 100 calls it answered took this long or less.">
              {formatMs(node.p95Ms)}
            </Figure>
            <Figure
              name="Open alerts"
              tone={node.state === "critical" ? "bad" : node.state === "warning" ? "warn" : "ok"}
              help="Alerts open on this block now. Open them for what they mean and how to fix them."
            >
              {node.alerts}
            </Figure>
          </dl>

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

          <Neighbours
            title="Upstream · calls it"
            empty="Nothing calls it in this range."
            rows={map.edges
              .filter((edge) => edge.to === node.id && edge.kind !== "runs-on")
              .map((edge) => ({ edge, other: byId.get(edge.from) }))}
            onSelect={onSelect}
          />
          <Neighbours
            title="Downstream · it calls"
            empty="It calls nothing in this range."
            rows={map.edges
              .filter((edge) => edge.from === node.id && edge.kind !== "runs-on")
              .map((edge) => ({ edge, other: byId.get(edge.to) }))}
            further={farther(map, node, focus)}
            onSelect={onSelect}
          />

          <WatchBlock node={node} />

          <div className="topo-actions">
            {node.href && (
              <Link className="button primary topo-open" to={carryTime(node.href, params)}>
                Open {node.name}
              </Link>
            )}
            {node.kind === "service" && (
              <Link
                className="button topo-traces"
                to={carryTime(
                  exploreQuery(
                    "traces",
                    [termText("service", node.name), node.environment ? termText("environment", node.environment) : ""]
                      .filter(Boolean)
                      .join(" "),
                  ),
                  params,
                )}
              >
                <TopologyIcon name="traces" />
                Traces
              </Link>
            )}
            {maySettings && (
              // Its system, criticality, and whether it is hidden are set on Settings → Topology too (ADR 0046).
              <Link className="button" to="/settings?section=Topology">
                Set in Settings
              </Link>
            )}
          </div>
        </>
      ) : (
        <p className="topo-hint">
          Select a block on the map, with a click or with Tab and Enter, to see its figures, what calls it, and what it
          calls.
        </p>
      )}

      <HighlightSwitch highlight={highlight} onHighlight={onHighlight} />
    </aside>
  );
}

/** Props for {@link HighlightSwitch}. */
export interface HighlightSwitchProps {
  /** Whether the blast radius is highlighted. */
  highlight: boolean;
  /** Turns the highlight on or off. */
  onHighlight: (on: boolean) => void;
}

/**
 * The switch that tints the callers that would break and marks the possible causes of what is selected.
 *
 * @param props - Whether it is on, and what turns it.
 * @returns The switch.
 */
export function HighlightSwitch({ highlight, onHighlight }: HighlightSwitchProps) {
  return (
    <label className="topo-switch">
      <span>
        <b>Highlight blast radius</b>
        <small>tints the callers that would break, marks possible causes</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={highlight}
        aria-checked={highlight}
        onChange={(event) => onHighlight(event.target.checked)}
      />
    </label>
  );
}

/** Props for one of the panel's figure tiles. */
export interface FigureProps {
  /** Its name, which its question mark explains. */
  name: string;
  /** What it is. */
  help: string;
  /** How it reads. */
  tone?: "ok" | "warn" | "bad";
  /** The figure. */
  children: ReactNode;
}

/**
 * One of the panel's four figures, with its question mark.
 *
 * @param props - Its name, what it is, how it reads, and the figure.
 * @returns The figure.
 */
export function Figure({ name, help, tone = "ok", children }: FigureProps) {
  return (
    <div className="topo-figure">
      <dt>
        {name}
        <HelpTip label={name}>{help}</HelpTip>
      </dt>
      <dd className={tone}>{children}</dd>
    </div>
  );
}

/** A block two hops away, with the block between. */
interface FartherRow {
  /** The block two hops away. */
  node: TopologyNode;
  /** The block it is reached through. */
  via: TopologyNode;
}

/**
 * What the selected block calls two hops away, from its focus: the suspects it does not call itself, each with the
 * block it is reached through, as "via payments-api".
 */
function farther(map: Topology, node: TopologyNode, focus: TopologyFocus | null): FartherRow[] {
  if (!focus || focus.node !== node.id) {
    return [];
  }

  const byId = new Map(map.nodes.map((one) => [one.id, one]));
  const direct = new Set(map.edges.filter((edge) => edge.from === node.id).map((edge) => edge.to));

  return focus.suspects.flatMap((id) => {
    const far = byId.get(id);
    const through = map.edges.find((edge) => direct.has(edge.from) && edge.to === id && edge.kind !== "runs-on");
    const via = through ? byId.get(through.from) : undefined;

    return !direct.has(id) && far && via ? [{ node: far, via }] : [];
  });
}

/** Props for {@link Neighbours}. */
interface NeighboursProps {
  /** The list's heading. */
  title: string;
  /** What it says when it has nothing. */
  empty: string;
  /** The edges and the block at their other end. */
  rows: { edge: TopologyEdge; other: TopologyNode | undefined }[];
  /** Blocks two hops away, after the rest. */
  further?: FartherRow[];
  /** Selects a block on the map. */
  onSelect: (id: string) => void;
}

/** A list of the blocks on one side of the selected block, each with its rate and errors, each selecting itself. */
function Neighbours({ title, empty, rows, further = [], onSelect }: NeighboursProps) {
  const known = rows.filter((row): row is { edge: TopologyEdge; other: TopologyNode } => row.other !== undefined);

  return (
    <section className="topo-list" aria-label={title}>
      <h4 className="topo-caps">{title}</h4>
      {known.length === 0 && further.length === 0 ? (
        <p className="topo-hint">{empty}</p>
      ) : (
        <ul>
          {known.map(({ edge, other }) => (
            <li key={edge.id}>
              <button type="button" onClick={() => onSelect(other.id)}>
                <TopologyIcon name={iconOf(other)} />
                <span className="topo-list-name">{other.name}</span>
                <span className={`topo-list-figure ${edge.health === "ok" ? "" : edge.health}`}>{edgeLabel(edge)}</span>
              </button>
            </li>
          ))}
          {further.map(({ node, via }) => (
            <li key={`far-${node.id}`}>
              <button type="button" onClick={() => onSelect(node.id)}>
                <TopologyIcon name={iconOf(node)} />
                <span className="topo-list-name">{node.name}</span>
                <span className="topo-list-figure far">via {via.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
