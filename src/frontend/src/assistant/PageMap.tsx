import { useEffect, useState } from "react";

import { onPage, partElement } from "./AssistantMarks";
import { partColour, type AssistantPartSpec } from "./entry";

/** Where a part sits on the page, in the page's own pixels from its top left corner. */
export interface PartBox {
  /** From the page's left edge. */
  x: number;
  /** From the page's top, scrolled or not. */
  y: number;
  /** Its width. */
  width: number;
  /** Its height. */
  height: number;
}

/** The page as measured: its whole size, the part of it in view, and where each part sits. */
export interface PageMeasure {
  /** The page's whole width. */
  width: number;
  /** The page's whole height, all of it, not only what is in view. */
  height: number;
  /** The part of the page in view now. */
  view: PartBox;
  /** Each part's place, by its ID; null when the part is not on the page now. */
  boxes: Record<string, PartBox | null>;
}

/**
 * The element whose scrolling moves the page: the nearest ancestor that scrolls, or the document.
 *
 * @param element - An element of the page.
 * @returns The element that scrolls it.
 */
function scroller(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;

    if ((overflow === "auto" || overflow === "scroll") && parent.scrollHeight > parent.clientHeight) {
      return parent;
    }
  }

  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/**
 * Measures the page and its parts from where they are drawn now.
 *
 * @param parts - The parts the view shows.
 * @returns The measure, or null when no part is on the page yet.
 */
export function measurePage(parts: AssistantPartSpec[]): PageMeasure | null {
  const first = parts.map((part) => partElement(part.id)).find((element) => element !== null);

  if (!first) {
    return null;
  }

  const root = scroller(first);
  const whole = root === document.scrollingElement || root === document.documentElement;
  const origin = whole ? { left: 0, top: 0 } : root.getBoundingClientRect();
  const view: PartBox = {
    x: root.scrollLeft,
    y: root.scrollTop,
    width: whole ? window.innerWidth : root.clientWidth,
    height: whole ? window.innerHeight : root.clientHeight,
  };
  const boxes: Record<string, PartBox | null> = {};

  for (const part of parts) {
    const element = partElement(part.id);

    if (element && onPage(part.id)) {
      const rect = element.getBoundingClientRect();

      boxes[part.id] = {
        x: rect.left - origin.left + root.scrollLeft,
        y: rect.top - origin.top + root.scrollTop,
        width: rect.width,
        height: rect.height,
      };
    } else {
      boxes[part.id] = null;
    }
  }

  // The page's width is what is in view and what its parts reach: an element wider than the page inside it, such as
  // a chart drawn past its frame, would otherwise widen the miniature beyond the page the person sees.
  const reach = Object.values(boxes).reduce((right, box) => (box ? Math.max(right, box.x + box.width) : right), 0);

  return {
    width: Math.max(view.x + view.width, reach),
    height: Math.max(root.scrollHeight, view.height),
    view,
    boxes,
  };
}

/**
 * The page measured while the panel shows it, and again as the page scrolls, resizes, or fills in as its data arrives.
 *
 * @param parts - The parts the view shows.
 * @param active - Whether to measure; the closed panel measures nothing.
 * @returns The measure, or null before any part is on the page.
 */
export function usePageMeasure(parts: AssistantPartSpec[], active: boolean): PageMeasure | null {
  const [measure, setMeasure] = useState<PageMeasure | null>(null);

  useEffect(() => {
    if (!active) {
      return;
    }

    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setMeasure(measurePage(parts)));
    };

    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);

    // A page fills in as its reads arrive, and a tile opens or closes: a slow look again catches what no event says.
    const timer = window.setInterval(update, 1000);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      window.clearInterval(timer);
    };
  }, [parts, active]);

  return measure;
}

/** Props for {@link PageMap}. */
export interface PageMapProps {
  /** The parts the view shows, in reading order. */
  parts: AssistantPartSpec[];
  /** The page as measured. */
  measure: PageMeasure;
  /** The part pointed at or walked to, drawn stronger; null for none. */
  lit: string | null;
  /** Called with a part pointed at, or null when the pointer leaves it. */
  onPoint: (id: string | null) => void;
  /** Called with a part clicked. */
  onPick: (id: string) => void;
}

/** The miniature's width in pixels, the panel's inner width. */
const mapWidth = 344;

/** Its tallest, so a long page does not push the list out of sight. */
const mapTallest = 230;

/**
 * A miniature of the page (ADR 0070): its outline, the part of it in view, and each part drawn where it sits in its
 * colour and number, as the list below names them. Pointing at a part outlines it on the page; clicking walks to it.
 * The list is the way by keyboard and screen reader, so the drawing is hidden from them.
 *
 * @param props - The parts, the measure, and what pointing and clicking do.
 */
export function PageMap({ parts, measure, lit, onPoint, onPick }: PageMapProps) {
  const scale = Math.min(mapWidth / measure.width, mapTallest / measure.height);
  const width = Math.round(measure.width * scale);
  const height = Math.max(Math.round(measure.height * scale), 60);
  const radius = 8 / scale;

  return (
    <svg
      className="as-map"
      width={width}
      height={height}
      viewBox={`0 0 ${measure.width} ${measure.height}`}
      aria-hidden="true"
      data-assistant-map
    >
      <rect className="as-map-page" x={0} y={0} width={measure.width} height={measure.height} rx={6 / scale} />
      <rect
        className="as-map-view"
        x={measure.view.x}
        y={measure.view.y}
        width={measure.view.width}
        height={measure.view.height}
        rx={4 / scale}
      />
      {parts.map((part, index) => {
        const box = measure.boxes[part.id];

        if (!box) {
          return null;
        }

        const colour = partColour(index);
        const x = Math.max(box.x, 0);
        const y = Math.max(box.y, 0);
        const centreX = x + Math.min(radius * 1.4, box.width / 2);
        const centreY = y + Math.min(radius * 1.4, box.height / 2);

        return (
          <g
            key={part.id}
            className={lit === part.id ? "as-map-part lit" : "as-map-part"}
            style={{ color: colour }}
            onMouseEnter={() => onPoint(part.id)}
            onMouseLeave={() => onPoint(null)}
            onClick={() => onPick(part.id)}
            data-part={part.id}
          >
            <rect
              x={x}
              y={y}
              width={Math.max(box.width, 2 / scale)}
              height={Math.max(box.height, 2 / scale)}
              rx={4 / scale}
            />
            <circle cx={centreX} cy={centreY} r={radius} />
            <text x={centreX} y={centreY} fontSize={radius * 1.25} dy="0.35em" textAnchor="middle">
              {index + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
