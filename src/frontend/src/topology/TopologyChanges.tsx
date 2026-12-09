import { useState } from "react";

import type { TopologyLayout, TopologyNode } from "../api/types";
import { TopologyIcon } from "./TopologyParts";

/** Props for {@link TopologyChanges}. */
export interface TopologyChangesProps {
  /** How the map is laid out. */
  layout: TopologyLayout;
  /** The blocks drawn as new. */
  fresh: string[];
  /** The quiet blocks drawn. */
  quiet: string[];
  /** The blocks seen in the window but left off a fixed map. */
  leftOut: TopologyNode[];
  /** Whether the person may add a block to a fixed map: an Admin. */
  mayAdd: boolean;
  /** Whether an addition is being saved. */
  saving: boolean;
  /** The blocks marked on the map, or empty for none. */
  shown: string[];
  /** Marks blocks on the map, or none with an empty list. */
  onShow: (ids: string[]) => void;
  /** Adds a block left off a fixed map where it would stand. */
  onAdd: (id: string) => void;
}

/** A count with its noun. */
function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/**
 * The note above the map (ADR 0074): what changed, by layout. An open map says how many blocks are new in the last
 * day and how many are quiet; a fixed map that allows new ones says how many are new; a fixed map says telemetry does
 * not change it and how many blocks it leaves off, with Review to list them and, for Admins, add one. Show on the map
 * marks the blocks it counts. An open map with nothing new or quiet shows no note, and a dismissed note stays away
 * until the counts change.
 *
 * @param props - The layout, what changed, and what acts on it.
 * @returns The note, or nothing.
 */
export function TopologyChanges({
  layout,
  fresh,
  quiet,
  leftOut,
  mayAdd,
  saving,
  shown,
  onShow,
  onAdd,
}: TopologyChangesProps) {
  const [reviewing, setReviewing] = useState(false);
  const key = `${layout}:${fresh.join(",")}:${quiet.join(",")}`;
  const [dismissed, setDismissed] = useState<string | null>(null);
  const marked = [...fresh, ...quiet];
  const showing = shown.length > 0;
  const show = (
    <button type="button" className="topo-changes-act" onClick={() => onShow(showing ? [] : marked)}>
      {showing ? "Stop showing" : "Show on the map"}
    </button>
  );

  if (layout === "fixed") {
    return (
      <div className="topo-changes fixed" role="status">
        <TopologyIcon name="fixed" />
        <b>Fixed</b>
        <span>Telemetry does not change this map.</span>
        {leftOut.length > 0 && (
          <>
            <span className="topo-change new">{count(leftOut.length, "block")} seen that are not on it</span>
            <button
              type="button"
              className="topo-changes-act"
              aria-expanded={reviewing}
              onClick={() => setReviewing((now) => !now)}
            >
              {reviewing ? "Close" : "Review"}
            </button>
          </>
        )}
        {reviewing && leftOut.length > 0 && (
          <ul className="topo-changes-list" aria-label="Blocks not on the map">
            {leftOut.map((node) => (
              <li key={node.id}>
                <span>
                  <b>{node.name}</b> {node.label}
                </span>
                {mayAdd && (
                  <button type="button" className="button" disabled={saving} onClick={() => onAdd(node.id)}>
                    Add to the map
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (marked.length === 0 || dismissed === key) {
    return null;
  }

  return (
    <div className={layout === "open" ? "topo-changes" : "topo-changes fixed"} role="status">
      {layout === "open" ? <span className="topo-changes-dot" aria-hidden="true" /> : <TopologyIcon name="fixedNew" />}
      <b>{layout === "open" ? "In the last day" : "Fixed, new allowed"}</b>
      {fresh.length > 0 && <span className="topo-change new">{fresh.length} new</span>}
      {quiet.length > 0 && <span className="topo-change quiet">{quiet.length} quiet</span>}
      {show}
      <button
        type="button"
        className="topo-changes-x"
        aria-label="Dismiss the note"
        onClick={() => {
          setDismissed(key);
          onShow([]);
        }}
      >
        <TopologyIcon name="close" size={12} />
      </button>
    </div>
  );
}
