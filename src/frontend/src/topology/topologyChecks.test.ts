import { describe, expect, it } from "vitest";

import type { TopologyNode } from "../api/types";
import { shopNodes } from "./testTopology";
import { parseNodeId } from "./topologyCatalog";
import { nodeFigures } from "./topologyFormat";
import { iconOf } from "./TopologyParts";

/** An uptime check on the map (ADR 0049), made from a block of the shop's map. */
function check(state: TopologyNode["check"]): TopologyNode {
  return {
    ...shopNodes.shopWeb,
    id: "check:production:Shop",
    kind: "check",
    name: "Shop",
    label: "HTTP(S) check",
    href: "/checks/0195a000-0000-7000-8000-000000000001",
    check: state,
  };
}

describe("uptime checks on the map", () => {
  it("nodeFigures_Check_SaysItsStateInItsTone", () => {
    expect(nodeFigures(check("down"))).toEqual({ text: "down", tone: "bad" });
    expect(nodeFigures(check("up"))).toEqual({ text: "up", tone: "ok" });
    expect(nodeFigures(check("waiting")).tone).toBe("warn");
    expect(nodeFigures(check("paused")).text).toBe("paused");
  });

  it("iconOf_Check_IsItsOwnPicture", () => {
    expect(iconOf(check("up"))).toBe("check");
  });

  it("parseNodeId_CheckId_KeepsItsKind", () => {
    expect(parseNodeId("check:production:Shop").kind).toBe("check");
  });
});
