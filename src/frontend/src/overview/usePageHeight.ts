import { type RefObject, useEffect } from "react";

/**
 * Keeps the height of the visible page on the board as `--ov-page`, in pixels, so a tile with a height takes that
 * share of it (ADR 0050). The page is the Overview's own scrolling area below the top bar, less its padding, and it
 * is measured again whenever the window or the area changes size. Without a ResizeObserver, as in tests, the styles
 * fall back to the window's height.
 *
 * @param board - The board, inside the Overview's scrolling area.
 */
export function usePageHeight(board: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = board.current;
    const page = element?.closest<HTMLElement>(".ov");

    if (!element || !page || typeof ResizeObserver === "undefined") {
      return;
    }

    const measure = () => {
      const style = getComputedStyle(page);
      const height = page.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);

      element.style.setProperty("--ov-page", `${Math.max(0, Math.round(height))}px`);
    };

    const observer = new ResizeObserver(measure);

    observer.observe(page);
    measure();

    return () => observer.disconnect();
  }, [board]);
}
