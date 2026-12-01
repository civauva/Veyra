import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Whether anything in the top bar runs out of it, or the page scrolls sideways. */
async function overflows(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>(".ct-top");

    return (
      document.documentElement.scrollWidth > window.innerWidth + 1 || !bar || bar.scrollWidth > bar.clientWidth + 1
    );
  });
}

test.describe("City frame (VEY-153, ADR 0053)", () => {
  test("puts the city and the groups across the top bar, and opens a screen from a group", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Tablets and phones open the menu as a drawer.");
    await answerApi(page, { look: "city" });
    await page.goto("/logs?range=24h");

    const main = page.getByRole("navigation", { name: "Main" });
    await expect(main.getByRole("link", { name: "City" })).toBeVisible();
    await main.getByRole("button", { name: "Resources" }).click();
    await page.getByRole("dialog", { name: "Resources" }).getByRole("link", { name: "Databases" }).click();

    await expect(page).toHaveURL(/\/resources\/databases\?range=24h$/);
    await expect(main.locator(".ct-group.on")).toHaveText("Resources");
    expect(await overflows(page)).toBe(false);

    await main.getByRole("button", { name: "Observe" }).click();
    await page.screenshot({ path: testInfo.outputPath("city-frame-menu.png"), animations: "disabled" });
  });

  test("shows the skyline on every screen but the city, leading to the city with the range", async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "city" });
    await page.goto("/logs?range=24h");

    const skyline = page.getByRole("link", { name: /^The city: 2 on fire · 2 glowing · \d+ calm/ });
    await expect(skyline).toBeVisible();
    expect(await overflows(page)).toBe(false);

    await page.screenshot({ path: testInfo.outputPath("city-frame-logs.png"), animations: "disabled" });

    await skyline.click();
    await expect(page).toHaveURL(/\/\?range=24h$/);
    await expect(page.getByRole("link", { name: /^The city:/ })).toHaveCount(0);
  });

  test("draws the skyline at night in the dark theme and by day in the light one", async ({ page }, testInfo) => {
    await answerApi(page, { look: "city" });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/logs");

    const calm = page.locator(".skyline-building.ok .skyline-body").first();
    await expect(calm).toHaveCSS("fill", "rgb(52, 66, 94)");
    await page.screenshot({ path: testInfo.outputPath("city-frame-night.png"), animations: "disabled" });

    await page.emulateMedia({ colorScheme: "light" });
    await expect(calm).toHaveCSS("fill", "rgb(195, 208, 225)");
  });

  test("opens Console's sidebar as a drawer on tablets and phones, the city first", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "desktop", "Desktops put the menu across the top bar.");
    await answerApi(page, { look: "city" });
    await page.goto("/logs");

    await page.getByRole("button", { name: "Menu" }).click();
    const main = page.getByRole("navigation", { name: "Main" });
    await expect(main.getByRole("link", { name: "City" })).toBeVisible();

    await page.screenshot({ path: testInfo.outputPath("city-frame-drawer.png"), animations: "disabled" });

    await main.getByRole("link", { name: "Traces" }).click();
    await expect(page).toHaveURL(/\/traces/);
    expect(await overflows(page)).toBe(false);
  });

  test("offers City among the looks on the account", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "The look panel is the same on every screen size.");
    await answerApi(page, { look: "console" });
    await page.goto("/account");

    await page.getByRole("radio", { name: /City/ }).click();
    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "City", exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.look)).toBe("city");
  });
});
