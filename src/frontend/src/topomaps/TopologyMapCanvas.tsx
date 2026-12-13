import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";

import type {
  TopologyMapBlock,
  TopologyMapBlockState,
  TopologyMapDocument,
  TopologyMapLineState,
  TopologyMapSuggestion,
  TopologyZone,
} from "../api/types";
import { TopologyIcon } from "../topology/TopologyParts";
import { formatRate } from "../topology/topologyFormat";
import type { Zoom } from "../ui/useZoom";
import { ZoomCanvas } from "../ui/ZoomCanvas";
import type { SeenLine } from "./topologyMapDetect";
import { blockRect, curveBetween, extentOf, zoneAndInner, zoneMin, type Rect } from "./topologyMapModel";
import { blockLimits, itemsIn, noneSelected, snapMove, type Guide, type Picked } from "./topologyMapTools";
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

/** A side or corner of a selected block or zone that resizes it. */
export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Every handle, in the order they are drawn. */
const handles: readonly Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** Props for {@link TopologyMapCanvas}. */
export interface TopologyMapCanvasProps {
  /** The map to draw: the saved one, the draft in edit mode, or a preview of Group or Arrange. */
  map: TopologyMapDocument;
  /** How each block stands, by its ID. */
  blocks: ReadonlyMap<string, TopologyMapBlockState>;
  /** What was seen on each line, by its ID. */
  lines: ReadonlyMap<string, TopologyMapLineState>;
  /** What is selected: one item outside edit mode, any number in it. */
  picked: Picked;
  /** Whether the map is being edited: items then move, resize, and are selected by a box. */
  editing: boolean;
  /** Whether a line is being drawn: a press then picks a block instead of moving it. */
  drawing: boolean;
  /** The block a line being drawn starts from, or null. */
  drawingFrom: string | null;
  /** The dependencies seen between blocks on the map that it does not draw, drawn dashed in edit mode. */
  seen?: readonly SeenLine[];
  /** The zoom, held by the page so its buttons sit in the canvas's foot. */
  zoom: Zoom;
  /** Selects an item, or clears the selection with null; adding adds or takes it out of a selection (Shift, Ctrl). */
  onSelect: (selection: MapSelection | null, adding: boolean) => void;
  /** Selects what a box dragged on empty space caught, adding to the selection with Shift or Ctrl. */
  onSelectBox: (picked: Picked, adding: boolean) => void;
  /** Moves a selection by a distance, in map units, once a drag is let go. */
  onMove: (picked: Picked, dx: number, dy: number) => void;
  /** Gives a block or a zone a new box, once a handle is let go. */
  onResize: (kind: "block" | "zone", id: string, rect: Rect) => void;
  /** Opens the menu of an item, or of the map with null, at a point on the screen (right-click). */
  onMenu?: (target: MapSelection | null, at: { x: number; y: number }) => void;
  /** Keeps a dependency seen, drawn dashed, as a line. */
  onKeepSeen?: (suggestion: TopologyMapSuggestion) => void;
  /**
   * Whether the map is drawn in an Overview tile (VEY-239): it is then fitted into the height the tile allows, rather
   * than the most the Topology page allows, which is taller than most tiles.
   */
  inTile?: boolean;
}

/** A drag going on: a selection moving, a handle resizing, or a box being drawn. */
type Drag =
  | {
      /** What moves. */
      kind: "move";
      /** The selection moving. */
      picked: Picked;
      /** The pointer's ID. */
      pointer: number;
      /** Where the pointer went down, in screen pixels. */
      start: { x: number; y: number };
      /** How far it moved, in map units, snapped. */
      by: { x: number; y: number };
      /** Where it lines up with other blocks. */
      guides: Guide[];
      /** Whether it moved far enough to be a drag, not a click. */
      moved: boolean;
    }
  | {
      /** A handle resizes. */
      kind: "resize";
      /** A block or a zone. */
      target: "block" | "zone";
      /** Its ID. */
      id: string;
      /** The handle. */
      handle: Handle;
      /** Its box when the drag began. */
      from: Rect;
      /** Its box now. */
      rect: Rect;
      /** The pointer's ID. */
      pointer: number;
      /** Where the pointer went down, in screen pixels. */
      start: { x: number; y: number };
      /** Whether it moved far enough to be a drag. */
      moved: boolean;
    }
  | {
      /** A box selects. */
      kind: "box";
      /** Where it began, in map units. */
      origin: { x: number; y: number };
      /** Where the pointer is, in map units. */
      now: { x: number; y: number };
      /** The pointer's ID. */
      pointer: number;
      /** Whether it adds to the selection. */
      adding: boolean;
      /** Whether it moved far enough to be a box. */
      moved: boolean;
    };

/** Whether a press or a click is on empty space: the plane itself, or a zone's body but not its name. */
function isEmptySpace(target: EventTarget, plane: EventTarget): boolean {
  return target === plane || (target instanceof HTMLElement && target.classList.contains("tm-zone"));
}

/** The room around the drawing, in map units. */
export const canvasPad = 16;
const pad = canvasPad;

/** How far the pointer moves, in pixels, before a press becomes a drag. */
const dragThreshold = 4;

/** Whether a selection holds an item. */
function has(picked: Picked, kind: "block" | "zone" | "line", id: string): boolean {
  return (kind === "block" ? picked.blocks : kind === "zone" ? picked.zones : picked.lines).includes(id);
}

/**
 * A box resized from a handle by a distance: the handle's edges move, the others stay, never below the smallest size;
 * with the shape kept, a corner grows both sides by the same share.
 *
 * @param from - The box when the drag began.
 * @param handle - The handle dragged.
 * @param dx - How far right, in map units.
 * @param dy - How far down, in map units.
 * @param least - The smallest width and height.
 * @param most - The largest width and height.
 * @param keepShape - Whether to keep the box's proportions (Shift).
 * @returns The new box.
 */
export function resizedBy(
  from: Rect,
  handle: Handle,
  dx: number,
  dy: number,
  least: { width: number; height: number },
  most: { width: number; height: number },
  keepShape = false,
): Rect {
  const west = handle.includes("w");
  const east = handle.includes("e");
  const north = handle.includes("n");
  const south = handle.includes("s");
  let width = west ? from.width - dx : east ? from.width + dx : from.width;
  let height = north ? from.height - dy : south ? from.height + dy : from.height;

  if (keepShape && (west || east) && (north || south)) {
    const share = Math.max(width / from.width, height / from.height);
    width = from.width * share;
    height = from.height * share;
  }

  // Within the limits, and never past the map's top or left edge; the edge opposite the handle stays put.
  width = Math.min(most.width, Math.max(least.width, width));
  height = Math.min(most.height, Math.max(least.height, height));

  if (west) {
    width = Math.min(width, from.x + from.width);
  }

  if (north) {
    height = Math.min(height, from.y + from.height);
  }

  return {
    x: west ? from.x + from.width - width : from.x,
    y: north ? from.y + from.height - height : from.y,
    width,
    height,
  };
}

/**
 * A topology map drawn as people keep it (ADR 0078): zones as named boxes, blocks as cards with their health and
 * figures, and lines as curves with a pill of what was seen on them. It is fitted to its box and never drawn above
 * 100% (ADR 0048). In edit mode (ADR 0080) a press selects, Shift or Ctrl adds, a box dragged on empty space selects
 * what it catches, what is selected moves together and snaps to the grid and to other blocks with guides (Alt turns
 * it off), a single block or zone has eight handles (Shift keeps its shape), and dependencies seen but not drawn are
 * dashed lines that a click keeps. Cards and pills are buttons, so the keyboard reaches every one.
 *
 * @param props - The map, how it stands, the selection, and what editing changes.
 * @returns The canvas.
 */
export function TopologyMapCanvas({
  map,
  blocks,
  lines,
  picked,
  editing,
  drawing,
  drawingFrom,
  seen = [],
  zoom,
  onSelect,
  onSelectBox,
  onMove,
  onResize,
  onMenu,
  onKeepSeen,
  inTile = false,
}: TopologyMapCanvasProps) {
  const [drag, setDrag] = useState<Drag | null>(null);
  // A drag that moved is not a click on what it started on.
  const dragged = useRef(false);
  const plane = useRef<HTMLDivElement | null>(null);
  const scaleNow = useRef(1);
  const extent = extentOf(map);
  // Room around the drawing, so the zone names that sit on their boxes' top edges are never cut off.
  const size = { width: extent.width + pad * 2, height: extent.height + pad * 2 };
  const byId = new Map(map.blocks.map((block) => [block.id, block]));
  const zoneNames = new Map(map.zones.map((zone) => [zone.id, zone.name]));

  // What a move drag carries: the zones it moves with every zone inside them, and the blocks, each once.
  const carried = (() => {
    if (drag?.kind !== "move" || !drag.moved) {
      return { zones: new Set<string>(), blocks: new Set<string>() };
    }

    const zones = new Set<string>();

    for (const id of drag.picked.zones) {
      for (const inner of zoneAndInner(map, id)) {
        zones.add(inner);
      }
    }

    const moving = new Set(drag.picked.blocks);

    for (const block of map.blocks) {
      if (block.zone && zones.has(block.zone)) {
        moving.add(block.id);
      }
    }

    return { zones, blocks: moving };
  })();

  // Where an item is drawn now: moved by a move drag, or with the box a handle gives it.
  const liveBlock = (block: TopologyMapBlock): Rect => {
    const rect = blockRect(block);

    if (drag?.kind === "move" && carried.blocks.has(block.id)) {
      return { ...rect, x: rect.x + drag.by.x, y: rect.y + drag.by.y };
    }

    if (drag?.kind === "resize" && drag.moved && drag.target === "block" && drag.id === block.id) {
      return drag.rect;
    }

    return rect;
  };

  const liveZone = (zone: TopologyZone): Rect => {
    const rect = { x: zone.x, y: zone.y, width: zone.width, height: zone.height };

    if (drag?.kind === "move" && carried.zones.has(zone.id)) {
      return { ...rect, x: rect.x + drag.by.x, y: rect.y + drag.by.y };
    }

    if (drag?.kind === "resize" && drag.moved && drag.target === "zone" && drag.id === zone.id) {
      return drag.rect;
    }

    return rect;
  };

  /** Where a pointer is on the map, in map units. */
  const pointOf = (event: { clientX: number; clientY: number }) => {
    const box = plane.current?.getBoundingClientRect();
    const scale = scaleNow.current || 1;

    return box ? { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale } : { x: 0, y: 0 };
  };

  const adding = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
    event.shiftKey || event.ctrlKey || event.metaKey;

  // A press on an item in edit mode: selects it unless it is selected already, and starts moving what is selected.
  const pressItem = (kind: "block" | "zone", id: string) => (event: ReactPointerEvent<HTMLElement>) => {
    // A new press starts afresh: a drag let go elsewhere must not swallow this click.
    dragged.current = false;

    if (!editing || drawing || event.button !== 0) {
      return;
    }

    event.stopPropagation();

    if (adding(event)) {
      return;
    }

    const inSelection = has(picked, kind, id);

    if (!inSelection) {
      onSelect({ kind, id }, false);
    }

    setDrag({
      kind: "move",
      picked: inSelection ? picked : { ...noneSelected, [kind === "block" ? "blocks" : "zones"]: [id] },
      pointer: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      by: { x: 0, y: 0 },
      guides: [],
      moved: false,
    });
  };

  const pressHandle =
    (target: "block" | "zone", id: string, handle: Handle, from: Rect) => (event: ReactPointerEvent<HTMLElement>) => {
      dragged.current = false;

      if (event.button !== 0) {
        return;
      }

      event.stopPropagation();
      setDrag({
        kind: "resize",
        target,
        id,
        handle,
        from,
        rect: from,
        pointer: event.pointerId,
        start: { x: event.clientX, y: event.clientY },
        moved: false,
      });
    };

  const pressPlane = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragged.current = false;

    // Empty space is the plane or a zone's body: a box may start inside a zone, as zones cover most of a grouped map.
    if (!editing || drawing || event.button !== 0 || !isEmptySpace(event.target, event.currentTarget)) {
      return;
    }

    const at = pointOf(event);
    setDrag({ kind: "box", origin: at, now: at, pointer: event.pointerId, adding: adding(event), moved: false });
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || drag.pointer !== event.pointerId) {
      return;
    }

    if (drag.kind === "box") {
      const now = pointOf(event);
      const moved =
        drag.moved || Math.hypot(now.x - drag.origin.x, now.y - drag.origin.y) * scaleNow.current > dragThreshold;

      if (moved && !drag.moved) {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }

      setDrag({ ...drag, now, moved });

      return;
    }

    const dx = event.clientX - drag.start.x;
    const dy = event.clientY - drag.start.y;
    const moved = drag.moved || Math.hypot(dx, dy) > dragThreshold;

    if (moved && !drag.moved) {
      (event.target as Element).setPointerCapture?.(event.pointerId);
    }

    const scale = zoom.zoom || 1;

    if (drag.kind === "move") {
      const snapped = snapMove(map, drag.picked, dx / scale, dy / scale, !event.altKey);
      setDrag({ ...drag, moved, by: { x: snapped.dx, y: snapped.dy }, guides: snapped.guides });

      return;
    }

    const least = drag.target === "block" ? { width: blockLimits.minWidth, height: blockLimits.minHeight } : zoneMin;
    const most =
      drag.target === "block"
        ? { width: blockLimits.maxWidth, height: blockLimits.maxHeight }
        : { width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY };
    const rect = resizedBy(drag.from, drag.handle, dx / scale, dy / scale, least, most, event.shiftKey);
    setDrag({ ...drag, moved, rect });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || drag.pointer !== event.pointerId) {
      return;
    }

    if (drag.kind === "box") {
      if (drag.moved) {
        dragged.current = true;
        const box = {
          x: Math.min(drag.origin.x, drag.now.x),
          y: Math.min(drag.origin.y, drag.now.y),
          width: Math.abs(drag.now.x - drag.origin.x),
          height: Math.abs(drag.now.y - drag.origin.y),
        };
        onSelectBox(itemsIn(map, box), drag.adding);
      }
    } else if (drag.moved) {
      dragged.current = true;

      if (drag.kind === "move") {
        onMove(drag.picked, drag.by.x, drag.by.y);
      } else {
        onResize(drag.target, drag.id, drag.rect);
      }
    }

    setDrag(null);
  };

  const click = (next: MapSelection) => (event: ReactMouseEvent<HTMLElement>) => {
    if (dragged.current) {
      dragged.current = false;

      return;
    }

    onSelect(next, editing && adding(event));
  };

  const menu = (target: MapSelection | null) => (event: ReactMouseEvent<HTMLElement>) => {
    if (!editing || !onMenu) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    onMenu(target, { x: event.clientX, y: event.clientY });
  };

  // One block or zone selected alone in edit mode carries the handles.
  const single =
    editing && !drawing && picked.lines.length === 0 && picked.blocks.length + picked.zones.length === 1
      ? picked.blocks.length === 1
        ? ({ kind: "block", id: picked.blocks[0] } as const)
        : ({ kind: "zone", id: picked.zones[0] } as const)
      : null;

  return (
    <ZoomCanvas label="Topology map" size={size} zoom={zoom} pan={!editing} className={inTile ? undefined : "tm-zoom"}>
      {(scale) => {
        scaleNow.current = scale;
        const handleSize = 10 / Math.max(scale, 0.2);
        const singleRect = (() => {
          if (!single?.id) {
            return null;
          }

          if (single.kind === "block") {
            const block = byId.get(single.id);

            return block ? liveBlock(block) : null;
          }

          const zone = map.zones.find((one) => one.id === single.id);

          return zone ? liveZone(zone) : null;
        })();

        return (
          <div className="tm-stage" style={{ width: size.width * scale, height: size.height * scale }}>
            <div
              ref={plane}
              className={editing ? "tm-plane editing" : "tm-plane"}
              style={{
                left: pad * scale,
                top: pad * scale,
                width: extent.width,
                height: extent.height,
                transform: scale === 1 ? undefined : `scale(${scale})`,
              }}
              onPointerDown={pressPlane}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => setDrag(null)}
              onContextMenu={(event) => {
                if (event.target === event.currentTarget) {
                  menu(null)(event);
                }
              }}
              onClick={(event) => {
                if (isEmptySpace(event.target, event.currentTarget)) {
                  if (dragged.current) {
                    dragged.current = false;
                  } else {
                    onSelect(null, false);
                  }
                }
              }}
            >
              {map.zones.map((zone) => {
                const rect = liveZone(zone);
                const selected = has(picked, "zone", zone.id);

                return (
                  <div
                    key={zone.id}
                    data-zone={zone.id}
                    className={["tm-zone", zone.kind, selected ? "selected" : ""].filter(Boolean).join(" ")}
                    style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
                    onContextMenu={menu({ kind: "zone", id: zone.id })}
                  >
                    {editing ? (
                      <button
                        type="button"
                        className="tm-zone-name"
                        aria-label={`Zone ${zone.name}`}
                        aria-pressed={selected}
                        onPointerDown={pressItem("zone", zone.id)}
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

                  const curve = curveBetween(liveBlock(from), liveBlock(to));
                  const look = lineLook(lines.get(line.id), Boolean(from.link && to.link));
                  const selected = has(picked, "line", line.id);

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
                {editing &&
                  seen.map((one) => {
                    const from = byId.get(one.from);
                    const to = byId.get(one.to);

                    return from && to ? (
                      <path
                        key={one.suggestion.edge}
                        data-seen={one.suggestion.edge}
                        className="tm-line seen-only"
                        d={curveBetween(liveBlock(from), liveBlock(to)).d}
                        markerEnd="url(#tm-arrow)"
                      />
                    ) : null;
                  })}
                {drag?.kind === "move" &&
                  drag.moved &&
                  drag.guides.map((guide) =>
                    guide.axis === "x" ? (
                      <line
                        key={`x${guide.at}`}
                        className="tm-guide"
                        x1={guide.at}
                        x2={guide.at}
                        y1={guide.from}
                        y2={guide.to}
                      />
                    ) : (
                      <line
                        key={`y${guide.at}`}
                        className="tm-guide"
                        x1={guide.from}
                        x2={guide.to}
                        y1={guide.at}
                        y2={guide.at}
                      />
                    ),
                  )}
              </svg>

              {map.lines.map((line) => {
                const from = byId.get(line.from);
                const to = byId.get(line.to);

                if (!from || !to) {
                  return null;
                }

                const { mid } = curveBetween(liveBlock(from), liveBlock(to));
                const state = lines.get(line.id);
                const look = lineLook(state, Boolean(from.link && to.link));
                const text = linePill(look, state);
                const selected = has(picked, "line", line.id);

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

              {editing &&
                onKeepSeen &&
                seen.map((one) => {
                  const from = byId.get(one.from);
                  const to = byId.get(one.to);

                  if (!from || !to) {
                    return null;
                  }

                  const { mid } = curveBetween(liveBlock(from), liveBlock(to));

                  return (
                    <button
                      key={one.suggestion.edge}
                      type="button"
                      className="tm-pill seen-only"
                      style={{ left: mid.x, top: mid.y }}
                      aria-label={`Keep ${from.name} ${one.suggestion.kind} ${to.name}, seen ${formatRate(one.suggestion.callsPerSecond)}`}
                      title="Seen in telemetry, not drawn: click to keep it"
                      onClick={() => onKeepSeen(one.suggestion)}
                    >
                      + {one.suggestion.kind} · {formatRate(one.suggestion.callsPerSecond)}
                    </button>
                  );
                })}

              {map.blocks.map((block) => {
                const state = blocks.get(block.id);
                const look = lookOf(block, state);
                const rect = liveBlock(block);
                const selected = has(picked, "block", block.id);
                const hidden = look === "hidden";
                const name = hidden ? "A block you cannot see" : block.name;
                const figures = hidden ? null : figuresLine(state);
                const note = stateNote(look, state);
                const kind = state?.label ?? blockKindWords[block.kind];
                const linkWord = block.link ? "linked" : "drawn only";
                const zone = block.zone ? zoneNames.get(block.zone) : null;
                const moving = drag?.kind === "move" && drag.moved && carried.blocks.has(block.id);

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
                      moving ? "dragging" : "",
                      block.pinned ? "pinned" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
                    aria-label={`${name}, ${kind}, ${lookWords[look]}${zone ? `, in ${zone}` : ""}`}
                    aria-pressed={selected}
                    onPointerDown={pressItem("block", block.id)}
                    onClick={click({ kind: "block", id: block.id })}
                    onContextMenu={menu({ kind: "block", id: block.id })}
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
                    {block.pinned && editing && (
                      <span className="tm-card-pin" title="Pinned: Arrange and Group leave it where it is">
                        Pinned
                      </span>
                    )}
                    {(state?.alerts ?? 0) > 0 && (
                      <span className={`tm-card-badge ${look}`} aria-hidden="true">
                        {state?.alerts}
                      </span>
                    )}
                  </button>
                );
              })}

              {single?.id && singleRect && (
                <div
                  className="tm-handles"
                  style={{ left: singleRect.x, top: singleRect.y, width: singleRect.width, height: singleRect.height }}
                  aria-hidden="true"
                >
                  {handles.map((handle) => (
                    <span
                      key={handle}
                      data-handle={handle}
                      className={`tm-handle ${handle}`}
                      style={{ width: handleSize, height: handleSize, margin: -handleSize / 2 }}
                      onPointerDown={pressHandle(
                        single.kind,
                        single.id as string,
                        handle,
                        single.kind === "block"
                          ? blockRect(byId.get(single.id as string) as TopologyMapBlock)
                          : (() => {
                              const zone = map.zones.find((one) => one.id === single.id) as TopologyZone;

                              return { x: zone.x, y: zone.y, width: zone.width, height: zone.height };
                            })(),
                      )}
                    />
                  ))}
                </div>
              )}

              {drag?.kind === "box" && drag.moved && (
                <div
                  className="tm-box"
                  style={{
                    left: Math.min(drag.origin.x, drag.now.x),
                    top: Math.min(drag.origin.y, drag.now.y),
                    width: Math.abs(drag.now.x - drag.origin.x),
                    height: Math.abs(drag.now.y - drag.origin.y),
                  }}
                />
              )}
            </div>
          </div>
        );
      }}
    </ZoomCanvas>
  );
}
