import { describe, expect, it } from "vitest";

import type { Topology, TopologyMapDocument } from "../api/types";
import { additionFor, pickedWith } from "./addition";

const node = (id: string) => ({ id, name: id.split(":")[2] }) as Topology["nodes"][number];
const edge = (from: string, to: string, kind = "calls") =>
  ({ id: `${from}->${to}`, from, to, kind }) as Topology["edges"][number];

const web = "service:production:shop-web";
const orders = "service:production:orders-api";
const db = "database:production:orders-db";
const pay = "service:production:payments-api";

const map = {
  nodes: [node(web), node(orders), node(db), node(pay)],
  edges: [edge(web, orders), edge(orders, db, "reads"), edge(pay, db), edge(orders, orders)],
} as Topology;

const target: TopologyMapDocument = {
  id: "m1",
  name: "Shop",
  version: 4,
  zones: [{ id: "app", name: "App", kind: "plain", parent: null, x: 0, y: 0, width: 420, height: 300 }],
  blocks: [{ id: "b1", name: "orders-api", kind: "service", link: orders, zone: "app", x: 24, y: 40 }],
  lines: [],
};

describe("adding from the dependency map", () => {
  it("pickedWith_BlockAlone_TakesNoNeighbours", () => {
    expect(pickedWith(map, [orders], { calls: false, callers: false })).toEqual({ blocks: [orders], lines: [] });
  });

  it("pickedWith_CallsAndCallers_TakesTheNeighboursAndTheLinesBetweenThem", () => {
    const picked = pickedWith(map, [orders], { calls: true, callers: true });

    expect(picked.blocks).toEqual([web, orders, db]);
    expect(picked.lines.map((one) => one.id)).toEqual([`${web}->${orders}`, `${orders}->${db}`]);
  });

  it("additionFor_Zone_PlacesTheNewBlocksUnderWhatItHolds", () => {
    const addition = additionFor(target, map, pickedWith(map, [orders], { calls: true, callers: true }), "app");

    expect(addition.version).toBe(4);
    expect(addition.blocks).toEqual([
      { link: web, name: "shop-web", x: 24, y: 154 },
      { link: db, name: "orders-db", x: 218, y: 154 },
    ]);
    expect(addition.lines).toHaveLength(2);
  });

  it("additionFor_NoZone_PlacesThemRightOfTheMap", () => {
    const addition = additionFor(target, map, pickedWith(map, [pay], { calls: false, callers: false }), null);

    expect(addition.blocks).toEqual([{ link: pay, name: "payments-api", x: 242, y: 0 }]);
  });
});
