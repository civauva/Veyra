import { describe, expect, it } from "vitest";

import type { LatencyMap } from "../api/client";
import { bandOf, boundWords, latencyHeat, noUpperBoundMs, pickWords } from "./latencyHeat";

/** Two 5-minute steps over three buckets: up to 100 ms, up to 1 s, and slower. */
const map: LatencyMap = {
  range: "custom",
  bucketSeconds: 300,
  boundsMs: [100, 1000],
  columns: [
    { at: "2026-11-10T11:00:00Z", counts: [10, 2, 0], requests: 12, p95Ms: 100 },
    { at: "2026-11-10T11:05:00Z", counts: [4, 6, 1], requests: 11, p95Ms: null },
  ],
  requests: 23,
  maxCount: 10,
  from: "2026-11-10T11:00:00Z",
  to: "2026-11-10T11:10:00Z",
};

describe("boundWords", () => {
  it("boundWords_Bounds_ReadShort", () => {
    expect(boundWords(250)).toBe("250 ms");
    expect(boundWords(1000)).toBe("1 s");
    expect(boundWords(2500)).toBe("2.5 s");
  });
});

describe("latencyHeat", () => {
  it("latencyHeat_Read_PutsTheSlowestBucketOnTop", () => {
    const heat = latencyHeat(map);

    expect(heat.rows).toEqual([
      { key: "2", label: "1 s+" },
      { key: "1", label: "1 s" },
      { key: "0", label: "100 ms" },
    ]);
    expect(heat.counts).toEqual([
      [0, 1],
      [2, 6],
      [10, 4],
    ]);
  });

  it("latencyHeat_Read_EndsEachColumnAtTheNextOrOneStepOn", () => {
    expect(latencyHeat(map).columns).toEqual([
      { from: "2026-11-10T11:00:00Z", to: "2026-11-10T11:05:00Z" },
      { from: "2026-11-10T11:05:00Z", to: "2026-11-10T11:10:00.000Z" },
    ]);
  });

  it("latencyHeat_P95OnABound_DrawsTheLineAtTheTopOfItsRow", () => {
    // 100 ms is the top of the lowest bucket, the bottom row (2): its top edge is half a row above its middle.
    expect(latencyHeat(map).line.rows).toEqual([1.5, null]);
  });
});

describe("bandOf", () => {
  it("bandOf_Rows_CoversFromTheLowestBucketsFloorToTheHighestsBound", () => {
    expect(bandOf([100, 1000], ["1", "0"])).toEqual({ low: 0, high: 1000 });
    expect(bandOf([100, 1000], ["1"])).toEqual({ low: 100, high: 1000 });
  });

  it("bandOf_TheTopRow_HasNoUpperBound", () => {
    expect(bandOf([100, 1000], ["2"])).toEqual({ low: 1000, high: noUpperBoundMs });
  });

  it("bandOf_NoRows_IsNone", () => {
    expect(bandOf([100, 1000], [])).toBeNull();
  });
});

describe("pickWords", () => {
  it("pickWords_Cells_SayTheWindowTheBandAndTheRequests", () => {
    const pick = { from: "2026-11-10T11:00:00Z", to: "2026-11-10T11:10:00Z", rows: ["1", "2"] };

    expect(pickWords(pick, map)).toBe("11:00–11:10 · over 100 ms · 9 requests");
  });

  it("pickWords_WindowAlone_CountsEveryDuration", () => {
    const pick = { from: "2026-11-10T11:05:00Z", to: "2026-11-10T11:10:00Z", rows: [] };

    expect(pickWords(pick, map)).toBe("11:05–11:10 · 11 requests");
  });
});
