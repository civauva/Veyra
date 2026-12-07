import { describe, expect, it } from "vitest";

import { templateParts } from "./templateParts";

describe("templateParts", () => {
  it("splits words and holes", () => {
    expect(templateParts("Order {OrderId} paid in {Elapsed:0.0} ms")).toEqual([
      { kind: "text", text: "Order " },
      { kind: "hole", name: "OrderId", raw: "{OrderId}" },
      { kind: "text", text: " paid in " },
      { kind: "hole", name: "Elapsed", raw: "{Elapsed:0.0}" },
      { kind: "text", text: " ms" },
    ]);
  });

  it("reads destructuring, stringifying, alignment, and positions", () => {
    expect(
      templateParts("{@Order}{$Kind}{Name,-10}{0}").map((part) => (part.kind === "hole" ? part.name : "")),
    ).toEqual(["Order", "Kind", "Name", "0"]);
  });

  it("reads doubled braces as braces and keeps what is not a hole as text", () => {
    expect(templateParts("{{literal}} {not a hole} {open")).toEqual([
      { kind: "text", text: "{literal} {not a hole} {open" },
    ]);
  });
});
