import { expect, type Page, test } from "@playwright/test";

import { answerApi } from "./api";

/** The height of the list's headings, which sorting and filtering must leave as it is. */
async function headingHeight(page: Page): Promise<number> {
  const box = await page.getByRole("table", { name: "Traces" }).locator("thead").boundingBox();

  return box?.height ?? 0;
}

/** Whether the page, the main area, or the trace list inside its card scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main, .tr-list-scroll")].some((box) => box.scrollWidth > box.clientWidth + 1),
  );
}

test.describe("Trace list headings (VEY-165)", () => {
  test("a heading sorts the list both ways, and its funnel filters it, with the headings unchanged", async ({
    page,
  }, testInfo) => {
    await answerApi(page);
    await page.goto("/explore/traces");

    const table = page.getByRole("table", { name: "Traces" });
    const duration = table.getByRole("columnheader", { name: "Duration" });
    await expect(duration).toHaveAttribute("aria-sort", "none");
    const before = await headingHeight(page);

    // The first press orders the slowest first; the server is asked for it, and the arrow shows it.
    const slowest = page.waitForRequest(
      (request) => request.url().includes("/api/v1/traces?") && request.url().includes("order=-duration"),
    );
    await table.getByRole("button", { name: "Sort by duration" }).click();
    await slowest;
    await expect(duration).toHaveAttribute("aria-sort", "descending");
    await expect(page).toHaveURL(/order=-duration/);

    const fastest = page.waitForRequest(
      (request) => request.url().includes("/api/v1/traces?") && /order=duration(&|$)/.test(request.url()),
    );
    await table.getByRole("button", { name: "Sort by duration" }).click();
    await fastest;
    await expect(duration).toHaveAttribute("aria-sort", "ascending");
    expect(await headingHeight(page)).toBeCloseTo(before, 0);

    // The funnel opens the column's filter on the page, inside the window: under the funnel, or above it when the
    // headings stand low on the screen, under Explore's query bar and tabs.
    await table.getByRole("button", { name: "Filter duration" }).click();
    const panel = page.getByRole("dialog", { name: "Filter duration" });
    await expect(panel).toBeVisible();
    const place = (await panel.boundingBox()) ?? { x: -1, y: -1, width: 0, height: 0 };
    expect(place.x).toBeGreaterThanOrEqual(0);
    expect(place.x + place.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    expect(place.y).toBeGreaterThanOrEqual(0);
    expect(place.y + place.height).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
    await page.screenshot({ path: testInfo.outputPath("duration-filter.png") });

    const filtered = page.waitForRequest(
      (request) => request.url().includes("/api/v1/traces?") && request.url().includes("minDurationMs=500"),
    );
    await panel.getByLabel("At least").fill("500");
    await panel.getByRole("button", { name: "Apply" }).click();
    await filtered;
    await expect(panel).toBeHidden();
    await expect(table.getByRole("button", { name: "Filter duration" })).toHaveAttribute("aria-pressed", "true");
    expect(await headingHeight(page)).toBeCloseTo(before, 0);
    expect(await scrollsSideways(page)).toBe(false);
    await page.screenshot({ path: testInfo.outputPath("sorted-and-filtered.png"), fullPage: true });

    // The funnel that is on, and its panel, read in the dark theme too.
    await page.emulateMedia({ colorScheme: "dark" });
    await table.getByRole("button", { name: "Filter duration" }).click();
    await expect(page.getByRole("dialog", { name: "Filter duration" }).getByLabel("At least")).toHaveValue("500");
    await page.screenshot({ path: testInfo.outputPath("duration-filter-dark.png") });
  });

  test("the status funnel narrows the list to what is OK, and Clear goes back", async ({ page }) => {
    await answerApi(page);
    await page.goto("/explore/traces");

    const table = page.getByRole("table", { name: "Traces" });
    await table.getByRole("button", { name: "Filter status" }).click();
    const panel = page.getByRole("dialog", { name: "Filter status" });

    const ok = page.waitForRequest(
      (request) => request.url().includes("/api/v1/traces?") && request.url().includes("ok=true"),
    );
    await panel.getByLabel("Show").selectOption("ok");
    await panel.getByRole("button", { name: "Apply" }).click();
    await ok;
    await expect(page).toHaveURL(/show=ok/);

    await table.getByRole("button", { name: "Filter status" }).click();
    await page.getByRole("dialog", { name: "Filter status" }).getByRole("button", { name: "Clear" }).click();
    await expect(page).not.toHaveURL(/show=ok/);
    await expect(table.getByRole("button", { name: "Filter status" })).toHaveAttribute("aria-pressed", "false");
  });

  test("the keyboard sorts, opens a funnel, filters, and closes the panel with Escape", async ({ page }) => {
    await answerApi(page);
    await page.goto("/explore/traces");

    const table = page.getByRole("table", { name: "Traces" });
    const sort = table.getByRole("button", { name: "Sort by duration" });
    await sort.focus();
    await page.keyboard.press("Enter");
    await expect(table.getByRole("columnheader", { name: "Duration" })).toHaveAttribute("aria-sort", "descending");

    // The funnel is the next stop after its heading, and shows while it has the focus.
    await page.keyboard.press("Tab");
    const funnel = table.getByRole("button", { name: "Filter duration" });
    await expect(funnel).toBeFocused();
    await expect(funnel).toBeVisible();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("dialog", { name: "Filter duration" });
    await expect(panel).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(funnel).toBeFocused();

    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(panel.getByLabel("At least")).toBeFocused();
    const filtered = page.waitForRequest(
      (request) => request.url().includes("/api/v1/traces?") && request.url().includes("minDurationMs=250"),
    );
    await page.keyboard.type("250");
    await page.keyboard.press("Enter");
    await filtered;
    await expect(funnel).toHaveAttribute("aria-pressed", "true");
  });
});
