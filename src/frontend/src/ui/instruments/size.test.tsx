import { act, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InstrumentPair } from "./InstrumentPair";
import { stepBounds, stepsFor, stepWidth, useInstrumentHeight, useSteps } from "./size";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("size", () => {
  it("stepsFor_Width_AsksForAStepPerSixPixelsWithinTheBounds", () => {
    expect(stepsFor(600)).toBe(100);
    expect(stepsFor(30)).toBe(stepBounds.least);
    expect(stepsFor(2400)).toBe(stepBounds.most);
  });

  it("stepWidth_Window_TakesTheServersStepsAsMetricWindowDoes", () => {
    const hour = 3_600_000;

    expect(stepWidth(3 * hour, 180)).toBe(60_000);
    expect(stepWidth(6 * hour, 100)).toBe(5 * 60_000);
    expect(stepWidth(24 * hour, 180)).toBe(hour);
    expect(stepWidth(7 * 24 * hour, 100)).toBe(3 * hour);
    expect(stepWidth(30 * 24 * hour, 12)).toBe(24 * hour);
  });

  it("useSteps_Unmeasured_AsksForTheDesktopWidthsSteps", () => {
    const { result } = renderHook(() => useSteps());

    expect(result.current.steps).toBe(100);
    expect(result.current.width).toBe(600);
  });

  it("useSteps_NoResizeObserver_SaysItIsMeasuredAtOnce", () => {
    // Where nothing can be measured, as in a component test, the fallback width is all there will be.
    expect(renderHook(() => useSteps()).result.current.measured).toBe(true);
  });

  it("useSteps_BeforeTheFirstMeasure_SaysSoAndThenGivesTheMeasuredSteps", () => {
    let report: ResizeObserverCallback = () => undefined;

    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          report = callback;
        }

        observe() {}

        disconnect() {}
      },
    );

    const seen: { measured: boolean; steps: number }[] = [];

    /** A plot that records what useSteps said on each render. */
    function Plot() {
      const { ref, steps, measured } = useSteps<HTMLDivElement>(6);

      seen.push({ measured, steps });

      return <div ref={ref} />;
    }

    render(<Plot />);
    expect(seen.at(-1)).toEqual({ measured: false, steps: 100 });

    act(() => report([{ contentRect: { width: 840, height: 200 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(seen.at(-1)).toEqual({ measured: true, steps: 140 });
  });

  it("useInstrumentHeight_TallWindow_GrowsUpToTheLimit", () => {
    window.innerHeight = 1440;
    expect(renderHook(() => useInstrumentHeight(170, 300)).result.current).toBe(300);
    expect(renderHook(() => useInstrumentHeight(170, 600)).result.current).toBe(490);
    expect(renderHook(() => useInstrumentHeight(170)).result.current).toBe(170);
    window.innerHeight = 768;
  });

  it("InstrumentPair_TwoInstruments_SitInOnePairWithTheColumnsAsked", () => {
    const { container } = render(
      <InstrumentPair columns="2fr 1fr">
        <p>Heat map</p>
        <p>Table</p>
      </InstrumentPair>,
    );

    const pair = container.querySelector(".ins-pair") as HTMLElement;
    expect(pair.children).toHaveLength(2);
    expect(pair.style.getPropertyValue("--ins-pair-columns")).toBe("2fr 1fr");
  });
});
