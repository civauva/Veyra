import type { City, CityBuilding, CityDistrict, CityPoint, CityStreet, Topology } from "../api/types";
import type { Arrangement, Box, Point } from "../topology/arrangement";

/**
 * The city drawn from the arrangement it shares with the map (VEY-224): a district stands on its group's box and a
 * building where its block's card stands, so whatever is moved in one picture stands the same in the other. A column
 * of cards on the map is three tiles across and a row of cards nearly three tiles deep, so a building's lot of two
 * tiles keeps a street's room around it. The server still answers what the city says: heights, lit windows, ghosts,
 * and the calls each street carries.
 */

/** Map units in a tile along a row of the city: a column of the map's cards is three tiles. */
export const unitX = 220 / 3;

/** Map units in a tile from the back to the front: a row of the map's cards is about three tiles. */
export const unitY = 118 / 3;

/**
 * A box of the map in tiles.
 *
 * @param box - The box, in map units.
 * @returns Its corner and size, in tiles.
 */
function tilesOf(box: Box): { x: number; y: number; width: number; depth: number } {
  return { x: box.x / unitX, y: box.y / unitY, width: box.width / unitX, depth: box.height / unitY };
}

/**
 * A move on the ground, in tiles, as a move on the map, in map units.
 *
 * @param by - The move in tiles.
 * @returns The same move in map units.
 */
export function mapMoveOf(by: CityPoint): Point {
  return { x: by.x * unitX, y: by.y * unitY };
}

/** The point in front of a building's lot, on the street that runs past it. */
function frontOf(building: CityBuilding): CityPoint {
  return { x: building.x + 1, y: building.y + 2.4 };
}

/** The middle of a district's front edge, on the road around it. */
function frontOfDistrict(district: CityDistrict): CityPoint {
  return { x: district.x + district.width / 2, y: district.y + district.depth + 0.5 };
}

/**
 * A route along the grid from one point to another: down to the lower of the two fronts, across, and up, so it runs
 * in front of what stands between them.
 */
function routeBetween(from: CityPoint, to: CityPoint): CityPoint[] {
  const front = Math.max(from.y, to.y);

  return [from, { x: from.x, y: front }, { x: to.x, y: front }, to].filter(
    (point, index, all) => index === 0 || point.x !== all[index - 1]?.x || point.y !== all[index - 1]?.y,
  );
}

/**
 * Lays the city the server answered out on the shared arrangement. Districts come from the arrangement's groups, in
 * its order; buildings from its blocks, with the server's figures where it has the block and plain ones for a block
 * only the edit copy has; ghosts stand in a row at the front of their district. Streets keep the server's sums and run
 * between the districts' fronts, alleys between their buildings' fronts, and the path from the users through its
 * buildings.
 *
 * @param city - The city as the server answered it.
 * @param model - The model drawn: the server's, or the edit copy's, with its places.
 * @param arrangement - The arrangement of the model under the city's grouping, with hosts as buildings.
 * @returns The city to draw, in tiles.
 */
export function cityOf(city: City, model: Topology, arrangement: Arrangement): City {
  const served = new Map(city.buildings.map((building) => [building.nodeId, building]));
  const servedDistricts = new Map(city.districts.map((district) => [district.id, district]));
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const districts: CityDistrict[] = arrangement.groups.map((group) => {
    const known = servedDistricts.get(group.id);
    const members = group.members.flatMap((id) => nodes.get(id) ?? []);
    const modelGroup = model.groups.find((one) => one.id === group.id);

    return {
      id: group.id,
      kind: group.kind,
      name: group.name,
      ...tilesOf(group),
      street: null,
      criticals: known?.criticals ?? members.filter((node) => node.state === "critical").length,
      warnings: known?.warnings ?? members.filter((node) => node.state === "warning").length,
      calm: known?.calm ?? members.filter((node) => node.state === "ok").length,
      state: known?.state ?? modelGroup?.state ?? null,
      criticality: known?.criticality ?? modelGroup?.criticality ?? null,
    };
  });
  const buildings: CityBuilding[] = [...arrangement.blocks.values()].flatMap((block) => {
    const node = nodes.get(block.id);

    if (!node) {
      return [];
    }

    const known = served.get(block.id);
    // The lot's corner, so the building stands in the middle of where the card stands.
    const x = (block.x + block.width / 2) / unitX - 1;
    const y = (block.y + block.height / 2) / unitY - 1;

    return [
      {
        nodeId: block.id,
        name: node.name,
        kind: node.kind,
        district: block.group,
        lot: known?.lot ?? 0,
        x,
        y,
        floors: known?.floors ?? 2,
        lit: known?.lit ?? 0.15,
        ghost: false,
        pinned: block.placed,
      },
    ];
  });

  // Ghosts in a row at the front of their district, three to a row, and the district deep enough to hold them.
  for (const district of districts) {
    const ghosts = city.buildings.filter(
      (one) => one.ghost && one.district === district.id && !arrangement.blocks.has(one.nodeId),
    );
    const front = Math.max(
      district.y + 1.2,
      ...buildings.filter((one) => one.district === district.id).map((one) => one.y + 3),
    );

    ghosts.forEach((ghost, index) => {
      buildings.push({
        ...ghost,
        x: district.x + 0.4 + (index % 3) * 3,
        y: front + Math.floor(index / 3) * 3,
      });
    });

    if (ghosts.length > 0) {
      const rows = Math.ceil(ghosts.length / 3);
      district.depth = Math.max(district.depth, front + rows * 3 - district.y);
      district.width = Math.max(district.width, Math.min(3, ghosts.length) * 3 + 0.4);
    }
  }

  const byNode = new Map(buildings.map((building) => [building.nodeId, building]));
  const byDistrict = new Map(districts.map((district) => [district.id, district]));
  const edgeEnds = new Map(model.edges.map((edge) => [edge.id, edge]));
  const streets: CityStreet[] = city.streets.flatMap((street) => {
    if (street.kind === "alley") {
      const edge = street.edges.map((id) => edgeEnds.get(id)).find(Boolean);
      const from = edge && byNode.get(edge.from);
      const to = edge && byNode.get(edge.to);

      return from && to ? [{ ...street, route: routeBetween(frontOf(from), frontOf(to)) }] : [];
    }

    const from = byDistrict.get(street.from);
    const to = byDistrict.get(street.to);

    return from && to ? [{ ...street, route: routeBetween(frontOfDistrict(from), frontOfDistrict(to)) }] : [];
  });

  // The users come in beside the first entry block, and the path runs from them through its buildings.
  const entry = model.nodes.find((node) => node.column === "entry" && byNode.has(node.id));
  const entryBuilding = entry ? byNode.get(entry.id) : undefined;
  const users = entryBuilding ? { x: entryBuilding.x - 1.4, y: entryBuilding.y + 2.4 } : null;
  const pathBuildings = (model.path ?? []).flatMap((id) => byNode.get(id) ?? []);
  const pathRoute =
    pathBuildings.length > 0
      ? pathBuildings.reduce<CityPoint[]>(
          (route, building) => [...route, ...routeBetween(route[route.length - 1] as CityPoint, frontOf(building)).slice(1)],
          [users ?? frontOf(pathBuildings[0] as CityBuilding)],
        )
      : null;

  const right = Math.max(1, ...districts.map((one) => one.x + one.width), ...buildings.map((one) => one.x + 2));
  const front = Math.max(1, ...districts.map((one) => one.y + one.depth), ...buildings.map((one) => one.y + 2));
  const outside = districts.find((one) => one.kind === "outside");
  const inside = districts.filter((one) => one.kind !== "outside");
  // The city limits stand before the outside only when it lies beyond everything else.
  const limitX =
    outside && inside.every((one) => one.x + one.width < outside.x - 0.75) ? outside.x - 0.75 : Number.NaN;

  return {
    ...city,
    model,
    districts,
    buildings,
    streets,
    users,
    limitX,
    width: right + 1,
    depth: front,
    pathRoute,
  };
}
