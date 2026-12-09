import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { useZoom, type Zoom } from "./useZoom";
import { boxHeight, fitZoom, type Size } from "./zoomMath";
import "./zoomCanvas.css";

/** Props for {@link ZoomCanvas}. */
export interface ZoomCanvasProps {
  /** What the canvas shows, such as "Dependency map": it names the canvas for screen readers. */
  label: string;
  /**
   * The content's size at 100%, when the caller knows it, as a drawing does. The children are then a function that
   * draws at the zoom it is given, so lines and text stay sharp. Without it, the content is measured and scaled.
   */
  size?: Size | null;
  /**
   * The narrowest measured content is laid out at before it is scaled, in CSS pixels; in more room it is laid out at
   * the room's width.
   */
  contentWidth?: number;
  /**
   * Below this width of room the measured content is shown as it is, without zoom, so it can reflow for a phone.
   * Leave it out to always zoom.
   */
  plainBelow?: number;
  /** Whether dragging with the mouse moves the content; off while something else uses the drag, such as editing. */
  pan?: boolean;
  /**
   * The zoom, from {@link useZoom}, when the screen puts its buttons elsewhere with {@link ZoomTools}. Without it the
   * canvas keeps its own zoom and shows its buttons in its bottom right corner.
   */
  zoom?: Zoom;
  /** A class for the canvas, for the room its screen gives it. */
  className?: string;
  /**
   * A point of the content at 100%, to open there instead of fitted: the canvas opens at its actual size with the
   * point in its middle, and takes all the height its stylesheet allows. The city does so on a phone, where the whole
   * city fitted would be too small to read (ADR 0052). Fit and the other buttons work as ever.
   */
  opensAt?: { x: number; y: number } | null;
  /**
   * Whether the canvas takes all the height its holder gives it, with the fitted content in the middle, instead of
   * being no taller than the content: the expanded dependency map fills the window (VEY-226). The holder gives the
   * height, as a flex column does.
   */
  fill?: boolean;
  /** The content, or a function that draws it at a zoom when `size` is given. */
  children: ReactNode | ((zoom: number) => ReactNode);
}

/** The room the canvas has: its width, and the most height its stylesheet lets it take. */
interface Room {
  width: number;
  limit: number;
}

/** A press that may become a drag that moves the content. */
interface Press {
  id: number;
  x: number;
  y: number;
  left: number;
  top: number;
  moved: boolean;
}

/** A pinch with two fingers. */
interface Pinch {
  distance: number;
  zoom: number;
}

/** How far a press moves before it is a drag, not a click. */
const dragThreshold = 4;

/**
 * A canvas that shows a drawing fitted to its box and lets a person zoom and move it (VEY-138): the dependency map
 * and the data flow, on the Overview and expanded.
 *
 * It opens fitted, never above 100%, so a small environment is drawn at its own size instead of being blown up, and
 * the box is no taller than the fitted content, up to the most its stylesheet allows (`--zc-max`). Its buttons zoom
 * out and in, show the zoom, fit, and show the actual size; Ctrl or ⌘ with the wheel, a touchpad pinch, or two fingers
 * zoom around the pointer; dragging moves the content; and from the canvas the keyboard zooms with + and −, 0 for the
 * actual size, and F to fit, while the arrows scroll. Fit is kept while the box changes size, until the person zooms.
 *
 * @param props - What it shows and how.
 * @returns The canvas, with its zoom buttons unless the screen shows them elsewhere.
 */
export function ZoomCanvas({
  label,
  size = null,
  contentWidth,
  plainBelow,
  pan = true,
  zoom: given,
  className,
  opensAt = null,
  fill = false,
  children,
}: ZoomCanvasProps) {
  const own = useZoom();
  const control = given ?? own;
  const { attach, setFit, setActive } = control.binding;
  const view = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room>({ width: 0, limit: Infinity });
  const [measured, setMeasured] = useState<Size | null>(null);
  const press = useRef<Press | null>(null);
  const pinch = useRef<Pinch | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  // Opening at a point: first the actual size, then the scroll that puts the point in the middle, once.
  const opening = useRef<"waiting" | "zoomed" | "done">(opensAt ? "waiting" : "done");

  const plain = size === null && plainBelow !== undefined && room.width > 0 && room.width < plainBelow;
  // Measured content is laid out at least as wide as the room, so it fills a wide screen and is only ever scaled down.
  const laidOut = contentWidth === undefined ? undefined : Math.max(contentWidth, room.width);
  const natural: Size = size ?? { width: laidOut ?? measured?.width ?? 0, height: measured?.height ?? 0 };
  const fit = fitZoom(natural, { width: room.width, height: room.limit });
  const zoom = control.zoom;
  // The zoom for the wheel and the pinch, whose listeners outlive a render.
  const latest = useRef(control);

  useLayoutEffect(() => {
    latest.current = control;
  });

  useLayoutEffect(() => {
    setFit(fit);
    setActive(!plain);
  }, [fit, plain, setFit, setActive]);

  useLayoutEffect(() => {
    if (opening.current === "waiting" && opensAt && room.width > 0) {
      opening.current = "zoomed";
      latest.current.actualSize();
    }
  }, [opensAt, room.width]);

  useLayoutEffect(() => {
    const box = view.current;

    if (opening.current === "zoomed" && box && opensAt && zoom === 1) {
      opening.current = "done";
      box.scrollLeft = Math.max(0, opensAt.x - box.clientWidth / 2);
      box.scrollTop = Math.max(0, opensAt.y - box.clientHeight / 2);
    }
    // The room is a dependency too: before it is measured the zoom may already be 1, and it changes nothing then.
  }, [opensAt, zoom, room.width]);

  // The room: the canvas's width, and the most height its stylesheet allows, read again as the window changes.
  useLayoutEffect(() => {
    const box = view.current;

    if (!box) {
      return undefined;
    }

    const read = () => {
      // The resolved max-height, which --zc-max sets: a custom property itself would come back unresolved.
      // Filling, the room is the height the holder gives the box.
      const most = fill ? box.clientHeight : Number.parseFloat(getComputedStyle(box).maxHeight);

      setRoom((before) => {
        const next = { width: box.clientWidth, limit: Number.isFinite(most) && most > 0 ? most : Infinity };

        return before.width === next.width && before.limit === next.limit ? before : next;
      });
    };

    read();

    // The box keeps the height it was given, so it does not change when the room around it grows, as a tile with a
    // height does once the page is measured or a notice above it goes (VEY-169): what holds the canvas is watched too.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    observer?.observe(box);

    const holder = box.parentElement?.parentElement;

    if (holder) {
      observer?.observe(holder);
    }

    window.addEventListener("resize", read);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", read);
    };
  }, [plain, fill]);

  // Measured content: its own size, which its scaling does not change.
  useLayoutEffect(() => {
    const inner = content.current;

    if (size !== null || !inner) {
      return undefined;
    }

    const read = () =>
      setMeasured((before) =>
        before?.width === inner.offsetWidth && before.height === inner.offsetHeight
          ? before
          : { width: inner.offsetWidth, height: inner.offsetHeight },
      );

    read();

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    observer?.observe(inner);

    return () => observer?.disconnect();
  }, [size, plain]);

  // Ctrl or ⌘ with the wheel zooms, as a touchpad's pinch does; a plain wheel scrolls the page as ever. The listener
  // is not passive, so the browser's own zoom of the whole page does not happen as well.
  useEffect(() => {
    const box = view.current;

    if (!box || plain) {
      return undefined;
    }

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }

      event.preventDefault();
      const rect = box.getBoundingClientRect();
      const now = latest.current;
      now.zoomTo(now.zoom * Math.exp(-event.deltaY * 0.0025), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };

    box.addEventListener("wheel", onWheel, { passive: false });

    return () => box.removeEventListener("wheel", onWheel);
  }, [plain]);

  if (plain) {
    return <div className={["zc", "plain", className].filter(Boolean).join(" ")}>{children as ReactNode}</div>;
  }

  // Filling, the stylesheet sets the box's height; otherwise it is the fitted content's, up to the most allowed.
  const height = fill
    ? 0
    : opensAt && Number.isFinite(room.limit)
      ? room.limit
      : boxHeight(natural, fit, room.limit);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) {
      return;
    }

    const actions: Record<string, () => void> = {
      "+": control.zoomIn,
      "=": control.zoomIn,
      "-": control.zoomOut,
      _: control.zoomOut,
      "0": control.actualSize,
      f: control.fit,
      F: control.fit,
    };
    const action = actions[event.key];

    if (action) {
      event.preventDefault();
      action();
    }
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = view.current;

    if (!box) {
      return;
    }

    if (event.pointerType === "touch") {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (touches.current.size === 2) {
        pinch.current = { distance: spread(touches.current), zoom };
      }

      return;
    }

    if (pan && event.button === 0) {
      press.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: box.scrollLeft,
        top: box.scrollTop,
        moved: false,
      };
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = view.current;

    if (!box) {
      return;
    }

    if (event.pointerType === "touch" && touches.current.has(event.pointerId)) {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pinch.current && touches.current.size === 2) {
        const rect = box.getBoundingClientRect();
        const [a, b] = [...touches.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
        control.zoomTo(pinch.current.zoom * (spread(touches.current) / pinch.current.distance), {
          x: (a.x + b.x) / 2 - rect.left,
          y: (a.y + b.y) / 2 - rect.top,
        });
      }

      return;
    }

    const now = press.current;

    if (!now || now.id !== event.pointerId) {
      return;
    }

    const dx = event.clientX - now.x;
    const dy = event.clientY - now.y;

    if (!now.moved && Math.hypot(dx, dy) > dragThreshold) {
      now.moved = true;
      box.setPointerCapture?.(event.pointerId);
    }

    if (now.moved) {
      box.scrollLeft = now.left - dx;
      box.scrollTop = now.top - dy;
    }
  };
  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    touches.current.delete(event.pointerId);

    if (touches.current.size < 2) {
      pinch.current = null;
    }

    if (press.current?.id === event.pointerId) {
      // A drag that moved the content is not a click on what it started on.
      dragged.current = press.current.moved;
      press.current = null;
    }
  };

  return (
    <div className={["zc", fill ? "fill" : "", className].filter(Boolean).join(" ")}>
      <div
        ref={(element) => {
          view.current = element;
          attach(element);
        }}
        className={pan ? "zc-view pannable" : "zc-view"}
        style={{ height: height > 0 ? `${height}px` : undefined }}
        role="group"
        aria-label={`${label} canvas`}
        // Focusable, so the keyboard reaches the zoom and the arrows scroll the content.
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(event) => {
          if (dragged.current) {
            dragged.current = false;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <div
          className="zc-sizer"
          style={
            natural.width > 0 ? { width: `${natural.width * zoom}px`, height: `${natural.height * zoom}px` } : undefined
          }
        >
          {typeof children === "function" ? (
            children(zoom)
          ) : (
            <div
              ref={content}
              className="zc-content"
              style={{
                width: laidOut === undefined ? undefined : `${laidOut}px`,
                transform: zoom === 1 ? undefined : `scale(${zoom})`,
              }}
            >
              {children}
            </div>
          )}
        </div>
      </div>
      {given === undefined && <ZoomTools zoom={own} className="overlay" />}
    </div>
  );
}

/** Props for {@link ZoomTools}. */
export interface ZoomToolsProps {
  /** The zoom they change, from {@link useZoom}. */
  zoom: Zoom;
  /** A class, such as "overlay" for the canvas's own corner. */
  className?: string;
}

/**
 * The zoom buttons of a {@link ZoomCanvas}: zoom out, the zoom, zoom in, Fit, and the actual size (1:1). A screen
 * puts them where they cover nothing, such as a tile's header; they hide while the canvas does not zoom.
 *
 * @param props - The zoom.
 * @returns The buttons, or nothing.
 */
export function ZoomTools({ zoom, className }: ZoomToolsProps) {
  if (!zoom.active) {
    return null;
  }

  return (
    <div className={["zc-tools", className].filter(Boolean).join(" ")} role="group" aria-label="Zoom">
      <button type="button" aria-label="Zoom out" disabled={!zoom.canZoomOut} onClick={zoom.zoomOut}>
        <Glyph d="M3 7h8" />
      </button>
      {/* Read out as it changes; not a status, which a screen keeps for its own messages. */}
      <span className="zc-zoom" aria-live="polite">
        {`${Math.round(zoom.zoom * 100)}%`}
      </span>
      <button type="button" aria-label="Zoom in" disabled={!zoom.canZoomIn} onClick={zoom.zoomIn}>
        <Glyph d="M3 7h8M7 3v8" />
      </button>
      <button type="button" className="zc-fit" aria-pressed={zoom.fitted} onClick={zoom.fit}>
        <Glyph d="M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9" />
        Fit
      </button>
      <button type="button" aria-label="Actual size" title="Actual size" onClick={zoom.actualSize}>
        1:1
      </button>
    </div>
  );
}

/** A small line icon for the zoom buttons. */
function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The distance between the first two fingers. */
function spread(points: Map<number, { x: number; y: number }>): number {
  const [a, b] = [...points.values()];

  return a && b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 1;
}

/** Whether a key went to a field the person is typing in. */
function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;

  return Boolean(
    element && (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName ?? "")),
  );
}
