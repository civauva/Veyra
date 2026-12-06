import { expect, test, type Page } from "@playwright/test";

import { checkoutId } from "../src/traces/testTraces";
import { answerApi } from "./api";

/*
 * The busy box (VEY-170): while a screen or a panel waits on a slow read, the Veyra mark with a signal travelling along
 * it says what is starting, in light and dark, at every size, and stands still for reduced motion. The reads are held
 * open by the test and then let through, so the screen behind the box is checked too.
 */

/**
 * Holds the API reads a test names until it lets them through, so the busy box stays on the screen.
 *
 * @param page - The page whose reads to hold.
 * @param path - The API path to hold, without a query.
 * @returns A function that lets the held reads, and any later ones, through.
 */
async function hold(page: Page, path: string): Promise<() => void> {
  let release = () => {};
  const open = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      await open;
      await route.fallback();
    },
  );

  return release;
}

/** Whether the page is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Busy box (VEY-170)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`says what is starting while a trace is read, in ${scheme}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console" });
      const release = await hold(page, `/api/v1/traces/${checkoutId}`);
      await page.goto(`/traces/${checkoutId}`);

      const box = page.getByRole("status").filter({ hasText: "Reading the trace…" });
      await expect(box.getByRole("heading", { name: "Please wait" })).toBeVisible();
      await expect(box.locator(".pulse-mark-large")).toBeVisible();
      await expect(box.getByRole("listitem")).toHaveText(/^Starting…/);
      // The card takes the look's panel colour: light on light, dark on dark.
      const card = await box.locator(".busy-card").evaluate((element) => getComputedStyle(element).backgroundColor);
      const brightness = (card.match(/\d+/g) ?? []).slice(0, 3).reduce((sum, part) => sum + Number(part), 0) / 3;
      expect(scheme === "light" ? brightness > 200 : brightness < 60).toBe(true);
      // It counts the seconds while the read takes them.
      await expect(box.getByRole("listitem")).toContainText("1 s", { timeout: 3_000 });
      expect(await scrollsSideways(page)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`busy-box-${scheme}.png`) });

      release();

      await expect(page.getByRole("button", { name: /reserve stock/ })).toBeVisible();
      await expect(page.getByText("Reading the trace…")).toHaveCount(0);
    });
  }

  test("shows the small mark in a panel that is still reading", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    const release = await hold(page, "/api/v1/topology");
    await page.goto("/services/orders-api/dependencies?environment=production");

    const panel = page.getByRole("region", { name: "Dependencies" });
    await panel.scrollIntoViewIfNeeded();
    const busy = panel.getByRole("status").filter({ hasText: "Reading the dependencies…" });
    await expect(busy.locator(".pulse-mark-small")).toBeVisible();
    // It fades in after 400 ms, so a quick read never flashes it.
    await expect(busy).toHaveCSS("opacity", "1");
    expect(await scrollsSideways(page)).toBe(false);
    await panel.screenshot({ path: testInfo.outputPath("busy-panel.png") });

    release();

    await expect(busy).toHaveCount(0);
    await expect(panel.getByText("Reading the dependencies…")).toHaveCount(0);
  });

  test("stands still in full colour for reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await answerApi(page, { look: "console" });
    await hold(page, `/api/v1/traces/${checkoutId}`);
    await page.goto(`/traces/${checkoutId}`);

    const box = page.getByRole("status").filter({ hasText: "Reading the trace…" });
    await expect(box.locator(".busy-card")).toBeVisible();
    // Only the faint copy is drawn, at full strength, and nothing moves.
    await expect(box.locator(".pulse-mark-lit")).toBeHidden();
    await expect(box.locator(".pulse-mark-ghost")).toHaveCSS("opacity", "1");
    await expect(box.locator(".busy-card")).toHaveCSS("animation-name", "none");
  });
});
