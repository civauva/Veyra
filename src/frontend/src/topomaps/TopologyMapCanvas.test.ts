import { describe, expect, it } from "vitest";

import { resizedBy } from "./TopologyMapCanvas";

const least = { width: 120, height: 60 };
const most = { width: 600, height: 400 };

describe("resizedBy", () => {
  it("resizedBy_WestPastTheLargest_KeepsTheRightEdge", () => {
    expect(resizedBy({ x: 400, y: 0, width: 240, height: 90 }, "w", -500, 0, least, most)).toEqual({
      x: 40,
      y: 0,
      width: 600,
      height: 90,
    });
  });

  it("resizedBy_WestPastTheMapsEdge_StopsThereKeepingTheRightEdge", () => {
    expect(resizedBy({ x: 100, y: 0, width: 170, height: 90 }, "w", -200, 0, least, most)).toEqual({
      x: 0,
      y: 0,
      width: 270,
      height: 90,
    });
  });

  it("resizedBy_NorthBelowTheSmallest_KeepsTheBottomEdge", () => {
    expect(resizedBy({ x: 0, y: 100, width: 170, height: 90 }, "n", 0, 80, least, most)).toEqual({
      x: 0,
      y: 130,
      width: 170,
      height: 60,
    });
  });
});
