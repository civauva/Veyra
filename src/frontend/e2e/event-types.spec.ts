import { expect, test } from "@playwright/test";

import { orderType } from "../src/logs/testEventTypes";
import { answerApi } from "./api";

/** Explore's Logs tab over the last 24 hours, without a query. */
const logs = `/explore/logs?${new URLSearchParams({ range: "24h" }).toString()}`;

test.describe("Event types (ADR 0060 section 6)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`lists the templates in Advanced, the new one marked, in ${scheme}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console", view: "advanced" });
      await page.goto(logs);

      const types = page.getByRole("region", { name: "Event types" });
      const table = types.getByRole("table");
      await expect(table.getByRole("row")).toHaveCount(4);
      await expect(table.getByRole("row").nth(1)).toContainText("New");
      await expect(table.getByRole("row").nth(1).locator(".ex-template-hole").first()).toHaveText("{Reason}");
      await expect(types.getByText(/Kept since/)).toBeVisible();

      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(sideways).toBe(false);
      await types.screenshot({ path: testInfo.outputPath(`event-types-${scheme}.png`), animations: "disabled" });
    });
  }

  test("sorts by lines on the server and opens a type's lines, keeping the range", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto(logs);

    const types = page.getByRole("region", { name: "Event types" });
    await types.getByRole("columnheader", { name: /Lines/ }).getByRole("button").click();
    await expect(page).toHaveURL(/types=count/);
    await expect(types.getByRole("row").nth(1)).toContainText("Request {Method}");

    await types
      .getByRole("link", { name: /Order \{OrderId\}/ })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`q=type%3A${orderType}`));
    await expect(page).toHaveURL(/range=24h/);
    await expect(types.getByText(/of one event type/)).toBeVisible();
  });

  test("shows an opened line's template and leads to its type's lines", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto(logs);

    const lines = page.getByRole("region", { name: "Lines" });
    await lines.getByRole("button", { name: /^\d/ }).nth(1).click();

    const line = page.getByRole("group", { name: "Line" });
    await expect(line.locator(".ex-line-template")).toContainText("Order {OrderId} created for customer {CustomerId}");
    await line.getByRole("button", { name: "Lines of this type →" }).click();
    await expect(page).toHaveURL(new RegExp(`q=type%3A${orderType}`));
  });

  test("is not part of Simple", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto(logs);

    await expect(page.getByRole("region", { name: "Lines" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Event types" })).toHaveCount(0);
  });
});
