import { useEffect, useRef, useState, type RefObject } from "react";

/** A measured box, in whole pixels. */
export interface BoxSize {
  /** Its width. */
  width: number;
  /** Its height. */
  height: number;
  /**
   * Whether the box has been measured yet; until then the size is the fallback. True at once where nothing can be
   * measured, as in a component test. A chart that reads for its size waits for it, so it reads once.
   */
  measured: boolean;
}

/**
 * The size of an element's box, following it as it resizes. An instrument draws on top of its box rather than in its
 * flow, so the box takes its size from the page alone and drawing at that size never grows it. Falls back to a desktop
 * width and no extra height where nothing is measured, as in a component test.
 *
 * @param element - The box.
 * @returns Its width and height.
 */
export function useBoxSize(element: RefObject<HTMLElement | null>): BoxSize {
  const [size, setSize] = useState<BoxSize>(() => ({
    width: 600,
    height: 0,
    measured: typeof ResizeObserver === "undefined",
  }));

  useEffect(() => {
    const target = element.current;

    if (!target || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) {
        setSize({
          width: Math.round(entry.contentRect.width),
          height: Math.floor(entry.contentRect.height),
          measured: true,
        });
      } else {
        // A box with no width, such as one hidden, keeps the fallback, but has been measured all the same.
        setSize((current) => (current.measured ? current : { ...current, measured: true }));
      }
    });
    observer.observe(target);

    return () => observer.disconnect();
  }, [element]);

  return size;
}

/**
 * The height of the window, following it as it resizes.
 *
 * @returns The inner height in pixels.
 */
export function useWindowHeight(): number {
  const [height, setHeight] = useState(() => (typeof window === "undefined" ? 900 : window.innerHeight));

  useEffect(() => {
    const follow = () => setHeight(window.innerHeight);

    window.addEventListener("resize", follow);

    return () => window.removeEventListener("resize", follow);
  }, []);

  return height;
}

/** The share of the window's height an instrument takes before it reaches its limit. */
export const heightShare = 0.34;

/**
 * How tall an instrument draws (ADR 0058, full page): a share of the window's height, never below its least height
 * and never above its limit, so a tall screen shows more detail rather than more empty space.
 *
 * @param least - The least height in pixels.
 * @param tallest - The limit in pixels; the instrument keeps its least height when left out.
 * @returns The height to draw.
 */
export function useInstrumentHeight(least: number, tallest?: number): number {
  const window = useWindowHeight();

  if (tallest === undefined) {
    return least;
  }

  return Math.round(Math.min(Math.max(least, window * heightShare), Math.max(least, tallest)));
}

/**
 * The bounds of how many steps a chart asks the server for. The server answers at most 180 points for a detail chart
 * (`MetricWindow.DetailPoints`) from the rollups of ADR 0015, so asking for more draws nothing more; fewer than 12
 * steps no longer show a shape.
 */
export const stepBounds = { least: 12, most: 180 } as const;

/** The width one step takes at least, in pixels, so bars and cells stay apart and can be pointed at. */
export const pixelsPerStep = 6;

/** The steps the server reads: whole minutes up to six hours, whole hours beyond (ADR 0015, `MetricWindow`). */
const minuteSteps = [1, 5, 15, 30].map((minutes) => minutes * 60_000);
const hourSteps = [1, 3, 6, 12, 24].map((hours) => hours * 3_600_000);
const minutesUpTo = 6 * 3_600_000;

/**
 * How many steps a chart this wide has room for, within {@link stepBounds}.
 *
 * @param width - The plot's width in pixels.
 * @param perStep - The least width of one step in pixels.
 * @returns The number of steps to ask for.
 */
export function stepsFor(width: number, perStep: number = pixelsPerStep): number {
  return Math.max(stepBounds.least, Math.min(stepBounds.most, Math.floor(width / perStep)));
}

/**
 * The width of one step for a window and a number of steps, from the steps the server reads (ADR 0015): the shortest
 * of 1, 5, 15, or 30 minutes up to six hours, or of 1, 3, 6, 12, or 24 hours beyond, that gives no more steps than
 * asked. It is the same rule as the server's `MetricWindow.StepFor`, so a chart can say its step before it asks.
 *
 * @param lengthMs - How long the window is, in milliseconds.
 * @param steps - The most steps.
 * @returns The width of one step in milliseconds.
 */
export function stepWidth(lengthMs: number, steps: number): number {
  const ladder = lengthMs <= minutesUpTo ? minuteSteps : hourSteps;

  return ladder.find((step) => lengthMs / step <= steps) ?? (ladder.at(-1) as number);
}

/** What {@link useSteps} gives a chart. */
export interface Steps<T extends HTMLElement> {
  /** Put on the plot's box, which is measured. */
  ref: RefObject<T | null>;
  /** How many steps to ask the server for, within {@link stepBounds}. */
  steps: number;
  /** The measured width in pixels. */
  width: number;
  /** Whether the width has been measured; a chart that asks the server for its steps waits for it, to ask once. */
  measured: boolean;
}

/**
 * How many steps a chart should ask the server for, from its measured pixel width (ADR 0058, full page): as many as
 * it has room for, within {@link stepBounds}. Charts send it as the request's `steps`, or pick their step with
 * {@link stepWidth}; the number changes only when the width does.
 *
 * @param perStep - The least width of one step in pixels.
 * @returns The box to measure and the steps.
 *
 * @example
 * const { ref, steps } = useSteps<HTMLDivElement>();
 * const data = useRouteHeat(service, window, steps);
 * return <div ref={ref}><HeatMap … /></div>;
 */
export function useSteps<T extends HTMLElement = HTMLDivElement>(perStep: number = pixelsPerStep): Steps<T> {
  const ref = useRef<T>(null);
  const { width, measured } = useBoxSize(ref);

  return { ref, steps: stepsFor(width, perStep), width, measured };
}
