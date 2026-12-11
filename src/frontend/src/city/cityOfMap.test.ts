import { describe, expect, it } from "vitest";

import { productionMap, productionView } from "../topomaps/testTopologyMaps";
import { blockHeight, blockWidth } from "../topomaps/topologyMapModel";
import { unitX, unitY } from "./cityArrangement";
import { cityNodeIds, cityOfMap } from "./cityOfMap";

/** The node a block stands as in the city. */
function nodeOf(block: string | undefined): string | undefined {
  return block === undefined ? undefined : cityNodeIds(productionMap).get(block);
}

describe("cityOfMap", () => {
  it("names a linked block's building by what it links to, and a drawn one by the block", () => {
    // The alerts' badges, the drawer, and the way of an alert speak of the dependency map's blocks (ADR 0078).
    const ids = cityNodeIds(productionMap);

    expect(ids.get("orders")).toBe("service:production:orders-api");
    expect(ids.get("customers")).toBe("customers");
    expect(cityOfMap(productionView).buildings.map((one) => one.nodeId)).toContain("database:production:orders-db");
  });

  it("names the second block linked to the same thing by the block, so every building stays apart", () => {
    const web = productionMap.blocks.filter((one) => one.id === "web").map((one) => ({ ...one, id: "web2", y: 336 }));
    const twice = { ...productionMap, blocks: [...productionMap.blocks, ...web] };

    expect(cityNodeIds(twice).get("web2")).toBe("web2");
    expect(cityNodeIds(twice).get("web")).toBe("service:production:shop-web");
  });

  it("draws the way of an alert from where the users come in along the map's lines", () => {
    const city = cityOfMap(productionView, "database:production:orders-db");
    const fronts = (id: string) => {
      const building = city.buildings.find((one) => one.nodeId === nodeOf(id));

      return { x: (building?.x ?? 0) + 1, y: (building?.y ?? 0) + 2.4 };
    };

    // Customers, the firewall, lb-01, shop-web, orders-api, orders-db: it starts at the users and ends at the cause.
    expect(city.pathRoute?.[0]).toEqual(fronts("customers"));
    expect(city.pathRoute?.at(-1)).toEqual(fronts("ordersdb"));
    expect(cityOfMap(productionView, "service:production:nowhere").pathRoute).toBeNull();
    expect(cityOfMap(productionView).pathRoute).toBeNull();
  });

  it("says what breaks with a focused block or zone, two hops up the map's lines, and what it calls", () => {
    const block = cityOfMap(productionView, null, "service:production:orders-api").model.focus;
    const zone = cityOfMap(productionView, null, "data").model.focus;

    // shop-web and lb-01 call orders-api; it reads orders-db and reports-db.
    expect(block?.blastRadius).toEqual(["service:production:shop-web", "host:production:lb-01"]);
    expect(block?.suspects).toEqual(["database:production:orders-db", "database:production:reports-db"]);
    expect(zone?.members).toHaveLength(3);
    expect(zone?.blastRadius).toEqual(
      expect.arrayContaining(["service:production:orders-api", "service:production:payments-api"]),
    );
    expect(cityOfMap(productionView).model.focus).toBeNull();
  });

  it("makes each zone a district at its place, in tiles", () => {
    const city = cityOfMap(productionView);

    expect(city.districts.map((district) => district.id)).toEqual(productionMap.zones.map((zone) => zone.id));

    const zone = productionMap.zones[0];
    const district = city.districts[0];

    expect(zone).toBeDefined();
    expect(district?.x).toBeCloseTo((zone?.x ?? 0) / unitX);
    expect(district?.y).toBeCloseTo((zone?.y ?? 0) / unitY);
    expect(district?.width).toBeCloseTo((zone?.width ?? 0) / unitX);
    expect(district?.depth).toBeCloseTo((zone?.height ?? 0) / unitY);
  });

  it("makes each block a building in the middle of its card, in its zone's district", () => {
    const city = cityOfMap(productionView);
    const block = productionMap.blocks[0];
    const building = city.buildings.find((one) => one.nodeId === nodeOf(block?.id));

    expect(building?.name).toBe(block?.name);
    expect(building?.district).toBe(block?.zone ?? "");
    expect(building?.x).toBeCloseTo(((block?.x ?? 0) + blockWidth / 2) / unitX - 1);
    expect(building?.y).toBeCloseTo(((block?.y ?? 0) + blockHeight / 2) / unitY - 1);
  });

  it("draws an unlinked block as a ghost and a busy linked one taller than a quiet one", () => {
    const city = cityOfMap(productionView);
    const drawn = productionView.blocks.find((one) => one.state === "drawn");
    const busy = [...productionView.blocks]
      .filter((one) => one.callsPerSecond !== null)
      .sort((a, b) => (b.callsPerSecond ?? 0) - (a.callsPerSecond ?? 0))[0];

    expect(drawn).toBeDefined();
    expect(city.buildings.find((one) => one.nodeId === nodeOf(drawn?.id))?.ghost).toBe(true);
    expect(city.buildings.find((one) => one.nodeId === nodeOf(busy?.id))?.floors).toBeGreaterThan(2);
    expect(city.buildings.find((one) => one.nodeId === nodeOf(drawn?.id))?.floors).toBe(2);
  });

  it("gives the city a model whose nodes carry each block's state and page", () => {
    const city = cityOfMap(productionView);
    const critical = productionView.blocks.find((one) => one.state === "critical");
    const node = city.model.nodes.find((one) => one.id === nodeOf(critical?.id));

    expect(node?.state).toBe("critical");
    expect(node?.href).toBe(critical?.href ?? null);
    expect(city.criticals).toBe(productionView.blocks.filter((one) => one.state === "critical").length);
  });

  it("makes each line a street between its blocks, with the health seen on it", () => {
    const city = cityOfMap(productionView);
    const line = productionView.lines.find((one) => one.seen);
    const street = city.streets.find((one) => one.id === line?.id);

    expect(street).toBeDefined();
    expect(street?.health).toBe(line?.health ?? "ok");
    expect(street?.route.length).toBeGreaterThanOrEqual(2);
  });

  it("counts districts' alerts from the blocks in them", () => {
    const city = cityOfMap(productionView);

    for (const district of city.districts) {
      const states = productionView.map.blocks
        .filter((block) => block.zone === district.id)
        .map((block) => productionView.blocks.find((one) => one.id === block.id)?.state);

      expect(district.criticals).toBe(states.filter((state) => state === "critical").length);
    }
  });
});
