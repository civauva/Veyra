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
    "layoutMap_%s_EveryGroupPlacedInARowAtTheTop_IsAsLargeAsTheGroupsNotTheLayoutTheyLeft",
    (groupBy) => {
      // Every group placed side by side along the top, as someone tidies the map by hand.
      const groups = layoutMap(shopTopology, groupBy).arrangement.groups;
      let x = 24;
      const groupPlaces = groups.map((group) => {
        const place = {
          grouping: groupBy,
          id: group.id,
          x,
          y: 24,
          width: group.width,
          height: group.height,
          label: null,
        };
        x += group.width + 40;

        return place;
      });
      const layout = layoutMap({ ...shopTopology, groupPlaces }, groupBy);
      const lowest = Math.max(
        ...layout.nodes.map((one) => one.y + one.height),
        ...layout.frames.map((one) => one.y + one.height),
      );

      // The map ends below its lowest block or frame, so Fit fits the groups, not the empty room under them (VEY-169).
      expect(layout.height).toBeLessThanOrEqual(lowest + 24);
      expect(lowest).toBe(24 + Math.max(...groups.map((group) => group.height)));
    },
  );

  it("layoutMap_ByHost_GroupPlacedOverAnother_IsDrawnUnderTheSmallerFrameInsideIt", () => {
    // The outside group stretched over the whole map, and a host's group placed inside it (VEY-212, VEY-224).
    const placed = {
      ...shopTopology,
      groupPlaces: [
        { grouping: "host" as const, id: "outside", x: 0, y: 0, width: 2400, height: 1600, label: null },
        { grouping: "host" as const, id: "host:app-01", x: 600, y: 400, width: 200, height: 240, label: null },
      ],
    };
    const frames = layoutMap(placed, "host").frames;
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
    const lane = layout.edges.find((placed) => placed.lane !== undefined);
    // The line's corners (ADR 0074): the last one is where it turns to run into the block.
    const corners = [...(lane?.path.matchAll(/Q(-?[\d.]+) /g) ?? [])].map((one) => Number(one[1]));
    const numbers = lane?.path.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const ex = numbers[numbers.length - 2] ?? 0;

    // The drop into the block runs well before it, not 26 units out.
    expect(lane).toBeDefined();
    expect(ex - (corners[corners.length - 1] ?? ex)).toBeGreaterThanOrEqual(23);
  });

  it("layoutMap_ByHost_OneFramePerHost_AndTheHostsOwnBlockIsTheFrame", () => {
    const layout = layoutMap(shopTopology, "host");

    expect(layout.nodes.some((placed) => placed.node.id === shopNodes.app01.id)).toBe(false);
    expect(layout.frames.map((frame) => frame.label)).toEqual(
      expect.arrayContaining(["app-01", "app-02", "pg-01", "sql-01", "outside"]),
    );
    expect(layout.frames.find((frame) => frame.label === "app-01")).toMatchObject({
      group: "host:app-01",
      kind: "host",
      hostId: shopNodes.app01.id,
    });
    expect(layout.edges.some((placed) => placed.edge.kind === "runs-on")).toBe(false);
  });

  it("layoutMap_ByHost_KeepsAHostsBlocksTogetherInsideItsFrame", () => {
    const layout = layoutMap(shopTopology, "host");
    const frameOf = (id: string) => {
      const placed = layout.nodes.find((one) => one.node.id === id);

      return layout.frames.find(
        (frame) =>
          !!placed &&
          placed.x >= frame.x &&
          placed.y >= frame.y &&
          placed.x + placed.width <= frame.x + frame.width &&
          placed.y + placed.height <= frame.y + frame.height,
      )?.label;
    };

    // The agent runs on sql-01 with orders-db, so both are drawn in sql-01's frame.
    expect(frameOf(shopNodes.ordersDb.id)).toBe("sql-01");
    expect(frameOf(shopNodes.agent.id)).toBe("sql-01");
    expect(frameOf(shopNodes.orders.id)).toBe("app-01");
    expect(frameOf(shopNodes.stripe.id)).toBe("outside");
  });

  it("layoutMap_BySystem_GroupsNobodyPlacedSitSideBySideInRows", () => {
    // Groups go in rows across the map rather than one under another, which would make the map tall (VEY-138).
    const frames = layoutMap(shopTopology, "system").frames;
    const overlapping = frames.filter((one, index) =>
      frames.some(
        (other, at) =>
          at !== index &&
          one.x < other.x + other.width &&
          other.x < one.x + one.width &&
          one.y < other.y + other.height &&
          other.y < one.y + one.height,
      ),
    );

    expect(overlapping.map((one) => one.label)).toEqual([]);
    expect(new Set(frames.map((frame) => frame.y)).size).toBeLessThan(frames.length);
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
    expect(layout.heads.find((head) => head.key === "1")?.text).toBe("They call · 3");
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

describe("lines at right angles (ADR 0074)", () => {
  /** The straight parts of a path made of moves, lines, and rounded corners. */
  function straights(path: string): { x1: number; y1: number; x2: number; y2: number }[] {
    const parts = path.match(/[MLQ][^MLQ]*/g) ?? [];
    const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];
    let x = 0;
    let y = 0;

    for (const part of parts) {
      const numbers = part
        .slice(1)
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const [nx, ny] = numbers.slice(-2) as [number, number];

      if (part[0] === "L") {
        lines.push({ x1: x, y1: y, x2: nx, y2: ny });
      }

      x = nx;
      y = ny;
    }

    return lines;
  }

  it("draws every line of the map in straight runs across and down, joined by rounded corners", () => {
    for (const groupBy of ["system", "host", "environment"] as const) {
      for (const placed of layoutMap(shopTopology, groupBy).edges) {
        expect(placed.path).not.toMatch(/C/);

        for (const line of straights(placed.path)) {
          const across = Math.abs(line.y1 - line.y2) < 0.01;
          const down = Math.abs(line.x1 - line.x2) < 0.01;

          expect(across || down, `${placed.edge.id}: ${placed.path}`).toBe(true);
        }
      }
    }
  });
});
