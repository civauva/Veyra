import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import type { Topology, TopologyFocus, TopologyGroup, TopologyNode } from "../api/types";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { criticalityWord } from "./topologyFormat";
import { groupHealth } from "./topologyLayout";
import { iconOf, TopologyIcon } from "./TopologyParts";
import { Figure, HighlightSwitch } from "./TopologySide";
import { WatchBlock } from "./WatchBlock";

/** Props for {@link TopologyGroupSide}. */
export interface TopologyGroupSideProps {
  /** The whole map. */
  map: Topology;
  /** The selected group. */
  group: TopologyGroup;
  /** The group's blocks, blast radius, and suspects, once read, or null. */
  focus: TopologyFocus | null;
  /** Whether the blast radius is highlighted. */
  highlight: boolean;
  /** Turns the highlight on or off. */
  onHighlight: (on: boolean) => void;
  /** Selects a block on the map. */
  onSelect: (id: string) => void;
  /** What the page offers for the group, such as Add to topology (ADR 0078); shown under its name. */
  action?: ReactNode;
}

/** What each kind of group is called, as the panel names it. */
const kindWords: Record<TopologyGroup["kind"], string> = {
  host: "Host",
  system: "System",
  environment: "Environment",
};

/**
 * The panel beside the map for a selected group (VEY-211), as the approved sketch draws it: its kind and name, how
 * many of its blocks burn, glow, and are calm, its blocks, what breaks if it fails, and what may be the cause. A host
 * also opens its own screen and offers to follow it and check it, as its block does.
 *
 * @param props - The map, the group, its focus, and the switch.
 * @returns The panel.
 */
export function TopologyGroupSide({
  map,
  group,
  focus,
  highlight,
  onHighlight,
  onSelect,
  action = null,
}: TopologyGroupSideProps) {
  const [params] = useSearchParams();
  const byId = new Map(map.nodes.map((one) => [one.id, one]));
  const host =
    group.kind === "host"
      ? map.nodes.find((one) => one.kind === "host" && one.name.toLowerCase() === group.name.toLowerCase())
      : undefined;
  const critical = criticalityWord(group.criticality ?? null);
  const members = focus?.members ?? group.nodeIds;
  const health = groupHealth(members.flatMap((id) => byId.get(id) ?? []));
  const own = group.alerts ?? 0;

  return (
    <aside className="topo-side" aria-labelledby="topo-group-title">
      <header className="topo-side-head">
        <h2 id="topo-group-title" className="topo-caps">
          Selected group
        </h2>
        <HelpTip label="the selected group">
          The host, system, or environment whose heading you selected on the map: how its blocks are, which they are,
          and which callers would break if it failed. Select a group with a click on its heading, or with Tab and Enter;
          Escape lets it go.
        </HelpTip>
        {critical && (
          <span className={`topo-chip ${group.criticality === "critical" ? "bad" : "warn"}`}>{critical}</span>
        )}
      </header>

      <div className="topo-who">
        <span className="topo-who-icon">
          <TopologyIcon
            name={group.kind === "host" ? "host" : group.kind === "system" ? "group" : "layers"}
            size={18}
          />
        </span>
        <div>
          <h3>{group.name}</h3>
          <p>{kindWords[group.kind]}</p>
        </div>
      </div>
      {action}

      <dl className="topo-figures">
        <Figure
          name="On fire"
          tone={health.criticals > 0 ? "bad" : "ok"}
          help="Its blocks with a critical alert open now."
        >
          {health.criticals}
        </Figure>
        <Figure
          name="Glowing"
          tone={health.warnings > 0 ? "warn" : "ok"}
          help="Its blocks with a warning open now, and no critical alert."
        >
          {health.warnings}
        </Figure>
        <Figure name="Calm" help="Its blocks with no alert open.">
          {health.calm}
        </Figure>
        {group.kind === "host" ? (
          <Figure
            name="Host alerts"
            tone={group.state === "critical" ? "bad" : group.state === "warning" ? "warn" : "ok"}
            help="Alerts open on the host itself, such as its disk filling. Open them for what they mean and how to fix them."
          >
            {own}
          </Figure>
        ) : (
          <Figure name="Blocks" help="How many blocks it holds.">
            {group.nodeIds.length}
          </Figure>
        )}
      </dl>

      {own > 0 && (
        <Link
          className={`topo-alert ${group.state === "critical" ? "bad" : "warn"}`}
          to={carryTime(`/alerts?${new URLSearchParams({ state: "open", q: group.name })}`, params)}
        >
          <b>
            {own} open on {group.name}
          </b>
          <span>What it means and how to fix →</span>
        </Link>
      )}

      <Blocks title="Blocks" empty="No blocks in this range." ids={members} byId={byId} onSelect={onSelect} />
      <Blocks
        title="What breaks if it fails"
        empty={focus ? "Nothing calls it, so nothing breaks with it." : "Turn on the highlight to see what breaks."}
        ids={focus?.blastRadius ?? []}
        byId={byId}
        onSelect={onSelect}
      />
      {focus && focus.suspects.length > 0 && (
        <Blocks title="Possible causes" empty="" ids={focus.suspects} byId={byId} onSelect={onSelect} />
      )}

      {host && <WatchBlock node={host} />}
      {host?.href && (
        <div className="topo-actions">
          <Link className="button primary topo-open" to={carryTime(host.href, params)}>
            Open {host.name}
          </Link>
        </div>
      )}

      <HighlightSwitch highlight={highlight} onHighlight={onHighlight} />
    </aside>
  );
}

/** Props for {@link Blocks}. */
interface BlocksProps {
  /** The list's heading, which names it. */
  title: string;
  /** What it says when it has nothing. */
  empty: string;
  /** The blocks' IDs. */
  ids: string[];
  /** The map's blocks by ID. */
  byId: Map<string, TopologyNode>;
  /** Selects a block on the map. */
  onSelect: (id: string) => void;
}

/** A list of blocks, each with its state, each selecting itself on the map. */
function Blocks({ title, empty, ids, byId, onSelect }: BlocksProps) {
  const nodes = ids.flatMap((id) => byId.get(id) ?? []);

  return (
    <section className="topo-list" aria-label={title}>
      <h4 className="topo-caps">{title}</h4>
      {nodes.length === 0 ? (
        <p className="topo-hint">{empty}</p>
      ) : (
        <ul>
          {nodes.map((node) => (
            <li key={node.id}>
              <button type="button" onClick={() => onSelect(node.id)}>
                <TopologyIcon name={iconOf(node)} />
                <span className="topo-list-name">{node.name}</span>
                <span
                  className={`topo-list-figure ${node.state === "critical" ? "failing" : node.state === "warning" ? "degraded" : ""}`}
                >
                  {node.state === "critical" ? "on fire" : node.state === "warning" ? "glowing" : "calm"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
