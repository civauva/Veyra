import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";

import type { CityBuilding, Topology, TopologyEdge, TopologyNode } from "../api/types";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { WatchBlock } from "../topology/WatchBlock";
import { rateWords } from "./CityMap";
import "./cityDrawer.css";

/** Props for {@link CityDrawer}. */
export interface CityDrawerProps {
  /** The building whose drawer it is. */
  building: CityBuilding;
  /** The city's model: the building's node, its dependencies, and, once read, its blast radius. */
  model: Topology;
  /** Closes the drawer. */
  onClose(): void;
}

/**
 * A building's drawer (ADR 0052): what it is and how it stands, its calls, errors, p95, and open alerts, what it depends
 * on and what calls it, what would break if it failed, and the way to its own screen, keeping the time range. The
 * keyboard reaches all of it, and Escape closes it.
 *
 * @param props - The building, the model, and how to close.
 */
export function CityDrawer({ building, model, onClose }: CityDrawerProps) {
  const [params] = useSearchParams();
  const close = useRef<HTMLButtonElement>(null);
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const node = nodes.get(building.nodeId) ?? null;
  const dependsOn = model.edges.filter((edge) => edge.from === building.nodeId && edge.source !== "agents");
  const calledBy = model.edges.filter((edge) => edge.to === building.nodeId && edge.source !== "agents");
  const blast = model.focus?.node === building.nodeId ? model.focus.blastRadius : null;
  const titleId = `cd-${building.nodeId.replace(/\W/g, "-")}`;

  useEffect(() => close.current?.focus(), [building.nodeId]);

  return (
    <aside
      className="cd"
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="cd-head">
        <div>
          <p className="cd-kind">{kindWords(building, node, model)}</p>
          <h2 id={titleId}>
            {building.name}
            <span className={`cd-state ${building.ghost ? "ghost" : (node?.state ?? "ok")}`}>
              {stateWord(building, node)}
            </span>
          </h2>
        </div>
        <button ref={close} type="button" className="cd-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>

      {building.ghost || !node ? (
        <p className="cd-note">
          {node?.declared
            ? "Drawn on the topology map: Veyra does not see it, so it stands as glass."
            : "Not seen in this range. It keeps its lot for 7 days after it was last seen, then frees it."}
        </p>
      ) : (
        <dl className="cd-figures">
          <Figure label="Calls" value={node.callsPerSecond === null ? "—" : `${rateWords(node.callsPerSecond)}/s`} />
          <Figure
            label="Errors"
            value={node.errorRatio === null ? "—" : `${(node.errorRatio * 100).toFixed(1)}%`}
            tone={node.errorRatio !== null && node.errorRatio >= 0.05 ? "bad" : undefined}
          />
          <Figure label="Latency p95" value={node.p95Ms === null ? "—" : msWords(node.p95Ms)} />
          <Figure label="Open alerts" value={String(node.alerts)} tone={node.alerts > 0 ? "bad" : undefined} />
        </dl>
      )}

      <Dependencies title="Depends on" edges={dependsOn} other={(edge) => nodes.get(edge.to)} />
      <Dependencies title="Called by" edges={calledBy} other={(edge) => nodes.get(edge.from)} />

      {blast && (
        <section className="cd-section" aria-label="If it fails">
          <h3>
            If it fails
            <HelpTip label="If it fails">
              The blocks that call it, up to two hops away, would break with it: its blast radius on the map and in the
              city.
            </HelpTip>
          </h3>
          <p className="cd-blast">
            {blast.length === 0 ? "Nothing calls it." : blast.map((id) => nodes.get(id)?.name ?? id).join(", ")}
          </p>
        </section>
      )}

      {node && <WatchBlock node={node} />}

      {node?.href && (
        <p className="cd-links">
          <Link className="button primary small" to={carryTime(node.href, params)}>
            Open {building.name}
          </Link>
        </p>
      )}
    </aside>
  );
}

/** Props for {@link Dependencies}. */
interface DependenciesProps {
  /** The section's heading. */
  title: string;
  /** Its edges. */
  edges: TopologyEdge[];
  /** The block at the other end of an edge. */
  other(edge: TopologyEdge): TopologyNode | undefined;
}

/** What a block depends on, or what calls it, with each call's rate and health. */
function Dependencies({ title, edges, other }: DependenciesProps) {
  if (edges.length === 0) {
    return null;
  }

  return (
    <section className="cd-section" aria-label={title}>
      <h3>{title}</h3>
      <ul className="cd-list">
        {edges.map((edge) => {
          const node = other(edge);

          return (
            <li key={edge.id} className={edge.health}>
              <span className={`cd-dot ${edge.health}`} aria-hidden="true" />
              <span className="cd-name">{node?.name ?? edge.to}</span>
              <span className="cd-rate">
                {edge.callsPerSecond === null ? edge.kind : `${rateWords(edge.callsPerSecond)}/s`}
                {edge.errorRatio !== null &&
                  edge.errorRatio >= 0.01 &&
                  ` · ${(edge.errorRatio * 100).toFixed(1)}% errors`}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One figure of the drawer. */
function Figure({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div className={tone ? `cd-figure ${tone}` : "cd-figure"}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** What a building is, and where it stands: its kind, its district, and its host. */
function kindWords(building: CityBuilding, node: TopologyNode | null, model: Topology): string {
  const district =
    building.district === "outside"
      ? "Outside"
      : building.district === "none"
        ? null
        : (model.groups.find((group) => group.id === building.district)?.name ?? null);

  return [node?.label ?? building.kind, district, node?.host ? `on ${node.host}` : null].filter(Boolean).join(" · ");
}

/** The building's state in one word. */
function stateWord(building: CityBuilding, node: TopologyNode | null): string {
  if (building.ghost || !node) {
    return "Not seen";
  }

  return node.state === "critical" ? "On fire" : node.state === "warning" ? "Glowing" : "Calm";
}

/** Milliseconds in short words. */
function msWords(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}
