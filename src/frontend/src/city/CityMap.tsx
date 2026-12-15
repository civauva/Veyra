import { useId, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import type { City, CityBuilding, CityDistrict, CityPoint, CityStreet, TopologyNode } from "../api/types";
import { cityBounds, floorHeight, pointsOf, project, tileHeight, tileWidth, up, type Badge, type Point } from "./iso";
import { severityWord } from "../home/homeFormat";
import { useBlockName } from "../things/ThingName";
import "./cityMap.css";

/** What the pointer or the keyboard is on: a building, and where on the screen to say its values. */
export interface CityTip {
  /** The building. */
  building: CityBuilding;
  /** Its node in the model; null for a ghost. */
  node: TopologyNode | null;
  /** Where to show the values, in the window's pixels. */
  at: { x: number; y: number };
}

/** Props for {@link CityMap}. */
export interface CityMapProps {
  /** The city, as the server laid it out. */
  city: City;
  /** The zoom to draw at: 1 for 100%. */
  zoom: number;
  /** The numbered badges of buildings and hosts, from Needs you. */
  badges: Map<string, Badge>;
  /** The building whose drawer is open, or null. */
  selected: string | null;
  /** Whether the Advanced view shows the rates on the busiest streets. */
  advanced: boolean;
  /** Opens a building's drawer. */
  onSelect(nodeId: string): void;
  /** The district whose drawer is open, by its group's ID, or null. */
  selectedGroup?: string | null;
  /** Opens a district's drawer from its name on the ground (VEY-211); without it the names are only words. */
  onSelectGroup?(groupId: string): void;
  /** Says a building's values where the pointer or the focus is, or nothing. */
  onTip(tip: CityTip | null): void;
  /** Edit mode's handlers, where buildings and districts move and districts resize (VEY-224); null outside it. */
  edit?: CityEdit | null;
  /** The topology map the city draws, for its name in words; the grouping speaks for it without one. */
  title?: string | null;
}

/** What the city calls in edit mode, where it is arranged by hand as the map is (VEY-224). */
export interface CityEdit {
  /** The pointer went down on a building, which may start moving it. */
  onBuildingDown(nodeId: string, event: PointerEvent<SVGGElement>): void;
  /** The pointer went down on a district's name, which may start moving the district with its buildings. */
  onDistrictDown(groupId: string, event: PointerEvent<SVGGElement>): void;
  /** The pointer went down on a district's front corner, which starts resizing it. */
  onResizeDown(groupId: string, event: PointerEvent<SVGPathElement>): void;
  /** A double click on a district's name, which renames it, where the picture can. */
  onRename?(groupId: string): void;
}

/** How a building stands in the drawing: its shape's parts, and the top of its roof for a badge. */
interface Drawn {
  /** The SVG of its shape. */
  shape: ReactNode;
  /** The top of its roof. */
  roof: Point;
  /** Its footprint's middle on the ground. */
  base: Point;
}

/**
 * The city of ADR 0052, drawn as the approved mockups of VEY-151 show it:
 *
 * - each district is a plot with its name on the ground, and the outside stands beyond the city limits;
 * - each block is a building on its lot, shaped by its kind, as tall as its calls, its windows lit by them;
 * - a critical alert burns and a warning glows, and a ghost is a dashed outline;
 * - the calls between districts run along the streets as moving lights, red where they fail;
 * - the way of the selected alert is a red line from the users, and each alert's number stands on its building.
 *
 * It draws at the zoom it is given, so lines and text stay sharp. Every building is a button: the pointer and the
 * keyboard reach it, show its values, and open its drawer. Nothing is worked out here but where to draw; the server
 * places everything (ADR 0021).
 *
 * @param props - The city, the zoom, the badges, the selection, and what to call.
 */
export function CityMap({
  city,
  zoom,
  badges,
  selected,
  advanced,
  onSelect,
  onTip,
  selectedGroup = null,
  onSelectGroup,
  edit = null,
  title = null,
}: CityMapProps) {
  const id = useId().replaceAll(":", "");
  const blockName = useBlockName();
  const bounds = cityBounds(city);
  const nodes = new Map(city.model.nodes.map((node) => [node.id, node]));
  const focus = city.model.focus;
  const blast = new Set(focus?.blastRadius ?? []);
  const suspects = new Set(focus?.suspects ?? []);
  const standing = [...city.buildings].sort((one, other) => one.x + one.y - (other.x + other.y));
  const counts = `${city.criticals} on fire, ${city.warnings} glowing, ${city.calm} calm`;
  const busiest = streetsToLabel(city.streets, advanced);

  const tipAt = (building: CityBuilding, at: { x: number; y: number }) =>
    onTip({ building, node: nodes.get(building.nodeId) ?? null, at });

  return (
    <svg
      className="cm"
      width={bounds.width * zoom}
      height={bounds.height * zoom}
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      role="group"
      aria-label={title ? `The city of ${title}: ${counts}` : `The city by ${city.group}: ${counts}`}
    >
      <defs>
        <radialGradient id={`${id}-fire`}>
          <stop offset="0" className="cm-glow-fire" />
          <stop offset="1" className="cm-glow-fire" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" className="cm-glow-warning" />
          <stop offset="1" className="cm-glow-warning" stopOpacity="0" />
        </radialGradient>
      </defs>

      <Ground city={city} />
      {city.districts.map((district) => (
        <Plot
          key={district.id}
          district={district}
          fire={`url(#${id}-fire)`}
          glow={`url(#${id}-glow)`}
          selected={district.id === selectedGroup}
          onSelect={onSelectGroup}
          edit={edit}
          named={district.kind !== "outside" || edit !== null || !Number.isFinite(city.limitX)}
        />
      ))}
      {Number.isFinite(city.limitX) && <Limits city={city} />}

      {city.streets.map((street) => (
        <path
          key={street.id}
          className={`cm-street ${street.kind} ${street.health}`}
          d={pathOf(street.route)}
          strokeWidth={widthOf(street)}
        />
      ))}
      {city.pathRoute && (
        <g className="cm-path" aria-hidden="true">
          <path className="cm-path-halo" d={pathOf(city.pathRoute)} />
          <path className="cm-path-line" d={pathOf(city.pathRoute)} />
        </g>
      )}
      {city.users && <Users at={city.users} />}

      {standing.map((building) => {
        const node = nodes.get(building.nodeId) ?? null;
        const state = building.ghost
          ? "ghost"
          : building.district === "outside"
            ? `outside ${node?.state ?? "ok"}`
            : (node?.state ?? "ok");
        const drawn = shapeOf(building, node, id);
        const words = buildingWords(building, node);
        const related = blast.has(building.nodeId) ? " blast" : suspects.has(building.nodeId) ? " suspect" : "";

        return (
          <g
            key={building.nodeId}
            className={`cm-bld ${state}${node?.silentSince ? " silent" : ""}${related}${selected === building.nodeId ? " selected" : ""}${edit && !building.ghost ? " movable" : ""}`}
            role="button"
            tabIndex={0}
            data-node={building.ghost ? undefined : building.nodeId}
            onPointerDown={edit && !building.ghost ? (event) => edit.onBuildingDown(building.nodeId, event) : undefined}
            aria-label={words}
            aria-pressed={selected === building.nodeId}
            onClick={() => onSelect(building.nodeId)}
            onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(building.nodeId);
              } else if (event.key === "Escape") {
                onTip(null);
              }
            }}
            onPointerMove={(event: PointerEvent<SVGGElement>) =>
              tipAt(building, { x: event.clientX, y: event.clientY })
            }
            onPointerLeave={() => onTip(null)}
            onFocus={(event: FocusEvent<SVGGElement>) => {
              const box = event.currentTarget.getBoundingClientRect();
              tipAt(building, { x: box.left + box.width / 2, y: box.top });
            }}
            onBlur={() => onTip(null)}
          >
            {selected === building.nodeId && (
              <ellipse
                className="cm-ring"
                cx={drawn.base.x}
                cy={drawn.base.y}
                rx={tileWidth * 0.95}
                ry={tileHeight * 0.95}
              />
            )}
            {drawn.shape}
            {building.pinned && (
              <path
                className="cm-pin"
                d={`M${drawn.roof.x - 12},${drawn.roof.y - 4} l4,-8 l4,8 l-4,6 z`}
                aria-hidden="true"
              />
            )}
            {(building.district === "outside" || building.kind === "check" || selected === building.nodeId) && (
              <text className="cm-name" x={drawn.base.x} y={drawn.base.y + 26} textAnchor="middle">
                {blockName(building.nodeId, building.name)}
              </text>
            )}
          </g>
        );
      })}

      {busiest.map((street) => (
        <Rate key={street.id} street={street} />
      ))}

      {standing.map((building) => {
        const badge = badges.get(building.nodeId);

        if (!badge) {
          return null;
        }

        return (
          <BadgeMark
            key={`badge-${building.nodeId}`}
            badge={badge}
            at={roofOf(building, nodes.get(building.nodeId) ?? null)}
          />
        );
      })}
      {city.districts.map((district) => {
        const badge = badges.get(district.id);

        return badge ? (
          <BadgeMark
            key={`badge-${district.id}`}
            badge={badge}
            at={up(project(district.x + 0.6, district.y + district.depth - 0.4), 8)}
          />
        ) : null;
      })}
    </svg>
  );
}

/** The ground under the whole city and the outside, with the lane markings of the streets. */
function Ground({ city }: { city: City }) {
  const corners = [
    project(-1.5, -1.5),
    project(city.width, -1.5),
    project(city.width, city.depth + 1.5),
    project(-1.5, city.depth + 1.5),
  ];
  // A road runs round every district, half a tile out, wherever the district stands (VEY-224).
  const roads = city.districts.map((one) => {
    const [x, y, right, front] = [one.x - 0.5, one.y - 0.5, one.x + one.width + 0.5, one.y + one.depth + 0.5];

    return { id: one.id, points: [project(x, y), project(right, y), project(right, front), project(x, front)] };
  });

  return (
    <g aria-hidden="true">
      <polygon className="cm-ground" points={pointsOf(corners)} />
      {roads.map((road) => (
        <polygon key={`road-${road.id}`} className="cm-road" points={pointsOf(road.points)} />
      ))}
    </g>
  );
}

/** Props for {@link Plot}. */
interface PlotProps {
  /** The district. */
  district: CityDistrict;
  /** The fill of a host's own fire. */
  fire: string;
  /** The fill of a host's own glow. */
  glow: string;
  /** Whether its drawer is open. */
  selected: boolean;
  /** Opens its drawer from its name, for a host, a system, or an environment. */
  onSelect?: (groupId: string) => void;
  /** Edit mode's handlers, or null. */
  edit: CityEdit | null;
  /** Whether its name is written on it; the outside's is written by the city limits when they stand. */
  named: boolean;
}

/**
 * A district's plot with its name written on the ground; a host's own fire or glow lies on it. The name of a host,
 * a system, or an environment opens its drawer, by pointer or keyboard, as the map's frame heading does (VEY-211).
 */
function Plot({ district, fire, glow, selected, onSelect, edit, named }: PlotProps) {
  const { x, y, width, depth } = district;
  const grouped = district.kind === "host" || district.kind === "system" || district.kind === "environment";
  // In edit mode every district can be picked, moved, and resized, even the blocks in no group (VEY-224).
  const pick = (grouped || edit) && onSelect ? () => onSelect(district.id) : undefined;
  const corner = project(x + width, y + depth);
  const corners = [project(x, y), project(x + width, y), project(x + width, y + depth), project(x, y + depth)];
  const label = project(x + 0.2, y + depth + 0.8);
  const middle = project(x + width / 2, y + depth / 2);

  return (
    <g className={`cm-plot-group ${district.kind}${selected ? " selected" : ""}`}>
      <g aria-hidden="true">
        <polygon className="cm-plot" points={pointsOf(corners)} />
        {(district.state === "critical" || district.state === "warning") && (
          <ellipse
            cx={middle.x}
            cy={middle.y}
            rx={(width + depth) * 7}
            ry={(width + depth) * 3.5}
            fill={district.state === "critical" ? fire : glow}
          />
        )}
      </g>
      {named &&
        (pick ? (
          <g
            className={`cm-district-pick${edit ? " movable" : ""}`}
            role="button"
            tabIndex={0}
            data-group={edit ? district.id : undefined}
            aria-label={`${district.name}, ${district.kind} district${edit ? ". Arrow keys move it, Alt and arrow keys resize it" : ""}`}
            aria-pressed={selected}
            onClick={pick}
            onDoubleClick={edit?.onRename ? () => edit.onRename?.(district.id) : undefined}
            onPointerDown={edit ? (event) => edit.onDistrictDown(district.id, event) : undefined}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                pick();
              }
            }}
          >
            <text className="cm-district" transform={`matrix(.894 .447 -.894 .447 ${label.x} ${label.y})`}>
              {district.name.toUpperCase()}
            </text>
          </g>
        ) : (
          <text
            aria-hidden="true"
            className="cm-district"
            transform={`matrix(.894 .447 -.894 .447 ${label.x} ${label.y})`}
          >
            {district.name.toUpperCase()}
          </text>
        ))}
      {edit && (
        <path
          className="cm-resize"
          d={`M${corner.x},${corner.y - 7} l9,7 l-9,7 l-9,-7 z`}
          onPointerDown={(event) => edit.onResizeDown(district.id, event)}
        >
          <title>Drag to resize {district.name}</title>
        </path>
      )}
    </g>
  );
}

/** The city limits, and the word for what lies beyond them. */
function Limits({ city }: { city: City }) {
  const top = project(city.limitX, -1.2);
  const bottom = project(city.limitX, city.depth + 1.2);
  const label = project(city.limitX + 0.35, city.depth);
  const outside = project(city.limitX + 3.4, Math.max(3, city.depth * 0.5));

  return (
    <g aria-hidden="true">
      <line className="cm-limit" {...lineOf(top, bottom)} />
      <text className="cm-district" transform={`matrix(.894 -.447 .894 .447 ${label.x} ${label.y})`}>
        CITY LIMITS
      </text>
      <text className="cm-district" transform={`matrix(.894 -.447 .894 .447 ${outside.x} ${outside.y})`}>
        OUTSIDE
      </text>
    </g>
  );
}

/** Where the users come in. */
function Users({ at }: { at: CityPoint }) {
  const point = project(at.x, at.y);

  return (
    <g aria-hidden="true">
      <path className="cm-users" d={`M${point.x},${point.y - 16} l7,12 h-14 z`} />
      <text className="cm-district" x={point.x} y={point.y - 22} textAnchor="middle">
        USERS
      </text>
    </g>
  );
}

/** A numbered badge on its pole, the number of the alert in Needs you. */
function BadgeMark({ badge, at }: { badge: Badge; at: Point }) {
  const tone = severityWord(badge.severity);

  return (
    <g className={`cm-badge ${tone}`} aria-hidden="true">
      <line x1={at.x} y1={at.y} x2={at.x} y2={at.y - 18} />
      {badge.n === 1 && <circle className="cm-badge-halo" cx={at.x} cy={at.y - 30} r={17} />}
      <circle cx={at.x} cy={at.y - 30} r={11} />
      <text x={at.x} y={at.y - 26} textAnchor="middle">
        {badge.n}
      </text>
    </g>
  );
}

/** A street's rate, on its longest stretch. */
function Rate({ street }: { street: CityStreet }) {
  const [from, to] = longest(street.route);
  const middle = project((from.x + to.x) / 2, (from.y + to.y) / 2);
  const words = `${rateWords(street.callsPerSecond ?? 0)}/s${(street.errorRatio ?? 0) >= 0.01 ? ` ${((street.errorRatio ?? 0) * 100).toFixed(1)}%` : ""}`;
  const width = words.length * 6.2 + 12;

  return (
    <g className={`cm-rate ${street.health}`} transform={`translate(${middle.x},${middle.y})`} aria-hidden="true">
      <rect x={-width / 2} y={-9} width={width} height={17} rx={4} />
      <text y={3.5} textAnchor="middle">
        {words}
      </text>
    </g>
  );
}

/**
 * The streets whose rates the Advanced view shows: those that fail or are degraded, and the three busiest, between
 * districts only, so the city is not covered in numbers.
 */
function streetsToLabel(streets: CityStreet[], advanced: boolean): CityStreet[] {
  if (!advanced) {
    return [];
  }

  const between = streets.filter(
    (street) => street.kind === "street" && street.callsPerSecond !== null && street.route.length > 1,
  );
  const busiest = [...between]
    .sort((one, other) => (other.callsPerSecond ?? 0) - (one.callsPerSecond ?? 0))
    .slice(0, 3);

  // Calls both ways between two districts share a street: one rate is written in each place, the worse one first.
  const order = { failing: 0, degraded: 1, ok: 2 };
  const placed = new Set<string>();

  return between
    .filter((street) => street.health !== "ok" || busiest.includes(street))
    .sort((one, other) => order[one.health] - order[other.health])
    .filter((street) => {
      const [from, to] = longest(street.route);
      const at = `${Math.round(from.x + to.x)}:${Math.round(from.y + to.y)}`;

      if (placed.has(at)) {
        return false;
      }

      placed.add(at);

      return true;
    });
}

/** A building's shape by its kind, on its lot. */
function shapeOf(building: CityBuilding, node: TopologyNode | null, id: string): Drawn {
  const cx = building.x + 1;
  const cy = building.y + 1;
  const base = project(cx, cy);
  const state = node?.state ?? "ok";
  const glow =
    !building.ghost && state !== "ok" ? (
      <ellipse
        cx={base.x}
        cy={base.y}
        rx={tileWidth * 1.25}
        ry={tileHeight * 1.25}
        fill={`url(#${id}-${state === "critical" ? "fire" : "glow"})`}
      />
    ) : null;
  const seed = hash(building.nodeId);
  const lit = building.ghost ? 0 : building.lit;

  switch (building.kind) {
    case "database": {
      const floors = Math.max(1, building.floors - 1);
      const height = floors * floorHeight + 6;

      return {
        shape: (
          <>
            {glow}
            {drum(cx, cy, 0.62, height, floors, lit, seed)}
          </>
        ),
        roof: up(base, height + 8),
        base,
      };
    }
    case "host":
    case "container": {
      const small = building.kind === "container";
      const height = (small ? 1 : 2) * floorHeight + 6;
      const [w, d] = small ? [0.9, 0.9] : [1.8, 1.4];

      return {
        shape: (
          <>
            {glow}
            {box(cx - w / 2, cy - d / 2, w, d, height, { floors: small ? 1 : 2, lit, seed })}
            {!small && box(cx - 0.55, cy - 0.4, 0.35, 0.35, height + 6, { roof: true })}
            {!small && box(cx + 0.1, cy - 0.1, 0.35, 0.35, height + 6, { roof: true })}
          </>
        ),
        roof: up(base, height + 10),
        base,
      };
    }
    case "agent": {
      const top = up(base, 12);

      return {
        shape: (
          <>
            {box(cx - 0.35, cy - 0.35, 0.7, 0.7, 12, { floors: 1, lit: 0.6, seed })}
            <line className="cm-mast" x1={top.x} y1={top.y} x2={top.x} y2={top.y - 14} />
            <circle className="cm-beacon" cx={top.x} cy={top.y - 15} r={2} />
          </>
        ),
        roof: up(base, 30),
        base,
      };
    }
    case "check": {
      const top = up(base, 58);
      const rungs = [1, 2, 3].map((rung) => {
        const y = base.y - 8 - rung * 12;

        return (
          <line
            key={rung}
            className="cm-mast"
            x1={base.x - 7 + rung * 1.6}
            y1={y}
            x2={base.x + 7 - rung * 1.6}
            y2={y}
          />
        );
      });

      return {
        shape: (
          <>
            {glow}
            {box(cx - 0.3, cy - 0.3, 0.6, 0.6, 8, {})}
            <path
              className="cm-mast"
              d={`M${base.x - 7},${base.y - 8} L${top.x},${top.y} L${base.x + 7},${base.y - 8}`}
            />
            {rungs}
            <circle className="cm-beacon" cx={top.x} cy={top.y} r={3.4} />
            <circle className="cm-beacon-ring" cx={top.x} cy={top.y} r={8} />
          </>
        ),
        roof: up(base, 66),
        base,
      };
    }
    default: {
      // A service is a tower, an outside block a plainer one; the busier, the broader.
      const floors = building.district === "outside" ? Math.max(2, building.floors - 1) : building.floors;
      const height = floors * floorHeight + 6;
      const size = (node?.callsPerSecond ?? 0) > 300 ? 1.3 : 1.1;

      return {
        shape: (
          <>
            {glow}
            {box(cx - size / 2, cy - size / 2, size, size, height, { floors, lit, seed })}
          </>
        ),
        roof: up(base, height + 6),
        base,
      };
    }
  }
}

/** Where a building's badge stands: on its roof. */
function roofOf(building: CityBuilding, node: TopologyNode | null): Point {
  return shapeOf(building, node, "").roof;
}

/** What to draw a box with: its floors of windows, how many are lit, and whether it is a roof unit. */
interface BoxOptions {
  floors?: number;
  lit?: number;
  seed?: number;
  roof?: boolean;
}

/**
 * A box on the ground: two front faces and its top, with rows of windows on the faces.
 *
 * @returns The box's polygons.
 */
function box(x: number, y: number, w: number, d: number, height: number, options: BoxOptions): ReactNode {
  const a = project(x, y);
  const b = project(x + w, y);
  const c = project(x + w, y + d);
  const e = project(x, y + d);
  const roof = options.roof ? " roof" : "";

  return (
    <>
      <polygon className={`cm-left${roof}`} points={pointsOf([e, c, up(c, height), up(e, height)])} />
      <polygon className={`cm-right${roof}`} points={pointsOf([c, b, up(b, height), up(c, height)])} />
      <polygon
        className={`cm-top${roof}`}
        points={pointsOf([up(a, height), up(b, height), up(c, height), up(e, height)])}
      />
      {options.floors !== undefined && windows(e, c, w, options.floors, options.lit ?? 0, options.seed ?? 0)}
      {options.floors !== undefined && windows(c, b, d, options.floors, options.lit ?? 0, (options.seed ?? 0) + 7)}
    </>
  );
}

/** Rows of windows on one face, lit in a fixed pattern by the building's share. */
function windows(from: Point, to: Point, span: number, floors: number, lit: number, seed: number): ReactNode[] {
  const columns = Math.max(1, Math.round(span * 2.4));
  const dx = (to.x - from.x) / columns;
  const dy = (to.y - from.y) / columns;
  const drawn: ReactNode[] = [];

  for (let floor = 0; floor < floors; floor++) {
    for (let column = 0; column < columns; column++) {
      const left = { x: from.x + dx * (column + 0.28), y: from.y + dy * (column + 0.28) - 4 - floor * floorHeight };
      const on = ((seed + floor * 31 + column * 17) % 100) / 100 < lit;
      const pane = [
        left,
        { x: left.x + dx * 0.44, y: left.y + dy * 0.44 },
        { x: left.x + dx * 0.44, y: left.y + dy * 0.44 - 4.2 },
        up(left, 4.2),
      ];

      drawn.push(
        <polygon key={`${floor}-${column}`} className={on ? "cm-win lit" : "cm-win"} points={pointsOf(pane)} />,
      );
    }
  }

  return drawn;
}

/** A round building: a drum with bands of windows and a ring on its roof. */
function drum(
  cx: number,
  cy: number,
  radius: number,
  height: number,
  floors: number,
  lit: number,
  seed: number,
): ReactNode {
  const c = project(cx, cy);
  const rx = radius * tileWidth * 0.72;
  const ry = rx / 2;
  const lights: ReactNode[] = [];

  for (let floor = 0; floor < floors; floor++) {
    for (let k = 0; k < 9; k++) {
      const angle = (Math.PI * (k + 0.5)) / 9;
      const x = c.x - Math.cos(angle) * rx * 0.86;
      const y = c.y + Math.sin(angle) * ry * 0.86 - 5 - floor * floorHeight;
      const on = ((seed + floor * 13 + k * 29) % 100) / 100 < lit;

      lights.push(
        <rect
          key={`${floor}-${k}`}
          className={on ? "cm-win lit" : "cm-win"}
          x={x - 2}
          y={y - 3.6}
          width={3.6}
          height={3.6}
        />,
      );
    }
  }

  return (
    <>
      <path
        className="cm-drum"
        d={`M${c.x - rx},${c.y - height} L${c.x - rx},${c.y} A${rx},${ry} 0 0 0 ${c.x + rx},${c.y} L${c.x + rx},${c.y - height} Z`}
      />
      {lights}
      <ellipse className="cm-top" cx={c.x} cy={c.y - height} rx={rx} ry={ry} />
      <ellipse className="cm-drum-ring" cx={c.x} cy={c.y - height} rx={rx * 0.62} ry={ry * 0.62} />
    </>
  );
}

/** A building in words, for screen readers and its button. */
export function buildingWords(building: CityBuilding, node: TopologyNode | null): string {
  if (building.ghost || !node) {
    return `${building.name}, not seen in this range`;
  }

  // A building that stopped reporting is dark, not on fire: nothing it says is current (VEY-249).
  const state = node.silentSince
    ? "dark: it stopped reporting"
    : node.state === "critical"
      ? "on fire"
      : node.state === "warning"
        ? "glowing"
        : "calm";
  const calls = node.callsPerSecond === null ? "" : `, ${rateWords(node.callsPerSecond)} calls per second`;

  return `${node.name}, ${node.label}, ${state}${calls}${building.pinned ? ", pinned to its lot" : ""}`;
}

/** A rate in short words: whole numbers from 10 up, one decimal below. */
export function rateWords(perSecond: number): string {
  return perSecond >= 10 ? Math.round(perSecond).toLocaleString("en") : perSecond.toFixed(1);
}

/** A street's width from its calls: busier is broader. */
function widthOf(street: CityStreet): number {
  const calls = street.callsPerSecond;

  return calls === null ? 1.6 : Math.min(3.4, 1 + Math.log10(calls + 1) * 0.8);
}

/** A route along the ground as an SVG path. */
function pathOf(route: CityPoint[]): string {
  return route
    .map((point, index) => {
      const at = project(point.x, point.y);

      return `${index === 0 ? "M" : "L"}${at.x.toFixed(1)},${at.y.toFixed(1)}`;
    })
    .join(" ");
}

/** The longest stretch of a route, where its rate is written. */
function longest(route: CityPoint[]): [CityPoint, CityPoint] {
  let best: [CityPoint, CityPoint] = [route[0] ?? { x: 0, y: 0 }, route[1] ?? route[0] ?? { x: 0, y: 0 }];

  for (let index = 1; index < route.length; index++) {
    const from = route[index - 1];
    const to = route[index];

    if (
      from &&
      to &&
      Math.hypot(to.x - from.x, to.y - from.y) > Math.hypot(best[1].x - best[0].x, best[1].y - best[0].y)
    ) {
      best = [from, to];
    }
  }

  return best;
}

/** A line's ends as SVG attributes. */
function lineOf(from: Point, to: Point): { x1: number; y1: number; x2: number; y2: number } {
  return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
}

/** A small fixed number from a name, so a building's windows are lit the same way on every read. */
function hash(text: string): number {
  let value = 0;

  for (const char of text) {
    value = (value * 31 + char.charCodeAt(0)) % 9973;
  }

  return value;
}
