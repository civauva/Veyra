import { describe, expect, it } from "vitest";

import { focusOf, shopNodes, shopTopology } from "./testTopology";
import { hopsFrom, layoutFocus, layoutMap, serviceDepths } from "./topologyLayout";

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

  it("layoutFocus_Callers_SitInTheBand", () => {
    const layout = layoutFocus(focusOf(shopTopology, shopNodes.orders.id), shopNodes.orders.id);
    const shopWeb = layout.nodes.find((placed) => placed.node.id === shopNodes.shopWeb.id);

    expect(layout.band).not.toBeNull();
    expect(shopWeb?.x).toBeGreaterThan(layout.band?.x ?? Infinity);
    expect((shopWeb?.y ?? 0) + (shopWeb?.height ?? 0)).toBeLessThan((layout.band?.y ?? 0) + (layout.band?.height ?? 0));
  });
});
