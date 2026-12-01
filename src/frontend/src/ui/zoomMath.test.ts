import { describe, expect, it } from "vitest";

import { boxHeight, clampZoom, fitZoom, maxZoom, minZoom, stepZoom, zoomAround } from "./zoomMath";

describe("zoomMath", () => {
  it("fitZoom_SmallContent_NeverGrowsAboveActualSize", () => {
    // A map of three blocks in a wide tile stays at its own size instead of being blown up.
    expect(fitZoom({ width: 400, height: 200 }, { width: 1200, height: 600 })).toBe(1);
  });

  it("fitZoom_WideContent_ShrinksToTheWidth", () => {
    expect(fitZoom({ width: 2000, height: 400 }, { width: 1000, height: 600 })).toBe(0.5);
  });

  it("fitZoom_TallContent_ShrinksToTheHeight", () => {
    expect(fitZoom({ width: 800, height: 1200 }, { width: 1000, height: 300 })).toBe(0.25);
  });

  it("fitZoom_NoHeightLimit_FitsTheWidthOnly", () => {
    expect(fitZoom({ width: 2000, height: 4000 }, { width: 1000, height: Infinity })).toBe(0.5);
  });

  it("fitZoom_HugeContent_GoesBelowTheSmallestStepSoItAlwaysFits", () => {
    expect(fitZoom({ width: 10_000, height: 100 }, { width: 1000, height: 600 })).toBe(0.1);
  });

  it("fitZoom_NoRoomYet_IsActualSize", () => {
    expect(fitZoom({ width: 800, height: 400 }, { width: 0, height: 600 })).toBe(1);
  });

  it("boxHeight_ContentShorterThanTheLimit_ShrinksTheBoxToIt", () => {
    expect(boxHeight({ width: 400, height: 180 }, 1, 300)).toBe(180);
  });

  it("boxHeight_ContentTallerThanTheLimit_KeepsTheLimit", () => {
    expect(boxHeight({ width: 400, height: 900 }, 1, 300)).toBe(300);
  });

  it("boxHeight_UsesTheFittedSize", () => {
    expect(boxHeight({ width: 2000, height: 400 }, 0.5, Infinity)).toBe(200);
  });

  it("stepZoom_In_GoesToTheNextStep", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(0.62, 1)).toBe(0.67);
  });

  it("stepZoom_Out_GoesToThePreviousStep", () => {
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(0.62, -1)).toBe(0.5);
  });

  it("stepZoom_JustBelowAStep_SkipsTheStepThatWouldLookTheSame", () => {
    expect(stepZoom(0.665, 1)).toBe(0.75);
    expect(stepZoom(0.505, -1)).toBe(0.33);
  });

  it("stepZoom_AtTheLargest_StaysThere", () => {
    expect(stepZoom(maxZoom, 1)).toBe(maxZoom);
  });

  it("stepZoom_BelowTheSmallestStep_KeepsZoomingOut", () => {
    // A large map fits below every step; zooming out still makes it smaller, and the limit is clampZoom's.
    expect(stepZoom(minZoom, -1)).toBeCloseTo(minZoom * 0.8);
  });

  it("clampZoom_KeepsWithinTheLimits", () => {
    expect(clampZoom(5, 0.5)).toBe(maxZoom);
    expect(clampZoom(0.01, 0.5)).toBe(minZoom);
  });

  it("clampZoom_FitBelowTheSmallestStep_AllowsHalfTheFit", () => {
    expect(clampZoom(0.01, 0.1)).toBe(0.05);
  });

  it("zoomOut_FromAFitAtOrBelowAQuarter_StillMakesItSmaller", () => {
    // The bug of 0.5.13: a map fitted at 24% could not be zoomed out, as the fit was the smallest zoom.
    for (const fit of [0.25, 0.24, 0.12, 0.08]) {
      expect(clampZoom(stepZoom(fit, -1), fit)).toBeLessThan(fit - 0.005);
    }
  });

  it("zoomAround_KeepsThePointUnderThePointer", () => {
    // The content point at 300 px from the left, under the pointer at 100 px in the box, at zoom 1 scrolled by 200.
    const scroll = zoomAround({ left: 200, top: 0 }, { x: 100, y: 0 }, 1, 2);

    // At zoom 2 that point is at 600 px, and it must still be 100 px into the box.
    expect(scroll.left).toBe(500);
    expect(scroll.top).toBe(0);
  });
});
