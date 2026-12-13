import { describe, expect, it } from "vitest";

import { productionMap, productionView } from "./testTopologyMaps";
import {
  acceptSuggestion,
  addBlock,
  addLine,
  blockRect,
  curveBetween,
  dismissSuggestion,
  drawnIn,
  extentOf,
  kindOfLink,
  moveBlock,
  moveZone,
  offered,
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
      // Below the last card it would cover, out of the Data tier: in no zone until it is moved.
      y: 594,
      zone: null,
    });
    expect(accepted.lines.at(-1)).toMatchObject({ from: "web", to: added?.id });
  });

  it("acceptSuggestion_ToABlockNotOnTheMap_TakesAPlaceNoBlockCovers", () => {
    const accepted = acceptSuggestion(productionMap, first(productionView.suggestions.slice(1)));
    const added = accepted.blocks.at(-1);
    const place = blockRect(first(added ? [added] : []));
    const covered = productionMap.blocks.some((one) => {
      const other = blockRect(one);

      return (
        place.x < other.x + other.width &&
        other.x < place.x + place.width &&
        place.y < other.y + other.height &&
        other.y < place.y + place.height
      );
    });

    expect(covered).toBe(false);
  });

  it("acceptSuggestion_Twice_DrawsItOnce", () => {
    const suggestion = first(productionView.suggestions.slice(1));
    const once = acceptSuggestion(productionMap, suggestion);

    expect(acceptSuggestion(once, suggestion)).toBe(once);
  });

  it("acceptSuggestion_ToALinkAnotherBlockStandsFor_JoinsThatBlock", () => {
    const suggestion = first(productionView.suggestions.slice(1));
    const linked = {
      ...productionMap,
      blocks: [
        ...productionMap.blocks,
        { ...first(productionMap.blocks), id: "cat", name: "Catalog", link: suggestion.to },
      ],
    };
    const accepted = acceptSuggestion(linked, suggestion);

    expect(accepted.blocks).toHaveLength(linked.blocks.length);
    expect(accepted.lines.at(-1)).toMatchObject({ from: "web", to: "cat" });
  });

  it("acceptSuggestion_CallerDeletedInTheDraft_ChangesNothing", () => {
    const suggestion = first(productionView.suggestions.slice(1));
    const without = removeBlock(productionMap, "web");

    expect(acceptSuggestion(without, suggestion)).toBe(without);
  });

  it("acceptSuggestion_CallerNotOnTheMap_AddsItLinkedLeftOfTheBlockItCalls", () => {
    const caller = {
      ...first(productionView.suggestions),
      edge: "service:production:checkout->service:production:orders-api",
      from: "service:production:checkout",
      to: "service:production:orders-api",
      fromName: "checkout",
      toName: "orders-api",
      fromBlock: null,
      toBlock: "orders",
    };
    const accepted = acceptSuggestion(productionMap, caller);
    const added = accepted.blocks.at(-1);

    expect(added).toMatchObject({ name: "checkout", link: "service:production:checkout", kind: "service" });
    expect(added?.x).toBeLessThan(552);
    expect(accepted.lines.at(-1)).toMatchObject({ from: added?.id, to: "orders" });
    expect(drawnIn(accepted, caller)).toBe(true);
    expect(offered(removeBlock(productionMap, "orders"), caller)).toBe(false);
  });

  it("blockRect_BlockWithItsOwnSize_UsesIt", () => {
    const wide = { ...first(productionMap.blocks), width: 260, height: 120 };

    expect(blockRect(wide)).toMatchObject({ width: 260, height: 120 });
    expect(blockRect(first(productionMap.blocks))).toMatchObject({ width: 170, height: 90 });
    expect(extentOf({ ...productionMap, blocks: [{ ...wide, x: 900 }] }).width).toBe(900 + 260 + 40);
  });

  it("drawnIn_BeforeAndAfterAccepting_SaysWhetherTheMapDrawsIt", () => {
    const suggestion = first(productionView.suggestions.slice(1));

    expect(drawnIn(productionMap, suggestion)).toBe(false);
    expect(drawnIn(acceptSuggestion(productionMap, suggestion), suggestion)).toBe(true);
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
