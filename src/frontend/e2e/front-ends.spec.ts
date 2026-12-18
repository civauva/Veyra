import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Whether the page is wider than the window, the usual sign of a layout that breaks on small screens. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Front ends (ADR 0087)", () => {
  test("lists the front ends by state from the menu, in either look and at every size", async ({ page }) => {
    for (const look of ["console", "forecast"] as const) {
      await answerApi(page, { look, view: "simple" });
      await page.goto("/front-ends");

      await expect(page.getByRole("heading", { name: "Front ends", level: 1 })).toBeVisible();
      const figures = page.getByRole("region", { name: "Figures" });
      await expect(figures).toContainText("Pages refused?1");
      await expect(figures).toContainText("Waiting for its first page?1");
      const list = page.getByRole("region", { name: "Front ends" });
      await expect(list).toContainText("VP@Malac");
      await expect(list).toContainText("On a developer's machine");
      await expect(page.getByRole("region", { name: "Settings of each front end" })).toBeHidden();
      expect(await scrollsSideways(page)).toBe(false);
    }
  });

  test("adds a front end in three steps, keyboard and all", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/front-ends");

    await page.getByRole("button", { name: "Add a front end" }).click();
    const sheet = page.getByRole("dialog", { name: "Add a front end" });
    await expect(sheet.getByRole("textbox", { name: /^Name/ })).toBeFocused();
    await page.keyboard.type("Shop admin");
    await sheet.getByText("On my machine", { exact: true }).click();
    await expect(sheet.getByRole("radio", { name: "On my machine" })).toBeChecked();
    await expect(sheet).toContainText("Any port of localhost");
    expect(await scrollsSideways(page)).toBe(false);
    await sheet.getByRole("button", { name: "Add and connect" }).click();

    await expect(sheet.getByLabel("Address and key", { exact: true })).toContainText("vbk_TestOnly");
    await expect(sheet.getByText("Waiting for the first page…")).toBeVisible();
    await sheet.getByRole("tab", { name: "Angular" }).click();
    await expect(sheet.getByLabel("Setup for Angular", { exact: true })).toContainText("environment.ts");
    expect(await scrollsSideways(page)).toBe(false);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("shows each front end's settings in Advanced, for Admins", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/front-ends");

    const settings = page.getByRole("region", { name: "Settings of each front end" });
    await expect(settings.getByRole("article", { name: "Shop web app" })).toContainText("3 refused by site");
    await expect(settings.getByRole("button", { name: "+ Add browser app" })).toHaveCount(0);
  });

  test("scrolls down to its last part at every size, a phone's too", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/front-ends");

    const settings = page.getByRole("region", { name: "Settings of each front end" });
    await expect(settings.getByRole("article", { name: "Shop web app" })).toBeVisible();
    // Scrolled as a person does: a frame that only hides what is below the window would still move for a script.
    await page.getByRole("heading", { name: "Front ends", level: 1 }).hover();
    await page.mouse.wheel(0, 5000);
    await expect(settings.getByRole("article", { name: "Shop web app" })).toBeInViewport();
  });
});
