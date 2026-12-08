import { describe, expect, it } from "vitest";

import { focusOf, shopNodes, shopTopology } from "./testTopology";
import { edgeLabel, textWidth } from "./topologyFormat";
import { focusCardHeight, hopsFrom, layoutFocus, layoutMap, serviceDepths } from "./topologyLayout";

describe("topologyLayout", () => {
  it("serviceDepths_CallsBetweenServices_PutEachAfterItsCaller", () => {
    const depths = serviceDepths(shopTopology.nodes, shopTopology.edges);

    expect(depths.get(shopNodes.storefront.id)).toBe(0);
    expect(depths.get(shopNodes.orders.id)).toBe(0);
    expect(depths.get(shopNodes.catalog.id)).toBe(1);
    expect(depths.get(shopNodes.payments.id)).toBe(1);
  });

  it("serviceDepths_Cycle_StopsGrowing", () => {
    const a = { ...shopNodes.storefront, id: "a" };
    const b = { ...shopNodes.orders, id: "b" };
    const loop = (from: string, to: string) => ({ ...shopTopology.edges[0], id: `${from}->${to}`, from, to }) as never;

    const depths = serviceDepths([a, b], [loop("a", "b"), loop("b", "a")]);

    expect(Math.max(...depths.values())).toBeLessThan(2);
  });

  it.each(["host", "system", "environment"] as const)(
    "layoutMap_%s_ABlockWithASize_IsDrawnAtIt_AndTheOthersMakeRoom",
    (groupBy) => {
      const sized = {
        ...shopTopology,
        nodes: shopTopology.nodes.map((node) =>
          node.id === shopNodes.orders.id ? { ...node, size: { width: 300, height: 140 } } : node,
        ),
      };
      const layout = layoutMap(sized, groupBy);
      const orders = layout.nodes.find((placed) => placed.node.id === shopNodes.orders.id);
      const overlaps = layout.nodes.filter(
        (one) =>
          one !== orders &&
          orders !== undefined &&
          one.x < orders.x + orders.width &&
          orders.x < one.x + one.width &&
          one.y < orders.y + orders.height &&
          orders.y < one.y + one.height,
      );

      // A larger card is drawn larger (VEY-169), and no card is drawn over it.
      expect(orders).toMatchObject({ width: 300, height: 140 });
      expect(overlaps.map((one) => one.node.name)).toEqual([]);
      expect(Math.max(...layout.nodes.map((one) => one.x + one.width))).toBeLessThanOrEqual(layout.width);
      expect(Math.max(...layout.nodes.map((one) => one.y + one.height))).toBeLessThanOrEqual(layout.height);
    },
  );

  it.each(["host", "system", "environment"] as const)(
    "layoutMap_%s_EveryBlockPinnedCloseTogether_IsAsLargeAsTheBlocksNotTheLayoutTheyLeft",
    (groupBy) => {
      // Every block pinned in a row near the top, as someone tidies the map by hand.
      const pinned = {
        ...shopTopology,
        nodes: shopTopology.nodes.map((node, index) => ({ ...node, pinned: { x: 40 + index * 150, y: 90 } })),
      };
      const layout = layoutMap(pinned, groupBy);
      const lowest = Math.max(
        ...layout.nodes.map((one) => one.y + one.height),
        ...layout.frames.map((one) => one.y + one.height),
      );

      // The map ends below its lowest block or frame, so Fit fits the blocks, not the empty room under them (VEY-169).
      expect(layout.height).toBeLessThanOrEqual(lowest + 24);
      expect(lowest).toBeLessThan(260);
    },
  );

  it("layoutMap_ByHost_FrameStretchedOverPinnedBlocks_IsDrawnUnderTheFramesInsideIt", () => {
    // Two outside blocks pinned at opposite corners, as Arrange → Star leaves them: the outside frame stretches over
    // the whole map, and the host frames end up inside it (VEY-212).
    const far = { ...shopNodes.stripe, id: "external::far.example", name: "far.example" };
    const pinned = {
      ...shopTopology,
      nodes: [
        ...shopTopology.nodes.map((node) =>
          node.id === shopNodes.stripe.id ? { ...node, pinned: { x: 0, y: 40 } } : node,
        ),
        { ...far, pinned: { x: 2400, y: 1600 } },
      ],
    };
    const frames = layoutMap(pinned, "host").frames;
    const inside = (inner: (typeof frames)[number], outer: (typeof frames)[number]) =>
      inner !== outer &&
      inner.x >= outer.x &&
      inner.y >= outer.y &&
      inner.x + inner.width <= outer.x + outer.width &&
      inner.y + inner.height <= outer.y + outer.height;
    const covered = frames.flatMap((inner, index) =>
      frames
        .slice(index + 1)
        .filter((outer) => inside(inner, outer))
        .map((outer) => `${inner.label} under ${outer.label}`),
    );

    expect(frames.some((one) => frames.some((other) => inside(one, other)))).toBe(true);
    // Drawn in order, so a frame later in the list is on top: none may cover a frame inside it.
    expect(covered).toEqual([]);
  });

  it.each(["host", "system", "environment"] as const)(
    "layoutMap_%s_EveryArrow_EndsStraightIntoItsBlockAfterAGentleBend",
    (groupBy) => {
      const layout = layoutMap(shopTopology, groupBy);

      for (const placed of layout.edges) {
        // The path's last two points: where the bend ends, and the arrow's tip on the block's side.
        const numbers = placed.path.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
        const [bx = 0, by = 0, tx = 0, ty = 0] = numbers.slice(-4);
        const run = Math.hypot(tx - bx, ty - by);

        // A straight run under the arrowhead, so it meets the block head on rather than on a kink (VEY-169).
        expect(placed.path).toMatch(/L-?[\d.]+ -?[\d.]+$/);
        expect(run).toBeGreaterThanOrEqual(8);
        expect(bx === tx || by === ty).toBe(true);
      }
    },
  );

  it.each(["host", "system", "environment"] as const)("layoutMap_%s_NoTwoEdgeLabelsCoverEachOther", (groupBy) => {
    const layout = layoutMap(shopTopology, groupBy);
    const boxes = layout.edges
      .filter((placed) => edgeLabel(placed.edge))
      .map((placed) => {
        const width = textWidth(edgeLabel(placed.edge) ?? "", 11) + 16;

        return { name: placed.edge.id, x: placed.label.x - width / 2, y: placed.label.y - 11, width, height: 22 };
      });
    const covered = boxes.filter((one, index) =>
      boxes.some(
        (other, at) =>
          at !== index &&
          one.x < other.x + other.width &&
          other.x < one.x + one.width &&
          one.y < other.y + other.height &&
          other.y < one.y + one.height,
      ),
    );

    // Two edges sharing a lane keep their labels apart, so neither hides the other (VEY-169).
    expect(covered.map((one) => one.name)).toEqual([]);
  });

  it("routeEdges_LongEdgeDroppingFar_BendsOverMoreThanItsOldStub", () => {
    const layout = layoutMap(shopTopology, "host");
    const lane = layout.edges.find((placed) => placed.lane !== undefined && /C/.test(placed.path));
    const numbers = lane?.path.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const [c2x = 0, , ex = 0] = numbers.slice(-6);

    // The bend into the block starts well before it, not 26 units out.
    expect(lane).toBeDefined();
    expect(ex - c2x).toBeGreaterThanOrEqual(23);
  });

  it("layoutMap_ByHost_ColumnsFromTheServerAndFramesPerHost", () => {
    const layout = layoutMap(shopTopology, "host");
    const levelOf = (id: string) => layout.nodes.find((placed) => placed.node.id === id)?.level;

    expect(levelOf(shopNodes.shopWeb.id)).toBe(0);
    expect(levelOf(shopNodes.orders.id)).toBe(1);
    expect(levelOf(shopNodes.payments.id)).toBe(2);
    expect(levelOf(shopNodes.ordersDb.id)).toBe(3);
    expect(levelOf(shopNodes.app01.id)).toBeUndefined();
    expect(layout.frames.map((frame) => frame.label)).toEqual(
      expect.arrayContaining(["app-01", "app-02", "pg-01", "sql-01", "outside"]),
    );
    expect(layout.frames.find((frame) => frame.label === "app-01")?.hostId).toBe(shopNodes.app01.id);
    expect(layout.edges.some((placed) => placed.edge.kind === "runs-on")).toBe(false);
  });

  it("layoutMap_ByHost_KeepsAHostsBlocksTogether", () => {
    const layout = layoutMap(shopTopology, "host");
    const data = layout.nodes.filter((placed) => placed.level === 3).map((placed) => placed.node.name);

    // The agent runs on sql-01 with orders-db, so it sits right under it.
    expect(data).toEqual(["catalog-db", "api.stripe.com", "order-events", "orders-db", "agent-sql-01"]);
  });

  it("layoutMap_BySystem_BlocksWithNoLineTakeFreeCellsInsteadOfStacking", () => {
    // By system a host's runs-on lines are not drawn, so the hosts need not stack under the agent in the last column,
    // which made the map tall (VEY-138).
    const layout = layoutMap(shopTopology, "system");
    const at = (id: string) => layout.nodes.find((placed) => placed.node.id === id);

    // The agent reads orders-db, so it keeps its column; the hosts sit beside it in the same row.
    expect(at(shopNodes.agent.id)?.level).toBe(3);
    expect(at(shopNodes.app01.id)?.y).toBe(at(shopNodes.agent.id)?.y);
    expect(at(shopNodes.sql01.id)?.y).toBe(at(shopNodes.agent.id)?.y);
    expect(at(shopNodes.app01.id)?.level).not.toBe(3);
    expect(at(shopNodes.sql01.id)?.level).not.toBe(3);
  });

  it("layoutMap_BySystem_NoTwoBlocksShareACell", () => {
    const layout = layoutMap(shopTopology, "system");
    const cells = layout.nodes.map((placed) => `${placed.x},${placed.y}`);

    expect(new Set(cells).size).toBe(cells.length);
  });

  it("layoutMap_BySystem_BlocksWithLinesKeepTheirColumns", () => {
    const layout = layoutMap(shopTopology, "system");
    const levelOf = (id: string) => layout.nodes.find((placed) => placed.node.id === id)?.level;

    expect(levelOf(shopNodes.shopWeb.id)).toBe(0);
    expect(levelOf(shopNodes.orders.id)).toBe(1);
    expect(levelOf(shopNodes.ordersDb.id)).toBe(3);
  });

  it("layoutMap_LongEdge_RunsInTheLaneBetweenRows", () => {
    const layout = layoutMap(shopTopology, "host");
    const long = layout.edges.find(
      (placed) => placed.edge.to === shopNodes.ordersDb.id && placed.edge.from === shopNodes.orders.id,
    );

    expect(long?.path).toContain("L");
  });

  it("hopsFrom_Focus_CallersUpAndWhatItCallsDown", () => {
    const hops = hopsFrom(focusOf(shopTopology, shopNodes.orders.id), shopNodes.orders.id);

    expect(hops.get(shopNodes.shopWeb.id)).toBe(-1);
    expect(hops.get(shopNodes.ordersDb.id)).toBe(1);
    expect(hops.get(shopNodes.stripe.id)).toBe(2);
    expect(hops.get(shopNodes.app01.id)).toBe(0);
    expect(hops.get(shopNodes.sql01.id)).toBe(2);
  });

  it("layoutFocus_Host_PutsTheBlocksOnItInTheMiddleAndNamesItInTheBand", () => {
    const id = "host:app-01";
    const layout = layoutFocus(focusOf(shopTopology, id), id, "app-01");
    const middle = layout.nodes.filter((placed) => layout.hops.get(placed.node.id) === 0).map((one) => one.node.id);

    expect(middle).toEqual([shopNodes.storefront.id, shopNodes.orders.id, shopNodes.app01.id]);
    expect(layout.heads.find((head) => head.key === "0")?.text).toBe("Runs here · 2");
    expect(layout.heads.find((head) => head.key === "-1")?.text).toBe("Calls them · 2");
    expect(layout.heads.find((head) => head.key === "1")?.text).toBe("They call · 4");
    expect(layout.bandLines.join(" ")).toBe("⚠ Would break if app-01 fails");
    expect(layout.nodes.every((placed) => placed.height < focusCardHeight)).toBe(true);
  });

  it("layoutFocus_Callers_SitInTheBand", () => {
    const layout = layoutFocus(focusOf(shopTopology, shopNodes.orders.id), shopNodes.orders.id);
    const shopWeb = layout.nodes.find((placed) => placed.node.id === shopNodes.shopWeb.id);

    expect(layout.band).not.toBeNull();
    expect(shopWeb?.x).toBeGreaterThan(layout.band?.x ?? Infinity);
    expect((shopWeb?.y ?? 0) + (shopWeb?.height ?? 0)).toBeLessThan((layout.band?.y ?? 0) + (layout.band?.height ?? 0));
  });
});
