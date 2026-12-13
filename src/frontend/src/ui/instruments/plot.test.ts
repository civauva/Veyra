import { describe, expect, it } from "vitest";

import { gappedPath, smoothPath, thinned, tickIndexes } from "./plot";

describe("plot", () => {
  it("smoothPath_Run_CurvesThroughEachPointWithoutOvershooting", () => {
    const path = smoothPath([
      [0, 10],
      [10, 10],
      [20, 0],
    ]);

    expect(path.startsWith("M0.0 10.0 C")).toBe(true);
    expect(path.match(/C/g)).toHaveLength(2);
    expect(path.endsWith("20.0 0.0")).toBe(true);
    // A flat stretch stays flat and a fall never dips below where it ends: no swing above 10 or below 0.
    const ys = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((match) => Number(match[2]));
    expect(Math.max(...ys)).toBeLessThanOrEqual(10);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
  });

  it("smoothPath_OnePoint_IsAMoveOnly", () => {
    expect(smoothPath([[5, 5]])).toBe("M5.0 5.0");
  });

  it("thinned_GroupsOfMoments_KeepTheirMeanLowestAndHighestAndTheGaps", () => {
    expect(thinned([1, 3, null, null, 5, 7], 2)).toEqual([
      { at: 0.5, mean: 2, low: 1, high: 3 },
      null,
      { at: 4.5, mean: 6, low: 5, high: 7 },
    ]);
  });

  it("tickIndexes_RoomForSome_SpreadsThemFromFirstToLast", () => {
    expect(tickIndexes(25, 440, 7)).toEqual([0, 8, 16, 24]);
    expect(tickIndexes(25, 2000, 7)).toHaveLength(7);
    expect(tickIndexes(25, 50, 7)).toEqual([0, 24]);
  });

  it("tickIndexes_FewerThanTwoMoments_HasNone", () => {
    expect(tickIndexes(1, 800, 7)).toEqual([]);
  });

  it("gappedPath_GapsAndRuns_BreakTheLineAndJoinEachRun", () => {
    expect(
      gappedPath([
        [[0, 10]],
        [[5, 20]],
        null,
        [
          [15, 30],
          [20, 30],
        ],
      ]),
    ).toBe("M0.0 10.0 L5.0 20.0 M15.0 30.0 L20.0 30.0");
  });
});
