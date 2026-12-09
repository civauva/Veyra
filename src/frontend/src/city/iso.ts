import type { AlertSeverity, City, HomeAlert } from "../api/types";

/**
 * The city's isometric drawing (ADR 0052): a tile of the ground is twice as wide as it is deep on screen, and a floor
 * of a building nine pixels high, at 100%. The server says where everything stands, in tiles; these turn tiles into
 * the drawing's pixels.
 */
export const tileWidth = 48;

/** A ground tile's height on screen, at 100%. */
export const tileHeight = 24;

/** A building's floor, at 100%. */
export const floorHeight = 9;

/** A point of the drawing, in pixels at 100%. */
export interface Point {
  /** From the left. */
  x: number;
  /** From the top. */
  y: number;
}

/**
 * A point of the ground, in tiles, on screen: along a row of districts runs down to the right, from the back to the
 * front down to the left.
 *
 * @param gx - Along the row, in tiles.
 * @param gy - From the back, in tiles.
 * @returns The point, in pixels at 100%.
 */
export function project(gx: number, gy: number): Point {
  return { x: ((gx - gy) * tileWidth) / 2, y: ((gx + gy) * tileHeight) / 2 };
}

/**
 * A point raised above the ground.
 *
 * @param point - The point on the ground.
 * @param height - How high, in pixels.
 * @returns The raised point.
 */
export function up(point: Point, height: number): Point {
  return { x: point.x, y: point.y - height };
}

/**
 * Points as an SVG polygon's list.
 *
 * @param points - The corners.
 * @returns "x,y x,y …", rounded to tenths.
 */
export function pointsOf(points: Point[]): string {
  return points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
}

/** The drawing's box at 100%: where it starts and how big it is. */
export interface Bounds {
  /** Its left edge. */
  x: number;
  /** Its top edge. */
  y: number;
  /** Its width. */
  width: number;
  /** Its height. */
  height: number;
}

/** Room above the tallest roof for a badge on its pole, and around the ground for the names on it. */
const badgeRoom = 56;
const margin = 28;

/**
 * The drawing's box: the ground from behind the users to past the outside, and room above the tallest building for
 * its badge.
 *
 * @param city - The city.
 * @returns The box, in pixels at 100%.
 */
export function cityBounds(city: City): Bounds {
  const corners = [
    project(-2, -4),
    project(city.width + 1, -4),
    project(city.width + 1, city.depth + 2),
    project(-2, city.depth + 2),
  ];
  const tallest = Math.max(2, ...city.buildings.map((building) => building.floors));
  const left = Math.min(...corners.map((corner) => corner.x)) - margin;
  const right = Math.max(...corners.map((corner) => corner.x)) + margin;
  const top = Math.min(...corners.map((corner) => corner.y)) - tallest * floorHeight - badgeRoom;
  const bottom = Math.max(...corners.map((corner) => corner.y)) + margin;

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** A building's numbered badge: the number of its worst open alert in Needs you. */
export interface Badge {
  /** The alert's number, from 1. */
  n: number;
  /** The alert's level: the badge is red when critical, amber at warning, blue for advice (ADR 0061). */
  severity: AlertSeverity;
}

/**
 * The node an alert is about, from its block (`kind:environment/name`), as the topology names it
 * (`kind:environment:name`). A host is a district, not a building, so its alert names the host's group, `host:name`.
 *
 * @param alert - The alert.
 * @returns The node's or the host group's ID.
 */
export function nodeOfAlert(alert: Pick<HomeAlert, "block">): string {
  const slash = alert.block.indexOf("/");
  const head = slash < 0 ? alert.block : alert.block.slice(0, slash);
  const name = slash < 0 ? "" : alert.block.slice(slash + 1);
  const [kind = "", environment = ""] = head.split(":");

  return kind === "host" ? `host:${name}` : `${kind}:${environment}:${name}`;
}

/**
 * The badge of each building and host with open alerts: the lowest number among its alerts, which is its worst, as
 * Needs you numbers them critical alerts first.
 *
 * @param alerts - The open alerts of the environment; resolved ones carry no number and are left out.
 * @returns The badges, by node or host group ID.
 */
export function badgesOf(alerts: Pick<HomeAlert, "n" | "block" | "severity">[]): Map<string, Badge> {
  const badges = new Map<string, Badge>();

  for (const alert of alerts) {
    if (alert.n === null) {
      continue;
    }

    const id = nodeOfAlert(alert);
    const known = badges.get(id);

    if (!known || alert.n < known.n) {
      badges.set(id, { n: alert.n, severity: alert.severity });
    }
  }

  return badges;
}

/**
 * Where a pointer is on the ground, in tiles (VEY-224): the drawing's point under it, turned back from the isometric
 * projection. Null where the browser cannot say, as in tests without layout.
 *
 * @param event - The pointer, over an element of the city's drawing.
 * @param event.clientX - Its place across the window.
 * @param event.clientY - Its place down the window.
 * @param svg - The city's drawing.
 * @returns The point on the ground, in tiles, or null.
 */
export function groundAt(event: { clientX: number; clientY: number }, svg: SVGSVGElement | null): Point | null {
  const matrix = svg?.getScreenCTM?.();

  if (!svg || !matrix) {
    return null;
  }

  const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const across = at.x / (tileWidth / 2);
  const down = at.y / (tileHeight / 2);

  return { x: (across + down) / 2, y: (down - across) / 2 };
}
