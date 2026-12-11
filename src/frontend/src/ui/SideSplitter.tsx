import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import "./sideSplitter.css";

/** How far one arrow key moves the splitter, in pixels. */
const keyStep = 32;

/** The share of the space it divides that a side panel may take at most; the page's grid holds to it too. */
const mostShare = 0.6;

/** The limits of a side panel's width, for {@link useSideWidth}. */
export interface SideWidthLimits {
  /** The width before anyone moves it, and after a reset. */
  initial: number;
  /** The narrowest it may be. */
  min: number;
  /** The widest it may be. */
  max: number;
}

/** A width kept within its limits, rounded to whole pixels. */
function clamp(width: number, limits: { min: number; max: number }): number {
  return Math.round(Math.min(limits.max, Math.max(limits.min, width)));
}

/** Reads a saved width. Storage can be blocked, for example in private windows, so a failure means the initial one. */
function readWidth(key: string, limits: SideWidthLimits): number {
  try {
    const saved = Number(localStorage.getItem(key));

    return Number.isFinite(saved) && saved > 0 ? clamp(saved, limits) : limits.initial;
  } catch {
    return limits.initial;
  }
}

/**
 * A side panel's width as a person sets it, kept in this browser only: how wide a panel is suits the screen it is
 * read on, not the account (VEY-227).
 *
 * @param key - The storage key, one per panel.
 * @param limits - The initial width and the narrowest and widest it may be.
 * @returns The width, the way to set it (kept within the limits and saved), and the way back to the initial width.
 */
export function useSideWidth(key: string, limits: SideWidthLimits): [number, (width: number) => void, () => void] {
  const [width, setWidth] = useState(() => readWidth(key, limits));
  const { min, max, initial } = limits;

  const save = useCallback(
    (next: number) => {
      const kept = clamp(next, { min, max });
      setWidth(kept);

      try {
        localStorage.setItem(key, String(kept));
      } catch {
        // Storage blocked: the width still holds until the page is reloaded.
      }
    },
    [key, min, max],
  );

  const reset = useCallback(() => {
    setWidth(initial);

    try {
      localStorage.removeItem(key);
    } catch {
      // Storage blocked: nothing was kept.
    }
  }, [key, initial]);

  return [width, save, reset];
}

/** Props for {@link SideSplitter}. */
export interface SideSplitterProps {
  /** What it resizes, as its accessible name, such as "Resize the side panel". */
  label: string;
  /** The panel's width now. */
  width: number;
  /** The narrowest the panel may be. */
  min: number;
  /** The widest the panel may be. */
  max: number;
  /** Sets the panel's width; the panel keeps it within its limits. */
  onWidth: (width: number) => void;
  /** Puts the panel back to its initial width. */
  onReset: () => void;
  /** A class of the page that places it, beside its own. */
  className?: string;
}

/**
 * The handle on the left edge of a side panel on the right, which makes it wider or narrower (VEY-227): dragged with
 * the pointer, moved by the arrow keys when focused (left widens, as the edge moves left), Home and End for the
 * narrowest and widest, and a double-click to put it back. A vertical separator for assistive technology, with its
 * width as its value. The widest it goes is also 60% of the space it divides, its parent, as the layout allows, so no
 * step is lost past what the panel can show.
 *
 * @param props - What it resizes, the width and its limits, and how to change it.
 * @returns The handle.
 */
export function SideSplitter({ label, width, min, max, onWidth, onReset, className }: SideSplitterProps) {
  // Where a drag began, and the width then: the panel follows the pointer from there.
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const self = useRef<HTMLDivElement>(null);
  // The width of the space it divides, or 0 before it is known.
  const [room, setRoom] = useState(0);

  const measure = useCallback(() => {
    const width = self.current?.parentElement?.clientWidth ?? 0;
    setRoom(width);

    return width;
  }, []);

  useEffect(() => {
    const parent = self.current?.parentElement;
    measure();

    if (!parent || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(() => measure());
    observer.observe(parent);

    return () => observer.disconnect();
  }, [measure]);

  const widest = (space: number) => (space > 0 ? Math.max(min, Math.min(max, Math.floor(space * mostShare))) : max);
  const top = widest(room);
  const shown = Math.min(width, top);
  const keep = (next: number, most: number) => onWidth(Math.min(most, Math.max(min, next)));

  const end = (target: HTMLDivElement, pointerId: number) => {
    if (target.hasPointerCapture?.(pointerId)) {
      target.releasePointerCapture(pointerId);
    }

    drag.current = null;
    setDragging(false);
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();

    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // The pointer is gone already: the drag still follows it over the handle, and ends when no button is held.
    }

    drag.current = { x: event.clientX, width: Math.min(width, widest(measure())) };
    setDragging(true);
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) {
      return;
    }

    // A button let go where the handle could not hear it ends the drag, so a later hover moves nothing.
    if (event.buttons === 0) {
      end(event.currentTarget, event.pointerId);

      return;
    }

    keep(drag.current.width + (drag.current.x - event.clientX), top);
  };

  const up = (event: PointerEvent<HTMLDivElement>) => end(event.currentTarget, event.pointerId);

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const most = widest(measure());
    const now = Math.min(width, most);
    const next = {
      ArrowLeft: now + keyStep,
      ArrowRight: now - keyStep,
      Home: min,
      End: most,
    }[event.key];

    if (next !== undefined) {
      event.preventDefault();
      keep(next, most);
    }
  };

  return (
    <div
      className={["side-splitter", dragging ? "dragging" : null, className].filter(Boolean).join(" ")}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      ref={self}
      aria-valuenow={shown}
      aria-valuemin={min}
      aria-valuemax={top}
      tabIndex={0}
      title="Drag to make the panel wider or narrower, or use the arrow keys. Double-click to put it back."
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onKeyDown={key}
      onDoubleClick={onReset}
    >
      <span className="side-splitter-grip" aria-hidden="true" />
    </div>
  );
}
