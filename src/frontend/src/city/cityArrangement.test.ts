import { describe, expect, it } from "vitest";

import { mapMoveOf, unitX, unitY } from "./cityArrangement";

describe("cityArrangement", () => {
  it("turns a move on the ground into the same move on the map", () => {
    expect(mapMoveOf({ x: 3, y: 3 })).toEqual({ x: 3 * unitX, y: 3 * unitY });
    expect(mapMoveOf({ x: 3, y: 0 }).x).toBeCloseTo(220);
  });
});
