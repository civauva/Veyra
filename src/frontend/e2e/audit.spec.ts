import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Whether the page scrolls sideways, which no screen may at any size. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
}

test.describe("Audit trail (VEY-100)", () => {
  for (const look of ["console", "forecast"] as const) {
    test(`lists the records, opens one whole, and offers the export in ${look}`, async ({ page }) => {
      await answerApi(page, { look });
      await page.goto("/audit");

      await expect(page.getByRole("heading", { name: /Audit trail/ })).toBeVisible();
      await expect(page.getByRole("region", { name: "Chain" })).toContainText("Chain intact");
      // On a phone the rows are cards whose labels join their names, so the row is found by its text.
      const granted = page.getByRole("row").filter({ hasText: "audit.role.granted" });
      await expect(granted).toContainText("audit.role.granted");
      await expect(page.getByRole("row", { name: /veyra\.audit\.read/ })).toContainText("Veyra");
      await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute(
        "href",
        /\/api\/v1\/audit\/export\?/,
      );
      expect(await scrollsSideways(page)).toBe(false);

      await granted.getByRole("button").click();

      await expect(page.getByText("Gave marko.p the Admin role")).toBeVisible();
      await expect(page.getByRole("link", { name: "Open its trace" })).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
    });
  }
});
