import { describe, expect, it } from "vitest";

import type { TopologyMapBlock, TopologyMapBlockState, TopologyMapDocument } from "../api/types";
import { productionMap, productionView } from "./testTopologyMaps";
import { arrange, flowColumns, groupBlocks, tierOf } from "./topologyMapArrange";
import { blockRect } from "./topologyMapModel";
import { noneSelected, overlapsOf } from "./topologyMapTools";

/** The block of a map with an ID. */
function block(map: TopologyMapDocument, id: string): TopologyMapBlock {
  const found = map.blocks.find((one) => one.id === id);

  if (!found) {
    throw new Error(`No block ${id}`);
  }

  return found;
}

/** Whether a block's card lies inside its zone's box. */
function insideItsZone(map: TopologyMapDocument, id: string): boolean {
  const card = blockRect(block(map, id));
  const zone = map.zones.find((one) => one.id === block(map, id).zone);

  return (
    zone !== undefined &&
    card.x >= zone.x &&
    card.y >= zone.y &&
    card.x + card.width <= zone.x + zone.width &&
    card.y + card.height <= zone.y + zone.height
  );
}

/** A map of loose blocks with no zones, scattered on one another, and lines a → b → c, a → d. */
const loose: TopologyMapDocument = {
  ...productionMap,
  zones: [],
  blocks: ["a", "b", "c", "d"].map((id, index) => ({
    id,
    name: id.toUpperCase(),
    kind: "service",
    link: `service:production:${id}`,
    zone: null,
    x: 10 + index * 5,
    y: 10,
    criticality: null,
    note: null,
  })),
  lines: [
    { id: "l1", from: "a", to: "b", kind: "calls" },
    { id: "l2", from: "b", to: "c", kind: "calls" },
    { id: "l3", from: "a", to: "d", kind: "calls" },
  ],
};

const states = new Map(productionView.blocks.map((one) => [one.id, one]));

describe("topologyMapArrange", () => {
  it("flowColumns_ACallChain_PutsEachStepAColumnFurther", () => {
    expect(
      flowColumns(
        ["a", "b", "c", "d"],
        [
          ["a", "b"],
          ["b", "c"],
          ["a", "d"],
        ],
      ),
    ).toEqual([["a"], ["b", "d"], ["c"]]);
  });

  it("flowColumns_ACycle_StillEndsAndKeepsEveryNode", () => {
    const columns = flowColumns(
      ["a", "b", "c"],
      [
        ["a", "b"],
        ["b", "c"],
        ["c", "a"],
      ],
    );

    expect(columns.flat().sort()).toEqual(["a", "b", "c"]);
    expect(columns).toEqual([["a"], ["b"], ["c"]]);
  });

  it("arrange_FlowOnLooseBlocks_PutsCallersLeftOfWhatTheyCallWithNoOverlap", () => {
    const flowed = arrange(loose, "flow", null);

    expect(block(flowed, "a").x).toBeLessThan(block(flowed, "b").x);
    expect(block(flowed, "b").x).toBeLessThan(block(flowed, "c").x);
    expect(block(flowed, "b").x).toBe(block(flowed, "d").x);
    expect(overlapsOf(flowed)).toEqual([]);
  });

  it("arrange_FlowOnTheSample_KeepsEveryBlockInsideItsZoneWithNoOverlap", () => {
    const flowed = arrange(productionMap, "flow", null);

    for (const one of flowed.blocks) {
      expect(insideItsZone(flowed, one.id)).toBe(true);
    }

    expect(overlapsOf(flowed)).toEqual([]);
    // Zones follow the calls: Internet, DMZ, App tier, Data tier from left to right.
    const left = (id: string) => flowed.zones.find((one) => one.id === id)?.x ?? -1;
    expect(left("internet")).toBeLessThan(left("dmz"));
    expect(left("dmz")).toBeLessThan(left("app"));
    expect(left("app")).toBeLessThan(left("data"));
  });

  it("arrange_PinnedBlock_StaysWhereItIs", () => {
    const pinned = {
      ...loose,
      blocks: loose.blocks.map((one) => (one.id === "c" ? { ...one, x: 900, y: 600, pinned: true } : one)),
    };
    const flowed = arrange(pinned, "flow", null);

    expect(block(flowed, "c")).toMatchObject({ x: 900, y: 600 });
    expect(overlapsOf(flowed)).toEqual([]);
  });

  it("arrange_Grid_PutsThemInRowsWithoutOverlap", () => {
    const grid = arrange(loose, "grid", null);

    expect(overlapsOf(grid)).toEqual([]);
    expect(block(grid, "a").y).toBe(block(grid, "b").y);
    expect(block(grid, "c").y).toBeGreaterThan(block(grid, "a").y);
  });

  it("arrange_Tidy_SnapsToTheGridAndPushesCardsApart", () => {
    const tidy = arrange(loose, "tidy", null);

    expect(overlapsOf(tidy)).toEqual([]);
    expect(tidy.blocks.every((one) => one.x % 8 === 0 && one.y % 8 === 0)).toBe(true);
  });

  it("arrange_TheSelectionOnly_LeavesTheRestAlone", () => {
    const flowed = arrange(loose, "flow", { ...noneSelected, blocks: ["a", "b"] });

    expect(block(flowed, "c")).toMatchObject({ x: 20, y: 10 });
    expect(block(flowed, "a").x).toBeLessThan(block(flowed, "b").x);
  });

  it("groupBlocks_BySystem_MakesASystemZonePerSystemAroundItsBlocks", () => {
    const systemStates = new Map<string, TopologyMapBlockState>([
      ["a", { ...(states.get("web") as TopologyMapBlockState), id: "a", system: "Shop" }],
      ["b", { ...(states.get("web") as TopologyMapBlockState), id: "b", system: "Shop" }],
      ["c", { ...(states.get("web") as TopologyMapBlockState), id: "c", system: "Billing" }],
    ]);
    const grouped = groupBlocks(loose, systemStates, "system", null);

    expect(grouped.zones.map((one) => [one.name, one.kind])).toEqual([
      ["Shop", "system"],
      ["Billing", "system"],
    ]);
    expect(insideItsZone(grouped, "a")).toBe(true);
    expect(insideItsZone(grouped, "c")).toBe(true);
    expect(block(grouped, "a").zone).toBe(block(grouped, "b").zone);
    // D has no system and stays out of the zones.
    expect(block(grouped, "d").zone).toBeNull();
    expect(overlapsOf(grouped)).toEqual([]);
  });

  it("groupBlocks_ByTier_PutsTheSampleInFourTiers", () => {
    const grouped = groupBlocks(productionMap, states, "tier", null);

    expect(grouped.zones.map((one) => one.name).sort()).toEqual(["Data", "Edge", "Services", "Users and outside"]);
    expect(block(grouped, "stripe").zone).toBe(block(grouped, "customers").zone);
    expect(overlapsOf(grouped)).toEqual([]);
    expect(tierOf("check")).toBe("Other");
  });

  it("groupBlocks_ByCallClusters_PutsBlocksThatCallOneAnotherTogether", () => {
    const apart: TopologyMapDocument = {
      ...loose,
      lines: [
        { id: "l1", from: "a", to: "b", kind: "calls" },
        { id: "l2", from: "c", to: "d", kind: "calls" },
      ],
    };
    const grouped = groupBlocks(apart, new Map(), "clusters", null);

    expect(grouped.zones).toHaveLength(2);
    expect(block(grouped, "a").zone).toBe(block(grouped, "b").zone);
    expect(block(grouped, "c").zone).toBe(block(grouped, "d").zone);
    expect(block(grouped, "a").zone).not.toBe(block(grouped, "c").zone);
  });

  it("arrange_APinnedBlockInAZone_StaysWithItsZoneWhereItWas", () => {
    const pinned = {
      ...productionMap,
      blocks: productionMap.blocks.map((one) => (one.id === "orders" ? { ...one, pinned: true } : one)),
    };
    const flowed = arrange(pinned, "flow", null);

    expect(block(flowed, "orders")).toMatchObject({ x: 552, y: 200, zone: "app" });
    expect(insideItsZone(flowed, "orders")).toBe(true);
  });
});
