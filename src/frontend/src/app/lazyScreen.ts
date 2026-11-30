import { lazy, type ComponentType } from "react";

/**
 * A screen whose code loads when it is first opened (VEY-119). The first load then carries the shell and the home
 * only, and every other screen arrives as its own small file, which the browser keeps until the next release.
 *
 * @param load - Imports the screen's module, as `() => import("../logs/LogExplorer")`.
 * @param pick - Picks the screen from the module, as `(module) => module.LogExplorer`.
 * @returns The screen, to render inside a Suspense boundary.
 */
export function lazyScreen<T>(load: () => Promise<T>, pick: (module: T) => ComponentType): ComponentType {
  return lazy(() => load().then((module) => ({ default: pick(module) })));
}
