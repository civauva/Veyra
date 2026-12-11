import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import type { TopologyMapBlockState, TopologyMapDocument, TopologyMapLineState } from "../api/types";
import { TopologyIcon } from "../topology/TopologyParts";
import type { Zoom } from "../ui/useZoom";
import { ZoomCanvas } from "../ui/ZoomCanvas";
import { blockHeight, blockRect, blockWidth, curveBetween, extentOf } from "./topologyMapModel";
import {
  blockKindWords,
  figuresLine,
  iconOfKind,
  lineLook,
  linePill,
  lookOf,
  lookWords,
  stateNote,
  zoneKindWords,
} from "./topologyMapWords";

/** What is selected on the map: a block, a line, or in edit mode a zone. */
export interface MapSelection {
  /** What kind of item. */
  kind: "block" | "line" | "zone";
  /** Its ID on the map. */
  id: string;
}

/** Props for {@link TopologyMapCanvas}. */
export interface TopologyMapCanvasProps {
  /** The map to draw: the saved one, or the draft in edit mode. */
  map: TopologyMapDocument;
  /** How each block stands, by its ID. */
  blocks: ReadonlyMap<string, TopologyMapBlockState>;
  /** What was seen on each line, by its ID. */
  lines: ReadonlyMap<string, TopologyMapLineState>;
  /** What is selected, or null. */
  selection: MapSelection | null;
  /** Whether the map is being edited: blocks and zones then move. */
  editing: boolean;
  /** The block a line being drawn starts from, or null. */
  drawingFrom: string | null;
  /** The zoom, held by the page so its buttons sit in the canvas's foot. */
  zoom: Zoom;
  /** Selects an item, or clears the selection with null. */
  onSelect: (selection: MapSelection | null) => void;
  /** Moves a block by a distance, in map units, once a drag is let go. */
  onMoveBlock: (id: string, dx: number, dy: number) => void;
  /** Moves a zone with what it holds, once a drag is let go. */
  onMoveZone: (id: string, dx: number, dy: number) => void;
  /** Resizes a zone to a size, once its corner is let go. */
  onResizeZone: (id: string, width: number, height: number) => void;
}

/** A drag going on: what moves, where the pointer went down, and how far it has gone in map units. */
interface Drag {
  /** Whether a block or a zone moves, or a zone's corner. */
  what: "block" | "zone" | "resize";
  /** Its ID. */
  id: string;
  /** The pointer's ID. */
  pointer: number;
  /** Where the pointer went down, in screen pixels. */
  start: { x: number; y: number };
  /** How far it has moved, in map units. */
  by: { x: number; y: number };
  /** Whether it moved far enough to be a drag, not a click. */
  moved: boolean;
}

/** The room around the drawing, in map units. */
const pad = 16;

/** How far the pointer moves, in pixels, before a press becomes a drag. */
const dragThreshold = 4;

/**
 * A topology map drawn as people keep it (ADR 0078): zones as named boxes, blocks as cards with their health and
 * figures, and lines as curves with a pill of what was seen on them. It is fitted to its box and never drawn above
 * 100% (ADR 0048); in edit mode blocks and zones are dragged, and a zone's corner resizes it. Cards and pills are
 * buttons, so the keyboard reaches every one and Enter selects it.
 *
 * @param props - The map, how it stands, the selection, and what editing changes.
 * @returns The canvas.
 */
export function TopologyMapCanvas({
  map,
  blocks,
  lines,
  selection,
  editing,
  drawingFrom,
  zoom,
  onSelect,
  onMoveBlock,
  onMoveZone,
  onResizeZone,
}: TopologyMapCanvasProps) {
  const [drag, setDrag] = useState<Drag | null>(null);
  // A drag that moved is not a click on what it started on.
  const dragged = useRef(false);
  const extent = extentOf(map);
  // Room around the drawing, so the zone names that sit on their boxes' top edges are never cut off.
  const size = { width: extent.width + pad * 2, height: extent.height + pad * 2 };
  const byId = new Map(map.blocks.map((block) => [block.id, block]));
  const zoneNames = new Map(map.zones.map((zone) => [zone.id, zone.name]));

  // Where an item is drawn now: moved by the drag going on, if it is the one dragged or inside the zone dragged.
  const offsetOf = (kind: "block" | "zone", id: string, zone: string | null) => {
    if (!drag?.moved || drag.what === "resize") {
      return { x: 0, y: 0 };
    }

    if (drag.what === kind && drag.id === id) {
      return drag.by;
    }

    if (drag.what === "zone" && (zone === drag.id || insideOf(map, zone, drag.id))) {
      return drag.by;
    }

    return { x: 0, y: 0 };
  };

  const press = (what: Drag["what"], id: string) => (event: ReactPointerEvent<HTMLElement>) => {
    if (!editing || event.button !== 0) {
      return;
    }

    event.stopPropagation();
    setDrag({
      what,
      id,
      pointer: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      by: { x: 0, y: 0 },
      moved: false,
    });
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || drag.pointer !== event.pointerId) {
      return;
    }

    const dx = event.clientX - drag.start.x;
    const dy = event.clientY - drag.start.y;
    const moved = drag.moved || Math.hypot(dx, dy) > dragThreshold;

    if (moved && !drag.moved) {
      (event.target as Element).setPointerCapture?.(event.pointerId);
    }

    setDrag({ ...drag, moved, by: { x: dx / zoom.zoom, y: dy / zoom.zoom } });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || drag.pointer !== event.pointerId) {
      return;
    }

    if (drag.moved) {
      dragged.current = true;

      if (drag.what === "block") {
        onMoveBlock(drag.id, drag.by.x, drag.by.y);
      } else if (drag.what === "zone") {
        onMoveZone(drag.id, drag.by.x, drag.by.y);
      } else {
        const zone = map.zones.find((one) => one.id === drag.id);

        if (zone) {
          onResizeZone(zone.id, zone.width + drag.by.x, zone.height + drag.by.y);
        }
      }
    }

    setDrag(null);
  };

  const click = (next: MapSelection) => () => {
    if (dragged.current) {
      dragged.current = false;

      return;
    }

    onSelect(next);
  };

  return (
    <ZoomCanvas label="Topology map" size={size} zoom={zoom} pan={!editing} className="tm-zoom">
      {(scale) => (
        <div className="tm-stage" style={{ width: size.width * scale, height: size.height * scale }}>
          <div
            className={editing ? "tm-plane editing" : "tm-plane"}
            style={{
              left: pad * scale,
              top: pad * scale,
              width: extent.width,
              height: extent.height,
              transform: scale === 1 ? undefined : `scale(${scale})`,
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => setDrag(null)}
            onClick={(event) => {
              if (event.target === event.currentTarget && !dragged.current) {
                onSelect(null);
              }
            }}
          >
            {map.zones.map((zone) => {
              const offset = offsetOf("zone", zone.id, zone.parent);
              const resizing = drag?.moved && drag.what === "resize" && drag.id === zone.id ? drag.by : { x: 0, y: 0 };
              const selected = selection?.kind === "zone" && selection.id === zone.id;

              return (
                <div
                  key={zone.id}
                  data-zone={zone.id}
                  className={["tm-zone", zone.kind, selected ? "selected" : ""].filter(Boolean).join(" ")}
                  style={{
                    left: zone.x + offset.x,
                    top: zone.y + offset.y,
                    width: Math.max(140, zone.width + resizing.x),
                    height: Math.max(90, zone.height + resizing.y),
                  }}
                >
                  {editing ? (
                    <button
                      type="button"
                      className="tm-zone-name"
                      aria-label={`Zone ${zone.name}`}
                      aria-pressed={selected}
                      onPointerDown={press("zone", zone.id)}
                      onClick={click({ kind: "zone", id: zone.id })}
                    >
                      <b>{zone.name}</b>
                      {zone.kind !== "plain" && <span>{zoneKindWords[zone.kind]}</span>}
                    </button>
                  ) : (
                    <span className="tm-zone-name">
                      <b>{zone.name}</b>
                      {zone.kind !== "plain" && <span>{zoneKindWords[zone.kind]}</span>}
                    </span>
                  )}
                  {editing && (
                    <span
                      className="tm-zone-corner"
                      aria-hidden="true"
                      title="Drag to resize"
                      onPointerDown={press("resize", zone.id)}
                    />
                  )}
                </div>
              );
            })}

            <svg className="tm-lines" width={extent.width} height={extent.height} aria-hidden="true">
              <defs>
                <marker
                  id="tm-arrow"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M0 0L8 4L0 8z" />
                </marker>
              </defs>
              {map.lines.map((line) => {
                const from = byId.get(line.from);
                const to = byId.get(line.to);

                if (!from || !to) {
                  return null;
                }

                const shift = (block: typeof from) => {
                  const offset = offsetOf("block", block.id, block.zone);

                  return { ...blockRect(block), x: block.x + offset.x, y: block.y + offset.y };
                };
                const curve = curveBetween(shift(from), shift(to));
                const look = lineLook(lines.get(line.id), Boolean(from.link && to.link));
                const selected = selection?.kind === "line" && selection.id === line.id;

                return (
                  <path
                    key={line.id}
                    data-line={line.id}
                    className={["tm-line", look, selected ? "selected" : ""].filter(Boolean).join(" ")}
                    d={curve.d}
                    markerEnd="url(#tm-arrow)"
                  />
                );
              })}
            </svg>

            {map.lines.map((line) => {
              const from = byId.get(line.from);
              const to = byId.get(line.to);

              if (!from || !to) {
                return null;
              }

              const at = (block: typeof from) => {
                const offset = offsetOf("block", block.id, block.zone);

                return { ...blockRect(block), x: block.x + offset.x, y: block.y + offset.y };
              };
              const { mid } = curveBetween(at(from), at(to));
              const state = lines.get(line.id);
              const look = lineLook(state, Boolean(from.link && to.link));
              const text = linePill(look, state);
              const selected = selection?.kind === "line" && selection.id === line.id;

              return (
                <button
                  key={line.id}
                  type="button"
                  data-line-pill={line.id}
                  className={["tm-pill", look, selected ? "selected" : ""].filter(Boolean).join(" ")}
                  style={{ left: mid.x, top: mid.y }}
                  aria-label={`${from.name} ${line.kind} ${to.name}, ${text}`}
                  aria-pressed={selected}
                  onClick={click({ kind: "line", id: line.id })}
                >
                  {text}
                </button>
              );
            })}

            {map.blocks.map((block) => {
              const state = blocks.get(block.id);
              const look = lookOf(block, state);
              const offset = offsetOf("block", block.id, block.zone);
              const selected = selection?.kind === "block" && selection.id === block.id;
              const hidden = look === "hidden";
              const name = hidden ? "A block you cannot see" : block.name;
              const figures = hidden ? null : figuresLine(state);
              const note = stateNote(look, state);
              const kind = state?.label ?? blockKindWords[block.kind];
              const linkWord = block.link ? "linked" : "drawn only";
              const zone = block.zone ? zoneNames.get(block.zone) : null;

              return (
                <button
                  key={block.id}
                  type="button"
                  data-block={block.id}
                  className={[
                    "tm-card",
                    look,
                    selected ? "selected" : "",
                    drawingFrom === block.id ? "drawing" : "",
                    drag?.moved && drag.id === block.id ? "dragging" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={{ left: block.x + offset.x, top: block.y + offset.y, width: blockWidth, height: blockHeight }}
                  aria-label={`${name}, ${kind}, ${lookWords[look]}${zone ? `, in ${zone}` : ""}`}
                  aria-pressed={selected}
                  onPointerDown={press("block", block.id)}
                  onClick={click({ kind: "block", id: block.id })}
                >
                  <span className="tm-card-head">
                    <span className={`tm-card-icon ${block.kind}`}>
                      <TopologyIcon name={iconOfKind(block.kind)} size={13} />
                    </span>
                    <b className="tm-card-name">{name}</b>
                  </span>
                  <span className="tm-card-kind">{hidden ? "linked" : `${kind} · ${linkWord}`}</span>
                  {figures && <span className="tm-card-figures advanced-only">{figures}</span>}
                  {note && <span className="tm-card-note">{note}</span>}
                  {look === "quiet" && <span className="tm-card-tag">Quiet 7 days</span>}
                  {(state?.alerts ?? 0) > 0 && (
                    <span className={`tm-card-badge ${look}`} aria-hidden="true">
                      {state?.alerts}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </ZoomCanvas>
  );
}

/** Whether a zone sits inside another, at any depth. */
function insideOf(map: TopologyMapDocument, zone: string | null, outer: string): boolean {
  let at = zone;
  const seen = new Set<string>();

  while (at && !seen.has(at)) {
    if (at === outer) {
      return true;
    }

    seen.add(at);
    at = map.zones.find((one) => one.id === at)?.parent ?? null;
  }

  return false;
}
