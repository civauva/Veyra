import { expect, test, type Page } from "@playwright/test";

import { checkoutId } from "../src/traces/testTraces";
import { answerApi } from "./api";

/** Whether the page is wider than the window, the usual sign of a layout that breaks on small screens. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

/** The Simple view of the monitoring screens, at every size (VEY-37). */
test.describe("Simple view", () => {
  test("shows a host's fundamentals and switches to every panel", async ({ page }) => {
    await answerApi(page, { look: "forecast", view: "simple" });
    await page.goto("/hosts/web-01");
    await expect(page.getByRole("region", { name: "Now" })).toBeVisible();

    // CPU, memory, disks, and network are the host's Resources (ADR 0058).
    await page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: "Resources" }).click();
    await expect(page.getByRole("region", { name: "Disks" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Network" })).toBeHidden();
    expect(await scrollsSideways(page)).toBe(false);

    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Advanced" }).click();

    await expect(page.getByRole("region", { name: "Network" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Disks" })).toBeVisible();
  });

  test("lists a host's programs by memory, five in Simple and every one in Advanced (VEY-107)", async ({ page }) => {
    await answerApi(page, { look: "forecast", view: "simple" });
    await page.goto("/hosts/web-01/programs");

    const programs = page.getByRole("region", { name: "Programs by memory" });
    // Five programs as bars, the server's short list, each with its CPU and how much it grew.
    await expect(programs).toContainText("+1.9 GB in the range");
    await expect(programs.locator("[data-mark=bar]")).toHaveCount(5);
    expect(await scrollsSideways(page)).toBe(false);

    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Advanced" }).click();

    await expect(programs.getByText("Everything else (14 programs)")).toBeVisible();
    await programs.getByRole("link", { name: /^chrome \(31\)/ }).click();
    await expect(programs.getByRole("img", { name: /chrome: CPU/ })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("keeps the Log Explorer to its fundamentals", async ({ page }, testInfo) => {
    await answerApi(page, { look: "forecast", view: "simple" });
    await page.goto("/explore/logs");

    if (testInfo.project.name === "phone") {
      await page.getByRole("button", { name: /^Filters/ }).click();
    }

    await expect(page.getByRole("region", { name: "At least" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add attribute filter" })).toBeHidden();
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("keeps a trace to its spans and logs", async ({ page }) => {
    await answerApi(page, { look: "forecast", view: "simple" });
    await page.goto(`/traces/${checkoutId}`);

    await expect(page.getByRole("tab", { name: "Spans" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Attributes" })).toBeHidden();
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("keeps the alerts to the list, and an alert to its facts and chart", async ({ page }) => {
    await answerApi(page, { look: "forecast", view: "simple" });
    await page.goto("/alerts");

    await expect(page.getByRole("region", { name: "Alert list" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Built-in rules" })).toBeHidden();
    expect(await scrollsSideways(page)).toBe(false);

    await page.getByRole("region", { name: "Alert list" }).getByRole("link").first().click();

    await expect(page.getByText("Peak", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Timeline" })).toBeHidden();
    expect(await scrollsSideways(page)).toBe(false);
  });
});

/** Every kind's header (VEY-192): the same card everywhere, never squeezed by the page around it. */
test.describe("A thing's header", () => {
  for (const look of ["console", "forecast"] as const) {
    test(`shows the host's card whole, with its pill, facts, and actions, in ${look}`, async ({ page }) => {
      await answerApi(page, { look, view: "simple" });
      await page.goto("/hosts/web-01");

      const hero = page.locator(".thing-hero");
      await expect(page.getByRole("heading", { level: 1, name: "web-01" })).toBeVisible();
      await expect(hero.getByRole("list", { name: "Facts" })).toContainText("Ubuntu");
      await expect(hero.getByRole("group", { name: "Actions" }).getByRole("link", { name: "Open logs" })).toBeVisible();
      // A page that lays its parts out as a flexible column once squeezed the card to a sliver.
      expect((await hero.boundingBox())?.height ?? 0).toBeGreaterThan(90);
      expect(await scrollsSideways(page)).toBe(false);
    });
  }
});
