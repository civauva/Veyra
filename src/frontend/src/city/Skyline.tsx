import { Link, useSearchParams } from "react-router";

import type { City, CityBuilding, TopologyState } from "../api/types";
import { carryTime } from "../time/carryTime";
import "./skyline.css";

/** Props for {@link Skyline}. */
export interface SkylineProps {
  /** The city, or null before it is read: the band then holds its place without buildings. */
  city: City | null;
}

/** How wide a building of each kind stands in the skyline, in its units. */
const widths: Partial<Record<CityBuilding["kind"], number>> = { host: 30, database: 22, check: 12, agent: 12 };

/** The skyline's height in its units: the tallest building fills it. */
const height = 40;

/**
 * The City look's band on every screen but the city itself (ADR 0052): the same buildings seen from the street, in the
 * order the city stands them, each as tall as its floors, burning or glowing with its alerts. It says how many are on
 * fire, glowing, and calm, and leads home to the city, keeping the time range.
 *
 * @param props - The city.
 */
export function Skyline({ city }: SkylineProps) {
  const [params] = useSearchParams();
  const states = new Map((city?.model.nodes ?? []).map((node) => [node.id, node.state]));
  const standing = (city?.buildings ?? []).filter((building) => !building.ghost && building.district !== "outside");
  const sizes = standing.map((building) => widths[building.kind] ?? 16);
  const drawn = standing.map((building, index) => ({
    building,
    width: sizes[index] ?? 16,
    tall: Math.min(height, 8 + building.floors * 4),
    at: sizes.slice(0, index).reduce((sum, width) => sum + width + 4, 0),
    state: states.get(building.nodeId) ?? "ok",
  }));
  const x = sizes.reduce((sum, width) => sum + width + 4, 0);
  const words = city
    ? `${city.criticals} on fire · ${city.warnings} glowing · ${city.calm} calm`
    : "The city is being read";

  return (
    <Link to={carryTime("/", params)} className="skyline" aria-label={`The city: ${words}. Open the city.`}>
      <span className={city && city.criticals > 0 ? "skyline-words fire" : "skyline-words"}>{words}</span>
      <svg
        className="skyline-art"
        viewBox={`0 0 ${Math.max(x, 1)} ${height}`}
        preserveAspectRatio="xMinYMax meet"
        aria-hidden="true"
      >
        <line className="skyline-ground" x1={0} y1={height} x2={Math.max(x, 1)} y2={height} />
        {drawn.map(({ building, width, tall, at, state }) => (
          <Building key={building.nodeId} building={building} width={width} tall={tall} at={at} state={state} />
        ))}
      </svg>
    </Link>
  );
}

/** Props for {@link Building}. */
interface BuildingProps {
  /** The building. */
  building: CityBuilding;
  /** Its width. */
  width: number;
  /** Its height. */
  tall: number;
  /** Its left edge. */
  at: number;
  /** Its node's state. */
  state: TopologyState;
}

/** One building of the skyline: a mast for an uptime check, a drum for a database, a block for the rest. */
function Building({ building, width, tall, at, state }: BuildingProps) {
  const className = `skyline-building ${state}`;
  const top = height - tall;

  if (building.kind === "check") {
    return (
      <g className={className}>
        <path
          className="skyline-mast"
          d={`M${at + 2},${height} L${at + width / 2},${top} L${at + width - 2},${height}`}
        />
        <circle className="skyline-beacon" cx={at + width / 2} cy={top} r={2.4} />
      </g>
    );
  }

  const windows = [];

  // Lit windows: rows of small lights, as many as the building's share of lit windows, in a fixed pattern.
  for (let row = top + 4, index = 0; row < height - 3; row += 5) {
    for (let column = at + 3; column < at + width - 3; column += 4, index += 1) {
      if ((index * 7) % 10 < building.lit * 10) {
        windows.push(
          <rect key={`${row}-${column}`} className="skyline-window" x={column} y={row} width={1.8} height={2} />,
        );
      }
    }
  }

  return (
    <g className={className}>
      <rect
        className="skyline-body"
        x={at}
        y={top}
        width={width}
        height={tall}
        rx={building.kind === "database" ? 3 : 0}
      />
      {windows}
    </g>
  );
}
