import { expect, test, type Page } from "@playwright/test";

import { searchId } from "../src/traces/testTraces";
import { answerApi } from "./api";

/** Whether the page, or the screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("A failed trace explained (VEY-217)", () => {
  test("says what happened, where, when, and how to fix it at every size", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto(`/traces/${searchId}`);

    // The error page answered, so the request is named as it was asked.
    await expect(page.getByRole("heading", { level: 1, name: /GET \/api\/global-search/ })).toBeVisible();
    await expect(page.getByText("Failed · 500")).toBeVisible();
    await expect(page.getByText("Cancelled by the caller", { exact: true })).toBeVisible();

    const story = page.getByRole("region", { name: "What happened" });
    await expect(story).toContainText("The caller cancelled the request, so SQL Server stopped its query.");
    await expect(story).toContainText("The database is fine");
    await expect(story.getByRole("list", { name: "What happened, in order" })).toContainText(
      "SQL Server to vpower2-api: error 3980",
    );
    await expect(story.getByRole("link", { name: /AccessControlService\.cs:120/ })).toBeVisible();
    await expect(story.locator(".tr-story-fix li")).toHaveCount(3);
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("reads the timeline with the keyboard and opens the failed query", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto(`/traces/${searchId}`);

    const surface = page.getByRole("application", { name: /The request in time/ });
    await surface.focus();
    await expect(page.getByRole("status").filter({ hasText: "waiting on SQL" })).toBeVisible();
    await page.keyboard.press("End");
    await expect(page.getByRole("status").filter({ hasText: "Cancelled at 287 ms by the caller" })).toBeVisible();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");

    // The failed query: what its error means, where the database runs, and the traces with its statement.
    const panel = page.getByRole("region", { name: "VPower2_0" });
    await expect(panel.getByRole("link", { name: /Error 3980/ })).toBeVisible();
    await expect(panel).toContainText("VPowerWeb");
    await expect(panel).toContainText("127.0.0.1: vpower2-api's own machine");
    await expect(panel.getByRole("link", { name: /Failed traces of vpower2-api/ })).toBeVisible();

    // A span's attribute leads to the traces that carry it, not to log lines.
    await panel.getByRole("link", { name: "SELECT Users", exact: true }).first().click();
    await expect(page).toHaveURL(/\/explore\/traces\?/);
  });
});
