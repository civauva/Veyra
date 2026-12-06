import { useCallback, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from "react";

/** Options of {@link useMarkCursor}. */
export interface MarkCursorOptions {
  /** How many marks the instrument draws; the cursor moves over all of them, those that lead nowhere too. */
  count: number;
  /**
   * For a grid of marks, how many marks a row holds, so the up and down arrows move a row; left out for marks in one
   * line, where every arrow moves one mark.
   */
  columns?: number;
  /** The mark the keyboard starts on: the newest (last) for marks over time, the first otherwise. */
  start?: "first" | "last";
  /** Opens a mark, when Enter is pressed on it. Marks that lead nowhere do nothing. */
  onOpen: (index: number) => void;
}

/** What {@link useMarkCursor} gives an instrument. */
export interface MarkCursor {
  /** The mark whose value shows, under the pointer or the keyboard; null when none does. */
  active: number | null;
  /** Shows a mark's value, or none. */
  setActive: (index: number | null) => void;
  /**
   * Shows a mark's value when the pointer comes to it. A touch is left out: on a phone the tap itself shows the value,
   * through {@link MarkCursor.shouldOpen}.
   */
  show: (index: number, how: string) => void;
  /** The ID of a mark, so the surface can point at the active one for screen readers. */
  idOf: (index: number) => string;
  /**
   * Whether a click on a mark should open it. On a touch screen the first tap on a mark only shows its value, and a
   * second tap on the same mark opens it, so a person can read a value on a phone before going anywhere.
   */
  shouldOpen: (index: number) => boolean;
  /** Handlers and attributes for the instrument's surface: its one Tab stop. */
  surface: {
    tabIndex: number;
    "data-surface": "";
    "aria-activedescendant": string | undefined;
    onKeyDown: (event: KeyboardEvent) => void;
    onFocus: () => void;
    onBlur: (event: FocusEvent) => void;
    onPointerDown: (event: PointerEvent) => void;
  };
}

/**
 * The keyboard and pointer cursor of an instrument with one Tab stop (ADR 0058): the arrow keys move between its marks,
 * Home and End go to the first and the last, Enter opens the mark, and Escape leaves the marks, hiding the value. The
 * surface points at the active mark with `aria-activedescendant`, and the instrument shows its value in a readout
 * with the status role, so a screen reader hears it.
 *
 * @param options - How many marks, their layout, and how one opens.
 * @returns The active mark and the surface's handlers.
 */
export function useMarkCursor({ count, columns, start = "first", onOpen }: MarkCursorOptions): MarkCursor {
  const [active, setActive] = useState<number | null>(null);
  const base = useId();
  // How the latest press came, so a tap reads a value before it opens anything. Only a key makes it the keyboard.
  const pointer = useRef<string>("mouse");
  // Whether a press came before the focus: a tap is a press, then focus, then the click, so its focus is no keyboard's.
  const pressed = useRef(false);
  const idOf = useCallback((index: number) => `${base}-mark-${index}`, [base]);

  const shouldOpen = useCallback(
    (index: number) => {
      if (pointer.current === "touch" && active !== index) {
        setActive(index);

        return false;
      }

      return true;
    },
    [active],
  );

  function onKeyDown(event: KeyboardEvent) {
    pointer.current = "keyboard";

    if (count === 0) {
      return;
    }

    const last = count - 1;
    const at = active ?? firstMark(count, start) ?? 0;
    const row = columns ?? 1;
    const next = nextMark(event.key, at, last, row, columns !== undefined);

    if (next !== null) {
      event.preventDefault();
      setActive(next);

      return;
    }

    if (event.key === "Enter" && active !== null) {
      event.preventDefault();
      onOpen(active);

      return;
    }

    if (event.key === "Escape" && active !== null) {
      event.preventDefault();
      setActive(null);
    }
  }

  const show = useCallback((index: number, how: string) => {
    if (how !== "touch") {
      setActive(index);
    }
  }, []);

  return {
    show,
    active: active !== null && active < count ? active : null,
    setActive,
    idOf,
    shouldOpen,
    surface: {
      tabIndex: count > 0 ? 0 : -1,
      "data-surface": "",
      "aria-activedescendant": active !== null && active < count ? idOf(active) : undefined,
      onKeyDown,
      onFocus: () => {
        const byPress = pressed.current;
        pressed.current = false;

        // Tabbing in shows the first mark's value; a press shows the value of what it lands on instead.
        if (!byPress) {
          setActive((current) => current ?? firstMark(count, start));
        }
      },
      onBlur: (event: FocusEvent) => {
        pressed.current = false;

        // A click on one of the instrument's own marks keeps its value showing.
        if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
          setActive(null);
        }
      },
      onPointerDown: (event: PointerEvent) => {
        pointer.current = event.pointerType;
        pressed.current = true;
      },
    },
  };
}

/**
 * The mark an arrow, Home, or End moves to, or null for any other key.
 *
 * @param key - The key pressed.
 * @param at - The active mark.
 * @param last - The last mark's index.
 * @param row - How many marks a row holds; 1 for marks in one line.
 * @param grid - Whether the marks are a grid, where up and down move a row.
 */
function nextMark(key: string, at: number, last: number, row: number, grid: boolean): number | null {
  switch (key) {
    case "ArrowRight":
      return Math.min(last, at + 1);
    case "ArrowLeft":
      return Math.max(0, at - 1);
    case "ArrowDown":
      if (grid) {
        return at + row <= last ? at + row : at;
      }

      return Math.min(last, at + 1);
    case "ArrowUp":
      if (grid) {
        return at - row >= 0 ? at - row : at;
      }

      return Math.max(0, at - 1);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/** The mark the keyboard starts on, or null when there are none. */
function firstMark(count: number, start: "first" | "last"): number | null {
  if (count === 0) {
    return null;
  }

  return start === "last" ? count - 1 : 0;
}
