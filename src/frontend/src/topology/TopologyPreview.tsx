import { useId, useMemo, useRef } from "react";

import type { Zoom } from "../ui/useZoom";
import { ZoomCanvas } from "../ui/ZoomCanvas";
import { MapDrawing } from "./TopologyMap";
import { markerIds } from "./TopologyParts";
import { layoutMap } from "./topologyLayout";
import { useTopology } from "./useTopology";
import "./topology.css";

/** Props for {@link TopologyPreview}. */
export interface TopologyPreviewProps {
  /** The map's zoom, from `useZoom`, when its buttons are elsewhere; without it the canvas keeps its own. */
  zoom?: Zoom;
}

/** Nothing selected, found, or marked: the preview draws the map as it stands. */
const none = new Set<string>();

/**
 * The dependency map drawn to fit its tile on the Overview (ADR 0046): every block and who calls whom, with each
 * block's health and each call's state. It opens fitted to the tile and never larger than its own size, so a small
 * environment is not blown up, and it can be zoomed and moved (VEY-138). Its blocks are a picture, not controls: the
 * tile's title opens the map expanded, where a block can be selected, its blast radius read, and the map edited.
 *
 * @param props - The zoom, when the tile shows its buttons in its header.
 * @returns The map, or what is happening while it is read.
 */
export function TopologyPreview({ zoom: control }: TopologyPreviewProps) {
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
      <p className="topo-message" data-panel-empty>
        No blocks in this range. Services show once they send traces, hosts once they send metrics.
      </p>
    );
  }

  return (
    <ZoomCanvas
      label="Dependency map"
      size={{ width: layout.width, height: layout.height }}
      zoom={control}
      className="topo-preview"
    >
      {(zoom) => (
        // Inert, so the keyboard and screen readers go to the tile's title, which opens the map expanded; a drag on
        // the blocks still moves the map.
        <div className="topo-preview-drawing" inert>
          <MapDrawing
            svgRef={svg}
            map={data}
            layout={layout}
            zoom={zoom}
            markers={markers}
            selected={null}
            found={none}
            blast={none}
            causes={none}
            onSelect={() => undefined}
            edit={null}
          />
        </div>
      )}
    </ZoomCanvas>
  );
}
