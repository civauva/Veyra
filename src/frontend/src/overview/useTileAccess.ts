import type { AccessAreaName, OverviewTileId } from "../api/types";
import { useMayView, useSimpleOnly } from "../session/useMayView";

/**
 * The area each tile reads beyond the Overview's own (ADR 0047): the lists of applications and infrastructure are the
 * Metrics area's, the dependency map, the topology maps, the flow, and the uptime checks their own areas. The other tiles come from the Overview's read.
 */
const areaOf: Partial<Record<OverviewTileId, AccessAreaName>> = {
  applications: "metrics",
  infrastructure: "metrics",
  topology: "topology",
  dataFlow: "data-flow",
  topologyMap: "topology-maps",
  uptime: "uptime",
};

/** The tiles only the Advanced view shows, which a person kept to Simple never gets (ADR 0047). */
const advancedOnly = new Set<OverviewTileId>(["ingestion", "hostTrends", "collectors", "topology", "dataFlow"]);

/**
 * Which tiles the signed-in person may have on their board (ADR 0046, ADR 0047): a tile whose area their teams do not
 * open is left out, and one only Advanced shows is left out for a person kept to Simple. A tile left out is not drawn
 * and reads nothing. Outside a session, as in a screen's own test, every tile is open.
 *
 * @returns A test for one tile.
 */
export function useTileAccess(): (tile: OverviewTileId) => boolean {
  const simpleOnly = useSimpleOnly();
  const metrics = useMayView("metrics");
  const topology = useMayView("topology");
  const maps = useMayView("topology-maps");
  const flow = useMayView("data-flow");
  const uptime = useMayView("uptime");
  const may: Record<AccessAreaName, boolean> = {
    metrics,
    topology,
    "topology-maps": maps,
    "data-flow": flow,
    uptime,
  } as Record<AccessAreaName, boolean>;

  return (tile) => {
    const area = areaOf[tile];

    return !(simpleOnly && advancedOnly.has(tile)) && (area === undefined || may[area]);
  };
}
