import { expect, test, type Page } from "@playwright/test";

import { answerApi, answerInstruments } from "./api";

const waits = "/databases/microsoft.sql_server/sql-prod-01/waits";

/** Whether the page is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

/**
 * A SQL Server's Waits area (ADR 0058, sketch a4 of VEY-181): Simple in words, Advanced with the waits by hour in SQL
 * Server's own names, and the statements that waited in the cells picked, each leading to its page.
 */
test.describe("A SQL Server's Waits", () => {
  test("says in Simple what the server waited for, with four figures and no heat map", async ({ page }, testInfo) => {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console", view: "simple" });
      await answerInstruments(page);
      await page.goto(`${waits}?range=7d`);

      const area = page.getByRole("region", { name: "Waits", exact: true });
      await expect(area).toContainText("Over the last 7 days, sql-prod-01 waited mostly for the disk");
      await expect(area.getByRole("list", { name: "Figures" }).getByRole("listitem")).toHaveCount(3);
      await expect(area.getByRole("list", { name: "What it waited for" })).toContainText(
        "Sessions wait for a lock another session holds",
      );
      await expect(page.getByRole("application", { name: /^Waits by hour/ })).toHaveCount(0);
      await expect(
        page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: "Waits" }),
      ).toHaveAttribute("aria-current", "page");
      expect(await scrollsSideways(page)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`waits-simple-${scheme}.png`), fullPage: true });
    }
  });

  test("picks cells in Advanced, ranks the statements that waited, and opens one", async ({ page }, testInfo) => {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console", view: "advanced" });
      await answerInstruments(page);

      const asked: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("/waits/statements")) {
          asked.push(request.url());
        }
      });

      await page.goto(`${waits}?range=7d`);

      const map = page.getByRole("application", { name: /^Waits by hour/ });
      await expect(map).toBeVisible();
      await expect(page.getByText("LCK_M_U").first()).toBeVisible();
      await expect(page.getByRole("table", { name: "Statements that waited" })).toContainText("Update of Orders by Id");
      expect(await scrollsSideways(page)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`waits-advanced-${scheme}.png`), fullPage: true });

      // The keyboard reaches the cells; Enter picks one, which the address keeps, without changing the range.
      await map.focus();
      // The most waited type is the first row; the lock wait is the second.
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowDown");
      await expect(
        page.getByRole("status").filter({ hasText: "Click to list the statements that waited" }),
      ).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/cells=.*LCK_M_U/);
      await expect(page).toHaveURL(/range=7d/);
      await expect(page.getByRole("region", { name: "Statements that waited in the pick" })).toBeVisible();
      await expect.poll(() => asked.some((url) => url.includes("type=LCK_M_U"))).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`waits-picked-${scheme}.png`), fullPage: true });

      // A statement opens its own page, keeping the range.
      await page
        .getByRole("table", { name: "Statements that waited" })
        .getByRole("link", { name: /^Update of Orders by Id/ })
        .click();
      await expect(page).toHaveURL(/\/databases\/microsoft\.sql_server\/sql-prod-01\/queries\/0xA1B2C3D4\?range=7d/);

      // Back returns to the pick.
      await page.goBack();
      await expect(page).toHaveURL(/cells=.*LCK_M_U/);
      await page.getByRole("button", { name: /^Clear the pick/ }).click();
      await expect(page).not.toHaveURL(/cells=/);
    }
  });

  test("opens from the Overview's waits with the wait type picked", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await answerInstruments(page);
    await page.goto("/databases/microsoft.sql_server/sql-prod-01?range=7d");

    await page
      .getByRole("region", { name: "Waits – Where the time goes", exact: true })
      .getByRole("link", { name: "Waits →" })
      .click();
    await expect(page).toHaveURL(/sql-prod-01\/waits\?range=7d/);
    await expect(page.getByRole("application", { name: /^Waits by hour/ })).toBeVisible();
  });
});
