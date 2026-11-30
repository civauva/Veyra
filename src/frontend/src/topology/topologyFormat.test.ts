import { describe, expect, it } from "vitest";

import { shopNodes, shopTopology } from "./testTopology";
import { edgeLabel, fitName, formatMs, formatRate, formatShare, nodeFigures, shareTone } from "./topologyFormat";

describe("topologyFormat", () => {
  it("formatRate_Sizes_ReadShort", () => {
    expect(formatRate(210.4)).toBe("210/s");
    expect(formatRate(2.5)).toBe("2.5/s");
    expect(formatRate(3)).toBe("3/s");
    expect(formatRate(1240)).toBe("1.2k/s");
    expect(formatRate(null)).toBe("—");
  });

  it("formatShare_Shares_ReadAsPercentages", () => {
    expect(formatShare(0)).toBe("0%");
    expect(formatShare(0.0004)).toBe("<0.1%");
    expect(formatShare(0.042)).toBe("4.2%");
    expect(formatShare(0.25)).toBe("25%");
    expect(formatShare(null)).toBe("—");
  });

  it("formatMs_Durations_ReadInMsOrSeconds", () => {
    expect(formatMs(84)).toBe("84ms");
    expect(formatMs(1840)).toBe("1.84s");
    expect(formatMs(1800)).toBe("1.8s");
    expect(formatMs(null)).toBe("—");
  });

  it("shareTone_Thresholds_AmberFromOnePercentRedFromFive", () => {
    expect(shareTone(0.009)).toBe("ok");
    expect(shareTone(0.01)).toBe("warn");
    expect(shareTone(0.05)).toBe("bad");
  });

  it("edgeLabel_Edges_ShowRateErrorsAndFailing", () => {
    const [shopToStorefront, , , storefrontToCatalog] = shopTopology.edges;
    const failing = shopTopology.edges.find((edge) => edge.health === "failing");
    const reads = shopTopology.edges.find((edge) => edge.kind === "reads");
    const runsOn = shopTopology.edges.find((edge) => edge.kind === "runs-on");

    expect(shopToStorefront && edgeLabel(shopToStorefront)).toBe("210/s · 0.1%");
    expect(storefrontToCatalog && edgeLabel(storefrontToCatalog)).toBe("180/s");
    expect(failing && edgeLabel(failing)).toBe("140/s · 6.2% err");
    expect(reads && edgeLabel(reads)).toBe("reads");
    expect(runsOn && edgeLabel(runsOn)).toBeNull();
  });

  it("nodeFigures_Kinds_ShowWhatSaysTheyAreHealthy", () => {
    expect(nodeFigures(shopNodes.orders)).toEqual({ text: "p95 1.84s · 4.2%", tone: "warn" });
    expect(nodeFigures(shopNodes.catalogDb)).toEqual({ text: "400 calls/s", tone: "ok" });
    expect(nodeFigures(shopNodes.shopWeb).text).toBe("256/s · 0.1%");
    expect(nodeFigures(shopNodes.app01, 2).text).toBe("2 blocks run here");
    expect(nodeFigures(shopNodes.agent, 1).text).toBe("reads 1 database");
    expect(nodeFigures({ ...shopNodes.catalogDb, declared: true }).text).toBe("no telemetry");
  });

  it("fitName_LongName_IsCutWithAnEllipsis", () => {
    expect(fitName("orders-api", 100, 12.5)).toBe("orders-api");
    expect(fitName("a-very-long-service-name-indeed", 100, 12.5)).toMatch(/…$/);
  });
});
