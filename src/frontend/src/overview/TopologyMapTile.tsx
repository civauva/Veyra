import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { api } from "../api/client";
import type { TopologyMapSummary } from "../api/types";
import { carryTime } from "../time/carryTime";
import { TopologyMapCanvas, type MapSelection } from "../topomaps/TopologyMapCanvas";
import { noneSelected } from "../topomaps/topologyMapTools";
import { useTopologyMapView } from "../topomaps/useTopologyMapView";
import { BusyBox } from "../ui/BusyBox";
import { useZoom } from "../ui/useZoom";
import { ZoomTools } from "../ui/ZoomCanvas";
import { OverviewPanel } from "./OverviewPanel";

/** Where the tile keeps the map a person chose, in this browser. */
const chosenKey = "veyra.overview.topologyMap";

/** Nothing moves on the tile: it is a picture of the map, and its marks open the map's page. */
const still = () => undefined;

/**
 * The Topology tile (ADR 0078): a topology map people keep, fitted to the tile with its linked blocks' health, and a
 * picker for which map, remembered in this browser. A block or a line opens the map's page with it selected, in the
 * same range. Unlike the dependency map's tile it shows in Simple too: it is the designed picture of the systems, not
 * Veyra's plumbing.
 *
 * @returns The tile.
 */
export function TopologyMapTile() {
  const [maps, setMaps] = useState<TopologyMapSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [chosen, setChosen] = useState(() => localStorage.getItem(chosenKey) ?? "");

  useEffect(() => {
    const abort = new AbortController();

    api
      .topologyMaps(abort.signal)
      .then(setMaps)
      .catch((cause: unknown) => {
        if (!abort.signal.aborted) {
          setFailed(cause instanceof Error ? cause.message : "The topology maps could not be read.");
        }
      });

    return () => abort.abort();
  }, []);

  // The chosen map while it exists, or the first one.
  const id = maps?.some((one) => one.id === chosen) ? chosen : (maps?.[0]?.id ?? null);
  const choose = (next: string) => {
    localStorage.setItem(chosenKey, next);
    setChosen(next);
  };

  return (
    <OverviewPanel
      title="Topology"
      to={id ? `/topology/${encodeURIComponent(id)}` : "/topology"}
      help="A topology map your team keeps: its zones, the blocks telemetry cannot see, and the blocks Veyra sees, linked so they show their health. Choose which map beside the title; a block or a line opens the map with it selected. Maps grow from the dependency map, and never change by themselves."
      meta={
        maps && maps.length > 1 && id ? (
          <select
            className="ov-tm-pick"
            aria-label="Which topology map"
            value={id}
            onChange={(event) => choose(event.target.value)}
          >
            {maps.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
              </option>
            ))}
          </select>
        ) : undefined
      }
      flush
    >
      {failed ? (
        <p className="ov-tm-note">{failed}</p>
      ) : maps === null ? (
        <BusyBox variant="inline" message="Reading the topology maps…" />
      ) : id === null ? (
        <p className="ov-tm-note">
          No topology map yet. Draw one on <Link to="/topology">Topology</Link>, or add blocks from the{" "}
          <Link to="/dependencies">dependency map</Link>.
        </p>
      ) : (
        <MapDrawing key={id} id={id} />
      )}
    </OverviewPanel>
  );
}

/** One topology map drawn on the tile, with its zoom under it. */
function MapDrawing({ id }: { id: string }) {
  const { data, error } = useTopologyMapView(id);
  const zoom = useZoom();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const states = useMemo(
    () => ({
      blocks: new Map((data?.blocks ?? []).map((one) => [one.id, one])),
      lines: new Map((data?.lines ?? []).map((one) => [one.id, one])),
    }),
    [data],
  );

  if (!data) {
    return error ? (
      <p className="ov-tm-note">{error}</p>
    ) : (
      <BusyBox variant="inline" message="Reading the topology map…" />
    );
  }

  const open = (selection: MapSelection | null) => {
    const page = `/topology/${encodeURIComponent(id)}`;
    const picked = selection ? `${page}?${selection.kind}=${encodeURIComponent(selection.id)}` : page;

    void navigate(carryTime(picked, params));
  };

  return (
    <div className="ov-tm">
      <TopologyMapCanvas
        map={data.map}
        blocks={states.blocks}
        lines={states.lines}
        picked={noneSelected}
        editing={false}
        drawing={false}
        drawingFrom={null}
        zoom={zoom}
        onSelect={open}
        onSelectBox={still}
        onMove={still}
        onResize={still}
        inTile
      />
      <div className="ov-tm-foot">
        <ZoomTools zoom={zoom} />
      </div>
    </div>
  );
}
