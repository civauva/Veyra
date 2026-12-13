import { describe, expect, it } from "vitest";

import type { TopologyMapBlockState, TopologyMapMatch } from "../api/types";
import { productionMap, productionView } from "./testTopologyMaps";
import { acceptAll, checkMap, linkable, linkMatches, missingEnds, seenLines } from "./topologyMapDetect";
import { changeBlock } from "./topologyMapModel";

const states = {
  blocks: new Map(productionView.blocks.map((one) => [one.id, one])),
  lines: new Map(productionView.lines.map((one) => [one.id, one])),
};

describe("topologyMapDetect", () => {
  it("seenLines_BothEndsOnTheMap_AreDrawnDashedBetweenThem", () => {
    expect(seenLines(productionMap, productionView.suggestions)).toEqual([
      { suggestion: productionView.suggestions[0], from: "payments", to: "ordersdb" },
    ]);
  });

  it("missingEnds_OneEndNotOnTheMap_AreListedToAdd", () => {
    expect(missingEnds(productionMap, productionView.suggestions).map((one) => one.toName)).toEqual(["catalog-api"]);
  });

  it("acceptAll_EverySuggestion_DrawsThemAsOneChange", () => {
    const all = acceptAll(productionMap, productionView.suggestions);

    expect(all.lines).toHaveLength(productionMap.lines.length + 2);
    expect(all.blocks.some((one) => one.link === "service:production:catalog-api")).toBe(true);
    expect(seenLines(all, productionView.suggestions)).toEqual([]);
    expect(missingEnds(all, productionView.suggestions)).toEqual([]);
  });

  it("linkMatches_ADrawnOnlyBlockNamedLikeOneSeen_IsLinkedOnce", () => {
    const matches: TopologyMapMatch[] = [
      { block: "stripe", link: "vendor:api.stripe.com", name: "api.stripe.com" },
      // Its link is on the map already, so it is not offered.
      { block: "customers", link: "service:production:shop-web", name: "shop-web" },
      // The block is gone from the draft.
      { block: "gone", link: "service:production:gone", name: "gone" },
    ];

    expect(linkable(productionMap, matches).map((one) => one.block)).toEqual(["stripe"]);

    const linked = linkMatches(productionMap, matches);
    expect(linked.blocks.find((one) => one.id === "stripe")?.link).toBe("vendor:api.stripe.com");
    expect(linked.blocks.find((one) => one.id === "customers")?.link).toBeNull();
    expect(linkable(linked, matches)).toEqual([]);
  });

  it("checkMap_LinesWithNoCallsAndBlocksOutsideTheirZone_AreFound", () => {
    const moved = {
      ...productionMap,
      blocks: productionMap.blocks.map((one) => (one.id === "web" ? { ...one, x: 1200, y: 800 } : one)),
    };
    const found = checkMap(moved, states);

    expect(found.map((one) => one.kind)).toEqual(["outside", "silent"]);
    expect(found[0]?.picked.blocks).toEqual(["web"]);
    expect(found[1]?.picked.lines).toEqual(["l6"]);
  });

  it("checkMap_CardsOnOneAnotherAndLinksSeeingNothing_AreFound", () => {
    const covered = {
      ...productionMap,
      blocks: productionMap.blocks.map((one) => (one.id === "orders" ? { ...one, y: 100 } : one)),
    };
    const unseen = {
      ...states,
      blocks: new Map(states.blocks).set("lb", {
        ...(states.blocks.get("lb") as TopologyMapBlockState),
        state: "unseen" as const,
      }),
    };
    const found = checkMap(changeBlock(covered, "stripe", {}), unseen);

    expect(found.map((one) => one.kind)).toEqual(["overlap", "unseen", "silent"]);
    expect(found[0]?.picked.blocks.sort()).toEqual(["orders", "web"]);
    expect(found[1]?.picked.blocks).toEqual(["lb"]);
  });

  it("checkMap_TheSampleAsItIs_FindsOnlyTheSilentLine", () => {
    expect(checkMap(productionMap, states).map((one) => one.kind)).toEqual(["silent"]);
  });
});
