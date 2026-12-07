import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";
import { onDesktop } from "./sizes";

/** Whether the page, or the screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main")].some((main) => main.scrollWidth > main.clientWidth + 1),
  );
}

test.describe("Inventory (ADR 0058)", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`lists every thing worst first and opens one, ${theme}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: theme });
      await answerApi(page, { look: "console", view: "advanced" });
      await page.goto("/inventory?range=24h");

      const list = page.getByRole("region", { name: "Every thing" });
      const names = list.getByRole("link", { name: /^(payments-gateway|sql-prod-01|web-03)$/ });
      await expect(names).toHaveText(["payments-gateway", "sql-prod-01", "web-03"]);
      await expect(list.getByRole("row", { name: /web-03/ })).toContainText("Silent");
      expect(await scrollsSideways(page)).toBe(false);

      await page.screenshot({ path: testInfo.outputPath(`inventory-${theme}.png`), animations: "disabled" });

      // What needs you opens the area of the thing's page it lights, and the page leads back to the list as it was.
      await list.getByRole("link", { name: "Error rate" }).click();
      await expect(page).toHaveURL(/\/services\/payments-gateway\/routes\?environment=production/);
      const trail = page.getByRole("navigation", { name: "Where you are" });
      await expect(trail.getByRole("link", { name: "Inventory" })).toBeVisible();

      // Another area of the same service keeps the way back to where the person came from.
      await page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: /^Now/ }).click();
      await expect(page).toHaveURL(/\/services\/payments-gateway\?environment=production/);
      await trail.getByRole("link", { name: "Inventory" }).click();
      await expect(page).toHaveURL(/\/inventory\?range=24h$/);
      await expect(page.getByRole("region", { name: "Every thing" })).toBeVisible();
    });
  }

  test("narrows the list to a kind from its tile, on the server", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/inventory");

    const asked = page.waitForRequest((request) => new URL(request.url()).searchParams.get("kind") === "host");
    await page.getByRole("region", { name: "Figures" }).getByRole("link", { name: "Hosts" }).click();
    await asked;

    await expect(page).toHaveURL(/kind=host/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Inventory: Hosts");
    await expect(page.getByRole("region", { name: "Every thing" }).getByRole("row")).toHaveCount(3);
  });

  test("keeps Simple to what needs you and says how many more are fine", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/inventory");

    // The header, one critical, two warnings (one a failed job, ADR 0059), and a silent host.
    const list = page.getByRole("region", { name: "What needs you" });
    await expect(list.getByRole("row")).toHaveCount(5);
    await expect(page.getByRole("region", { name: "Figures" })).toContainText("17 more are fine");
    await expect(page.getByRole("region", { name: "Figures" }).getByRole("link", { name: "Hosts" })).toBeHidden();
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("lists a job whose latest run failed as a warning, leading to its runs (ADR 0059)", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/inventory");

    const row = page.getByRole("region", { name: "Every thing" }).getByRole("row", { name: /CustomerSync/ });
    await expect(row).toContainText("Warning");
    await row.getByRole("link", { name: "Failed job" }).click();

    await expect(page).toHaveURL(/\/jobs\/job-customersync\/runs/);
    await expect(page.getByRole("link", { name: "1 warning needs you" })).toBeVisible();
  });

  test("leads straight to a thing opened from outside Veyra, with only its trail", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/services/payments-gateway/routes?environment=production");

    const trail = page.getByRole("navigation", { name: "Where you are" });
    await expect(trail.getByRole("link", { name: "payments-gateway" })).toBeVisible();
    await expect(trail.locator(".came-from")).toHaveCount(0);
  });

  test("leads back after drilling in, but not after the main menu (VEY-191)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The phone's menu is a drawer; the way back is the same.");
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/inventory");

    const row = page.getByRole("region", { name: "Every thing" }).getByRole("row", { name: /CustomerSync/ });
    await row.getByRole("link", { name: "Failed job" }).click();

    const trail = page.getByRole("navigation", { name: "Where you are" });
    await expect(trail.locator(".came-from")).toHaveText(/Inventory/);

    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
    await expect(page).toHaveURL(/^[^?]*\/(\?|$)/);
    await expect(trail.locator("[aria-current=page]")).toHaveText("Overview");
    await expect(trail.locator(".came-from")).toHaveCount(0);
  });

  test("opens a screen from Forecast's menu, through its transition, without a way back (VEY-191)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The phone's menu is a drawer; the way back is the same.");
    await answerApi(page, { look: "forecast" });
    await page.goto("/alerts");
    await expect(page.getByRole("navigation", { name: "Where you are" })).toBeVisible();

    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Logs" }).click();
    await expect(page).toHaveURL(/\/logs/);
    await expect(page.getByRole("navigation", { name: "Where you are" }).locator(".came-from")).toHaveCount(0);
  });

  test('folds the middle of the trail into "…" on a phone, which opens it', async ({ page }, testInfo) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/services/payments-gateway/routes?environment=production");

    const trail = page.getByRole("navigation", { name: "Where you are" });
    const fold = trail.getByRole("button", { name: "Show 1 more step" });
    await expect(trail.getByRole("link", { name: "payments-gateway" })).toBeVisible();
    await expect(trail.locator("[aria-current=page]")).toHaveText("Routes");

    if (testInfo.project.name !== "phone") {
      // Wider screens have room for every step, and no "…".
      await expect(trail.getByRole("link", { name: "Services" })).toBeVisible();
      await expect(fold).toBeHidden();

      return;
    }

    await expect(trail.getByRole("link", { name: "Services" })).toBeHidden();
    await expect(fold).toBeVisible();

    // The keyboard opens the folded steps, Escape closes them, and the focus goes back to the "…".
    await fold.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("dialog", { name: "Steps before payments-gateway" });
    await expect(menu.getByRole("link", { name: "Services" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("trail-fold-open.png"), animations: "disabled" });

    // The menu stays inside the window, over the screen rather than cut off by the bar.
    const box = await menu.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? Infinity)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    expect(await scrollsSideways(page)).toBe(false);

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(fold).toBeFocused();

    // A folded step leads up the trail, keeping the time range.
    await fold.click();
    await menu.getByRole("link", { name: "Services" }).click();
    await expect(page).toHaveURL(/\/services\?range=24h$/);
    await expect(page.getByRole("dialog", { name: /^Steps before/ })).toHaveCount(0);
  });

  test("opens a container, a job, and a check with their row, pin, and strip", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });

    // The check is listed by its name in the list's fixture, and its page reads it from the uptime fixture.
    for (const [name, heading] of [
      ["shop-api", "shop-api"],
      ["CustomerSync", "CustomerSync"],
      ["Orders API", "Orders database"],
    ] as const) {
      await page.goto("/inventory");
      await page.getByRole("region", { name: "Every thing" }).getByRole("link", { name, exact: true }).click();

      await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
      await expect(page.getByRole("button", { name: /^(Pin|Pinned)$/ })).toBeVisible();
      const areas = page.getByRole("navigation", { name: "Areas" });
      await expect(areas.getByRole("link", { name: "Now" })).toHaveAttribute("aria-current", "page");
      const trail = page.getByRole("navigation", { name: "Where you are" });
      await expect(trail.getByRole("link", { name: "Inventory" })).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
    }
  });

  test("opens from the menu's All", async ({ page }, testInfo) => {
    test.skip(!onDesktop(testInfo), "The menu's All shows beside Inventory on a desktop.");
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/explore/logs");

    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "All 21" }).click();

    await expect(page).toHaveURL(/\/inventory/);
    await expect(page.getByRole("region", { name: "Every thing" }).getByRole("row").nth(1)).toContainText(
      "payments-gateway",
    );
  });
});
