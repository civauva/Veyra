import { useId, useMemo, useRef } from "react";

import { MapDrawing } from "./TopologyMap";
import { markerIds } from "./TopologyParts";
import { layoutMap } from "./topologyLayout";
import { useTopology } from "./useTopology";
import "./topology.css";

/** Nothing selected, found, or marked: the preview draws the map as it stands. */
const none = new Set<string>();

/**
 * The dependency map drawn to fit its tile on the Overview (ADR 0046): every block and who calls whom, with each
 * block's health and each call's state, scaled down to the tile's width. It is a picture, not a control: the tile
 * around it opens the map expanded, where a block can be selected, its blast radius read, and the map edited.
 *
 * @returns The map, or what is happening while it is read.
 */
export function TopologyPreview() {
  const { data, error } = useTopology();
  const layout = useMemo(() => (data ? layoutMap(data, "system") : null), [data]);
  const svg = useRef<SVGSVGElement>(null);
  const markers = markerIds(useId());

  if (!data || !layout) {
    return error ? (
      <p className="topo-message" role="alert">
        The map could not be read: {error}
      </p>
    ) : (
      <p className="topo-message">Reading the map…</p>
    );
  }

  if (data.nodes.length === 0) {
    return (
      <p className="topo-message">
        No blocks in this range. Services show once they send traces, hosts once they send metrics.
      </p>
    );
  }

  return (
    // Inert, so the keyboard and screen readers go to the tile's title, which opens the map expanded.
    <div className="topo-preview" inert>
      <MapDrawing
        svgRef={svg}
        map={data}
        layout={layout}
        zoom={1}
        markers={markers}
        selected={null}
        found={none}
        blast={none}
        causes={none}
        onSelect={() => undefined}
        edit={null}
      />
    </div>
  );
}
