import type { Page } from "@playwright/test";

/**
 * The marks on the page that break the mark contract (ADR 0058): a mark that takes the focus or a click but leads
 * nowhere, or a link without an address. The same rules as `expectNoDeadMarks`, run in the browser.
 *
 * @param page - The page.
 * @returns The problems, empty when there are none.
 */
export async function deadMarks(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];

    for (const mark of document.querySelectorAll("[data-mark]")) {
      const lead = mark.getAttribute("data-lead");
      const reachable = mark.matches("a[href], button, [role=button], [role=link], [tabindex]");
      const name = `${mark.getAttribute("data-mark")} "${mark.getAttribute("aria-label") ?? mark.textContent ?? ""}"`;

      if ((lead === "none" || lead === null) && reachable) {
        problems.push(`${name} can be focused but leads nowhere`);
      }

      if (lead === "href" && !(mark.getAttribute("href") ?? "").replace("#", "")) {
        problems.push(`${name} is a link without an address`);
      }
    }

    return problems;
  });
}

/**
 * Whether the page is wider than the window.
 *
 * @param page - The page.
 * @returns True when it scrolls sideways.
 */
export async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}
