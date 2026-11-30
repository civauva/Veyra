import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { clampZoom, maxZoom, stepZoom, zoomAround, type Scroll } from "./zoomMath";

/** What a zoom canvas reports to its zoom. */
export interface ZoomBinding {
  /** Gives the zoom the canvas's scrolling box, for zooming around a point, or null when it goes. */
  attach: (element: HTMLDivElement | null) => void;
  /** Tells the zoom the fit of the content in its box, as the canvas measures it. */
  setFit: (fit: number) => void;
  /** Tells the zoom whether the canvas zooms at all: a phone may show the content as it is. */
  setActive: (active: boolean) => void;
}

/** The zoom of one canvas: what it is, and how to change it from its buttons or elsewhere. */
export interface Zoom {
  /** The zoom the content is drawn at, 1 for its own size. */
  zoom: number;
  /** Whether the content is fitted to its box, as it opens, rather than zoomed by the person. */
  fitted: boolean;
  /** Whether the canvas zooms; false while it shows its content as it is. */
  active: boolean;
  /** Whether it can zoom out further. */
  canZoomOut: boolean;
  /** Whether it can zoom in further. */
  canZoomIn: boolean;
  /** Zooms to a value, keeping the point `at` (from the canvas's top left corner) in place, or the middle. */
  zoomTo: (next: number, at?: { x: number; y: number }) => void;
  /** Zooms in a step. */
  zoomIn: () => void;
  /** Zooms out a step. */
  zoomOut: () => void;
  /** Fits the content to its box again, and keeps it fitted as the box changes. */
  fit: () => void;
  /** Shows the content at its own size. */
  actualSize: () => void;
  /** For the canvas only. */
  binding: ZoomBinding;
}

/**
 * The zoom of a {@link ZoomCanvas} (VEY-138), held by the screen when its buttons sit apart from the canvas, such as in
 * a tile's header or a toolbar, so they never cover what it shows.
 *
 * @returns The zoom, to pass to the canvas and to {@link ZoomTools}.
 */
export function useZoom(): Zoom {
  // Null while the content is fitted; a number once the person zoomed.
  const [chosen, setChosen] = useState<number | null>(null);
  const [fit, setFit] = useState(1);
  const [active, setActive] = useState(true);
  const view = useRef<HTMLDivElement | null>(null);
  const anchor = useRef<Scroll | null>(null);
  const zoom = chosen === null ? fit : clampZoom(chosen, fit);

  // After a zoom around a point, once the content is drawn at the new zoom, the point is scrolled back where it was.
  useLayoutEffect(() => {
    const box = view.current;

    if (box && anchor.current) {
      box.scrollLeft = anchor.current.left;
      box.scrollTop = anchor.current.top;
      anchor.current = null;
    }
  }, [zoom]);

  const zoomTo = useCallback(
    (next: number, at?: { x: number; y: number }) => {
      const box = view.current;
      const target = clampZoom(next, fit);

      if (box) {
        anchor.current = zoomAround(
          { left: box.scrollLeft, top: box.scrollTop },
          at ?? { x: box.clientWidth / 2, y: box.clientHeight / 2 },
          zoom,
          target,
        );
      }

      setChosen(target);
    },
    [fit, zoom],
  );

  return {
    zoom,
    fitted: chosen === null,
    active,
    canZoomOut: zoom > clampZoom(0, fit) + 0.001,
    canZoomIn: zoom < maxZoom - 0.001,
    zoomTo,
    zoomIn: () => zoomTo(stepZoom(zoom, 1)),
    zoomOut: () => zoomTo(stepZoom(zoom, -1)),
    fit: () => setChosen(null),
    actualSize: () => zoomTo(1),
    binding: {
      attach: (element) => {
        view.current = element;
      },
      setFit,
      setActive,
    },
  };
}
