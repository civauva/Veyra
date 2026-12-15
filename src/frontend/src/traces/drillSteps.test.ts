import { describe, expect, it } from "vitest";

import { drill, readDrill, writeDrill } from "./drillSteps";
import { orderClick as clicked } from "./testTraces";
import { formatDuration } from "./traceMath";

const ms = formatDuration;

const names = (rows: { name: string }[]) => rows.map((row) => row.name);

describe("drill", () => {
  it("opens on the click, its layers in the order a click lives them", () => {
    const { steps, leaf } = drill(clicked, [], ms);

    expect(leaf).toBeNull();
    expect(steps).toHaveLength(1);
    expect(steps[0]?.title).toBe("Save order");
    expect(steps[0]?.sub).toBe("1.84 s · the click");
    expect(steps[0]?.rows.map((row) => [row.key, row.ms, row.goes])).toEqual([
      ["browser", 930, true],
      ["network", 210, true],
      ["backend", 380, true],
      ["database", 190, true],
      ["other", 130, true],
    ]);
    expect(steps[0]?.rows.find((row) => row.key === "backend")?.inside).toBe("own work in 1 request");
    expect(steps[0]?.rows.find((row) => row.key === "database")?.inside).toBe("3 statements in 2 databases");
  });

  it("opens the backend on the requests it served, each going inside", () => {
    const { steps } = drill(clicked, ["backend"], ms);

    expect(steps[1]?.title).toBe("Backend");
    expect(steps[1]?.sub).toBe("380 ms · 21% of the click");
    expect(steps[1]?.rows.map((row) => [row.name, row.ms, row.goes, row.inside])).toEqual([
      ["POST /api/orders", 700, true, "shop-api · 6 targets inside"],
    ]);
    expect(steps[0]?.picked).toBe("backend");
  });

  it("goes inside a request: its targets, a single call Veyra cannot see into opening its span", () => {
    const { steps } = drill(clicked, ["backend", "a"], ms);
    const inside = steps[2];

    expect(inside?.title).toBe("POST /api/orders");
    expect(inside?.sub).toBe("700 ms · whole request on shop-api");
    expect(inside?.rows.map((row) => [row.name, row.ms, row.goes])).toEqual([
      ["inventory-api", 220, true],
      ["Own code", 150, true],
      ["orders-db", 130, true],
      ["payments-api", 130, false],
      ["stock-db", 60, true],
      ["Network between services", 10, false],
    ]);
    expect(inside?.rows.find((row) => row.name === "payments-api")?.spanId).toBe("i");
    expect(inside?.rows.find((row) => row.name === "orders-db")?.inside).toBe("database · 2 statements");
  });

  it("ends on a statement, the span of its leaf, every step keeping the row picked", () => {
    const { steps, leaf, path } = drill(clicked, ["backend", "a", "database:orders-db", "e"], ms);

    expect(path).toEqual(["backend", "a", "database:orders-db", "e"]);
    expect(steps.map((step) => step.picked)).toEqual(["backend", "a", "database:orders-db", "e"]);
    expect(names(steps[3]?.rows ?? [])).toEqual(["INSERT order_lines", "SELECT orders"]);
    expect(steps[3]?.sub).toBe("130 ms · on sql-prod-01");
    expect(steps[3]?.rows[0]?.inside).toBe("from OrdersService.Save");
    expect(leaf?.span?.spanId).toBe("e");
    expect(leaf?.row.name).toBe("INSERT order_lines");
    expect(leaf?.step).toBe(steps[3]);
  });

  it("goes inside another service's request from its target", () => {
    const { steps } = drill(clicked, ["backend", "a", "service:inventory-api", "g"], ms);

    expect(steps[3]?.rows.map((row) => [row.name, row.goes])).toEqual([["ReserveStock", true]]);
    expect(steps[4]?.title).toBe("ReserveStock");
    expect(names(steps[4]?.rows ?? [])).toEqual(["Own code", "stock-db"]);
  });

  it("opens the database on each database, and a database on its statements", () => {
    const { steps } = drill(clicked, ["database", "database:stock-db"], ms);

    expect(steps[1]?.rows.map((row) => [row.name, row.ms, row.inside])).toEqual([
      ["orders-db", 130, "2 statements"],
      ["stock-db", 60, "1 statement"],
    ]);
    expect(steps[2]?.rows.map((row) => [row.name, row.inside, row.goes])).toEqual([
      ["UPDATE stock", "from ReserveStock", false],
    ]);
  });

  it("opens the browser and the network on the pieces the browser measured, each a leaf", () => {
    const network = drill(clicked, ["network", "piece:TLS handshake"], ms);

    expect(network.steps[1]?.rows.map((row) => [row.name, row.ms, row.goes])).toEqual([
      ["The trip and the wait", 100, false],
      ["TLS handshake", 50, false],
      ["Connecting", 40, false],
      ["Name lookup (DNS)", 20, false],
    ]);
    expect(network.leaf?.row.name).toBe("TLS handshake");
    expect(network.leaf?.span).toBeNull();
    expect(names(drill(clicked, ["browser"], ms).steps[1]?.rows ?? [])).toEqual([
      "Drawing the answer",
      "Before the first call",
    ]);
  });

  it("opens other calls on their target, a single call being its span", () => {
    const { steps } = drill(clicked, ["other"], ms);

    expect(steps[1]?.rows.map((row) => [row.name, row.spanId, row.goes])).toEqual([["payments-api", "i", false]]);
  });

  it("stops at the first step the trace no longer has", () => {
    const { steps, path } = drill(clicked, ["backend", "gone", "e"], ms);

    expect(path).toEqual(["backend"]);
    expect(steps).toHaveLength(2);
    expect(steps[1]?.picked).toBeNull();
  });
});

describe("the drill in the address", () => {
  it("writes each step apart, so a key with a slash or a colon comes back whole", () => {
    const path = ["backend", "a", "database:orders/eu", "e"];

    expect(readDrill(writeDrill(path))).toEqual(path);
    expect(readDrill(null)).toEqual([]);
    expect(writeDrill([])).toBeNull();
  });
});
