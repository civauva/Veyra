import type { CityPoint } from "../api/types";
import type { Point } from "../topology/arrangement";

/*
 * The City's ground against a topology map's plane (ADR 0078): a column of the map's cards is three tiles across and a
 * row of cards nearly three tiles deep, so a building's lot of two tiles keeps a street's room around it.
 */

/** Map units in a tile along a row of the city: a column of the map's cards is three tiles. */
export const unitX = 220 / 3;

/** Map units in a tile from the back to the front: a row of the map's cards is about three tiles. */
export const unitY = 118 / 3;

/**
 * A move on the ground, in tiles, as a move on the map, in map units.
 *
 * @param by - The move in tiles.
 * @returns The same move in map units.
 */
export function mapMoveOf(by: CityPoint): Point {
  return { x: by.x * unitX, y: by.y * unitY };
}
