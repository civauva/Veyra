import { describe, expect, it } from "vitest";

import type { Topology } from "../api/types";
import { arrange } from "./arrangement";
import { shopCatalog, shopNodes, shopSeen } from "./testTopology";
import { applyCatalog } from "./topologyCatalog";
import { placeBlocks, withLayout } from "./topologyLayoutMode";

const fresh = { ...shopNodes.orders, id: "service:production:inventory-api", name: "inventory-api", row: 99 };

describe("withLayout (ADR 0074)", () => {
  it("places every block of every grouping where it stands when the map is fixed", () => {
    const catalog = withLayout(shopCatalog, shopSeen, "fixed");
    const map = applyCatalog(shopSeen, catalog);

    expect(catalog.layout).toBe("fixed");

    for (const grouping of ["system", "host", "environment"] as const) {
      const placed = new Set(
        (catalog.blockPlaces ?? []).filter((one) => one.grouping === grouping).map((one) => one.id),
      );
      const drawn = arrange(map, grouping, { hostsAsFrames: grouping === "host" });

      expect([...drawn.blocks.keys()].every((id) => placed.has(id))).toBe(true);
    }
  });

  it("keeps the places as they are when the map is opened again", () => {
    const fixed = withLayout(shopCatalog, shopSeen, "fixed");
    const open = withLayout(fixed, shopSeen, "open");

    expect(open.layout).toBe("open");
    expect(open.blockPlaces).toEqual(fixed.blockPlaces);
  });
});

describe("placeBlocks (ADR 0074)", () => {
  it("gives a new block the place it stands on, and only that block", () => {
    const fixed = withLayout(shopCatalog, shopSeen, "fixed-new");
    const second = { ...fresh, id: "service:production:search-api", name: "search-api", row: 100 };
    const seen: Topology = { ...shopSeen, nodes: [...shopSeen.nodes, fresh, second] };
    const before = arrange({ ...applyCatalog(seen, fixed), layout: "fixed-new" }, "system");

    const kept = placeBlocks(fixed, seen, [fresh.id]);
    const after = arrange({ ...applyCatalog(seen, kept), layout: "fixed-new" }, "system");

    expect(kept.blockPlaces?.some((one) => one.id === fresh.id && one.grouping === "system")).toBe(true);
    expect(kept.blockPlaces?.some((one) => one.id === second.id)).toBe(false);
    expect(after.blocks.get(fresh.id)).toMatchObject({
      x: before.blocks.get(fresh.id)?.x,
      y: before.blocks.get(fresh.id)?.y,
    });
    expect([...after.fresh]).toEqual([second.id]);
  });
});

describe("places of blocks not on the screen (ADR 0074)", () => {
  const elsewhere = { grouping: "system" as const, id: "service:staging:billing-api", group: "sys-1", x: 40, y: 300 };

  it("keeps the place of a block this map does not draw when the layout changes", () => {
    const catalog = { ...shopCatalog, blockPlaces: [...(shopCatalog.blockPlaces ?? []), elsewhere] };

    const fixed = withLayout(catalog, shopSeen, "fixed");

    expect(fixed.blockPlaces).toContainEqual(elsewhere);
  });

  it("keeps the place of a block this map does not draw when a new one is kept", () => {
    const fixed = withLayout(shopCatalog, shopSeen, "fixed-new");
    const catalog = { ...fixed, blockPlaces: [...(fixed.blockPlaces ?? []), elsewhere] };
    const seen: Topology = { ...shopSeen, nodes: [...shopSeen.nodes, fresh] };

    const kept = placeBlocks(catalog, seen, [fresh.id]);

    expect(kept.blockPlaces).toContainEqual(elsewhere);
  });
});
