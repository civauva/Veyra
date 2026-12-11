import { describe, expect, it } from "vitest";

import { productionMap, productionView } from "./testTopologyMaps";
import {
  acceptSuggestion,
  addBlock,
  addLine,
  curveBetween,
  dismissSuggestion,
  extentOf,
  kindOfLink,
  moveBlock,
  moveZone,
  problemOf,
  removeBlock,
  removeZone,
  resizeZone,
  zoneAt,
} from "./topologyMapModel";

describe("topologyMapModel", () => {
  it("kindOfLink_DependencyMapIds_ReadAsTheServerSeedReadsThem", () => {
    expect(kindOfLink("service:production:orders-api")).toBe("service");
    expect(kindOfLink("database:production:orders-db")).toBe("database");
    expect(kindOfLink("http::api.stripe.com")).toBe("outside");
    expect(kindOfLink("queue::orders")).toBe("outside");
    expect(kindOfLink("agent::sql-01")).toBe("other");
  });

  it("problemOf_TheSample_IsNone", () => {
    expect(problemOf(productionMap)).toBeNull();
  });

  it("problemOf_UnnamedBlockOrLineToItself_SaysWhy", () => {
    expect(problemOf({ ...productionMap, blocks: [{ ...first(productionMap.blocks), name: " " }] })).toBe(
      "A block needs a name.",
    );
    expect(problemOf({ ...productionMap, lines: [{ id: "x", from: "web", to: "web", kind: "calls" }] })).toBe(
      "A line must join two different blocks on the map.",
    );
  });

  it("moveBlock_IntoAnotherZone_TakesThatZone", () => {
    const moved = moveBlock(productionMap, "customers", 264, 0);

    expect(moved.blocks.find((one) => one.id === "customers")).toMatchObject({ x: 288, y: 64, zone: "dmz" });
  });

  it("moveBlock_PastTheTopLeft_StopsAtTheEdge", () => {
    const moved = moveBlock(productionMap, "customers", -500, -500);

    expect(moved.blocks.find((one) => one.id === "customers")).toMatchObject({ x: 0, y: 0 });
  });

  it("moveZone_CarriesItsBlocks", () => {
    const moved = moveZone(productionMap, "data", 40, 16);

    expect(moved.zones.find((one) => one.id === "data")).toMatchObject({ x: 832, y: 16 });
    expect(moved.blocks.find((one) => one.id === "ordersdb")).toMatchObject({ x: 856, y: 216 });
    expect(moved.blocks.find((one) => one.id === "web")).toMatchObject({ x: 552, y: 64 });
  });

  it("resizeZone_TooSmall_KeepsTheLeastSize", () => {
    const resized = resizeZone(productionMap, "dmz", 10, 10);

    expect(resized.zones.find((one) => one.id === "dmz")).toMatchObject({ width: 140, height: 90 });
  });

  it("addBlock_DrawnOnly_GoesRightOfEverything", () => {
    const { map, id } = addBlock(productionMap, "vendor", "Twilio");
    const added = map.blocks.find((one) => one.id === id);

    expect(added).toMatchObject({ name: "Twilio", kind: "vendor", link: null, zone: null, x: 1050 });
  });

  it("addLine_SameBlockOrTwice_IsRefused", () => {
    expect(addLine(productionMap, "web", "web")).toEqual({ problem: "A line must join two different blocks." });
    expect(addLine(productionMap, "web", "orders")).toEqual({ problem: "These blocks are joined by a line already." });
    expect(addLine(productionMap, "web", "paydb")).toMatchObject({ id: "l23" });
  });

  it("removeBlock_TakesItsLines", () => {
    const removed = removeBlock(productionMap, "orders");

    expect(removed.blocks.some((one) => one.id === "orders")).toBe(false);
    expect(removed.lines.map((one) => one.id)).toEqual(["l1", "l2", "l3", "l7", "l8"]);
  });

  it("removeZone_LeavesItsBlocksOutOfZones", () => {
    const removed = removeZone(productionMap, "dmz");

    expect(removed.blocks.find((one) => one.id === "lb")?.zone).toBeNull();
  });

  it("acceptSuggestion_BetweenTwoBlocks_DrawsALine", () => {
    const accepted = acceptSuggestion(productionMap, first(productionView.suggestions));

    expect(accepted.lines.at(-1)).toMatchObject({ from: "payments", to: "ordersdb", kind: "calls" });
    expect(accepted.blocks).toHaveLength(productionMap.blocks.length);
  });

  it("acceptSuggestion_ToABlockNotOnTheMap_AddsItLinkedRightOfTheCaller", () => {
    const accepted = acceptSuggestion(productionMap, first(productionView.suggestions.slice(1)));
    const added = accepted.blocks.at(-1);

    expect(added).toMatchObject({
      name: "catalog-api",
      kind: "service",
      link: "service:production:catalog-api",
      x: 552 + 170 + 60,
      y: 64,
      zone: "data",
    });
    expect(accepted.lines.at(-1)).toMatchObject({ from: "web", to: added?.id });
  });

  it("dismissSuggestion_KeepsTheEdgeOnce", () => {
    const once = dismissSuggestion(productionMap, "a->b");

    expect(dismissSuggestion(once, "a->b").dismissed).toEqual(["a->b"]);
  });

  it("zoneAt_NestedZones_TheInnermost", () => {
    const nested = {
      ...productionMap,
      zones: [
        ...productionMap.zones,
        { id: "inner", name: "Inner", kind: "plain" as const, parent: "app", x: 540, y: 50, width: 200, height: 200 },
      ],
    };

    expect(zoneAt(nested, { x: 600, y: 100 })).toBe("inner");
    expect(zoneAt(nested, { x: 600, y: 400 })).toBe("app");
    expect(zoneAt(nested, { x: 1200, y: 400 })).toBeNull();
  });

  it("extentOf_TheSample_ReachesItsEdgesWithAMargin", () => {
    expect(extentOf(productionMap)).toEqual({ width: 1050, height: 626 });
  });

  it("curveBetween_SideBySide_GoesFromTheFacingEdges", () => {
    const curve = curveBetween({ x: 0, y: 0, width: 170, height: 90 }, { x: 300, y: 0, width: 170, height: 90 });

    expect(curve.d.startsWith("M170 45")).toBe(true);
    expect(curve.mid).toEqual({ x: 235, y: 45 });
  });
});

/** The first of a list a test knows is not empty. */
function first<T>(list: T[]): T {
  const [one] = list;

  if (one === undefined) {
    throw new Error("The list is empty.");
  }

  return one;
}
