import type { KeyboardEvent, PointerEvent, ReactNode } from "react";

import type { AlertSeverity, TopologyEdge, TopologyNode } from "../api/types";
import { criticalityWord, fitName, levelClass, nodeSentence, textWidth, type FigureTone } from "./topologyFormat";
import { groupIdOf, type Box, type PlacedEdge, type PlacedFrame } from "./topologyLayout";
import { useBlockName } from "../things/ThingName";

/** The small line pictures of the map, on a 16 by 16 grid, as the approved mockups draw them. */
const icons = {
  service: (
    <>
      <polygon points="8,1.5 14,5 14,11 8,14.5 2,11 2,5" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  database: (
    <>
      <ellipse cx="8" cy="3.6" rx="5.5" ry="2" />
      <path d="M2.5 3.6v8.8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V3.6" />
      <path d="M2.5 8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2" />
    </>
  ),
  host: (
    <>
      <rect x="2" y="2" width="12" height="5" rx="1.2" />
      <rect x="2" y="9" width="12" height="5" rx="1.2" />
      <path d="M4.5 4.5h1M4.5 11.5h1" />
    </>
  ),
  browser: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.6" />
      <path d="M1.5 5.8h13M3.6 4.1h.1M5.2 4.1h.1" />
    </>
  ),
  entry: (
    <>
      <path d="M9.5 2.5h3a1.2 1.2 0 0 1 1.2 1.2v8.6a1.2 1.2 0 0 1-1.2 1.2h-3" />
      <path d="M2 8h8M7 5l3 3-3 3" />
    </>
  ),
  globe: (
    <>
      <circle cx="8" cy="8" r="6" />
      <ellipse cx="8" cy="8" rx="2.6" ry="6" />
      <path d="M2 8h12" />
    </>
  ),
  check: <path d="M1.5 8.5h3l2-5 3 9 2-4h3" />,
  agent: (
    <>
      <path d="M8 1.5l6.5 6.5L8 14.5 1.5 8z" />
      <circle cx="8" cy="8" r="1.8" />
    </>
  ),
  container: (
    <>
      <path d="M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8z" />
      <path d="M2.5 4.8L8 7.8l5.5-3M8 7.8v6.4" />
    </>
  ),
  layers: (
    <>
      <path d="M8 2l6 3-6 3-6-3z" />
      <path d="M2 8l6 3 6-3M2 11l6 3 6-3" />
    </>
  ),
  traces: (
    <>
      <rect x="2" y="2.6" width="8" height="2.6" rx="1" />
      <rect x="5" y="6.7" width="7.5" height="2.6" rx="1" />
      <rect x="7" y="10.8" width="7" height="2.6" rx="1" />
    </>
  ),
  incident: (
    <>
      <path d="M8 2l6.5 11.5h-13z" />
      <path d="M8 6.5v3.2M8 11.6v.2" />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </>
  ),
  queue: (
    <>
      <rect x="2" y="2.8" width="12" height="2.6" rx="1" />
      <rect x="2" y="6.7" width="12" height="2.6" rx="1" />
      <rect x="2" y="10.6" width="12" height="2.6" rx="1" />
    </>
  ),
  cursor: <path d="M3 2l10 5.2-4.4 1.3L6.8 13z" />,
  connect: (
    <>
      <circle cx="3.5" cy="12.5" r="2" />
      <circle cx="12.5" cy="3.5" r="2" />
      <path d="M5 11l6-6" />
    </>
  ),
  group: (
    <>
      <rect x="1.5" y="1.5" width="13" height="13" rx="2.2" strokeDasharray="2.4 2" />
      <rect x="4.2" y="4.2" width="3.6" height="3.6" rx=".8" />
      <rect x="8.4" y="8.4" width="3.6" height="3.6" rx=".8" />
    </>
  ),
  pin: (
    <>
      <path d="M6 2h4l-.6 4.2 2.6 2.6H4l2.6-2.6z" />
      <path d="M8 8.8V14" />
    </>
  ),
  hide: (
    <>
      <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
      <path d="M2.5 13.5l11-11" />
    </>
  ),
  undo: (
    <>
      <path d="M5.5 3.5L2.5 6.5l3 3" />
      <path d="M2.5 6.5H10a3.5 3.5 0 0 1 0 7H7" />
    </>
  ),
  redo: (
    <>
      <path d="M10.5 3.5l3 3-3 3" />
      <path d="M13.5 6.5H6a3.5 3.5 0 0 0 0 7h3" />
    </>
  ),
  save: (
    <>
      <path d="M3 2h8l3 3v8.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V3a1 1 0 0 1 1-1z" />
      <path d="M5 2v3.5h5V2M5 14v-4h6v4" />
    </>
  ),
  edit: (
    <>
      <path d="M3 13l.9-3.4 7.2-7.2 2.5 2.5-7.2 7.2z" />
      <path d="M9.6 3.9l2.5 2.5" />
    </>
  ),
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  // The map's layouts (ADR 0074): a lock for fixed, a lock with a plus for fixed with new allowed, a pulse for open.
  fixed: (
    <>
      <rect x="3.5" y="7" width="9" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </>
  ),
  fixedNew: (
    <>
      <rect x="2.5" y="7" width="8" height="7" rx="1.5" />
      <path d="M4.5 7V5a2.5 2.5 0 0 1 4.6-1.4M13 9v5M10.5 11.5h5" />
    </>
  ),
  open: <path d="M2 8h3l2-4 2 8 2-4h3" />,
  chevron: <path d="M4 6l4 4 4-4" />,
  tick: <path d="M3 8.5l3 3 7-7" />,
  minus: <path d="M3 8h10" />,
  plus: <path d="M8 3v10M3 8h10" />,
  fit: <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />,
  arrange: <path d="M1.5 2.5h4v3h-4zM10.5 2.5h4v3h-4zM6 11h4v3H6zM3.5 5.5v2.5h9V5.5M8 8v3" />,
} satisfies Record<string, ReactNode>;

/** The name of one of the map's pictures. */
export type TopologyIconName = keyof typeof icons;

/**
 * The picture of a block: from its kind word first, as a browser app or an entry is a service with a word of its
 * own, then from its kind.
 *
 * @param node - The block.
 * @returns The picture's name.
 */
export function iconOf(node: TopologyNode): TopologyIconName {
  const label = node.label.toLowerCase();

  if (label.includes("browser")) {
    return "browser";
  }

  if (label === "entry") {
    return "entry";
  }

  if (label.includes("agent") || node.kind === "agent") {
    return "agent";
  }

  if (label.includes("queue")) {
    return "queue";
  }

  switch (node.kind) {
    case "database":
      return "database";
    case "external":
      return "globe";
    case "host":
      return "host";
    case "container":
      return "container";
    case "check":
      return "check";
    default:
      return "service";
  }
}

/** Props for {@link TopologyIcon}. */
export interface TopologyIconProps {
  /** Which picture. */
  name: TopologyIconName;
  /** Its size in pixels. */
  size?: number;
  /** An extra class, which colours it. */
  className?: string;
}

/**
 * One of the map's line pictures as an inline SVG, for the side panel, the lists, and the controls.
 *
 * @param props - The picture, its size, and its class.
 * @returns The picture, hidden from screen readers.
 */
export function TopologyIcon({ name, size = 14, className }: TopologyIconProps) {
  return (
    <svg
      className={className ? `topo-glyph ${className}` : "topo-glyph"}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  );
}

/** A picture drawn inside the map's own SVG, at a place and a size. */
function Glyph({
  name,
  x,
  y,
  size,
  className,
}: {
  name: TopologyIconName;
  x: number;
  y: number;
  size: number;
  className: string;
}) {
  return (
    <g className={className} transform={`translate(${x} ${y}) scale(${size / 16})`}>
      {icons[name]}
    </g>
  );
}

/** The marker IDs of one map, unique on the page. */
export interface MarkerIds {
  /** An ok call's arrowhead. */
  ok: string;
  /** A degraded call's. */
  degraded: string;
  /** A failing call's. */
  failing: string;
  /** An agent's read. */
  reads: string;
  /** Running on a host. */
  runsOn: string;
  /** A dependency declared by hand. */
  declared: string;
  /** The line drawn while connecting two blocks in edit mode. */
  pending: string;
}

/**
 * The marker IDs for one map, from a React ID made safe for `url(#…)`.
 *
 * @param prefix - A unique prefix, such as from `useId`.
 * @returns The IDs.
 */
export function markerIds(prefix: string): MarkerIds {
  const safe = prefix.replace(/[^a-zA-Z0-9_-]/g, "");

  return {
    ok: `${safe}-ok`,
    degraded: `${safe}-degraded`,
    failing: `${safe}-failing`,
    reads: `${safe}-reads`,
    runsOn: `${safe}-runs-on`,
    declared: `${safe}-declared`,
    pending: `${safe}-pending`,
  };
}

/**
 * The arrowheads of a map's edges, coloured by the stylesheet from the theme's tokens.
 *
 * @param props - The IDs to give them.
 * @returns The SVG definitions.
 */
export function Markers({ ids }: { ids: MarkerIds }) {
  const tones: [string, string][] = [
    [ids.ok, "ok"],
    [ids.degraded, "degraded"],
    [ids.failing, "failing"],
    [ids.reads, "reads"],
    [ids.runsOn, "runs-on"],
    [ids.declared, "declared"],
    [ids.pending, "pending"],
  ];

  return (
    <defs>
      {tones.map(([id, tone]) => (
        <marker
          key={id}
          id={id}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="9"
          markerHeight="9"
          markerUnits="userSpaceOnUse"
          orient="auto"
        >
          <path className={`topo-arrow ${tone}`} d="M0 1L9.5 5L0 9z" />
        </marker>
      ))}
    </defs>
  );
}

/**
 * The tone of an edge, which colours its line, arrowhead, and label. A check watching its service is drawn as an
 * agent's read is: dashed, since both watch rather than carry traffic.
 *
 * @param edge - The edge.
 * @returns `declared`, `ok`, `degraded`, `failing`, `reads`, or `runs-on`.
 */
export function edgeTone(edge: TopologyEdge): string {
  if (edge.source === "declared") {
    return "declared";
  }

  if (edge.kind === "reads" || edge.kind === "watches") {
    return "reads";
  }

  if (edge.kind === "runs-on") {
    return "runs-on";
  }

  return edge.health;
}

/** Props for {@link EdgeLine}. */
export interface EdgeLineProps {
  /** The edge and its path. */
  placed: PlacedEdge;
  /** The map's arrowheads. */
  markers: MarkerIds;
  /** The edge in words, for its tooltip. */
  title: string;
  /** Whether it is drawn faint, as when Find leaves it out of what it found. */
  dim?: boolean;
  /** Whether it is the selected edge. */
  selected?: boolean;
  /**
   * Selects it: a wide band along the line takes the pointer. In edit mode a declared edge is reached by the keyboard
   * too; in view mode the keyboard reaches the line by its pill (VEY-214). Without it the edge is a picture only.
   */
  onSelect?: (id: string) => void;
  /**
   * Whether the keyboard reaches the line itself; by default a declared one does. Off where its pill is the button.
   */
  keyboard?: boolean;
  /** Whether it is the dependency the open dialog would add, drawn as the line being connected. */
  fresh?: boolean;
  /** Whether it is on the way of the first alert, drawn in red (ADR 0052). */
  onPath?: boolean;
}

/**
 * One edge's line with its arrowhead and its sentence under the pointer: red when failing, amber when degraded,
 * dashed for an agent's read, faint and dashed for running on a host, and dashed blue when declared by hand.
 *
 * @param props - The edge, the arrowheads, its sentence, and in edit mode how to select it.
 * @returns The line.
 */
export function EdgeLine({
  placed,
  markers,
  title,
  dim = false,
  selected = false,
  onSelect,
  keyboard: reached,
  fresh = false,
  onPath = false,
}: EdgeLineProps) {
  const tone = fresh ? "pending" : edgeTone(placed.edge);
  const select = onSelect ? () => onSelect(placed.edge.id) : undefined;
  const keyboard = select !== undefined && (reached ?? placed.edge.source === "declared");
  const marker =
    tone === "pending"
      ? markers.pending
      : tone === "declared"
        ? markers.declared
        : tone === "failing"
          ? markers.failing
          : tone === "degraded"
            ? markers.degraded
            : tone === "reads"
              ? markers.reads
              : tone === "runs-on"
                ? markers.runsOn
                : markers.ok;

  const line = (
    <path
      className={["topo-edge", tone, dim ? "dim" : "", selected ? "selected" : "", onPath ? "on-path" : ""]
        .filter(Boolean)
        .join(" ")}
      d={placed.path}
      markerEnd={`url(#${marker})`}
      data-edge={placed.edge.id}
    >
      <title>{title}</title>
    </path>
  );

  if (!select) {
    return line;
  }

  return (
    <g
      className="topo-edge-pick"
      role={keyboard ? "button" : undefined}
      tabIndex={keyboard ? 0 : undefined}
      aria-label={keyboard ? title : undefined}
      aria-pressed={keyboard ? selected : undefined}
      onClick={(event) => {
        event.stopPropagation();
        select();
      }}
      onKeyDown={keyboard ? (event) => onActivate(event, select) : undefined}
    >
      {selected && <path className="topo-edge-glow" d={placed.path} />}
      {line}
      <path className="topo-edge-hit" d={placed.path} />
    </g>
  );
}

/** Props for {@link EdgePill}. */
export interface EdgePillProps {
  /** Where its centre goes. */
  x: number;
  /** Where its centre goes. */
  y: number;
  /** The first line: the rate and the share of errors. */
  text: string;
  /** A second line, such as the p95, or none. */
  second?: string;
  /** Its tone, which colours it. */
  tone: string;
  /** The edge in words, for its tooltip. */
  title: string;
  /** Whether it is the selected line (VEY-214). */
  selected?: boolean;
  /**
   * Selects the line (VEY-214): the pill is then a button the keyboard reaches, named by the line's sentence. Without
   * it the pill is a picture only.
   */
  onSelect?: () => void;
  /** Whether it is drawn faint. */
  dim?: boolean;
}

/**
 * An edge's label: a pill with the rate and the share of errors, and on a block's own graph the p95 under them.
 *
 * @param props - Where, the words, and the tone.
 * @returns The pill.
 */
export function EdgePill({ x, y, text, second, tone, title, dim = false, selected = false, onSelect }: EdgePillProps) {
  const size = 11;
  const width = Math.round(Math.max(textWidth(text, size), second ? textWidth(second, size) : 0) + (second ? 12 : 16));
  const height = second ? 32 : 18;

  return (
    <g
      className={["topo-pill", tone, dim ? "dim" : "", selected ? "selected" : "", onSelect ? "pickable" : ""]
        .filter(Boolean)
        .join(" ")}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-label={onSelect ? title : undefined}
      aria-pressed={onSelect ? selected : undefined}
      onClick={
        onSelect
          ? (event) => {
              event.stopPropagation();
              onSelect();
            }
          : undefined
      }
      onKeyDown={onSelect ? (event) => onActivate(event, onSelect) : undefined}
    >
      <title>{title}</title>
      <rect x={x - width / 2} y={y - height / 2} width={width} height={height} rx={second ? 8 : height / 2} />
      {second ? (
        <>
          <text className="topo-pill-main" x={x} y={y - 2.5} textAnchor="middle">
            {text}
          </text>
          <text className="topo-pill-second" x={x} y={y + 11} textAnchor="middle">
            {second}
          </text>
        </>
      ) : (
        <text x={x} y={y + 3.9} textAnchor="middle">
          {text}
        </text>
      )}
    </g>
  );
}

/** Props for {@link FrameBox}. */
export interface FrameBoxProps {
  /** The frame. */
  frame: PlacedFrame;
  /** Selects the frame's group, from its heading by pointer or keyboard; without it the heading is only words. */
  onSelect?: (frame: PlacedFrame) => void;
  /** The pointer went down on its heading, in edit mode, where a drag moves the whole group (VEY-211). */
  onHeadDown?: (frame: PlacedFrame, event: PointerEvent<SVGGElement>) => void;
  /** Whether its group is the one selected. */
  selected?: boolean;
  /** Its group's health in words, such as "1 on fire · 2 glowing" (ADR 0052), and whether any burns; null when calm. */
  health?: { words: string; critical: boolean } | null;
  /** The pointer went down on its corner, in edit mode, where a drag resizes the group (VEY-224). */
  onResizeDown?: (frame: PlacedFrame, event: PointerEvent<SVGRectElement>) => void;
  /** A double click on its heading, in edit mode, which renames the group (VEY-224). */
  onRename?: (frame: PlacedFrame) => void;
}

/** How the frame of each kind of group is named to a screen reader. */
const frameKinds: Record<PlacedFrame["kind"], string> = {
  system: "system",
  host: "host",
  environment: "environment",
  none: "blocks in no group",
  outside: "blocks outside",
};

/**
 * A faint dashed frame around the blocks of one host, environment, or system, its name at the top. Its heading
 * selects its group, by pointer or keyboard, as a card selects its block (VEY-211).
 *
 * @param props - The frame and what its heading does.
 * @returns The frame.
 */
export function FrameBox({
  frame,
  onSelect,
  onHeadDown,
  selected = false,
  health = null,
  onResizeDown,
  onRename,
}: FrameBoxProps) {
  const system = frame.systemId;
  const group = groupIdOf(frame);
  // In edit mode every frame can be selected, moved, and resized, even the blocks in no group (VEY-224).
  const select = (group !== null || onHeadDown) && onSelect ? () => onSelect(frame) : undefined;
  const kind = frameKinds[frame.kind];
  const critical = criticalityWord(frame.criticality);
  const healthWords = health ? ` · ${health.words}` : "";
  const chipX = frame.x + 26 + textWidth(`${frame.label} ${frame.sub}${healthWords}`, system ? 11.5 : 11) + 12;
  const chipWidth = critical ? Math.round(textWidth(critical, 10.5) + 16) : 0;
  const heading = (
    <>
      <Glyph name={frame.icon} x={frame.x + 9} y={frame.y + 6} size={12} className="topo-frame-icon" />
      <text className="topo-frame-name" x={frame.x + 26} y={frame.y + 16}>
        {frame.label}
        {frame.sub && <tspan className="topo-frame-sub">{` ${frame.sub}`}</tspan>}
        {health && (
          <tspan className={`topo-frame-health ${health.critical ? "critical" : "warning"}`}>{healthWords}</tspan>
        )}
      </text>
      {critical && (
        <g className={`topo-badge ${frame.criticality === "critical" ? "alert" : "low"}`}>
          <rect x={chipX} y={frame.y + 3} width={chipWidth} height={18} rx={9} />
          <text x={chipX + chipWidth / 2} y={frame.y + 15.8} textAnchor="middle">
            {critical}
          </text>
        </g>
      )}
    </>
  );
  const classes = ["topo-frame", system ? "system" : "", selected ? "selected" : ""].filter(Boolean).join(" ");

  return (
    <g className={classes} data-frame={frame.key}>
      <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx={10} />
      {select ? (
        <g
          className={`topo-frame-head${onHeadDown ? " movable" : ""}`}
          role="button"
          tabIndex={0}
          data-group={onHeadDown ? frame.group : undefined}
          aria-label={`${frame.label}, ${kind}${onHeadDown ? ". Arrow keys move it, Alt and arrow keys resize it" : ""}`}
          aria-pressed={selected}
          onClick={select}
          onDoubleClick={onRename ? () => onRename(frame) : undefined}
          onKeyDown={(event) => onActivate(event, select)}
          onPointerDown={onHeadDown ? (event) => onHeadDown(frame, event) : undefined}
        >
          <rect
            className="topo-frame-hit"
            x={frame.x + 2}
            y={frame.y + 2}
            width={system ? Math.min(frame.width - 4, chipX + chipWidth + 8 - frame.x) : frame.width - 4}
            height={20}
            rx={8}
          />
          {heading}
        </g>
      ) : (
        heading
      )}
      {onResizeDown && (
        <rect
          className="topo-frame-resize"
          x={frame.x + frame.width - 14}
          y={frame.y + frame.height - 14}
          width={12}
          height={12}
          rx={3}
          aria-hidden="true"
          onPointerDown={(event) => onResizeDown(frame, event)}
        >
          <title>Drag to resize {frame.label}</title>
        </rect>
      )}
    </g>
  );
}

/**
 * Runs an action on Enter or Space, as a button does, for an SVG part the keyboard reaches.
 *
 * @param event - The key pressed.
 * @param action - What to do.
 */
export function onActivate(event: KeyboardEvent, action: (event: KeyboardEvent) => void): void {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    action(event);
  }
}

/** A mark above a card's top right corner. */
export interface CardBadge {
  /** Its words, such as "↑ would break". */
  text: string;
  /**
   * Its tone: amber for a caller that breaks, blue for a possible cause, red for an alert or Critical, muted for Low,
   * and the accent for a block new on the map (ADR 0074).
   */
  tone: "blast" | "cause" | "alert" | "low" | "new";
}

/** Props for {@link NodeCard}. */
export interface NodeCardProps {
  /** The block. */
  node: TopologyNode;
  /** Where the card goes. */
  box: Box;
  /** The line under its name and how it reads. */
  figures: { text: string; tone: FigureTone };
  /** Whether it is the selected block. */
  selected?: boolean;
  /** Its tint: amber when it would break, blue when it may be the cause. */
  tint?: "blast" | "cause" | null;
  /** A mark above its corner. */
  badge?: CardBadge | null;
  /** Whether Find found it. */
  found?: boolean;
  /** Whether it is drawn faint, as when Find found other blocks. */
  dim?: boolean;
  /**
   * Selects it, by pointer or keyboard; without it the card is a picture only. `add` is true when Shift was held,
   * which adds it to the selection in edit mode.
   */
  onSelect?: (id: string, add: boolean) => void;
  /** Starts dragging it, in edit mode. */
  onDragStart?: (id: string, event: PointerEvent<SVGGElement>) => void;
  /** Whether it is being dragged. */
  dragging?: boolean;
  /** Starts resizing it from its corner, in edit mode while it is selected (VEY-169); without it there is no corner. */
  onResizeStart?: (id: string, event: PointerEvent<SVGRectElement>) => void;
  /** Whether it is the new block the open dialog would add, which no edge named before. */
  fresh?: boolean;
  /** Whether it is new on the map (ADR 0074): outlined in the accent and marked New. */
  isNew?: boolean;
  /** The number of its worst open alert, as Needs you and the bell count them (ADR 0052), or null. */
  number?: { n: number; severity: AlertSeverity } | null;
  /**
   * Opens the block's own screen (VEY-214): on a double-click, and from a ↗ chip on its corner while it is selected. The
   * keyboard opens it from the details' Open button. Without it the card only selects.
   */
  onOpen?: (id: string) => void;
  /** Extra content inside the card, below its figures, as the focused block's own figures. */
  children?: ReactNode;
}

/**
 * A block's card: its picture and kind word, its health dot, its name, and a line of figures. It is a button the
 * keyboard reaches, with a ring when focused, that selects the block on Enter or Space.
 *
 * @param props - The block, where, its figures, and its state on the map.
 * @returns The card.
 */
export function NodeCard({
  node,
  box,
  figures,
  selected = false,
  tint = null,
  badge = null,
  found = false,
  dim = false,
  onSelect,
  onDragStart,
  dragging = false,
  onResizeStart,
  fresh = false,
  isNew = false,
  number = null,
  onOpen,
  children,
}: NodeCardProps) {
  const { x, y, width, height } = box;
  // A display name heads the block, as on its page (ADR 0072); the sentence in its title keeps its own name.
  const shownName = useBlockName()(node.id, node.name);
  const classes = [
    "topo-node",
    tint ?? "",
    node.declared ? "declared" : "",
    fresh ? "fresh" : "",
    node.quiet ? "quiet" : "",
    isNew ? "new" : "",
    selected ? "selected" : "",
    found ? "found" : "",
    dim ? "dim" : "",
    dragging ? "dragging" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const select = onSelect ? (event: { shiftKey: boolean }) => onSelect(node.id, event.shiftKey) : undefined;
  // The blast radius's mark wins over the block's criticality: it says more while a block is selected.
  const critical = criticalityWord(node.criticality);
  const shownBadge: CardBadge | null =
    badge ??
    (isNew
      ? { text: "New", tone: "new" }
      : critical && node.criticality !== "normal"
        ? { text: critical, tone: node.criticality === "critical" ? "alert" : "low" }
        : null);
  const badgeWidth = shownBadge ? Math.round(textWidth(shownBadge.text, 10.5) + 16) : 0;
  const kind = fresh ? "Declared · new" : node.declared ? "Declared" : node.label;

  return (
    <g
      className={classes}
      role={select ? "button" : "img"}
      tabIndex={select ? 0 : undefined}
      aria-label={nodeSentence(node)}
      aria-pressed={select ? selected : undefined}
      data-node={node.id}
      onClick={select}
      onKeyDown={select ? (event) => onActivate(event, select) : undefined}
      onDoubleClick={onOpen ? () => onOpen(node.id) : undefined}
      onPointerDown={onDragStart ? (event) => onDragStart(node.id, event) : undefined}
    >
      <title>{nodeSentence(node)}</title>
      <rect className="topo-ring" x={x - 4} y={y - 4} width={width + 8} height={height + 8} rx={11} />
      <rect className="topo-card" x={x} y={y} width={width} height={height} rx={8} />
      <Glyph name={iconOf(node)} x={x + 10} y={y + 9} size={13} className="topo-icon" />
      <text className="topo-kind" x={x + 28} y={y + 19.5}>
        {fitName(kind, width - 54, 10.5)}
      </text>
      {!node.declared && !node.quiet && node.state !== "ok" && (
        <circle className={`topo-halo ${node.state}`} cx={x + width - 13} cy={y + 15} r={7.5} />
      )}
      {!node.declared && !node.quiet && (
        <circle className={`topo-dot ${node.state}`} cx={x + width - 13} cy={y + 15} r={4} />
      )}
      <text className="topo-name" x={x + 10} y={y + 38}>
        {fitName(shownName, width - 20, 12.5)}
      </text>
      <text className={`topo-sub ${node.declared ? "faint" : figures.tone}`} x={x + 10} y={y + 54}>
        {fitName(figures.text, width - 18, 11)}
      </text>
      {children}
      {number && (
        <g className={`topo-number ${levelClass(number.severity)}`} aria-hidden="true">
          <circle cx={x + 2} cy={y + 2} r={9.5} />
          <text x={x + 2} y={y + 6} textAnchor="middle">
            {number.n}
          </text>
        </g>
      )}
      {onResizeStart && (
        // The corner a pointer drags to resize the card; the keyboard resizes it with Alt and the arrows.
        <rect
          className="topo-resize"
          data-resize={node.id}
          x={x + width - 7}
          y={y + height - 7}
          width={14}
          height={14}
          rx={3}
          aria-hidden="true"
          onPointerDown={(event) => {
            event.stopPropagation();
            onResizeStart(node.id, event);
          }}
        />
      )}
      {onOpen && selected && (
        <g
          className="topo-open-chip"
          aria-hidden="true"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(node.id);
          }}
        >
          <title>Open {node.name}</title>
          <rect x={x + width - 30} y={y + height - 22} width={24} height={17} rx={8.5} />
          <text x={x + width - 18} y={y + height - 9.5} textAnchor="middle">
            ↗
          </text>
        </g>
      )}
      {shownBadge && (
        <g className={`topo-badge ${shownBadge.tone}`}>
          <rect x={x + width - badgeWidth - 8} y={y - 9} width={badgeWidth} height={18} rx={9} />
          <text x={x + width - badgeWidth / 2 - 8} y={y + 3.8} textAnchor="middle">
            {shownBadge.text}
          </text>
        </g>
      )}
    </g>
  );
}

/**
 * The mark in the expanded map's header while the topology is being edited (VEY-125 part 2), as the approved mockup
 * draws it: the "Editing" chip and who may edit and what Save does.
 *
 * @returns The chip and its line.
 */
export function EditingNote() {
  return (
    <p className="topo-editing" role="status">
      <span className="topo-editing-chip">
        <TopologyIcon name="edit" size={12} />
        Editing
      </span>
      <span className="topo-editing-note">Only Admins can edit · Save applies it for everyone</span>
    </p>
  );
}
