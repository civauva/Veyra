import { describe, expect, it } from "vitest";

/*
 * Every screen that honours Simple and Advanced says the view on its root (VEY-242). The stylesheet hides an
 * `advanced-only` part only under a root whose `data-view` is `simple`; a screen that reads the view but draws its
 * page without that root shows every Advanced part in Simple, its shared parts' too.
 *
 * This test reads every component outside the tests and fails when one reads the view with `useViewMode()`, draws a
 * page root (`<main` or `<PageRoot`), and never writes `data-view=`.
 */

const files = import.meta.glob(["../**/*.tsx", "!../**/*.test.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** The components that read the view and draw a page root without saying the view, as paths from `src`. */
function screensWithoutRoot(): string[] {
  return Object.entries(files)
    .filter(([, text]) => text.includes("useViewMode()"))
    .filter(([, text]) => /<main[\s>]|<PageRoot[\s>]/.test(text))
    .filter(([, text]) => !text.includes("data-view="))
    .map(([path]) => path.replace(/^\.\.\//, ""))
    .sort();
}

describe("view roots", () => {
  it("ViewRoots_EveryScreenThatReadsTheView_SaysItOnItsRoot", () => {
    expect(screensWithoutRoot()).toEqual([]);
  });
});
