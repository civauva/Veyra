import { useSyncExternalStore } from "react";

/**
 * From this width the top bar holds City's menu beside Console's controls; below it the menu opens as a drawer. The
 * menu takes about 430 pixels, and the controls a thousand.
 */
export const menuBarQuery = "(min-width: 1440px)";

/** Whether the window is wide enough now. Without media queries, as in component tests, it counts as wide. */
function wideNow(): boolean {
  return typeof window.matchMedia !== "function" || window.matchMedia(menuBarQuery).matches;
}

/** Calls back whenever the window crosses the width. */
function subscribe(changed: () => void): () => void {
  if (typeof window.matchMedia !== "function") {
    return () => undefined;
  }

  const query = window.matchMedia(menuBarQuery);

  query.addEventListener("change", changed);

  return () => query.removeEventListener("change", changed);
}

/**
 * Whether City's menu sits across the top bar (ADR 0053): on wide desktops it does; on smaller ones, tablets, and
 * phones the bar has room only for Console's controls, and the menu opens as a drawer.
 *
 * @returns True while the window is wide enough, kept current as it changes.
 */
export function useCityMenuBar(): boolean {
  return useSyncExternalStore(subscribe, wideNow, () => true);
}
