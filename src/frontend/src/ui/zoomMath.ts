/** A width and a height, in CSS pixels. */
export interface Size {
  /** Its width. */
  width: number;
  /** Its height. */
  height: number;
}

/** How far a canvas scrolls, in CSS pixels. */
export interface Scroll {
  /** From the left. */
  left: number;
  /** From the top. */
  top: number;
}

/** The zoom the buttons and the keyboard step through, smallest to largest. */
export const zoomSteps = [0.1, 0.15, 0.2, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2] as const;

/**
 * The smallest step. A drawing fitted below it may still be zoomed out to half its fit (VEY-140), so zooming out
 * always makes it smaller.
 */
export const minZoom: number = zoomSteps[0];

/** The largest zoom, the last step. */
export const maxZoom: number = zoomSteps[12];

/**
 * The zoom at which the content fits its room, never above its own size: a small environment is drawn as it is,
 * not blown up to the width of a wide tile.
 *
 * @param content - The content's size at 100%.
 * @param room - The room for it; an infinite height fits the width only.
 * @returns The zoom, at most 1.
 */
export function fitZoom(content: Size, room: Size): number {
  if (room.width <= 0 || content.width <= 0 || content.height <= 0) {
    return 1;
  }

  return Math.min(1, room.width / content.width, room.height / content.height);
}

/**
 * The height of the canvas: the content's height at the zoom, at most the limit, so a box is no taller than what it
 * shows.
 *
 * @param content - The content's size at 100%.
 * @param zoom - The zoom it is shown at, usually its fit.
 * @param limit - The most the canvas may take; infinite for no limit.
 * @returns The height in CSS pixels.
 */
export function boxHeight(content: Size, zoom: number, limit: number): number {
  return Math.min(limit, Math.ceil(content.height * zoom));
}

/**
 * The next zoom step in or out from where the canvas is.
 *
 * @param zoom - The zoom now, which need not be a step.
 * @param direction - 1 to zoom in, -1 to zoom out.
 * @returns The step; past the largest, the largest; below the smallest, a fifth smaller, as far as
 *   {@link clampZoom} allows.
 */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  // A step must look different: from a fit of 66.5%, zooming in to 67% would seem to do nothing.
  const next =
    direction > 0
      ? zoomSteps.find((one) => one > zoom + 0.01)
      : [...zoomSteps].reverse().find((one) => one < zoom - 0.01);

  return next ?? (direction > 0 ? maxZoom : zoom * 0.8);
}

/**
 * A zoom kept within the limits: at most the largest step, and at least the smallest step or half the fit, whichever
 * is smaller, so a drawing fitted below every step can still be zoomed out (VEY-140).
 *
 * @param zoom - The zoom asked for.
 * @param fit - The zoom at which the content fits.
 * @returns The zoom within the limits.
 */
export function clampZoom(zoom: number, fit: number): number {
  return Math.min(maxZoom, Math.max(Math.min(minZoom, fit / 2), zoom));
}

/**
 * Where to scroll after zooming, so the point under the pointer stays under it.
 *
 * @param scroll - The scroll before.
 * @param pointer - The pointer, from the canvas's top left corner.
 * @param from - The zoom before.
 * @param to - The zoom after.
 * @returns The scroll after.
 */
export function zoomAround(scroll: Scroll, pointer: { x: number; y: number }, from: number, to: number): Scroll {
  const ratio = to / from;

  return {
    left: (scroll.left + pointer.x) * ratio - pointer.x,
    top: (scroll.top + pointer.y) * ratio - pointer.y,
  };
}
