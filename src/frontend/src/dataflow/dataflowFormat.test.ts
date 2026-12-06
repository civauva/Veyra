import { describe, expect, it } from "vitest";

import {
  agoWords,
  flowWidth,
  fullShare,
  lagParts,
  lagState,
  moveSeconds,
  recordNoun,
  recordRate,
  senderCount,
  shortRecords,
  storeSize,
  workHref,
} from "./dataflowFormat";

describe("dataflowFormat", () => {
  it("recordRate_Rates_ReadToThreeDigitsAsTheMockup", () => {
    expect(recordRate(4700)).toBe("4.70k");
    expect(recordRate(4690)).toBe("4.69k");
    expect(recordRate(12_400)).toBe("12.4k");
    expect(recordRate(250_000)).toBe("250k");
    expect(recordRate(1_200_000)).toBe("1.20M");
    expect(recordRate(850)).toBe("850");
    expect(recordRate(0.4)).toBe("0.4");
    expect(recordRate(0)).toBe("0");
  });

  it("shortRecords_Counts_DropATrailingZero", () => {
    expect(shortRecords(11_500)).toBe("11.5k");
    expect(shortRecords(50_000)).toBe("50k");
    expect(shortRecords(4000)).toBe("4k");
    expect(shortRecords(120)).toBe("120");
  });

  it("storeSize_Sizes_KeepOneDecimalBelow100", () => {
    const gigabyte = 1024 ** 3;

    expect(storeSize(41.2 * gigabyte)).toBe("41.2 GB");
    expect(storeSize(22 * gigabyte)).toBe("22.0 GB");
    expect(storeSize(312 * 1024 ** 2)).toBe("312 MB");
    expect(storeSize(null)).toBe("—");
  });

  it("fullShare_AlmostEmptyQueue_NeverReadsEmpty", () => {
    expect(fullShare(0.91)).toBe("91%");
    expect(fullShare(0.001)).toBe("<1%");
    expect(fullShare(0)).toBe("0%");
  });

  it("lagParts_Lag_ReadsInSecondsThenMinutes", () => {
    expect(lagParts(0.4)).toEqual({ value: "0.4", unit: "s" });
    expect(lagParts(42)).toEqual({ value: "42", unit: "s" });
    expect(lagParts(150)).toEqual({ value: "2.5", unit: "min" });
    expect(lagParts(null)).toEqual({ value: "—", unit: "" });
    expect([lagState(0.4), lagState(12), lagState(45), lagState(null)]).toEqual([
      "ok",
      "caution",
      "warning",
      "unknown",
    ]);
  });

  it("words_SingularAndPlural_ReadAsPeopleSayThem", () => {
    expect(recordNoun("traces", 120)).toBe("spans");
    expect(recordNoun("metrics", 1)).toBe("point");
    expect(recordNoun(null, 0)).toBe("records");
    expect(senderCount("sdk", 6)).toBe("6 services");
    expect(senderCount("collector", 1)).toBe("1 host");
    expect(agoWords("2026-11-30T09:59:56Z", "2026-11-30T10:00:00Z")).toBe("4 s ago");
    expect(agoWords("2026-11-30T09:00:00Z", "2026-11-30T10:00:00Z")).toBe("1 h ago");
  });

  it("flowWidth_Rates_ScaleFromATrickleToTheBusiest", () => {
    expect(flowWidth(2400, 2400)).toBe(5);
    expect(flowWidth(85, 2400)).toBeGreaterThan(1.5);
    expect(flowWidth(85, 2400)).toBeLessThan(flowWidth(1900, 2400));
    expect(flowWidth(0, 2400)).toBe(1);
  });

  it("workHref_KnownWork_OpensItsScreen", () => {
    expect(workHref("notification-delivery")).toBe("/notifications");
    expect(workHref("storage-maintenance")).toBe("/settings?section=Data");
    expect(workHref("something-new")).toBeNull();
  });

  it("moveSeconds_Rates_MoveFasterTheBusierTheLine", () => {
    expect(moveSeconds(1000, 1000)).toBe(0.5);
    expect(moveSeconds(250, 1000)).toBe(1);
    expect(moveSeconds(1, 1000)).toBe(1.5);
    expect(moveSeconds(5000, 1000)).toBe(0.5);
  });
});
