import { describe, expect, it } from "vitest";

import { gappedPath, tickIndexes } from "./plot";

describe("plot", () => {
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
