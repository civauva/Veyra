import { describe, expect, it } from "vitest";

import type { TopologyMapDocument } from "../api/types";
import { productionMap } from "./testTopologyMaps";
import { blockRect } from "./topologyMapModel";
import {
  alignItems,
  copyItems,
  distributeItems,
  findBlocks,
  fitZone,
  itemsIn,
  moveItems,
  noneSelected,
  overlapsOf,
  pasteItems,
  putInZone,
  resizeBlock,
  sameSize,
  selectionBounds,
  setZoneRect,
  snapMove,
} from "./topologyMapTools";

/** The block of the sample map with an ID. */
function block(map: TopologyMapDocument, id: string) {
  const found = map.blocks.find((one) => one.id === id);

  if (!found) {
    throw new Error(`No block ${id}`);
  }

  return found;
}

/** The zone of the sample map with an ID. */
function zone(map: TopologyMapDocument, id: string) {
  const found = map.zones.find((one) => one.id === id);

  if (!found) {
    throw new Error(`No zone ${id}`);
  }

  return found;
}

const picked = (blocks: string[], zones: string[] = []) => ({ ...noneSelected, blocks, zones });

describe("topologyMapTools", () => {
  it("moveItems_BlocksAndAZone_MovesThemTogetherAndTheZonesContents", () => {
    const moved = moveItems(productionMap, picked(["customers"], ["data"]), 10, 20);

    expect(block(moved, "customers")).toMatchObject({ x: 34, y: 84, zone: "internet" });
    expect(zone(moved, "data")).toMatchObject({ x: 802, y: 20 });
    // A block in a moved zone moves with it once, not twice.
    expect(block(moved, "reports")).toMatchObject({ x: 826, y: 84 });
    expect(block(moved, "web")).toMatchObject({ x: 552, y: 64 });
  });

  it("moveItems_PastTheTopLeft_StopsAtTheEdgeForAll", () => {
    const moved = moveItems(productionMap, picked(["customers", "web"]), -100, -100);

    // Customers stops at the edge; shop-web keeps the same distance from it.
    expect(block(moved, "customers")).toMatchObject({ x: 0, y: 0 });
    expect(block(moved, "web")).toMatchObject({ x: 528, y: 0 });
  });

  it("resizeBlock_WithinBounds_KeepsItsSizeAndOutsideClampsIt", () => {
    const wider = resizeBlock(productionMap, "web", { x: 540, y: 60, width: 240, height: 130 });
    expect(block(wider, "web")).toMatchObject({ x: 540, y: 60, width: 240, height: 130 });

    const tiny = resizeBlock(productionMap, "web", { x: 552, y: 64, width: 20, height: 10 });
    expect(block(tiny, "web")).toMatchObject({ width: 120, height: 60 });

    // Back to the standard card keeps no size of its own.
    const standard = resizeBlock(wider, "web", { x: 540, y: 60, width: 170, height: 90 });
    expect(block(standard, "web").width ?? null).toBeNull();
  });

  it("setZoneRect_ToTheLeft_MovesItsEdgeAndKeepsAMinimum", () => {
    const resized = setZoneRect(productionMap, "dmz", { x: 250, y: 0, width: 232, height: 300 });
    expect(zone(resized, "dmz")).toMatchObject({ x: 250, width: 232, height: 300 });

    expect(zone(setZoneRect(productionMap, "dmz", { x: 264, y: 0, width: 10, height: 10 }), "dmz")).toMatchObject({
      width: 140,
      height: 90,
    });
  });

  it("fitZone_AroundItsBlocks_TakesTheirBoundsWithItsInsetAndHeading", () => {
    const fitted = fitZone(productionMap, "app");

    // orders-api, shop-web and payments-api: from 552,64 to 722,562.
    expect(zone(fitted, "app")).toMatchObject({ x: 528, y: 0, width: 218, height: 586 });

    // A block of the zone that sits below it, as a zone resized smaller leaves it.
    const loose = {
      ...productionMap,
      blocks: productionMap.blocks.map((one) => (one.id === "payments" ? { ...one, y: 772 } : one)),
    };
    expect(zone(fitZone(loose, "app"), "app").height).toBeGreaterThan(586);
  });

  it("alignItems_Left_PutsEveryLeftEdgeOnTheLeftmost", () => {
    const aligned = alignItems(productionMap, picked(["customers", "firewall", "web"]), "left");

    expect([block(aligned, "customers").x, block(aligned, "firewall").x, block(aligned, "web").x]).toEqual([
      24, 24, 24,
    ]);
  });

  it("alignItems_Middle_PutsEveryCentreOnTheBoundsMiddle", () => {
    const aligned = alignItems(productionMap, picked(["web", "orders"]), "middle");

    // From 64 to 290, the middle is 177; cards are 90 high.
    expect([block(aligned, "web").y, block(aligned, "orders").y]).toEqual([132, 132]);
  });

  it("distributeItems_Vertically_EvensTheGapsAndKeepsTheEnds", () => {
    const uneven = moveItems(productionMap, picked(["orders"]), 0, -100);
    const even = distributeItems(uneven, picked(["web", "orders", "payments"]), "vertical");

    expect(block(even, "web").y).toBe(64);
    expect(block(even, "payments").y).toBe(472);
    expect(block(even, "orders").y).toBe(268);
  });

  it("sameSize_ManyBlocks_TakeTheFirstOnesSize", () => {
    const wide = resizeBlock(productionMap, "web", { x: 552, y: 64, width: 240, height: 110 });
    const same = sameSize(wide, picked(["web", "orders", "payments"]));

    expect(block(same, "orders")).toMatchObject({ width: 240, height: 110 });
    expect(block(same, "payments")).toMatchObject({ width: 240, height: 110 });
  });

  it("putInZone_BlocksOfTwoZones_MakesAZoneAroundThem", () => {
    const { map, id } = putInZone(productionMap, picked(["web", "orders"]), "Shop");
    const made = zone(map, id);
    const bounds = selectionBounds(productionMap, picked(["web", "orders"]));

    expect(made.name).toBe("Shop");
    expect(made.x).toBeLessThan(bounds.x);
    expect(made.y + 40).toBeLessThanOrEqual(bounds.y);
    expect(made.parent).toBe("app");
    expect([block(map, "web").zone, block(map, "orders").zone]).toEqual([id, id]);
  });

  it("copyItems_AndPaste_AddsCopiesDrawnOnlyWithTheirLinesBetweenThem", () => {
    const copied = copyItems(productionMap, picked(["web", "orders"]));
    const { map, pasted } = pasteItems(productionMap, copied, { x: 40, y: 40 });

    expect(pasted.blocks).toHaveLength(2);
    const copies = pasted.blocks.map((id) => block(map, id));
    // Two blocks cannot stand for one thing, so copies are drawn only.
    expect(copies.map((one) => one.link)).toEqual([null, null]);
    expect(copies[0]).toMatchObject({ name: "shop-web", x: 592, y: 104 });
    expect(
      map.lines.filter((line) => pasted.blocks.includes(line.from) && pasted.blocks.includes(line.to)),
    ).toHaveLength(1);
  });

  it("snapMove_NearAnotherBlocksEdge_SnapsToItAndDrawsAGuide", () => {
    // A copy of shop-web dragged to 3 right of the App tier cards' left edge snaps onto it.
    const lonely = {
      ...productionMap,
      blocks: [...productionMap.blocks, { ...block(productionMap, "web"), id: "n", x: 300, y: 700 }],
    };
    const snapped = snapMove(lonely, picked(["n"]), 255, 0, true);

    expect(snapped.dx).toBe(252);
    expect(snapped.guides.some((guide) => guide.axis === "x" && guide.at === 552)).toBe(true);
  });

  it("snapMove_NothingNear_SnapsToTheGrid", () => {
    const lonely = { ...productionMap, blocks: [{ ...block(productionMap, "web"), x: 1200, y: 700 }] };

    expect(snapMove(lonely, picked(["web"]), 13, 5, true)).toMatchObject({ dx: 16, dy: 4, guides: [] });
    expect(snapMove(lonely, picked(["web"]), 13, 5, false)).toMatchObject({ dx: 13, dy: 5 });
  });

  it("itemsIn_ABox_TakesTheBlocksItTouchesAndTheZonesItHoldsWhole", () => {
    const inside = itemsIn(productionMap, { x: 500, y: 40, width: 120, height: 200 });

    expect(inside.blocks.sort()).toEqual(["orders", "web"]);
    expect(inside.zones).toEqual([]);

    expect(itemsIn(productionMap, { x: 250, y: -10, width: 500, height: 620 }).zones.sort()).toEqual(["app", "dmz"]);
  });

  it("overlapsOf_TwoCardsOnOneAnother_NamesThePair", () => {
    const covered = moveItems(productionMap, picked(["orders"]), 0, -100);

    expect(overlapsOf(covered)).toEqual([["web", "orders"]]);
    expect(overlapsOf(productionMap)).toEqual([]);
  });

  it("findBlocks_PartOfAName_FindsThemWithoutCase", () => {
    expect(findBlocks(productionMap, "API").map((one) => one.id)).toEqual(["orders", "payments"]);
    expect(findBlocks(productionMap, " ")).toEqual([]);
  });

  it("selectionBounds_ABlockAndAZone_IsTheBoxAroundBoth", () => {
    expect(selectionBounds(productionMap, picked(["customers"], ["dmz"]))).toEqual({
      x: 24,
      y: 0,
      width: 458,
      height: 586,
    });
    expect(blockRect(block(productionMap, "customers")).x).toBe(24);
  });

  it("itemsIn_ABoxRoundAZone_TakesTheZoneButNotTheBlocksItHolds", () => {
    const inside = itemsIn(productionMap, { x: 780, y: -10, width: 240, height: 620 });

    expect(inside.zones).toEqual(["data"]);
    expect(inside.blocks).toEqual([]);
  });

  it("alignItems_AZoneAndOneOfItsBlocks_MovesTheBlockOnceWithItsZone", () => {
    const aligned = alignItems(productionMap, picked(["reports", "customers"], ["data"]), "top");

    // The data tier and customers line up at the top; reports-db rides with its zone and stays inside it.
    expect(block(aligned, "reports").y - zone(aligned, "data").y).toBe(64);
  });

  it("resizeBlock_ItsMiddleOutOfItsZone_JoinsTheZoneItIsNowIn", () => {
    const grown = resizeBlock(productionMap, "web", { x: 552, y: 64, width: 520, height: 90 });

    expect(block(grown, "web").zone).toBe("data");
  });
});
