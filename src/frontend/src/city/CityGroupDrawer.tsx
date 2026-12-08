import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";

import type { Topology, TopologyGroup } from "../api/types";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { groupHealth } from "../topology/topologyLayout";
import { WatchBlock } from "../topology/WatchBlock";
import "./cityDrawer.css";

/** Props for {@link CityGroupDrawer}. */
export interface CityGroupDrawerProps {
  /** The selected district's group. */
  group: TopologyGroup;
  /** The topology the city stands for, with the group's focus once read. */
  model: Topology;
  /** Opens a block's own drawer. */
  onPick: (nodeId: string) => void;
  /** Closes the drawer. */
  onClose: () => void;
}

/** What each kind of group is called. */
const kindWords: Record<TopologyGroup["kind"], string> = {
  host: "Host",
  system: "System",
  environment: "Environment",
};

/**
 * The drawer of a selected district (VEY-211), as the map's group panel: its kind and name, how its blocks are, its
 * blocks, each opening its own drawer, what breaks if it fails, and for a host, following it, checking it, and its
 * own screen.
 *
 * @param props - The group, the model, and what picking and closing do.
 * @returns The drawer.
 */
export function CityGroupDrawer({ group, model, onPick, onClose }: CityGroupDrawerProps) {
  const [params] = useSearchParams();
  const close = useRef<HTMLButtonElement>(null);
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const focus = model.focus?.node === group.id ? model.focus : null;
  const members = (focus?.members ?? group.nodeIds).flatMap((id) => nodes.get(id) ?? []);
  const host =
    group.kind === "host"
      ? model.nodes.find((one) => one.kind === "host" && one.name.toLowerCase() === group.name.toLowerCase())
      : undefined;
  const counts = groupHealth(members);
  const health = `${counts.criticals} on fire · ${counts.warnings} glowing · ${counts.calm} calm`;
  const titleId = `cg-${group.id.replace(/\W/g, "-")}`;

  useEffect(() => close.current?.focus(), [group.id]);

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
          <p className="cd-kind">{kindWords[group.kind]} district</p>
          <h2 id={titleId}>
            {group.name}
            <span className={`cd-state ${counts.criticals > 0 ? "critical" : counts.warnings > 0 ? "warning" : "ok"}`}>
              {counts.criticals > 0 ? "on fire" : counts.warnings > 0 ? "glowing" : "calm"}
            </span>
          </h2>
        </div>
        <button ref={close} type="button" className="cd-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>

      <p className="cd-note">{health}</p>

      <section className="cd-section" aria-label="Blocks">
        <h3>Blocks</h3>
        <ul className="cd-list">
          {members.map((node) => (
            <li key={node.id}>
              <span
                className={`cd-dot ${node.state === "critical" ? "failing" : node.state === "warning" ? "degraded" : ""}`}
                aria-hidden="true"
              />
              <button type="button" className="cd-name cd-pick" onClick={() => onPick(node.id)}>
                {node.name}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {focus && (
        <section className="cd-section" aria-label="If it fails">
          <h3>
            If it fails
            <HelpTip label="If it fails">
              The blocks that call into the district, up to two hops away, would break with it: its blast radius, lit in
              the city.
            </HelpTip>
          </h3>
          <p className="cd-blast">
            {focus.blastRadius.length === 0
              ? "Nothing calls it."
              : focus.blastRadius.map((id) => nodes.get(id)?.name ?? id).join(", ")}
          </p>
        </section>
      )}

      {host && <WatchBlock node={host} />}

      {host?.href && (
        <p className="cd-links">
          <Link className="button primary small" to={carryTime(host.href, params)}>
            Open {host.name}
          </Link>
        </p>
      )}
    </aside>
  );
}
