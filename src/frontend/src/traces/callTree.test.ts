import { describe, expect, it } from "vitest";

import { callTargets, callTree, endpointOf, insideSentence, pathTo } from "./callTree";
import { orderSpan as span, orderSpans as order } from "./testTraces";

const ms = (value: number) => `${value} ms`;

describe("callTree", () => {
  it("gives each call its own time: its time minus what its children covered", () => {
    const tree = callTree(order, "a");

    expect(tree?.ownMs).toBe(60);
    expect(tree?.children[0]?.ownMs).toBe(40);
    expect(tree?.children[0]?.children[0]?.ownMs).toBe(50);
    expect(tree?.children[0]?.children.map((child) => child.span.name)).toEqual(["OrdersService.Save", "POST /charge"]);
  });

  it("counts children that ran at the same time once", () => {
    const parallel = [
      span("p", null, "GET /home", 0, 100),
      span("q", "p", "one", 10, 50),
      span("r", "p", "two", 20, 50),
    ];

    expect(callTree(parallel, "p")?.ownMs).toBe(40);
  });
});

describe("callTargets", () => {
  it("adds the time up per service, database, outside call, and the network, the largest first", () => {
    const tree = callTree(order, "a");
    const targets = tree ? callTargets(tree) : [];

    expect(targets.map((target) => [target.name, target.kind, target.ms, target.calls])).toEqual([
      ["inventory-api", "service", 220, 1],
      ["shop-api", "code", 150, 3],
      ["orders-db", "database", 130, 2],
      ["payments-api", "outside", 130, 1],
      ["stock-db", "database", 60, 1],
      ["Network between services", "network", 10, 1],
    ]);
    expect(targets.reduce((sum, target) => sum + target.ms, 0)).toBe(700);
    expect(targets[2]?.where).toBe("sql-prod-01");
    expect(targets[2]?.spans.map((one) => one.name)).toEqual(["INSERT order_lines", "SELECT orders"]);
  });
});

describe("insideSentence", () => {
  it("names the largest target, who called it, and the databases together", () => {
    const tree = callTree(order, "a");
    const said = tree ? insideSentence(tree, callTargets(tree), ms) : null;

    expect(said?.lead).toBe("Inside POST /api/orders (700 ms), ");
    expect(said?.target?.name).toBe("inventory-api");
    expect(said?.rest).toBe(
      " took the most: 220 ms, 31%, called from OrdersService.Save. The databases took 190 ms together, in 3 statements.",
    );
  });
});

describe("pathTo and endpointOf", () => {
  it("climbs from a call to the span gone into, and finds the endpoint a server sent", () => {
    expect(pathTo(order, "a", "g").map((one) => one.spanId)).toEqual(["a", "b", "c", "f", "g"]);
    expect(pathTo(order, "g", "a")).toEqual([]);
    expect(endpointOf(order)?.spanId).toBe("a");
  });
});
