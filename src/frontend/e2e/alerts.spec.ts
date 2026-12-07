import { expect, test, type Page } from "@playwright/test";

import { openIntegrity, resolvedWarning } from "../src/alerts/testAlerts";
import { answerApi } from "./api";
import { onDesktop } from "./sizes";

const path = "/alerts/0193a2b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b";

/** Whether the page, or the screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const screen = document.querySelector(".alert-screen");

    return (
      document.documentElement.scrollWidth > window.innerWidth ||
      (screen !== null && screen.scrollWidth > screen.clientWidth)
    );
  });
}

test.describe("Alert details", () => {
  test("lays out the alert for the screen size", async ({ page }, testInfo) => {
    await answerApi(page, { look: "forecast" });
    await page.goto(path);

    const title = page.getByRole("heading", { level: 1, name: "payments-gateway logs 21.6% errors" });
    const timeline = page.getByRole("region", { name: "Timeline" });
    const errors = page.getByRole("region", { name: /Most frequent errors/ });
    await expect(title).toBeVisible();
    await expect(page.getByRole("img", { name: /^Error rate: error rate/ })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    const timelineBox = await timeline.boundingBox();
    const errorsBox = await errors.boundingBox();

    if (onDesktop(testInfo)) {
      // Timeline and errors side by side.
      expect(errorsBox?.x ?? 0).toBeGreaterThan((timelineBox?.x ?? 0) + (timelineBox?.width ?? 0));
    } else {
      // One column: the errors below the timeline.
      expect(errorsBox?.y ?? 0).toBeGreaterThan((timelineBox?.y ?? 0) + (timelineBox?.height ?? 0) - 1);
    }

    // The chart fills its panel at every size.
    const chart = await page.locator(".alert-chart [data-instrument] svg").first().boundingBox();
    const panel = await page.locator(".alert-chart").first().boundingBox();
    expect(chart?.width ?? 0).toBeGreaterThan((panel?.width ?? 0) - 60);
  });

  test("leads into the logs of a frequent error", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto(path);

    // The bar leads to the records of that error in Explore, over the alert's time (ADR 0058).
    const bar = page
      .getByRole("region", { name: /Most frequent errors/ })
      .getByRole("link", { name: /Payment authorisation failed: upstream returned 503/ });
    const href = new URL((await bar.getAttribute("href")) ?? "", "http://veyra.test");

    expect(href.pathname).toBe("/explore/logs");
    expect(href.searchParams.get("q")).toBe(
      'service:payments-gateway env:production level>=error "Payment authorisation failed: upstream returned 503"',
    );
    expect(href.searchParams.get("from")).not.toBeNull();
  });

  test("is reached from Needs you with the keyboard", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Phones have no keyboard to tab with.");
    await answerApi(page, { look: "forecast" });
    await page.goto("/");

    const details = page.getByRole("region", { name: "Needs you" }).getByRole("link", { name: "Details" });
    await details.focus();
    await page.keyboard.press("Enter");

    await expect(page.getByRole("heading", { level: 1, name: "payments-gateway logs 21.6% errors" })).toBeVisible();
  });

  test("paints the storm in the dark theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await answerApi(page, { look: "forecast" });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const scene = await page.locator(".shell").evaluate((shell) => getComputedStyle(shell).backgroundImage);
    const colour = await page.locator(".alert-hero h1").evaluate((title) => getComputedStyle(title).color);

    expect(scene).toContain("rgb(106, 37, 72)");
    expect(colour).toBe("rgb(255, 255, 255)");
  });

  test("shows clear skies for a resolved alert in the light theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await answerApi(page, { look: "forecast", alert: resolvedWarning });
    await page.goto(path);

    await expect(page.getByRole("heading", { level: 1, name: "orders-api is back to 0.4% errors" })).toBeVisible();

    const scene = await page.locator(".shell").evaluate((shell) => getComputedStyle(shell).backgroundImage);

    expect(scene).toContain("rgb(169, 211, 255)");
    expect(await scrollsSideways(page)).toBe(false);
  });
});

test.describe("Alert guidance (VEY-60)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`says how to fix an integrity alert and explains every tile, in the ${scheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "forecast", alert: openIntegrity });
      await page.goto(`/alerts/${openIntegrity.id}`);

      const guide = page.getByRole("region", { name: "What it means and how to fix it" });
      await expect(guide).toBeVisible();
      await expect(guide.getByLabel("Run the check now, outside busy hours.", { exact: true })).toContainText(
        "DBCC CHECKDB (N'VPower_2.P')",
      );
      expect(await scrollsSideways(page)).toBe(false);

      // Each tile's question mark opens its explanation inside the window, readable in the theme.
      const help = page.getByRole("button", { name: /^What .* means$/ });
      expect(await help.count()).toBeGreaterThanOrEqual(5);

      for (const button of await help.all()) {
        await button.click();
        const tip = page.getByRole("tooltip");
        await expect(tip).toBeVisible();

        const box = await tip.boundingBox();
        const width = page.viewportSize()?.width ?? 0;
        expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);

        const [colour, background] = await tip.evaluate((element) => {
          const style = getComputedStyle(element);

          return [style.color, style.backgroundColor];
        });
        expect(colour).not.toBe(background);

        await page.keyboard.press("Escape");
        await expect(tip).toBeHidden();
      }
    });
  }
});
