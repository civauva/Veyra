import { expect, test, type Page } from "@playwright/test";

import { checkoutId } from "../src/traces/testTraces";
import { answerApi } from "./api";

/**
 * The marks on the page that break the mark contract (ADR 0058): a mark that takes the focus or a click but leads
 * nowhere, or a link without an address. The same rules as `expectNoDeadMarks`, run in the browser.
 */
async function deadMarks(page: Page): Promise<string[]> {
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

/** Whether the page is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Instruments", () => {
  test("the dot chart reads each trace from the keyboard and opens it, at every size", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/traces");

    const chart = page.getByRole("application", { name: /^Trace durations/ });
    await expect(chart).toBeVisible();
    await expect(page.getByRole("img", { name: /3 traces: 1 failed/ })).toBeVisible();
    expect(await deadMarks(page)).toEqual([]);
    expect(await scrollsSideways(page)).toBe(false);

    await chart.focus();
    const readout = chart.getByRole("status");
    await expect(readout).toContainText("Click to open the trace · Enter opens");

    await page.keyboard.press("Home");
    await expect(readout).toContainText(/ · (OK|Slow|Failed)$|Enter opens/);
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/traces\/[0-9a-f]{32}/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("the waterfall zooms with its minimap and shows a span's values, at every size", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`/traces/${checkoutId}`);

    const spans = page.getByRole("list", { name: "Spans" });
    await expect(spans).toBeVisible();
    await expect(spans.getByTitle("On the critical path").first()).toBeVisible();
    expect(await deadMarks(page)).toEqual([]);
    expect(await scrollsSideways(page)).toBe(false);

    const zoom = page.getByRole("slider", { name: /Zoom the waterfall/ });
    await zoom.focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByText(/^Zoomed to /)).toBeVisible();
    await page.getByRole("button", { name: "Reset zoom" }).click();
    await expect(page.getByText("Drag across to zoom")).toBeVisible();

    const span = spans.getByRole("button", { name: /^POST \/authorize/ });
    await span.focus();
    await expect(spans.getByRole("status")).toContainText("Click to show the span beside the waterfall");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("region", { name: "POST /authorize" })).toBeVisible();
  });

  test("a time chart shows the moment's values from the keyboard, at every size", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/");

    const activity = page.getByRole("region", { name: "Request activity" });
    const plot = activity.getByRole("application", { name: /use the arrow keys to read each moment/ });
    await expect(plot).toBeVisible();
    expect(await deadMarks(page)).toEqual([]);

    await plot.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(activity.getByRole("status")).toContainText("Requests");
    await page.keyboard.press("Escape");
    await expect(activity.getByRole("status")).toHaveCount(0);
  });
});
