import { HelpTip } from "../ui/HelpTip";
import { useViewMode } from "../ui/ViewToggle";
import { TopologyIcon } from "./TopologyParts";
import { useTopology } from "./useTopology";
import "./topology.css";

/** Props for {@link TopologyStrip}. */
export interface TopologyStripProps {
  /** Shows the map, once the view is Advanced. */
  onOpen: () => void;
}

/**
 * What the Simple view shows of the topology (VEY-125): one line with the blocks, the degraded paths and the worst of
 * them, and the healthy blocks, from the map's summary, and the way to the map in the Advanced view.
 *
 * @param props - What opens the map.
 * @returns The strip, or nothing before the summary arrives.
 */
export function TopologyStrip({ onOpen }: TopologyStripProps) {
  const { data } = useTopology();
  const [, setMode] = useViewMode();

  if (!data) {
    return null;
  }

  const { nodes, healthy, degradedEdges, worstEdge } = data.summary;

  return (
    <section className="topo-strip" aria-label="Topology">
      <span className="topo-strip-part">
        <TopologyIcon name="layers" size={16} className="topo-strip-icon" />
        <b>
          {nodes} {nodes === 1 ? "block" : "blocks"}
        </b>
        <HelpTip label="Topology">
          The blocks seen in the time range and the paths between them, from traces, metrics, and agents. A path is
          degraded from 1% errors and failing from 5%. The map of who calls whom is in the Advanced view.
        </HelpTip>
      </span>
      <span className="topo-strip-part">
        <i className={degradedEdges > 0 ? "topo-strip-dot warn" : "topo-strip-dot ok"} aria-hidden="true" />
        {degradedEdges > 0 ? (
          <>
            <b className="topo-strip-warn">
              {degradedEdges} degraded {degradedEdges === 1 ? "path" : "paths"}
            </b>
            {worstEdge && <span className="topo-strip-worst">{worstEdge}</span>}
          </>
        ) : (
          <span>No degraded paths</span>
        )}
      </span>
      <span className="topo-strip-part">
        <i className="topo-strip-dot ok" aria-hidden="true" />
        <span>
          {healthy} {healthy === 1 ? "block" : "blocks"} healthy
        </span>
      </span>
      <button
        type="button"
        className="topo-strip-open"
        onClick={() => {
          setMode("advanced");
          onOpen();
        }}
      >
        Open the map in Advanced →
      </button>
    </section>
  );
}
