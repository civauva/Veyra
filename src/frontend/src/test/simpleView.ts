/**
 * What a screen shows in the Simple view, counted from what it renders (VEY-242, ADR 0082). A part is shown in Simple
 * unless it, or a part around it, carries `advanced-only`; the stylesheet hides those under a root whose `data-view`
 * is `simple`, which jsdom does not apply, so the count reads the classes instead.
 */

/** The instruments that are charts; tables, sparks inside figures, and span strips are not counted. */
const charts = ["time-chart", "heat-map", "dot-chart", "day-grid", "ranked-bars", "waterfall"]
  .map((name) => `[data-instrument="${name}"]`)
  .join(", ");

/** What Simple shows of a rendered screen. */
export interface SimpleCount {
  /** The figures shown in Simple: every `data-figure` part outside an Advanced-only part. */
  figures: HTMLElement[];
  /** The charts shown in Simple, by the instrument that draws them. */
  charts: HTMLElement[];
}

/**
 * Counts the figures and charts a screen shows in Simple. It also checks that the screen's parts sit under a root
 * that says the view, since without one `advanced-only` hides nothing and Advanced parts leak into Simple.
 *
 * @param container - The rendered screen, as Testing Library's `render` returns it.
 * @returns The figures and charts Simple shows.
 * @throws When the screen has no root with `data-view="simple"`.
 */
export function inSimple(container: HTMLElement): SimpleCount {
  if (!container.querySelector('[data-view="simple"]')) {
    throw new Error('The screen has no root with data-view="simple", so advanced-only hides nothing in Simple.');
  }

  const shown = (element: HTMLElement) => element.closest(".advanced-only") === null;

  return {
    figures: [...container.querySelectorAll<HTMLElement>("[data-figure]")].filter(shown),
    charts: [...container.querySelectorAll<HTMLElement>(charts)].filter(shown),
  };
}
