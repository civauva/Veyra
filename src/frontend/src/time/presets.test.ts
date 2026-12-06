import { describe, expect, it } from "vitest";

import { presetLengthMs, presetWindow } from "./presets";

describe("presets", () => {
  it("presetLengthMs_EachPreset_IsItsLength", () => {
    expect(presetLengthMs["15m"]).toBe(15 * 60_000);
    expect(presetLengthMs["24h"]).toBe(86_400_000);
    expect(presetLengthMs["30d"]).toBe(30 * 86_400_000);
  });

  it("presetWindow_Preset_EndsNow", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");

    expect(presetWindow("1h", now)).toEqual({ from: "2026-12-03T11:00:00.000Z", to: "2026-12-03T12:00:00.000Z" });
  });
});
