import { describe, expect, it } from "vitest";

import type { Topology } from "../api/types";
import { arrange, rearrange } from "../topology/arrangement";
import { applyCatalog } from "../topology/topologyCatalog";
import { layoutMap } from "../topology/topologyLayout";
import { shopCatalog, shopNodes, shopSeen, shopTopology } from "../topology/testTopology";
import { cityOf, mapMoveOf, unitX, unitY } from "./cityArrangement";
import { shopCity } from "./testCity";

/** The value, which the test expects to be there. */
function found<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error("Expected a value.");
  }

  return value;
}

/** The city and the map of one model by system, each drawn from its own call to the arrangement. */
function bothOf(model: Topology) {
  return { city: cityOf(shopCity, model, arrange(model, "system")), map: layoutMap(model, "system") };
}

/** Says, for the city and the map, that every group and every block stands at the same place in both (VEY-224). */
function expectTheSamePlaces(model: Topology) {
  const { city, map } = bothOf(model);

  expect(city.districts.map((one) => one.id)).toEqual(map.arrangement.groups.map((one) => one.id));

  for (const district of city.districts) {
    const frame = map.frames.find((one) => one.group === district.id);

    expect(district.x * unitX).toBeCloseTo(frame?.x ?? Number.NaN);
    expect(district.y * unitY).toBeCloseTo(frame?.y ?? Number.NaN);
    expect(district.width * unitX).toBeCloseTo(frame?.width ?? Number.NaN);
    expect(district.depth * unitY).toBeCloseTo(frame?.height ?? Number.NaN);
  }

  for (const building of city.buildings) {
    const card = map.nodes.find((one) => one.node.id === building.nodeId);

    // A building stands in the middle of where its card stands, in the same group.
    expect((building.x + 1) * unitX).toBeCloseTo((card?.x ?? Number.NaN) + (card?.width ?? 0) / 2);
    expect((building.y + 1) * unitY).toBeCloseTo((card?.y ?? Number.NaN) + (card?.height ?? 0) / 2);
    expect(building.district).toBe(map.frames.find((one) => one.members.includes(building.nodeId))?.group);
  }
}

describe("cityArrangement", () => {
  it("cityOf_ArrangementNobodyPlaced_PutsEveryGroupAndBlockWhereTheMapDoes", () => {
    expectTheSamePlaces(shopTopology);
  });

  it("cityOf_GroupAndBlockMovedOnOne_StandsMovedOnTheOther", () => {
    const before = arrange(shopTopology, "system");
    const billing = before.groups.find((one) => one.id === "sys-2");
    const edited = rearrange(shopCatalog, before, {
      groups: new Map([["sys-2", { ...found(billing), x: 1400, y: 60 }]]),
      blocks: new Map([[shopNodes.catalog.id, { x: 600, y: 160 }]]),
    });
    const model = applyCatalog(shopSeen, edited);
    const { city } = bothOf(model);

    expectTheSamePlaces(model);
    expect(city.districts.find((one) => one.id === "sys-2")).toMatchObject({ x: 1400 / unitX, y: 60 / unitY });
  });

  it("mapMoveOf_ACityMove_IsTheSameMoveOnTheMap", () => {
    // Half a tile each way in the city, as the arrow keys move a building there.
    expect(mapMoveOf({ x: 0.5, y: -0.5 })).toEqual({ x: unitX / 2, y: -unitY / 2 });
  });
});
